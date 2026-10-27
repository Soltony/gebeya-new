import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import {
  DuplicateNameError,
  type BranchRecord,
  type DistrictRecord,
  type OrganizationStore,
  type StockLocationRecord,
} from '../application/organization.ports.js';

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';

async function uniqueName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateNameError();
    throw error;
  }
}

const districtInclude = { _count: { select: { branches: true } } } as const;
const branchInclude = { district: true, _count: { select: { users: true } } } as const;

@Injectable()
export class PrismaOrganizationStore implements OrganizationStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  listDistricts(): Promise<DistrictRecord[]> {
    return this.db.district.findMany({ include: districtInclude, orderBy: { name: 'asc' } });
  }

  findDistrict(id: string) {
    return this.db.district.findUnique({ where: { id }, select: { id: true, name: true } });
  }

  createDistrict(data: { name: string; status: string }): Promise<DistrictRecord> {
    return uniqueName(() => this.db.district.create({ data, include: districtInclude }));
  }

  updateDistrict(id: string, data: { name: string; status?: string }): Promise<DistrictRecord> {
    return uniqueName(() =>
      this.db.district.update({
        where: { id },
        data: { name: data.name, ...(data.status && { status: data.status }) },
        include: districtInclude,
      }),
    );
  }

  async deleteDistrict(id: string): Promise<void> {
    await this.db.district.delete({ where: { id } });
  }

  listBranches(districtId?: string): Promise<BranchRecord[]> {
    return this.db.branch.findMany({
      where: districtId ? { districtId } : undefined,
      include: branchInclude,
      orderBy: { name: 'asc' },
    });
  }

  createBranch(data: { name: string; districtId: string; status: string }): Promise<BranchRecord> {
    return uniqueName(() => this.db.branch.create({ data, include: branchInclude }));
  }

  updateBranch(
    id: string,
    data: { name: string; districtId?: string; status?: string },
  ): Promise<BranchRecord> {
    return uniqueName(() =>
      this.db.branch.update({
        where: { id },
        data: {
          name: data.name,
          ...(data.districtId && { districtId: data.districtId }),
          ...(data.status && { status: data.status }),
        },
        include: branchInclude,
      }),
    );
  }

  async deleteBranch(id: string): Promise<void> {
    await this.db.branch.delete({ where: { id } });
  }

  async tryCreateBranch(data: { name: string; districtId: string; status: string }): Promise<boolean> {
    try {
      await this.db.branch.create({ data });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  listStockLocations(merchantId: string | null) {
    return this.db.stockLocation.findMany({
      where: merchantId ? { merchantId } : {},
      include: { branch: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  findStockLocation(id: string): Promise<StockLocationRecord | null> {
    return this.db.stockLocation.findUnique({ where: { id } });
  }
}
