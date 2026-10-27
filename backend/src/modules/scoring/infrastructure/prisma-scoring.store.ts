/* eslint-disable @typescript-eslint/no-explicit-any -- provisioned rows are free-form JSON */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { safeJsonParse } from '#modules/lending-config/domain/provider-defaults.js';
import type {
  ProvisioningConfigRecord,
  ProvisioningRows,
  ScoringStore,
  UploadRecord,
} from '../application/scoring.ports.js';

/** Queries moved from the credit score engine page and the data provisioning routes. */
@Injectable()
export class PrismaScoringStore implements ScoringStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async engineData(scopeProviderId: string | undefined) {
    const providers = await this.db.loanProvider.findMany({
      where: { id: scopeProviderId },
      include: {
        products: { select: { id: true, name: true, eligibilityUploadId: true } },
        dataProvisioningConfigs: { include: { uploads: { orderBy: { uploadedAt: 'desc' } } } },
      },
      orderBy: { displayOrder: 'asc' },
    });
    const scoringParameters = await this.db.scoringParameter.findMany({
      where: { providerId: { in: providers.map((p) => p.id) } },
      include: { rules: true },
    });
    return {
      providers: providers.map((p) => ({
        ...p,
        dataProvisioningConfigs: (p.dataProvisioningConfigs || []).map((config) => ({
          ...config,
          columns: safeJsonParse(config.columns, []),
        })),
      })),
      scoringParameters,
    };
  }

  async configColumns(providerId: string): Promise<string[]> {
    const configs = await this.db.dataProvisioningConfig.findMany({ where: { providerId } });
    return configs.map((c) => c.columns);
  }

  async scoringHistory(providerId: string) {
    const history = await this.db.scoringConfigurationHistory.findMany({
      where: { providerId },
      orderBy: { savedAt: 'desc' },
      include: { appliedProducts: { select: { product: { select: { name: true } } } } },
    });
    return history.map((item) => ({ ...item, parameters: safeJsonParse(item.parameters, []) }));
  }

  async deleteScoringHistory(id: string): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.scoringConfigurationProduct.deleteMany({ where: { configId: id } });
      await tx.scoringConfigurationHistory.delete({ where: { id } });
    });
  }

  async configs(providerId: string) {
    const configs = await this.db.dataProvisioningConfig.findMany({
      where: { providerId },
      include: { uploads: { orderBy: { uploadedAt: 'desc' } } },
    });
    return configs.map((config) => ({ ...config, columns: safeJsonParse(config.columns, []) }));
  }

  findConfig(id: string): Promise<ProvisioningConfigRecord | null> {
    return this.db.dataProvisioningConfig.findUnique({ where: { id } });
  }

  async createConfig(data: { providerId: string; name: string; columns: unknown }) {
    const created = await this.db.dataProvisioningConfig.create({
      data: { providerId: data.providerId, name: data.name, columns: JSON.stringify(data.columns) },
    });
    return { ...created, columns: data.columns };
  }

  async updateConfig(id: string, data: { name: string; columns: unknown }) {
    const updated = await this.db.dataProvisioningConfig.update({
      where: { id },
      data: { name: data.name, columns: JSON.stringify(data.columns) },
    });
    return { ...updated, columns: data.columns };
  }

  productsUsingConfig(id: string): Promise<number> {
    return this.db.loanProduct.count({ where: { eligibilityUpload: { configId: id } } });
  }

  async deleteConfig(id: string): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      const uploadIds = (
        await tx.dataProvisioningUpload.findMany({ where: { configId: id }, select: { id: true } })
      ).map((u) => u.id);
      if (uploadIds.length > 0) {
        await tx.loanProduct.updateMany({
          where: { eligibilityUploadId: { in: uploadIds } },
          data: { eligibilityUploadId: null },
        });
      }
      await tx.provisionedData.deleteMany({ where: { configId: id } });
      // Uploads reference the config with NoAction: a config that still has uploads
      // fails here (P2003), which the use case reports as "in use" (as before).
      await tx.dataProvisioningConfig.delete({ where: { id } });
    });
  }

  async storeUpload(input: ProvisioningRows): Promise<UploadRecord> {
    const newUpload = await this.db.dataProvisioningUpload.create({
      data: {
        configId: input.configId,
        fileName: input.fileName,
        rowCount: input.rows.length,
        uploadedBy: input.uploadedBy,
      },
    });
    await this.prisma.client.$transaction(async (tx) => {
      for (const newRowData of input.rows) {
        const borrowerId = String(newRowData[input.idKey]);
        if (!borrowerId) continue;
        // 1. The borrower must exist.
        await tx.borrower.upsert({ where: { id: borrowerId }, update: {}, create: { id: borrowerId } });
        // 2. Merge into this upload's row (older uploads are kept untouched).
        const compoundId = { borrowerId, configId: input.configId, uploadId: newUpload.id };
        const existingData = await tx.provisionedData.findUnique({
          where: { borrowerId_configId_uploadId: compoundId },
        });
        let mergedData: Record<string, any> = newRowData;
        if (existingData?.data) {
          mergedData = { ...(JSON.parse(existingData.data) as Record<string, any>), ...newRowData };
        }
        await tx.provisionedData.upsert({
          where: { borrowerId_configId_uploadId: compoundId },
          update: { data: JSON.stringify(mergedData), uploadId: newUpload.id },
          create: { ...compoundId, data: JSON.stringify(mergedData) },
        });
      }
    });
    return newUpload;
  }

  async setProductEligibility(productId: string, uploadId: string, filter: string): Promise<void> {
    await this.db.loanProduct.update({
      where: { id: productId },
      data: { eligibilityUploadId: uploadId, eligibilityFilter: filter },
    });
  }

  findUpload(id: string): Promise<UploadRecord | null> {
    return this.db.dataProvisioningUpload.findUnique({ where: { id } });
  }

  async deleteUpload(id: string): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.provisionedData.deleteMany({ where: { uploadId: id } });
      await tx.dataProvisioningUpload.delete({ where: { id } });
    });
  }

  async uploadRows(uploadId: string, page: number, limit: number) {
    const [totalRows, data] = await Promise.all([
      this.db.provisionedData.count({ where: { uploadId } }),
      this.db.provisionedData.findMany({
        where: { uploadId },
        take: limit,
        skip: (page - 1) * limit,
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return { data: data.map((item) => JSON.parse(item.data) as unknown), totalRows };
  }
}
