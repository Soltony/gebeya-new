import { Injectable } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type {
  SmsCampaignStatus,
  SmsCampaignTargetCriteria,
  SmsStatus,
} from '#modules/gebeya-core/domain/types.js';
import type {
  SmsCampaignDetail,
  SmsCampaignInput,
  SmsCampaignRecord,
  SmsLogInput,
  SmsLogQuery,
  SmsLogRecord,
  SmsStore,
  SmsTemplateInput,
  SmsTemplateRecord,
} from '../application/sms.ports.js';
import type { SmsLoan } from '../domain/sms-message.js';

const loanInclude = {
  borrower: true,
  product: { include: { provider: true } },
  payments: true,
} satisfies Prisma.LoanInclude;

/** Queries moved from gebeya/src/actions/sms.ts. */
@Injectable()
export class PrismaSmsStore implements SmsStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  listTemplates(): Promise<SmsTemplateRecord[]> {
    return this.db.smsTemplate.findMany({ orderBy: { createdAt: 'desc' } });
  }

  findTemplate(id: string): Promise<SmsTemplateRecord | null> {
    return this.db.smsTemplate.findUnique({ where: { id } });
  }

  createTemplate(
    data: { name: string; content: string; description?: string },
    createdById: string,
  ): Promise<SmsTemplateRecord> {
    return this.db.smsTemplate.create({
      data: {
        name: data.name,
        content: data.content,
        description: data.description,
        createdById,
      },
    });
  }

  updateTemplate(id: string, data: SmsTemplateInput): Promise<SmsTemplateRecord> {
    return this.db.smsTemplate.update({ where: { id }, data });
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.db.smsTemplate.delete({ where: { id } });
  }

  createLog(data: SmsLogInput): Promise<SmsLogRecord> {
    return this.db.smsLog.create({
      data: {
        templateId: data.templateId || null,
        campaignId: data.campaignId || null,
        recipientPhone: data.recipientPhone,
        recipientName: data.recipientName,
        loanId: data.loanId || null,
        productId: data.productId || null,
        productName: data.productName,
        messageContent: data.messageContent,
        status: 'PENDING',
        parentSmsId: data.parentSmsId ?? null,
      },
    });
  }

  findLog(id: string): Promise<SmsLogRecord | null> {
    return this.db.smsLog.findUnique({ where: { id } });
  }

  async markLogSent(id: string, sentAt: Date): Promise<void> {
    await this.db.smsLog.update({ where: { id }, data: { status: 'SENT', sentAt } });
  }

  async markLogFailed(id: string, errorMessage: string): Promise<void> {
    await this.db.smsLog.update({ where: { id }, data: { status: 'FAILED', errorMessage } });
  }

  async recordRetry(id: string, at: Date): Promise<void> {
    await this.db.smsLog.update({
      where: { id },
      data: { retryCount: { increment: 1 }, lastRetryAt: at },
    });
  }

  async listLogs(q: SmsLogQuery): Promise<{ logs: SmsLogRecord[]; total: number }> {
    const where: Prisma.SmsLogWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.campaignId) where.campaignId = q.campaignId;
    if (q.productId) where.productId = q.productId;
    if (q.search) {
      where.OR = [
        { recipientPhone: { contains: q.search } },
        { recipientName: { contains: q.search } },
        { messageContent: { contains: q.search } },
      ];
    }
    const [logs, total] = await Promise.all([
      this.db.smsLog.findMany({
        where,
        include: { template: true, campaign: true },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.db.smsLog.count({ where }),
    ]);
    return { logs: logs as unknown as SmsLogRecord[], total };
  }

  countLogs(status?: SmsStatus): Promise<number> {
    return this.db.smsLog.count(status ? { where: { status } } : undefined);
  }

  /** gebeya/src/app/admin/sms-management/page.tsx#getProviders (active products). */
  providersWithProducts() {
    return this.db.loanProvider.findMany({
      select: {
        id: true,
        name: true,
        products: {
          select: { id: true, name: true },
          where: { status: 'Active' },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { displayOrder: 'asc' },
    });
  }

  createCampaign(
    data: SmsCampaignInput,
    status: SmsCampaignStatus,
    createdById: string,
  ): Promise<SmsCampaignRecord> {
    return this.db.smsCampaign.create({
      data: {
        name: data.name,
        templateId: data.templateId,
        targetCriteria: JSON.stringify(data.targetCriteria),
        customMessage: data.customMessage,
        scheduleType: data.scheduleType,
        scheduledAt: data.scheduledAt,
        status,
        createdById,
      },
      include: { template: true },
    });
  }

  findCampaign(id: string): Promise<SmsCampaignRecord | null> {
    return this.db.smsCampaign.findUnique({ where: { id }, include: { template: true } });
  }

  findCampaignDetail(id: string): Promise<SmsCampaignDetail | null> {
    return this.db.smsCampaign.findUnique({
      where: { id },
      include: { template: true, smsLogs: { orderBy: { createdAt: 'desc' }, take: 100 } },
    });
  }

  listCampaigns(status?: SmsCampaignStatus): Promise<SmsCampaignRecord[]> {
    return this.db.smsCampaign.findMany({
      where: status ? { status } : undefined,
      include: { template: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateCampaign(id: string, data: Partial<SmsCampaignRecord>): Promise<void> {
    const { template: _template, ...columns } = data;
    await this.db.smsCampaign.update({ where: { id }, data: columns });
  }

  async findLoansForCriteria(criteria: SmsCampaignTargetCriteria): Promise<SmsLoan[]> {
    const where: Prisma.LoanWhereInput = {
      repaymentStatus: criteria.repaymentStatus || undefined,
    };
    if (criteria.productIds && criteria.productIds.length > 0) {
      where.productId = { in: criteria.productIds };
    }
    if (criteria.providerIds && criteria.providerIds.length > 0) {
      where.product = { providerId: { in: criteria.providerIds } };
    }
    return this.db.loan.findMany({ where, include: loanInclude });
  }

  findLoan(id: string): Promise<SmsLoan | null> {
    return this.db.loan.findUnique({ where: { id }, include: loanInclude });
  }
}
