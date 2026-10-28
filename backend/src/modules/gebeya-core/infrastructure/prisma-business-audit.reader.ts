import { Injectable } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { fromJsonColumn } from '#core/infrastructure/prisma/json-column.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { legacyHistoryImported } from './legacy-audit-history.js';
import type {
  BusinessAuditQuery,
  BusinessAuditReader,
  BusinessAuditRecord,
} from '../application/business-audit.js';

const list = (value: string | readonly string[] | undefined): string[] | undefined =>
  value === undefined ? undefined : typeof value === 'string' ? [value] : [...value];

/**
 * Reads Gebeya audit events from the hash-chained `audit_logs` (written by this
 * backend) and the original application's `AuditLog` table, merged oldest first
 * — the original table only until it was copied into the chain (audit:import-history).
 */
@Injectable()
export class PrismaBusinessAuditReader implements BusinessAuditReader {
  constructor(private readonly prisma: PrismaService) {}

  async find(query: BusinessAuditQuery): Promise<BusinessAuditRecord[]> {
    const take = query.take ?? 1_000;
    const legacyToo = !(await legacyHistoryImported(this.prisma.client));
    const [chain, legacy] = await Promise.all([
      this.prisma.client.auditLog.findMany({
        where: this.chainWhere(query),
        orderBy: { occurredAt: 'asc' },
        take,
      }),
      legacyToo
        ? this.prisma.client.legacyAuditLog.findMany({
            where: this.legacyWhere(query),
            orderBy: { createdAt: 'asc' },
            take,
          })
        : [],
    ]);
    const records: BusinessAuditRecord[] = [
      ...legacy.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        details: fromJsonColumn<unknown>(r.details, r.details),
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.createdAt,
        source: 'legacy' as const,
      })),
      ...chain.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        action: r.action,
        entity: r.resourceType,
        entityId: r.resourceId,
        details: fromJsonColumn<unknown>(r.metadata, null),
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.occurredAt,
        source: 'chain' as const,
      })),
    ];
    return records.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(0, take);
  }

  async exists(query: BusinessAuditQuery): Promise<boolean> {
    const legacyToo = !(await legacyHistoryImported(this.prisma.client));
    const [chain, legacy] = await Promise.all([
      this.prisma.client.auditLog.count({ where: this.chainWhere(query) }),
      legacyToo ? this.prisma.client.legacyAuditLog.count({ where: this.legacyWhere(query) }) : 0,
    ]);
    return chain + legacy > 0;
  }

  private chainWhere(q: BusinessAuditQuery): Prisma.AuditLogWhereInput {
    const actions = list(q.action);
    const ids = list(q.entityId);
    return {
      ...(actions ? { action: { in: actions } } : {}),
      ...(q.entity !== undefined ? { resourceType: q.entity } : {}),
      ...(ids ? { resourceId: { in: ids } } : {}),
      ...(q.detailsContains ? { metadata: { contains: q.detailsContains } } : {}),
    };
  }

  private legacyWhere(q: BusinessAuditQuery): Prisma.LegacyAuditLogWhereInput {
    const actions = list(q.action);
    const ids = list(q.entityId);
    return {
      ...(actions ? { action: { in: actions } } : {}),
      ...(q.entity !== undefined ? { entity: q.entity } : {}),
      ...(ids ? { entityId: { in: ids } } : {}),
      ...(q.detailsContains ? { details: { contains: q.detailsContains } } : {}),
    };
  }
}
