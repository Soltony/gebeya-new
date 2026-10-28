import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuditLog, Prisma } from '#generated/prisma/client.js';
import type { AuditOutcome, AuditRecord } from '#core/domain/audit-record.js';
import { ValidationError } from '#core/domain/errors/app-error.js';
import {
  createPage,
  pageOffset,
  type FilterCondition,
  type Page,
  type PageRequest,
} from '#core/domain/pagination.js';
import { fromJsonColumn, toJsonColumn } from '#core/infrastructure/prisma/json-column.js';
import { PrismaService, type DbClient } from '#core/infrastructure/prisma/prisma.service.js';
import { chainHash, GENESIS_HASH, type ChainRow } from '../application/audit-chain.js';
import {
  AUDIT_CHAIN_KEY,
  type AuditActivitySummary,
  type AuditChainStats,
  type AuditFacets,
  type AuditSubject,
  type PersonalActivitySummary,
  type AuditCheckpoint,
  type AuditCheckpointKind,
  type AuditRecordRepository,
  type AuditRecordView,
} from '../application/audit-record.repository.js';

const SORTABLE: Record<string, keyof AuditLog> = {
  occurredAt: 'occurredAt',
  action: 'action',
  outcome: 'outcome',
  seq: 'seq',
};
const FILTERABLE = new Set([
  'id',
  'seq',
  'action',
  'actorUsername',
  'ipAddress',
  'category',
  'outcome',
  'actorId',
  'resourceType',
  'resourceId',
  'correlationId',
  'occurredAt',
]);
const DATE_FIELDS = new Set(['occurredAt']);
const BIGINT_FIELDS = new Set(['seq']);

/**
 * Serialises every chain write (append, seal, purge) across processes: an
 * exclusive application lock owned by the transaction (released on commit or
 * rollback). The audit_logs trigger also requires it for retention deletes.
 */
const CHAIN_LOCK_RESOURCE = 'appcore_audit_chain';
const TX = { maxWait: 10_000, timeout: 30_000 } as const;

async function acquireChainLock(tx: DbClient): Promise<void> {
  const [row] = await tx.$queryRawUnsafe<Array<{ status: number }>>(
    `DECLARE @status INT;
     EXEC @status = sp_getapplock @Resource = N'${CHAIN_LOCK_RESOURCE}', @LockMode = N'Exclusive',
       @LockOwner = N'Transaction', @LockTimeout = 10000;
     SELECT @status AS status;`,
  );
  // 0 = granted, 1 = granted after waiting; negative = timeout, deadlock or error.
  if (!row || row.status < 0) {
    throw new Error(`Could not acquire the audit chain lock (sp_getapplock ${row?.status})`);
  }
}

/** Filter condition → Prisma where (dates are parsed; strings support every operator). */
function toWhere(f: FilterCondition): Prisma.AuditLogWhereInput {
  const isDate = DATE_FIELDS.has(f.field);
  const isBigInt = BIGINT_FIELDS.has(f.field);
  const parse = (v: string): string | Date | bigint => {
    if (isBigInt) {
      if (!/^\d{1,19}$/.test(v))
        throw new ValidationError([{ field: `filter[${f.field}]`, message: 'Invalid number' }]);
      return BigInt(v);
    }
    if (!isDate) return v;
    const d = new Date(v);
    if (Number.isNaN(d.getTime()))
      throw new ValidationError([{ field: `filter[${f.field}]`, message: 'Invalid date' }]);
    return d;
  };
  const values = (Array.isArray(f.value) ? f.value : [f.value]).map(parse);
  const one = values[0]!;
  switch (f.operator) {
    case 'in':
      return { [f.field]: { in: values } };
    case 'ne':
      return { [f.field]: { not: one } };
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return { [f.field]: { [f.operator]: one } };
    case 'contains':
      if (isDate || isBigInt)
        throw new ValidationError([
          { field: `filter[${f.field}]`, message: 'Unsupported operator' },
        ]);
      return { [f.field]: { contains: one } };
    default:
      return { [f.field]: one };
  }
}

