import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { safeJsonParse } from '#modules/lending-config/domain/provider-defaults.js';
import type {
  DecisionFilter,
  DecisionRecord,
  PendingChangeSummary,
  ProductTiers,
  ProvisioningConfigRecord,
  ProvisioningRows,
  ScoringStore,
  UploadRecord,
  UploadUsage,
} from '../application/scoring.ports.js';

/** Uploads listed with a data type: scoring data only (a product's allow-list is shown with the product). */
const DATA_UPLOADS = {
  where: { purpose: 'DATA', LoanProduct: { none: {} } },
  orderBy: { uploadedAt: 'desc' as const },
};

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Queries moved from the credit score engine page and the data provisioning routes. */
@Injectable()
export class PrismaScoringStore implements ScoringStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async decisions(filter: DecisionFilter): Promise<{ items: DecisionRecord[]; total: number }> {
    const where = {
      providerId: filter.providerId,
      ...(filter.borrowerId ? { borrowerId: filter.borrowerId } : {}),
      ...(filter.productId ? { productId: filter.productId } : {}),
      ...(filter.isEligible !== undefined ? { isEligible: filter.isEligible } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.creditScoreDecision.count({ where }),
      this.db.creditScoreDecision.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
    ]);
    const products = await this.db.loanProduct.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.productId))] } },
      select: { id: true, name: true },
    });
    const productNames = new Map(products.map((p) => [p.id, p.name]));
    return {
      total,
      items: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        borrowerId: row.borrowerId,
        productId: row.productId,
        productName: productNames.get(row.productId) ?? null,
        scoringConfigId: row.scoringConfigId,
        score: row.score,
        maxScore: row.maxScore,
        breakdown: safeJsonParse(row.breakdown, []),
        tier:
          row.tierFromScore !== null && row.tierToScore !== null
            ? { fromScore: row.tierFromScore, toScore: row.tierToScore, loanAmount: row.tierLoanAmount }
            : null,
        maxLoanAmount: row.maxLoanAmount,
        requestedAmount: row.requestedAmount,
        isEligible: row.isEligible,
        reason: row.reason,
        loanId: row.loanId,
      })),
    };
  }

  async historyIds(providerId: string): Promise<string[]> {
    const rows = await this.db.scoringConfigurationHistory.findMany({
      where: { providerId },
      orderBy: { savedAt: 'asc' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async engineData(scopeProviderId: string | undefined) {
    const providers = await this.db.loanProvider.findMany({
      where: { id: scopeProviderId },
      include: {
        products: {
          select: {
            id: true,
            name: true,
            eligibilityUploadId: true,
            isSalaryAdvance: true,
            loanAmountTiers: { select: { fromScore: true, toScore: true } },
          },
        },
        dataProvisioningConfigs: { include: { uploads: DATA_UPLOADS } },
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

  statementParameters(): Promise<Array<{ field: string; name: string }>> {
    return this.db.statementParameter.findMany({
      orderBy: { field: 'asc' },
      select: { field: true, name: true },
    });
  }

  currentParameters(providerId: string): Promise<unknown[]> {
    return this.db.scoringParameter.findMany({ where: { providerId }, include: { rules: true } });
  }

  async scoringHistory(providerId: string) {
    const history = await this.db.scoringConfigurationHistory.findMany({
      where: { providerId },
      orderBy: { savedAt: 'desc' },
      include: {
        appliedProducts: {
          select: { productId: true, assignedAt: true, product: { select: { name: true } } },
        },
      },
    });
    return history.map((item) => ({ ...item, parameters: safeJsonParse(item.parameters, []) }));
  }

  async latestAssignments(providerId: string): Promise<Map<string, string>> {
    const rows = await this.db.scoringConfigurationProduct.findMany({
      where: { config: { providerId } },
      orderBy: { assignedAt: 'desc' },
      select: { productId: true, configId: true },
    });
    const latest = new Map<string, string>();
    for (const row of rows) if (!latest.has(row.productId)) latest.set(row.productId, row.configId);
    return latest;
  }

  async productTiers(productIds: readonly string[]): Promise<ProductTiers[]> {
    if (productIds.length === 0) return [];
    const rows = await this.db.loanProduct.findMany({
      where: { id: { in: [...productIds] } },
      select: {
        id: true,
        name: true,
        providerId: true,
        isSalaryAdvance: true,
        loanAmountTiers: { select: { fromScore: true, toScore: true } },
      },
    });
    return rows.map(({ loanAmountTiers, ...product }) => ({ ...product, tiers: loanAmountTiers }));
  }

  async providerExists(providerId: string): Promise<boolean> {
    return (await this.db.loanProvider.count({ where: { id: providerId } })) > 0;
  }

  async configs(providerId: string) {
    const configs = await this.db.dataProvisioningConfig.findMany({
      where: { providerId },
      include: { uploads: DATA_UPLOADS },
    });
    return configs.map((config) => ({ ...config, columns: safeJsonParse(config.columns, []) }));
  }

  findConfig(id: string): Promise<ProvisioningConfigRecord | null> {
    return this.db.dataProvisioningConfig.findUnique({ where: { id } });
  }

  productsUsingConfig(id: string): Promise<number> {
    return this.db.loanProduct.count({ where: { eligibilityUpload: { configId: id } } });
  }

  async findUploadUsage(id: string): Promise<UploadUsage | null> {
    const upload = await this.db.dataProvisioningUpload.findUnique({
      where: { id },
      select: {
        id: true,
        configId: true,
        fileName: true,
        config: { select: { providerId: true } },
        _count: { select: { LoanProduct: true } },
      },
    });
    if (!upload) return null;
    return {
      id: upload.id,
      configId: upload.configId,
      fileName: upload.fileName,
      providerId: upload.config.providerId,
      eligibilityOf: upload._count.LoanProduct,
    };
  }

  async productProvider(productId: string): Promise<string | null> {
    const product = await this.db.loanProduct.findUnique({
      where: { id: productId },
      select: { providerId: true },
    });
    return product?.providerId ?? null;
  }

  async pendingChanges(
    entityType: string,
    entityIds?: readonly string[],
  ): Promise<PendingChangeSummary[]> {
    const rows = await this.db.pendingChange.findMany({
      where: {
        entityType,
        status: 'PENDING',
        ...(entityIds ? { entityId: { in: [...entityIds] } } : {}),
      },
      select: { id: true, entityId: true, changeType: true, createdAt: true, createdById: true },
      orderBy: { createdAt: 'desc' },
    });
    if (entityType !== 'DataProvisioningUpload') return rows;
    const names = await this.uploadFileNames(
      rows.filter((r) => r.changeType === 'CREATE').map((r) => r.id),
    );
    return rows.map((row) => ({ ...row, fileName: names.get(row.id) ?? null }));
  }

  /** File names of pending uploads, read in the database (the payload carries the whole file). */
  private async uploadFileNames(changeIds: readonly string[]): Promise<Map<string, string | null>> {
    if (changeIds.length === 0) return new Map();
    try {
      const rows = await this.prisma.client.$queryRaw<Array<{ id: string; fileName: string | null }>>`
        SELECT [id], JSON_VALUE([payload], '$.created.fileName') AS [fileName]
        FROM [dbo].[PendingChange]
        WHERE [id] IN (${Prisma.join([...changeIds])})`;
      return new Map(rows.map((r) => [r.id, r.fileName]));
    } catch {
      // JSON_VALUE needs compatibility level 130+; the list then shows no file names.
      return new Map();
    }
  }

  async storeUpload(input: ProvisioningRows): Promise<UploadRecord> {
    // One row per identifier: a later row for the same identifier adds to (and overrides) an earlier one.
    const byBorrower = new Map<string, Record<string, unknown>>();
    for (const row of input.rows) {
      const raw = row[input.idKey];
      const borrowerId =
        typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'bigint'
          ? String(raw).trim()
          : '';
      if (!borrowerId) continue;
      byBorrower.set(borrowerId, { ...(byBorrower.get(borrowerId) ?? {}), ...row });
    }
    const entries = [...byBorrower];

    // All or nothing: a failure part-way leaves no partial upload behind.
    return this.prisma.client.$transaction(
      async (tx) => {
        const upload = await tx.dataProvisioningUpload.create({
          data: {
            configId: input.configId,
            fileName: input.fileName,
            rowCount: entries.length,
            uploadedBy: input.uploadedBy,
            purpose: input.purpose,
          },
        });
        // Borrowers that do not exist yet (SQL Server allows 2100 parameters per statement).
        for (const ids of chunks(
          entries.map(([id]) => id),
          1000,
        )) {
          const existing = await tx.borrower.findMany({
            where: { id: { in: ids } },
            select: { id: true },
          });
          const known = new Set(existing.map((b) => b.id));
          const missing = ids.filter((id) => !known.has(id));
          if (missing.length > 0) await tx.borrower.createMany({ data: missing.map((id) => ({ id })) });
        }
        for (const part of chunks(entries, 250)) {
          await tx.provisionedData.createMany({
            data: part.map(([borrowerId, data]) => ({
              borrowerId,
              configId: input.configId,
              uploadId: upload.id,
              data: JSON.stringify(data),
            })),
          });
        }
        return upload;
      },
      { maxWait: 60_000, timeout: 600_000 },
    );
  }

  async setProductEligibility(productId: string, uploadId: string, filter: string): Promise<void> {
    await this.db.loanProduct.update({
      where: { id: productId },
      data: { dataProvisioningEnabled: true, eligibilityUploadId: uploadId, eligibilityFilter: filter },
    });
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
