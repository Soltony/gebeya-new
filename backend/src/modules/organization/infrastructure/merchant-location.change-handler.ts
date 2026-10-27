import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type {
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';

interface LocationPayload {
  name: string;
  address?: string | null;
  contactInfo?: string | null;
  branchId?: string | null;
  merchantId?: string | null;
  status?: string;
}

/** Applies approved stock location changes (entity type MerchantLocation). */
@Injectable()
export class MerchantLocationChangeHandler implements ChangeHandler {
  readonly entityTypes = ['MerchantLocation'] as const;

  constructor(private readonly prisma: PrismaService) {}

  async apply(change: PendingChangeRecord): Promise<void> {
    const data = JSON.parse(change.payload) as {
      created?: LocationPayload;
      updated?: LocationPayload;
    };
    const db = this.prisma.db;
    if (change.changeType === 'CREATE') {
      const loc = data.created!;
      await db.stockLocation.create({
        data: {
          name: loc.name,
          address: loc.address,
          contactInfo: loc.contactInfo,
          branchId: loc.branchId,
          merchantId: loc.merchantId,
          status: loc.status || 'ACTIVE',
        },
      });
    } else if (change.changeType === 'UPDATE') {
      const loc = data.updated!;
      await db.stockLocation.update({
        where: { id: change.entityId! },
        data: {
          name: loc.name,
          address: loc.address,
          contactInfo: loc.contactInfo,
          branchId: loc.branchId,
          status: loc.status,
        },
      });
    } else if (change.changeType === 'DELETE') {
      await db.stockLocation.delete({ where: { id: change.entityId! } });
    }
  }
}