const toRow = (r: AuditLog): ChainRow => ({
  id: r.id,
  seq: r.seq,
  prevHash: r.prevHash,
  hash: r.hash,
  occurredAt: r.occurredAt,
  actorId: r.actorId,
  actorUsername: r.actorUsername,
  action: r.action,
  category: r.category as AuditRecord['category'],
  resourceType: r.resourceType,
  resourceId: r.resourceId,
  outcome: r.outcome as AuditOutcome,
  errorCode: r.errorCode,
  ipAddress: r.ipAddress,
  userAgent: r.userAgent,
  correlationId: r.correlationId,
  metadata: fromJsonColumn<Record<string, unknown> | null>(r.metadata, null),
});

const toCheckpoint = (c: {
  id: string;
  createdAt: Date;
  kind: string;
  seq: bigint;
  hash: string;
  fromSeq: bigint | null;
  recordCount: number;
  archiveRef: string | null;
  createdBy: string | null;
}): AuditCheckpoint => ({ ...c, kind: c.kind as AuditCheckpointKind });

/**
 * Audit records are written with the ROOT client (not the ambient transaction):
 * a rolled-back business transaction must still leave its audit trail. Each
 * append runs in its own short transaction holding the chain lock:
 *   tip hash → next seq → HMAC → insert (hash included)
 */
