import type { Prisma, PrismaClient } from '#generated/prisma/client.js';
import { legacyHistoryImported } from './legacy-audit-history.js';

/**
 * `prisma.auditLog` reads of the moved scripts, answered from BOTH audit
 * stores: the hash-chained `audit_logs` this backend writes and the original
 * application's `AuditLog` table. Rows come back in the original shape
 * (`entity`, `entityId`, `details` as JSON text, `createdAt`), so checks such
 * as "is there a DISBURSEMENT_REVERSED event for this transaction" see every
 * event, old and new. Supports the filters, ordering, paging and `distinct`
 * the scripts use. Once the original table was copied into the chain
 * (audit:import-history), only the chain is read.
 */
type StringFilter =
  string | { in?: readonly string[]; not?: string | null; equals?: string; contains?: string };

interface DateFilter {
  gte?: Date;
  gt?: Date;
  lte?: Date;
  lt?: Date;
}

export interface AuditLogWhere {
  id?: string;
  action?: StringFilter;
  entity?: StringFilter | null;
  entityId?: StringFilter;
  actorId?: StringFilter;
  ipAddress?: StringFilter;
  details?: { contains: string };
  createdAt?: DateFilter;
  OR?: AuditLogWhere[];
}

type SortField = 'createdAt' | 'action' | 'entity';

export interface AuditLogFindArgs {
  where?: AuditLogWhere;
  orderBy?: Partial<Record<SortField, 'asc' | 'desc'>>;
  take?: number;
  skip?: number;
  select?: Partial<Record<keyof AuditLogRow, boolean>>;
  /** Distinct values of one column (the audit screen's filter facets). */
  distinct?: readonly ('action' | 'entity')[];
}

/** An audit event in the original application's row shape. */
export interface AuditLogRow {
  id: string;
  actorId: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  /** JSON text, as the original table stored it. */
  details: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

const MAX_ROWS = 10_000;

function stringWhere(
  filter: StringFilter | null | undefined,
): Prisma.StringFilter | string | null | undefined {
  if (filter === undefined) return undefined;
  if (filter === null || typeof filter === 'string') return filter;
  const out: Prisma.StringFilter = {};
  if (filter.in) out.in = [...filter.in];
  if (filter.equals !== undefined) out.equals = filter.equals;
  if (filter.contains !== undefined) out.contains = filter.contains;
  if (filter.not !== undefined) out.not = filter.not as string;
  return out;
}

function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

const compare = (a: unknown, b: unknown): number => {
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  return text(a).localeCompare(text(b));
};

export class AuditLogFacade {
  constructor(private readonly prisma: PrismaClient) {}

