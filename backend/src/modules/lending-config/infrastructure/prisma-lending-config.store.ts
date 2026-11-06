 
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { safeJsonParse } from '../domain/provider-defaults.js';

/** Lending configuration queries (moved from the settings, providers and tax routes and pages). */
@Injectable()
export class PrismaLendingConfigStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  /** GET /api/providers: providers with their products (fees parsed). */
  async providersWithProducts(scopeProviderId: string | null) {
    if (scopeProviderId === null) return [];
    const providers = await this.db.loanProvider.findMany({
      where: scopeProviderId === 'ALL' ? undefined : { id: scopeProviderId },
      include: { products: { orderBy: { name: 'asc' } } },
      orderBy: { displayOrder: 'asc' },
    });
    return providers.map((p) => ({
      id: p.id,
      name: p.name,
      icon: p.icon,
      colorHex: p.colorHex,
      displayOrder: p.displayOrder,
      accountNumber: p.accountNumber,
      products: p.products.map((prod) => ({
        id: prod.id,
        providerId: p.id,
        name: prod.name,
        description: prod.description,
        icon: prod.icon,
        minLoan: prod.minLoan,
        maxLoan: prod.maxLoan,
        serviceFee: safeJsonParse(prod.serviceFee, { type: 'percentage', value: 0 }),
        dailyFee: safeJsonParse(prod.dailyFee, { type: 'percentage', value: 0 }),
        penaltyRules: safeJsonParse(prod.penaltyRules, []),
        status: prod.status,
        serviceFeeEnabled: prod.serviceFeeEnabled,
        dailyFeeEnabled: prod.dailyFeeEnabled,
        penaltyRulesEnabled: prod.penaltyRulesEnabled,
      })),
    }));
  }

  /** The settings screen: providers with products, tiers, uploads and terms; one tax config. */
  async settingsData(scopeProviderId: string | undefined) {
    const providers = await this.db.loanProvider.findMany({
      where: { id: scopeProviderId },
      include: {
        products: {
          include: { loanAmountTiers: true, eligibilityUpload: true },
          orderBy: { name: 'asc' },
        },
        dataProvisioningConfigs: { include: { uploads: { orderBy: { uploadedAt: 'desc' } } } },
        termsAndConditions: { orderBy: { version: 'desc' } },
      },
      orderBy: { displayOrder: 'asc' },
    });
    const mapped = providers.map((p) => ({
      ...p,
      products: p.products.map((prod) => ({
        ...prod,
        serviceFee: safeJsonParse(prod.serviceFee, { type: 'percentage', value: 0 }),
        dailyFee: safeJsonParse(prod.dailyFee, { type: 'percentage', value: 0 }),
        penaltyRules: safeJsonParse(prod.penaltyRules, []),
      })),
    }));
    const config = await this.db.tax.findFirst();
    const taxConfig = config
      ? { ...config, appliedTo: config.appliedTo || '[]', name: config.name || 'Default' }
      : { id: 'default', name: 'Default Tax', rate: 0, appliedTo: '[]', status: 'Active' };
    return { providers: mapped, taxConfig };
  }

  taxes() {
    return this.db.tax.findMany({ orderBy: { name: 'asc' } });
  }

  /** PUT /api/settings/products: fee objects are stored as JSON text. */
  updateProduct(id: string, updateData: Record<string, unknown>) {
    const dataToUpdate: Record<string, unknown> = { ...updateData };
    if (updateData['serviceFee'] && typeof updateData['serviceFee'] === 'object') {
      dataToUpdate.serviceFee = JSON.stringify(updateData['serviceFee']);
    }
    if (updateData['dailyFee'] && typeof updateData['dailyFee'] === 'object') {
      dataToUpdate.dailyFee = JSON.stringify(updateData['dailyFee']);
    }
    if (updateData['penaltyRules'] && Array.isArray(updateData['penaltyRules'])) {
      dataToUpdate.penaltyRules = JSON.stringify(updateData['penaltyRules']);
    }
    return this.db.loanProduct.update({
      where: { id },
      data: dataToUpdate,
      include: { eligibilityUpload: true },
    });
  }

  async productProviderId(productId: string): Promise<string | null> {
    const product = await this.db.loanProduct.findUnique({
      where: { id: productId },
      select: { providerId: true },
    });
    return product?.providerId ?? null;
  }

  /** Removes a product's eligibility filter and its uploaded list (and the list's rows). */
  async deleteEligibilityFilter(productId: string): Promise<'NONE' | 'DELETED'> {
    const product = await this.db.loanProduct.findUnique({ where: { id: productId } });
    if (!product || !product.eligibilityUploadId) return 'NONE';
    const uploadId = product.eligibilityUploadId;
    await this.prisma.client.$transaction(async (tx) => {
      await tx.loanProduct.update({
        where: { id: productId },
        data: { eligibilityFilter: null, eligibilityUploadId: null },
      });
      // Delete the rows explicitly: SetNull on uploadId would collide with the
      // (borrowerId, configId, uploadId) unique constraint.
      await tx.provisionedData.deleteMany({ where: { uploadId } });
      await tx.dataProvisioningUpload.deleteMany({ where: { id: uploadId } });
    });
    return 'DELETED';
  }

  loanCycle(productId: string) {
    return this.db.loanCycleConfig.findUnique({ where: { productId } });
  }

  activeTerms(providerId: string) {
    return this.db.termsAndConditions.findFirst({
      where: { providerId, isActive: true },
      orderBy: { version: 'desc' },
    });
  }

  /** Active delivery agreement and the newest pending one for this provider. */
  async deliveryAgreement(providerId: string) {
    const template = await this.db.deliveryAgreementTemplate.findFirst({
      where: { providerId, isActive: true },
      orderBy: { version: 'desc' },
    });
    const pending = await this.db.pendingChange.findFirst({
      where: { entityType: 'DeliveryAgreementTemplate', status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      include: { createdBy: { select: { fullName: true } } },
    });
    let pendingForProvider: { id: string; createdBy: string; createdAt: Date } | null = null;
    if (pending) {
      const parsed = safeJsonParse<{ created?: { providerId?: string } }>(pending.payload, {});
      if (parsed.created?.providerId === providerId) {
        pendingForProvider = {
          id: pending.id,
          createdBy: pending.createdBy.fullName,
          createdAt: pending.createdAt,
        };
      }
    }
    return { template, content: template?.content ?? '', pending: pendingForProvider };
  }

  async nextDeliveryAgreementVersion(providerId: string): Promise<number> {
    const latest = await this.db.deliveryAgreementTemplate.findFirst({
      where: { providerId },
      orderBy: { version: 'desc' },
    });
    return (latest?.version || 0) + 1;
  }

  /** Borrower view: the active agreement's text and version. */
  async activeDeliveryAgreement(providerId: string) {
    const template = await this.db.deliveryAgreementTemplate.findFirst({
      where: { providerId, isActive: true },
      orderBy: { version: 'desc' },
    });
    return { content: template?.content ?? '', version: template?.version ?? 0 };
  }
}