@Injectable()
export class PrismaAuditRecordRepository implements AuditRecordRepository {
  private readonly logger = new Logger('AuditChain');
  private backlogSealed = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_CHAIN_KEY) private readonly key: Buffer,
  ) {}

  async append(record: AuditRecord): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      await acquireChainLock(tx);
      if (!this.backlogSealed) await this.sealPendingIn(tx);
      const prev = await this.tipHash(tx);
      const [next] = await tx.$queryRaw<Array<{ seq: bigint }>>`
        SELECT NEXT VALUE FOR [dbo].[audit_logs_seq] AS seq`;
      const row = {
        ...record,
        id: randomUUID(),
        seq: BigInt(next!.seq),
        // Stored with millisecond precision: hash exactly what is persisted.
        occurredAt: new Date(record.occurredAt),
        metadata: record.metadata ?? null,
      };
      await tx.auditLog.create({
        data: {
          ...row,
          prevHash: prev,
          hash: chainHash(this.key, prev, row),
          metadata: toJsonColumn(row.metadata),
        },
      });
    }, TX);
  }

  async importRecords(
    records: ReadonlyArray<AuditRecord & { id: string }>,
  ): Promise<{ imported: number; skipped: number }> {
    if (records.length === 0) return { imported: 0, skipped: 0 };
    return this.prisma.client.$transaction(async (tx) => {
      await acquireChainLock(tx);
      if (!this.backlogSealed) await this.sealPendingIn(tx);
      const present = new Set(
        (
          await tx.auditLog.findMany({
            where: { id: { in: records.map((r) => r.id) } },
            select: { id: true },
          })
        ).map((r) => r.id),
      );
      let prev = await this.tipHash(tx);
      let imported = 0;
      for (const record of records) {
        if (present.has(record.id)) continue;
        const [next] = await tx.$queryRaw<Array<{ seq: bigint }>>`
          SELECT NEXT VALUE FOR [dbo].[audit_logs_seq] AS seq`;
        const row = {
          ...record,
          seq: BigInt(next!.seq),
          occurredAt: new Date(record.occurredAt),
          metadata: record.metadata ?? null,
        };
        const hash = chainHash(this.key, prev, row);
        await tx.auditLog.create({
          data: { ...row, prevHash: prev, hash, metadata: toJsonColumn(row.metadata) },
        });
        prev = hash;
        imported += 1;
      }
      return { imported, skipped: records.length - imported };
    }, TX);
  }

  async findPage(request: PageRequest): Promise<Page<AuditRecordView>> {
    const and: Prisma.AuditLogWhereInput[] = [];
    for (const f of request.filters) {
      if (!FILTERABLE.has(f.field))
        throw new ValidationError([{ field: `filter[${f.field}]`, message: 'Unknown filter' }]);
      and.push(toWhere(f));
    }
    if (request.search) {
      // Gebeya's audit screen also found records by the actor's name or e-mail.
      const actors = await this.prisma.client.user.findMany({
        where: {
          OR: [{ fullName: { contains: request.search } }, { email: { contains: request.search } }],
        },
        select: { id: true },
        take: 500,
      });
      and.push({
        OR: [
          { action: { contains: request.search } },
          { actorUsername: { contains: request.search } },
          { resourceId: { contains: request.search } },
          { resourceType: { contains: request.search } },
          { ipAddress: { contains: request.search } },
          { correlationId: { equals: request.search } },
          ...(actors.length ? [{ actorId: { in: actors.map((a) => a.id) } }] : []),
        ],
      });
    }
    const where: Prisma.AuditLogWhereInput = { AND: and };
    const orderBy = (
      request.sort.length ? request.sort : [{ field: 'occurredAt', direction: 'desc' as const }]
    ).map((s) => ({ [SORTABLE[s.field] ?? 'occurredAt']: s.direction }));
    const [rows, total] = await Promise.all([
      this.prisma.client.auditLog.findMany({
        where,
        orderBy,
        skip: pageOffset(request),
        take: request.pageSize,
      }),
      this.prisma.client.auditLog.count({ where }),
    ]);
    return createPage(
      rows.map((r) => toRow(r)),
      total,
      request,
    );
  }

  async findById(id: string): Promise<AuditRecordView | null> {
    const row = await this.prisma.client.auditLog.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async summary(from: Date | null, to: Date | null): Promise<AuditActivitySummary> {
    const where: Prisma.AuditLogWhereInput = {
      occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) },
    };
    const db = this.prisma.client.auditLog;
    const [outcomes, categories, actions, actors] = await Promise.all([
      db.groupBy({ by: ['outcome'], where, _count: { _all: true } }),
      db.groupBy({ by: ['category'], where, _count: { _all: true } }),
      db.groupBy({
        by: ['action'],
        where,
        _count: { action: true },
        orderBy: { _count: { action: 'desc' } },
        take: 5,
      }),
      this.prisma.client.auditLog
        .groupBy({ by: ['actorId'], where: { ...where, actorId: { not: null } } })
        .then((groups) => [{ n: BigInt(groups.length) }]),
    ]);
    const byOutcome = (o: string) => outcomes.find((x) => x.outcome === o)?._count._all ?? 0;
    return {
      total: outcomes.reduce((n, x) => n + x._count._all, 0),
      failures: byOutcome('FAILURE'),
      denied: byOutcome('DENIED'),
      distinctActors: Number(actors[0]?.n ?? 0),
      byCategory: categories
        .map((c) => ({ category: c.category, count: c._count._all }))
        .sort((a, b) => b.count - a.count),
      topActions: actions.map((a) => ({ action: a.action, count: a._count.action })),
    };
  }

  async facets(): Promise<AuditFacets> {
    const db = this.prisma.client.auditLog;
    const [actions, types] = await Promise.all([
      db.groupBy({ by: ['action'], _count: { action: true }, orderBy: { action: 'asc' } }),
      db.groupBy({
        by: ['resourceType'],
        where: { resourceType: { not: null } },
        orderBy: { resourceType: 'asc' },
      }),
    ]);
    return {
      actions: actions.map((a) => ({ action: a.action, count: a._count.action })),
      resourceTypes: types.map((t) => t.resourceType).filter((t): t is string => t !== null),
    };
  }

  private subjectWhere(subject: AuditSubject): Prisma.AuditLogWhereInput {
    return {
      OR: [
        { actorId: subject.userId },
        { resourceType: 'User', resourceId: subject.userId },
        // Failed sign-ins happen before authentication: only the username is known.
        { actorId: null, actorUsername: subject.username, category: 'AUTHENTICATION' },
      ],
    };
  }

  async findForSubject(
    subject: AuditSubject,
    options: { beforeSeq: bigint | null; limit: number; excludeActions: readonly string[] },
  ): Promise<AuditRecordView[]> {
    const rows = await this.prisma.client.auditLog.findMany({
      where: {
        AND: [
          this.subjectWhere(subject),
          { action: { notIn: [...options.excludeActions] } },
          options.beforeSeq !== null ? { seq: { lt: options.beforeSeq } } : {},
        ],
      },
      orderBy: { seq: 'desc' },
      take: options.limit,
    });
    return rows.map((r) => toRow(r));
  }

  async summarizeForSubject(subject: AuditSubject, since: Date): Promise<PersonalActivitySummary> {
    const db = this.prisma.client.auditLog;
    const mine = this.subjectWhere(subject);
    const window = { occurredAt: { gte: since } };
    const [signIns, failedSignIns, changes, devices, lastFailed] = await Promise.all([
      db.count({
        where: { ...window, actorId: subject.userId, action: 'AUTH_LOGIN', outcome: 'SUCCESS' },
      }),
      db.count({
        where: { AND: [mine, window, { action: 'AUTH_LOGIN', outcome: { not: 'SUCCESS' } }] },
      }),
      db.count({
        where: {
          ...window,
          actorId: subject.userId,
          outcome: 'SUCCESS',
          category: { in: ['DATA_CHANGE', 'SECURITY', 'FINANCIAL'] },
        },
      }),
      db.groupBy({
        by: ['userAgent'],
        where: { ...window, actorId: subject.userId, action: 'AUTH_LOGIN', outcome: 'SUCCESS' },
      }),
      db.findFirst({
        where: { AND: [mine, { action: 'AUTH_LOGIN', outcome: { not: 'SUCCESS' } }] },
        orderBy: { occurredAt: 'desc' },
        select: { occurredAt: true },
      }),
    ]);
    return {
      signIns,
      failedSignIns,
      changes,
      devices: devices.filter((d) => d.userAgent).length,
      lastFailedSignInAt: lastFailed?.occurredAt ?? null,
    };
  }

  // ── Chain maintenance ─────────────────────────────────────────────────────

  async sealPending(): Promise<number> {
    const sealed = await this.prisma.client.$transaction(async (tx) => {
      await acquireChainLock(tx);
      return this.sealPendingIn(tx);
    }, TX);
    if (sealed) this.logger.log({ sealed }, 'Sealed audit records into the hash chain');
    return sealed;
  }

  /** Seals unsealed rows in seq order, linking each to its sealed predecessor. */
  private async sealPendingIn(tx: DbClient): Promise<number> {
    let sealed = 0;
    for (;;) {
      const batch = await tx.auditLog.findMany({
        where: { hash: null },
        orderBy: { seq: 'asc' },
        take: 500,
      });
      if (batch.length === 0) break;
      let prev = await this.hashBefore(tx, batch[0]!.seq);
      for (const r of batch) {
        const hash = chainHash(this.key, prev, toRow(r));
        await tx.auditLog.update({ where: { id: r.id }, data: { prevHash: prev, hash } });
        prev = hash;
        sealed += 1;
      }
    }
    this.backlogSealed = true;
    return sealed;
  }

  /** Hash the row at `seq` must link to (sealed predecessor, purge checkpoint or genesis). */
  private async hashBefore(tx: DbClient, seq: bigint): Promise<string> {
    const prev = await tx.auditLog.findFirst({
      where: { seq: { lt: seq }, hash: { not: null } },
      orderBy: { seq: 'desc' },
      select: { hash: true },
    });
    if (prev?.hash) return prev.hash;
    const purge = await tx.auditCheckpoint.findFirst({
      where: { kind: 'PURGE' },
      orderBy: { seq: 'desc' },
      select: { hash: true },
    });
    return purge?.hash ?? GENESIS_HASH;
  }

  private async tipHash(tx: DbClient): Promise<string> {
    const last = await tx.auditLog.findFirst({
      where: { hash: { not: null } },
      orderBy: { seq: 'desc' },
      select: { hash: true },
    });
    if (last?.hash) return last.hash;
    const purge = await tx.auditCheckpoint.findFirst({
      where: { kind: 'PURGE' },
      orderBy: { seq: 'desc' },
      select: { hash: true },
    });
    return purge?.hash ?? GENESIS_HASH;
  }

  async readChain(afterSeq: bigint | null, limit: number): Promise<ChainRow[]> {
    const rows = await this.prisma.client.auditLog.findMany({
      where: afterSeq === null ? {} : { seq: { gt: afterSeq } },
      orderBy: { seq: 'asc' },
      take: limit,
    });
    return rows.map(toRow);
  }

  async findBySeq(seq: bigint): Promise<ChainRow | null> {
    const row = await this.prisma.client.auditLog.findUnique({ where: { seq } });
    return row ? toRow(row) : null;
  }

  async head(): Promise<{ seq: bigint; hash: string } | null> {
    const last = await this.prisma.client.auditLog.findFirst({
      where: { hash: { not: null } },
      orderBy: { seq: 'desc' },
      select: { seq: true, hash: true },
    });
    return last?.hash ? { seq: last.seq, hash: last.hash } : null;
  }

  async stats(): Promise<AuditChainStats> {
    const db = this.prisma.client.auditLog;
    const [total, unsealed, agg] = await Promise.all([
      db.count(),
      db.count({ where: { hash: null } }),
      db.aggregate({
        _min: { seq: true, occurredAt: true },
        _max: { seq: true, occurredAt: true },
      }),
    ]);
    return {
      total,
      unsealed,
      firstSeq: agg._min.seq,
      lastSeq: agg._max.seq,
      oldest: agg._min.occurredAt,
      newest: agg._max.occurredAt,
    };
  }

  // ── Checkpoints ───────────────────────────────────────────────────────────

  async createAnchor(createdBy: string | null): Promise<AuditCheckpoint | null> {
    return this.prisma.client.$transaction(async (tx) => {
      await acquireChainLock(tx);
      const last = await tx.auditLog.findFirst({
        where: { hash: { not: null } },
        orderBy: { seq: 'desc' },
      });
      if (!last?.hash) return null;
      const count = await tx.auditLog.count();
      return toCheckpoint(
        await tx.auditCheckpoint.create({
          data: { kind: 'ANCHOR', seq: last.seq, hash: last.hash, recordCount: count, createdBy },
        }),
      );
    }, TX);
  }

  async latestCheckpoint(kind: AuditCheckpointKind): Promise<AuditCheckpoint | null> {
    const c = await this.prisma.client.auditCheckpoint.findFirst({
      where: { kind },
      orderBy: { seq: 'desc' },
    });
    return c ? toCheckpoint(c) : null;
  }

  async listCheckpoints(
    kind: AuditCheckpointKind | null,
    limit: number,
  ): Promise<AuditCheckpoint[]> {
    const rows = await this.prisma.client.auditCheckpoint.findMany({
      where: kind ? { kind } : {},
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(toCheckpoint);
  }

  // ── Retention ─────────────────────────────────────────────────────────────

  countOlderThan(cutoff: Date): Promise<number> {
    return this.prisma.client.auditLog.count({ where: { occurredAt: { lt: cutoff } } });
  }

  async oldest(limit: number): Promise<ChainRow[]> {
    return this.readChain(null, limit);
  }

  async purgeThrough(
    first: ChainRow,
    last: ChainRow,
    count: number,
    archiveRef: string | null,
    createdBy: string | null,
  ): Promise<void> {
    if (!last.hash) throw new Error('Cannot purge unsealed audit records');
    await this.prisma.client.$transaction(async (tx) => {
      await acquireChainLock(tx);
      // Authorises DELETE on this connection while the purge holds the chain lock
      // (see the audit_logs trigger); cleared again before the transaction ends.
      await tx.$executeRawUnsafe(
        `EXEC sp_set_session_context @key = N'appcore.audit_purge', @value = N'on'`,
      );
      await tx.auditCheckpoint.create({
        data: {
          kind: 'PURGE',
          seq: last.seq,
          hash: last.hash!,
          fromSeq: first.seq,
          recordCount: count,
          archiveRef,
          createdBy,
        },
      });
      const deleted = await tx.auditLog.deleteMany({ where: { seq: { lte: last.seq } } });
      await tx.$executeRawUnsafe(
        `EXEC sp_set_session_context @key = N'appcore.audit_purge', @value = NULL`,
      );
      if (deleted.count !== count) {
        throw new Error(`Audit purge mismatch: expected ${count}, deleted ${deleted.count}`);
      }
    }, TX);
  }
}