  async findMany(args: AuditLogFindArgs = {}): Promise<AuditLogRow[]> {
    const [field, direction] = (Object.entries(args.orderBy ?? { createdAt: 'asc' })[0] ?? [
      'createdAt',
      'asc',
    ]) as [SortField, 'asc' | 'desc'];
    if (args.distinct?.length) return this.distinctRows(args, field, direction);

    const skip = args.skip ?? 0;
    const limit = Math.min(MAX_ROWS, args.take === undefined ? MAX_ROWS : skip + args.take);
    const chainSort = { createdAt: 'occurredAt', action: 'action', entity: 'resourceType' }[field];
    const legacyToo = !(await legacyHistoryImported(this.prisma));
    const [chain, legacy] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: this.chainWhere(args.where),
        orderBy: { [chainSort]: direction },
        take: limit,
      }),
      legacyToo
        ? this.prisma.legacyAuditLog.findMany({
            where: this.legacyWhere(args.where),
            orderBy: { [field]: direction },
            take: limit,
          })
        : [],
    ]);
    const rows: AuditLogRow[] = [
      ...legacy.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        details: r.details,
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.createdAt,
      })),
      ...chain.map((r) => ({
        id: r.id,
        actorId: r.actorId ?? 'system',
        action: r.action,
        entity: r.resourceType,
        entityId: r.resourceId,
        details: r.metadata,
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.occurredAt,
      })),
    ];
    rows.sort((a, b) =>
      direction === 'asc' ? compare(a[field], b[field]) : compare(b[field], a[field]),
    );
    const page = rows.slice(skip, args.take === undefined ? undefined : skip + args.take);
    return args.select ? page.map((row) => this.project(row, args.select!)) : page;
  }

  async findFirst(args: AuditLogFindArgs = {}): Promise<AuditLogRow | null> {
    const [first] = await this.findMany({ ...args, take: 1 });
    return first ?? null;
  }

  findUnique(args: {
    where: { id: string };
    select?: AuditLogFindArgs['select'];
  }): Promise<AuditLogRow | null> {
    return this.findFirst({ where: { id: args.where.id }, select: args.select });
  }

  async count(args: { where?: AuditLogWhere } = {}): Promise<number> {
    const legacyToo = !(await legacyHistoryImported(this.prisma));
    const [chain, legacy] = await Promise.all([
      this.prisma.auditLog.count({ where: this.chainWhere(args.where) }),
      legacyToo ? this.prisma.legacyAuditLog.count({ where: this.legacyWhere(args.where) }) : 0,
    ]);
    return chain + legacy;
  }

  /** Distinct actions / entities across both stores, as rows holding just that column. */
  private async distinctRows(
    args: AuditLogFindArgs,
    field: SortField,
    direction: 'asc' | 'desc',
  ): Promise<AuditLogRow[]> {
    const column = args.distinct![0]!;
    const chainColumn = column === 'entity' ? 'resourceType' : 'action';
    const legacyToo = !(await legacyHistoryImported(this.prisma));
    const [chain, legacy] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: this.chainWhere(args.where),
        distinct: [chainColumn],
        select: { [chainColumn]: true },
      }),
      legacyToo
        ? this.prisma.legacyAuditLog.findMany({
            where: this.legacyWhere(args.where),
            distinct: [column],
            select: { [column]: true },
          })
        : [],
    ]);
    const values = new Set<string | null>([
      ...legacy.map((r) => (r as unknown as Record<string, string | null>)[column] ?? null),
      ...chain.map((r) => (r as unknown as Record<string, string | null>)[chainColumn] ?? null),
    ]);
    const sorted = [...values].sort((a, b) =>
      field === column && direction === 'desc' ? compare(b, a) : compare(a, b),
    );
    return sorted.map((value) => ({ [column]: value }) as unknown as AuditLogRow);
  }

  private project(row: AuditLogRow, select: NonNullable<AuditLogFindArgs['select']>): AuditLogRow {
    const picked = Object.fromEntries(
      Object.entries(row).filter(([key]) => select[key as keyof AuditLogRow]),
    );
    return picked as unknown as AuditLogRow;
  }

  private chainWhere(where: AuditLogWhere = {}): Prisma.AuditLogWhereInput {
    return defined({
      id: where.id,
      action: stringWhere(where.action) ?? undefined,
      resourceType: stringWhere(where.entity),
      resourceId: stringWhere(where.entityId),
      actorId: stringWhere(where.actorId),
      ipAddress: stringWhere(where.ipAddress),
      metadata: where.details ? { contains: where.details.contains } : undefined,
      occurredAt: where.createdAt,
      OR: where.OR ? where.OR.map((w) => this.chainWhere(w)) : undefined,
    });
  }

  private legacyWhere(where: AuditLogWhere = {}): Prisma.LegacyAuditLogWhereInput {
    return defined({
      id: where.id,
      action: stringWhere(where.action) ?? undefined,
      entity: stringWhere(where.entity),
      entityId: stringWhere(where.entityId),
      actorId: stringWhere(where.actorId) ?? undefined,
      ipAddress: stringWhere(where.ipAddress),
      details: where.details ? { contains: where.details.contains } : undefined,
      createdAt: where.createdAt,
      OR: where.OR ? where.OR.map((w) => this.legacyWhere(w)) : undefined,
    });
  }
}
