import { Inject, Injectable, Logger } from '@nestjs/common';
import { differenceInDays } from 'date-fns';
import { SMS_SENDER, type SmsSender } from '#core/application/ports/sms.port.js';
import type {
  SmsCampaignStatus,
  SmsCampaignTargetCriteria,
  SmsStatus,
} from '#modules/gebeya-core/domain/types.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { badRequest, notFound, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  matchesCampaignCriteria,
  replacePlaceholders,
  sampleSmsContext,
  smsContextFor,
  type LoanSmsContext,
} from '../domain/sms-message.js';
import {
  SMS_STORE,
  type SmsCampaignInput,
  type SmsLogInput,
  type SmsLogQuery,
  type SmsStore,
  type SmsTemplateInput,
} from './sms.ports.js';

/**
 * SMS management (moved from gebeya/src/actions/sms.ts): templates, single and
 * bulk sends with a log row per message, campaigns that target loans, history
 * and statistics.
 */

export interface SendResult {
  success: boolean;
  smsLogId: string;
  status?: SmsStatus;
  error?: string;
}

/** Sends one message and records it in SmsLog (PENDING → SENT | FAILED). */
@Injectable()
export class SmsDispatcher {
  constructor(
    @Inject(SMS_STORE) private readonly store: SmsStore,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  async sendSingle(data: SmsLogInput): Promise<SendResult> {
    const smsLog = await this.store.createLog(data);
    try {
      const result = await this.sms.send(data.recipientPhone, data.messageContent);
      if (result.ok) {
        await this.store.markLogSent(smsLog.id, new Date());
        return { success: true, smsLogId: smsLog.id, status: 'SENT' };
      }
      await this.store.markLogFailed(smsLog.id, result.error || `HTTP ${result.status}`);
      return { success: false, smsLogId: smsLog.id, status: 'FAILED', error: result.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      await this.store.markLogFailed(smsLog.id, message);
      return { success: false, smsLogId: smsLog.id, status: 'FAILED', error: message };
    }
  }
}

// ── Templates ────────────────────────────────────────────────────────────────

@Injectable()
export class SmsTemplateUseCases {
  constructor(
    @Inject(SMS_STORE) private readonly store: SmsStore,
    private readonly audit: BusinessAudit,
  ) {}

  list() {
    return this.store.listTemplates();
  }

  async get(id: string) {
    const template = await this.store.findTemplate(id);
    if (!template) throw notFound('Template not found');
    return template;
  }

  async create(actorId: string, data: { name: string; content: string; description?: string }) {
    const template = await this.store.createTemplate(data, actorId);
    await this.audit.log({
      actorId,
      action: 'CREATE',
      entity: 'SmsTemplate',
      entityId: template.id,
      details: { name: data.name },
    });
    return template;
  }

  async update(actorId: string, id: string, data: SmsTemplateInput) {
    await this.get(id);
    const template = await this.store.updateTemplate(id, data);
    await this.audit.log({
      actorId,
      action: 'UPDATE',
      entity: 'SmsTemplate',
      entityId: template.id,
      details: data,
    });
    return template;
  }

  async remove(actorId: string, id: string) {
    await this.get(id);
    await this.store.deleteTemplate(id);
    await this.audit.log({ actorId, action: 'DELETE', entity: 'SmsTemplate', entityId: id });
    return { success: true };
  }
}

// ── Sending ──────────────────────────────────────────────────────────────────

@Injectable()
export class SendSmsUseCases {
  constructor(
    @Inject(SMS_STORE) private readonly store: SmsStore,
    private readonly dispatcher: SmsDispatcher,
    private readonly audit: BusinessAudit,
  ) {}

  /** Quick send to a loan's borrower, with the loan's values in the placeholders. */
  async sendToLoan(data: { loanId: string; templateId?: string; customMessage?: string }) {
    const loan = await this.store.findLoan(data.loanId);
    if (!loan) throw notFound('Loan not found');

    let messageTemplate = data.customMessage;
    if (!messageTemplate && data.templateId) {
      const template = await this.store.findTemplate(data.templateId);
      if (!template) throw notFound('Template not found');
      messageTemplate = template.content;
    }
    if (!messageTemplate) throw badRequest('Message content required');

    return this.dispatcher.sendSingle({
      recipientPhone: loan.borrowerId,
      messageContent: replacePlaceholders(messageTemplate, smsContextFor(loan)),
      loanId: loan.id,
      productId: loan.productId,
      productName: loan.product.name,
      templateId: data.templateId,
    });
  }

  sendToPhone(data: {
    recipientPhone: string;
    recipientName?: string;
    messageContent: string;
    templateId?: string;
  }) {
    return this.dispatcher.sendSingle(data);
  }

  /** Re-sends a FAILED message as a new log row linked to the original. */
  async resend(actorId: string, smsLogId: string): Promise<{ success: boolean; smsLogId: string; error?: string }> {
    const original = await this.store.findLog(smsLogId);
    if (!original) throw notFound('SMS log not found');
    if (original.status !== 'FAILED') throw refused('Can only resend failed SMS');

    await this.store.recordRetry(smsLogId, new Date());
    const result = await this.dispatcher.sendSingle({
      templateId: original.templateId,
      campaignId: original.campaignId,
      recipientPhone: original.recipientPhone,
      recipientName: original.recipientName,
      loanId: original.loanId,
      productId: original.productId,
      productName: original.productName,
      messageContent: original.messageContent,
      parentSmsId: original.id,
    });
    if (result.success) {
      await this.audit.log({
        actorId,
        action: 'RESEND',
        entity: 'SmsLog',
        entityId: result.smsLogId,
        details: { originalSmsId: smsLogId },
      });
    }
    return { success: result.success, smsLogId: result.smsLogId, error: result.error };
  }

  async resendBulk(actorId: string, smsLogIds: string[]) {
    const results = await Promise.allSettled(smsLogIds.map((id) => this.resend(actorId, id)));
    const successful = results.filter((r) => r.status === 'fulfilled' && r.value.success).length;
    return { successful, failed: results.length - successful, total: results.length };
  }
}

// ── Campaigns ────────────────────────────────────────────────────────────────

@Injectable()
export class SmsCampaignProcessor {
  constructor(
    @Inject(SMS_STORE) private readonly store: SmsStore,
    private readonly dispatcher: SmsDispatcher,
  ) {}

  async matchingLoans(criteria: SmsCampaignTargetCriteria) {
    const today = new Date();
    const loans = await this.store.findLoansForCriteria(criteria);
    return loans.filter((loan) => matchesCampaignCriteria(loan, criteria, today));
  }

  async process(campaignId: string) {
    const campaign = await this.store.findCampaign(campaignId);
    if (!campaign) throw notFound('Campaign not found');
    if (campaign.status !== 'PROCESSING' && campaign.status !== 'SCHEDULED') {
      throw refused('Campaign is not in a processable state');
    }

    await this.store.updateCampaign(campaignId, { status: 'PROCESSING', startedAt: new Date() });
    const criteria = JSON.parse(campaign.targetCriteria) as SmsCampaignTargetCriteria;
    const loans = await this.matchingLoans(criteria);
    const messageTemplate = campaign.customMessage || campaign.template?.content || '';
    await this.store.updateCampaign(campaignId, { totalRecipients: loans.length });

    let sentCount = 0;
    let failedCount = 0;
    for (const loan of loans) {
      const result = await this.dispatcher.sendSingle({
        recipientPhone: loan.borrowerId,
        messageContent: replacePlaceholders(messageTemplate, smsContextFor(loan)),
        loanId: loan.id,
        productId: loan.productId,
        productName: loan.product.name,
        templateId: campaign.templateId ?? undefined,
        campaignId: campaign.id,
      });
      if (result.success) sentCount++;
      else failedCount++;
      await this.store.updateCampaign(campaignId, { sentCount, failedCount });
    }

    await this.store.updateCampaign(campaignId, {
      status: 'COMPLETED',
      completedAt: new Date(),
      // As before: a sent message counts as delivered.
      deliveredCount: sentCount,
    });
    return { sentCount, failedCount, total: loans.length };
  }
}

@Injectable()
export class SmsCampaignUseCases {
  private readonly logger = new Logger('SmsCampaigns');

  constructor(
    @Inject(SMS_STORE) private readonly store: SmsStore,
    private readonly processor: SmsCampaignProcessor,
    private readonly audit: BusinessAudit,
  ) {}

  async create(actorId: string, data: SmsCampaignInput) {
    const status: SmsCampaignStatus = data.scheduleType === 'IMMEDIATE' ? 'PROCESSING' : 'SCHEDULED';
    const campaign = await this.store.createCampaign(data, status, actorId);
    await this.audit.log({
      actorId,
      action: 'CREATE',
      entity: 'SmsCampaign',
      entityId: campaign.id,
      details: { name: data.name, scheduleType: data.scheduleType },
    });
    // Immediate campaigns are sent in the background; the response does not wait.
    if (data.scheduleType === 'IMMEDIATE') this.startProcessing(campaign.id);
    return campaign;
  }

  /** Starts sending a campaign in the background (the caller gets an answer at once). */
  startProcessing(campaignId: string): void {
    void this.processor.process(campaignId).catch((error: unknown) =>
      this.logger.error({ err: error, campaignId }, 'Campaign processing failed'),
    );
  }

  async preview(criteria: SmsCampaignTargetCriteria) {
    const loans = await this.processor.matchingLoans(criteria);
    const now = new Date();
    return {
      count: loans.length,
      preview: loans.slice(0, 10).map((loan) => ({
        borrowerId: loan.borrowerId,
        productName: loan.product.name,
        providerName: loan.product.provider.name,
        loanAmount: loan.loanAmount,
        dueDate: loan.dueDate,
        disbursedDate: loan.disbursedDate,
        daysOverdue: Math.max(0, differenceInDays(now, loan.dueDate)),
      })),
    };
  }

  async cancel(actorId: string, campaignId: string) {
    const campaign = await this.store.findCampaign(campaignId);
    if (!campaign) throw notFound('Campaign not found');
    if (campaign.status !== 'SCHEDULED' && campaign.status !== 'DRAFT') {
      throw refused('Can only cancel scheduled or draft campaigns');
    }
    await this.store.updateCampaign(campaignId, { status: 'CANCELLED' });
    await this.audit.log({ actorId, action: 'CANCEL', entity: 'SmsCampaign', entityId: campaignId });
    return { success: true };
  }

  list(status?: SmsCampaignStatus) {
    return this.store.listCampaigns(status);
  }

  async get(id: string) {
    const campaign = await this.store.findCampaignDetail(id);
    if (!campaign) throw notFound('Campaign not found');
    return { ...campaign, targetCriteria: JSON.parse(campaign.targetCriteria) as unknown };
  }
}

// ── History, statistics, preview ─────────────────────────────────────────────

@Injectable()
export class SmsQueryUseCases {
  constructor(@Inject(SMS_STORE) private readonly store: SmsStore) {}

  async logs(query: SmsLogQuery) {
    const { logs, total } = await this.store.listLogs(query);
    return {
      logs,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async stats() {
    const [total, sent, delivered, failed, pending] = await Promise.all([
      this.store.countLogs(),
      this.store.countLogs('SENT'),
      this.store.countLogs('DELIVERED'),
      this.store.countLogs('FAILED'),
      this.store.countLogs('PENDING'),
    ]);
    return { total, sent, delivered, failed, pending };
  }

  /** The SMS screen's provider / product choices (campaign targeting). */
  providers() {
    return this.store.providersWithProducts();
  }

  /** How a message renders: with a loan's real values, or with sample values. */
  async previewMessage(templateContent: string, loanId?: string) {
    let context: LoanSmsContext = sampleSmsContext();
    if (loanId) {
      const loan = await this.store.findLoan(loanId);
      if (!loan) throw notFound('Loan not found');
      context = smsContextFor(loan);
    }
    return { preview: replacePlaceholders(templateContent, context) };
  }
}
