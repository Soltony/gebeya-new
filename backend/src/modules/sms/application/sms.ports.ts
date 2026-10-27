import type {
  SmsCampaignStatus,
  SmsCampaignTargetCriteria,
  SmsStatus,
} from '#modules/gebeya-core/domain/types.js';
import type { SmsLoan } from '../domain/sms-message.js';

export interface SmsTemplateRecord {
  id: string;
  name: string;
  content: string;
  description: string | null;
  isActive: boolean;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SmsTemplateInput {
  name?: string;
  content?: string;
  description?: string;
  isActive?: boolean;
}

export interface SmsLogInput {
  templateId?: string | null;
  campaignId?: string | null;
  recipientPhone: string;
  recipientName?: string | null;
  loanId?: string | null;
  productId?: string | null;
  productName?: string | null;
  messageContent: string;
  parentSmsId?: string | null;
}

export interface SmsLogRecord extends Required<Omit<SmsLogInput, 'parentSmsId'>> {
  id: string;
  status: string;
  errorMessage: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  retryCount: number;
  lastRetryAt: Date | null;
  parentSmsId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SmsLogQuery {
  status?: SmsStatus;
  campaignId?: string;
  productId?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface SmsCampaignInput {
  name: string;
  templateId?: string;
  targetCriteria: SmsCampaignTargetCriteria;
  customMessage?: string;
  scheduleType: 'IMMEDIATE' | 'SCHEDULED';
  scheduledAt?: Date;
}

export interface SmsCampaignRecord {
  id: string;
  name: string;
  templateId: string | null;
  targetCriteria: string;
  customMessage: string | null;
  status: string;
  scheduleType: string;
  scheduledAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  template: SmsTemplateRecord | null;
}

export type SmsCampaignDetail = SmsCampaignRecord & { smsLogs: SmsLogRecord[] };

/** SMS persistence (templates, logs, campaigns) and the loans campaigns target. */
export interface SmsStore {
  listTemplates(): Promise<SmsTemplateRecord[]>;
  findTemplate(id: string): Promise<SmsTemplateRecord | null>;
  createTemplate(
    data: Required<Pick<SmsTemplateInput, 'name' | 'content'>> & SmsTemplateInput,
    createdById: string,
  ): Promise<SmsTemplateRecord>;
  updateTemplate(id: string, data: SmsTemplateInput): Promise<SmsTemplateRecord>;
  deleteTemplate(id: string): Promise<void>;

  createLog(data: SmsLogInput): Promise<SmsLogRecord>;
  findLog(id: string): Promise<SmsLogRecord | null>;
  markLogSent(id: string, sentAt: Date): Promise<void>;
  markLogFailed(id: string, errorMessage: string): Promise<void>;
  recordRetry(id: string, at: Date): Promise<void>;
  listLogs(query: SmsLogQuery): Promise<{ logs: SmsLogRecord[]; total: number }>;
  countLogs(status?: SmsStatus): Promise<number>;
  /** Every loan provider with its products (campaign targeting). */
  providersWithProducts(): Promise<
    { id: string; name: string; products: { id: string; name: string }[] }[]
  >;

  createCampaign(data: SmsCampaignInput, status: SmsCampaignStatus, createdById: string): Promise<SmsCampaignRecord>;
  findCampaign(id: string): Promise<SmsCampaignRecord | null>;
  findCampaignDetail(id: string): Promise<SmsCampaignDetail | null>;
  listCampaigns(status?: SmsCampaignStatus): Promise<SmsCampaignRecord[]>;
  updateCampaign(
    id: string,
    data: Partial<
      Pick<
        SmsCampaignRecord,
        | 'status'
        | 'startedAt'
        | 'completedAt'
        | 'totalRecipients'
        | 'sentCount'
        | 'failedCount'
        | 'deliveredCount'
      >
    >,
  ): Promise<void>;

  /** Loans matching the database part of a campaign's criteria (status, products, providers). */
  findLoansForCriteria(criteria: SmsCampaignTargetCriteria): Promise<SmsLoan[]>;
  findLoan(id: string): Promise<SmsLoan | null>;
}
export const SMS_STORE = Symbol('SmsStore');
