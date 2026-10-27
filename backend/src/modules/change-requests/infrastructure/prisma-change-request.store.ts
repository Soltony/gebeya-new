import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { SubmittedChange } from '#modules/gebeya-core/application/change-request.port.js';
import type {
  ChangeRequestStore,
  PendingChangeRecord,
  PendingChangeWithCreator,
} from '../application/change-request.ports.js';

/** Non-sensitive fields of the submitting user (never the password hash). */
const creatorSelect = {
  id: true,
  fullName: true,
  email: true,
  phoneNumber: true,
  roleId: true,
  loanProviderId: true,
  status: true,
  passwordChangeRequired: true,
  createdAt: true,
} as const;

@Injectable()
export class PrismaChangeRequestStore implements ChangeRequestStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  create(data: {
    entityType: string;
    entityId?: string | null;
    changeType: string;
    payload: string;
    createdById: string;
  }): Promise<SubmittedChange> {
    return this.db.pendingChange.create({
      data: {
        entityType: data.entityType,
        entityId: data.entityId ?? undefined,
        changeType: data.changeType,
        payload: data.payload,
        status: 'PENDING',
        createdById: data.createdById,
      },
    });
  }

  find(id: string): Promise<PendingChangeRecord | null> {
    return this.db.pendingChange.findUnique({ where: { id } });
  }

  findWithCreator(id: string): Promise<PendingChangeWithCreator | null> {
    return this.db.pendingChange.findUnique({
      where: { id },
      include: { createdBy: { select: creatorSelect } },
    });
  }

  findWithUsers(id: string): Promise<unknown> {
    return this.db.pendingChange.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, fullName: true, email: true } },
        approvedBy: { select: { id: true, fullName: true, email: true } },
      },
    });
  }

  listPending(filter: {
    entityTypes?: readonly string[];
    excludeEntityTypes?: readonly string[];
    skip?: number;
    take?: number;
  }): Promise<PendingChangeWithCreator[]> {
    return this.db.pendingChange.findMany({
      where: {
        status: 'PENDING',
        ...(filter.entityTypes ? { entityType: { in: [...filter.entityTypes] } } : {}),
        ...(filter.excludeEntityTypes
          ? { entityType: { notIn: [...filter.excludeEntityTypes] } }
          : {}),
      },
      include: { createdBy: { select: creatorSelect } },
      orderBy: { createdAt: 'desc' },
      ...(filter.skip !== undefined ? { skip: filter.skip } : {}),
      ...(filter.take !== undefined ? { take: filter.take } : {}),
    });
  }

  countPending(entityTypes: readonly string[]): Promise<number> {
    return this.db.pendingChange.count({
      where: { status: 'PENDING', entityType: { in: [...entityTypes] } },
    });
  }

  async listMineForMerchantPortal(userId: string): Promise<unknown[]> {
    const changes = await this.db.pendingChange.findMany({
      where: {
        entityType: { in: ['MerchantItem', 'MerchantDiscountRule', 'MerchantLocation'] },
        status: { in: ['PENDING', 'REJECTED'] },
        createdById: userId,
      },
      select: {
        id: true,
        entityType: true,
        entityId: true,
        changeType: true,
        payload: true,
        status: true,
        rejectionReason: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return changes.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }));
  }

  async hasPending(entityType: string, entityId: string): Promise<boolean> {
    return (
      (await this.db.pendingChange.count({ where: { entityType, entityId, status: 'PENDING' } })) > 0
    );
  }

  async claim(change: PendingChangeRecord): Promise<boolean> {
    const result = await this.db.pendingChange.updateMany({
      where: { id: change.id, status: 'PENDING', updatedAt: change.updatedAt },
      data: { updatedAt: new Date() },
    });
    return result.count === 1;
  }

  async markApproved(id: string, approvedById: string): Promise<void> {
    await this.db.pendingChange.update({
      where: { id },
      data: { status: 'APPROVED', approvedById, approvedAt: new Date() },
    });
  }

  async markRejected(id: string, approvedById: string, reason: string): Promise<void> {
    await this.db.pendingChange.update({
      where: { id },
      data: { status: 'REJECTED', approvedById, approvedAt: new Date(), rejectionReason: reason },
    });
  }

  async providerNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const providers = await this.db.loanProvider.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true },
    });
    return new Map(providers.map((p) => [p.id, p.name]));
  }

  async providerIdOfConfig(configId: string): Promise<string | null> {
    const cfg = await this.db.dataProvisioningConfig.findUnique({
      where: { id: configId },
      select: { providerId: true },
    });
    return cfg?.providerId ?? null;
  }
}

