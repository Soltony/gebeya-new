import { z } from 'zod';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { isDay } from '#modules/discount-settlements/domain/settlement.js';
import { PAYMENT_VIEWS } from '../application/payout.service.js';
import { PAYOUT_STATUSES } from '../domain/payout.js';

const Day = z.string().trim().refine(isDay, 'Use a date like 2026-12-31');
const Search = z.string().trim().max(100).optional();
const Page = z.coerce.number().int().min(1).default(1);

/** Payments made in a period (Addis Ababa days, inclusive), optionally one merchant's. */
export const PeriodQuerySchema = z.object({
  from: Day.optional(),
  to: Day.optional(),
  merchantId: EntityIdSchema.optional(),
});
export type PeriodQueryDto = z.infer<typeof PeriodQuerySchema>;

export const PaymentsQuerySchema = PeriodQuerySchema.extend({
  view: z.enum(PAYMENT_VIEWS).default('ALL'),
  search: Search,
  page: Page,
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type PaymentsQueryDto = z.infer<typeof PaymentsQuerySchema>;

export const DueQuerySchema = z.object({ cutoffDate: Day.optional() });
export type DueQueryDto = z.infer<typeof DueQuerySchema>;

export const PrepareSchema = z.object({
  /** Payments made up to and including this day. */
  cutoffDate: Day,
  merchantIds: z.array(EntityIdSchema).min(1, 'Choose at least one merchant').max(500),
  note: z.string().trim().max(1000).nullish(),
});
export type PrepareBody = z.infer<typeof PrepareSchema>;

/** Payouts prepared in a period, by status, merchant or text. */
export const PayoutListQuerySchema = PeriodQuerySchema.extend({
  status: z.enum(PAYOUT_STATUSES).optional(),
  search: Search,
  page: Page,
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
});
export type PayoutListQueryDto = z.infer<typeof PayoutListQuerySchema>;

export const ApproveSchema = z.object({
  ids: z.array(EntityIdSchema).min(1, 'Choose at least one payout').max(200),
});
export type ApproveBody = z.infer<typeof ApproveSchema>;

export const TransferSchema = z.object({
  /** The bank's transfer (FT) reference. */
  reference: z.string().trim().min(3, 'Enter the transfer reference').max(60),
  /** Value date of the transfer. */
  paidOn: Day,
  paidToAccount: z.string().trim().min(1, 'Enter the account the money was paid into').max(100),
  note: z.string().trim().max(1000).nullish(),
});
export type TransferBody = z.infer<typeof TransferSchema>;

export const VoidSchema = z.object({
  reason: z.string().trim().min(5, 'Say why the payout is voided').max(1000),
});
export type VoidBody = z.infer<typeof VoidSchema>;
