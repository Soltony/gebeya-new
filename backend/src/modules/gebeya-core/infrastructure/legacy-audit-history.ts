import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { PrismaClient } from '#generated/prisma/client.js';
import { AUDIT_LOGGER, type AuditLogger } from '#core/application/ports/audit-logger.port.js';
import type { AuditRecord } from '#core/domain/audit-record.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import {
  AUDIT_RECORD_REPOSITORY,
  type AuditRecordRepository,
} from '#modules/audit/application/audit-record.repository.js';
import { auditDetailsObject, categoryOf, outcomeOf } from '../application/business-audit.js';

/**
 * The original application's audit log (table `AuditLog`) copied once into the
 * hash-chained `audit_logs` (`npm run cli -- audit:import-history`), so the
 * Governance › Audit page shows the whole history. The original table stays
 * untouched (a backup); nothing writes to it any more.
 *
 * Until the copy is complete, Gebeya's reads of past events (the script facade
 * and the business-audit reader) span both tables; afterwards only the chain,
 * so nothing is counted twice. The completed copy records AUDIT_HISTORY_IMPORTED.
 */
export const AUDIT_HISTORY_IMPORTED = 'AUDIT_HISTORY_IMPORTED';

/** Marks the copy in each record's metadata (with the original id). */
export const IMPORTED_FROM = 'AuditLog';

const RECHECK_MS = 60_000;
let imported = false;
let checkedAt = 0;

/** True once the history was copied (re-checked every minute until then). */
export async function legacyHistoryImported(prisma: PrismaClient): Promise<boolean> {
  if (imported) return true;
  if (Date.now() - checkedAt < RECHECK_MS) return false;
  checkedAt = Date.now();
  imported = (await prisma.auditLog.count({ where: { action: AUDIT_HISTORY_IMPORTED } })) > 0;
  return imported;
}

/** Forgets the cached answer (tests, and the importer once it has finished). */
export function resetLegacyHistoryCache(): void {
  imported = false;
  checkedAt = 0;
}

/**
 * The chain id of an original record: a name-based UUID (version 5 layout) of
 * its id, so the same record always gets the same id and a re-run skips it.
 */
export function legacyAuditId(legacyId: string): string {
  const bytes = createHash('sha1').update(`gebeya.AuditLog:${legacyId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

interface LegacyRow {
  id: string;
  actorId: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

const cut = (value: string | null, max: number): string | null => {
  const v = value?.trim();
  return v && v !== 'N/A' ? v.slice(0, max) : null;
};

/** An original record in the chain's shape (the same mapping BusinessAudit.log uses). */
export function toImportedRecord(
  row: LegacyRow,
  actorUsername: string | null,
): AuditRecord & { id: string } {
  return {
    id: legacyAuditId(row.id),
    occurredAt: row.createdAt,
    actorId: row.actorId || null,
    actorUsername,
    action: row.action.slice(0, 96),
    category: categoryOf(row.action),
    resourceType: cut(row.entity, 64),
    resourceId: cut(row.entityId, 128),
    outcome: outcomeOf(row.action),
    errorCode: null,
    ipAddress: cut(row.ipAddress, 64),
    userAgent: cut(row.userAgent, 512),
    correlationId: null,
    metadata: {
      ...(auditDetailsObject(row.details) ?? {}),
      importedFrom: IMPORTED_FROM,
      legacyId: row.id,
    },
  };
}

export interface HistoryImportResult {
  /** Records in the original table. */
  total: number;
  imported: number;
  /** Already in the chain (an earlier run). */
  skipped: number;
  oldest: Date | null;
  newest: Date | null;
  dryRun: boolean;
}

@Injectable()
export class LegacyAuditHistory implements OnApplicationBootstrap {
  private readonly logger = new Logger('AuditHistory');

  constructor(
    private readonly db: PrismaService,
    @Inject(AUDIT_RECORD_REPOSITORY) private readonly chain: AuditRecordRepository,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
  ) {}

  /** A reminder in the log while the original history is not in the audit trail yet. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const { pending, done } = await this.status();
      if (pending > 0 && !done) {
        this.logger.warn(
          `${pending} record(s) of the original audit log are not in the audit trail yet: run "npm run cli -- audit:import-history".`,
        );
      }
    } catch (error) {
      this.logger.warn(`Could not check the original audit log: ${String(error)}`);
    }
  }

  async status(): Promise<{ pending: number; done: boolean }> {
    const client = this.db.client;
    const [pending, done] = await Promise.all([
      client.legacyAuditLog.count(),
      legacyHistoryImported(client),
    ]);
    return { pending, done };
  }

  /**
   * Copies every original record, oldest first, in batches (each sealed in its
   * own short transaction). Safe to re-run; marks the history as copied at the end.
   */
  async import(
    options: { dryRun?: boolean; batchSize?: number; onBatch?: (done: number) => void } = {},
  ): Promise<HistoryImportResult> {
    const client = this.db.client;
    const batchSize = options.batchSize ?? 200;
    const total = await client.legacyAuditLog.count();
    const [oldest, newest] = await Promise.all([
      client.legacyAuditLog.findFirst({
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      client.legacyAuditLog.findFirst({
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    const result: HistoryImportResult = {
      total,
      imported: 0,
      skipped: 0,
      oldest: oldest?.createdAt ?? null,
      newest: newest?.createdAt ?? null,
      dryRun: !!options.dryRun,
    };

    let cursor: string | null = null;
    for (;;) {
      const rows: LegacyRow[] = await client.legacyAuditLog.findMany({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (rows.length === 0) break;
      cursor = rows.at(-1)!.id;

      const actorIds = [...new Set(rows.map((r) => r.actorId).filter(Boolean))];
      const phones = new Map(
        (
          await client.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, phoneNumber: true },
          })
        ).map((u) => [u.id, u.phoneNumber] as const),
      );
      const records = rows.map((r) => toImportedRecord(r, phones.get(r.actorId) ?? null));

      if (options.dryRun) {
        const present = await client.auditLog.count({
          where: { id: { in: records.map((r) => r.id) } },
        });
        result.skipped += present;
        result.imported += records.length - present;
      } else {
        const outcome = await this.chain.importRecords(records);
        result.imported += outcome.imported;
        result.skipped += outcome.skipped;
      }
      options.onBatch?.(result.imported + result.skipped);
    }

    if (!options.dryRun && !(await legacyHistoryImported(client))) {
      await this.audit.record({
        action: AUDIT_HISTORY_IMPORTED,
        category: 'SYSTEM',
        outcome: 'SUCCESS',
        errorCode: null,
        actorId: null,
        actorUsername: null,
        resourceType: IMPORTED_FROM,
        resourceId: null,
        metadata: {
          total: result.total,
          imported: result.imported,
          skipped: result.skipped,
          oldest: result.oldest?.toISOString() ?? null,
          newest: result.newest?.toISOString() ?? null,
        },
      });
      resetLegacyHistoryCache();
    }
    return result;
  }
}
