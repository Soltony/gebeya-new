import { z } from 'zod';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { LINE_VIEWS } from '../application/settlement.service.js';
import { SETTLEMENT_STATUSES, isDay } from '../domain/settlement.js';

const Day = z.string().trim().refine(isDay, 'Use a date like 2026-11-03');
const Search = z.string().trim().max(100).optional();
const Page = z.coerce.number().int().min(1).default(1);

/** Orders placed in a period (Addis Ababa days, inclusive), optionally one merchant's. */
export const PeriodQuerySchema = z.object({
  from: Day.optional(),
  to: Day.optional(),
  merchantId: EntityIdSchema.optional(),
});
export type PeriodQueryDto = z.infer<typeof PeriodQuerySchema>;

export const LinesQuerySchema = PeriodQuerySchema.extend({
  view: z.enum(LINE_VIEWS).default('FUNDED'),
  discountRuleId: EntityIdSchema.optional(),
  search: Search,
  page: Page,
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type LinesQueryDto = z.infer<typeof LinesQuerySchema>;

export const DueQuerySchema = z.object({ cutoffDate: Day.optional() });
export type DueQueryDto = z.infer<typeof DueQuerySchema>;

export const PrepareSchema = z.object({
  /** Orders placed up to and including this day. */
  cutoffDate: Day,
  merchantIds: z.array(EntityIdSchema).min(1, 'Choose at least one merchant').max(500),
  note: z.string().trim().max(1000).nullish(),
});
export type PrepareBody = z.infer<typeof PrepareSchema>;

export const SettlementListQuerySchema = z.object({
  status: z.enum(SETTLEMENT_STATUSES).optional(),
  merchantId: EntityIdSchema.optional(),
  search: Search,
  from: Day.optional(),
  to: Day.optional(),
  page: Page,
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
});
export type SettlementListQueryDto = z.infer<typeof SettlementListQuerySchema>;

export const ApproveSchema = z.object({
  ids: z.array(EntityIdSchema).min(1, 'Choose at least one settlement').max(200),
});
export type ApproveBody = z.infer<typeof ApproveSchema>;

export const PaymentSchema = z.object({
  /** The bank's transfer (FT) reference. */
  reference: z.string().trim().min(3, 'Enter the transfer reference').max(60),
  /** Value date of the transfer. */
  paidOn: Day,
  paidToAccount: z.string().trim().min(1, 'Enter the account the money was paid into').max(100),
  note: z.string().trim().max(1000).nullish(),
});
export type PaymentBody = z.infer<typeof PaymentSchema>;

export const VoidSchema = z.object({
  reason: z.string().trim().min(5, 'Say why the settlement is voided').max(1000),
});
export type VoidBody = z.infer<typeof VoidSchema>;
