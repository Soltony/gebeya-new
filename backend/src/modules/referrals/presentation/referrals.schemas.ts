import { z } from 'zod';

/** New earning rules (checked against domain/referral-rules.ts by the service). */
export const RulesChangeSchema = z.object({
  config: z.record(z.string(), z.unknown()),
  note: z.string().trim().max(1000).nullish(),
});
export type RulesChangeBody = z.infer<typeof RulesChangeSchema>;

export const AffiliateListQuery = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  source: z.enum(['SELF', 'ADMIN']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AffiliateListQueryDto = z.infer<typeof AffiliateListQuery>;

/** Staff add an affiliate by the phone number of its customer account. */
export const AddAffiliateSchema = z.object({
  phone: z.string().trim().min(9, 'Enter the phone number').max(20),
  name: z.string().trim().max(200).nullish(),
  code: z.string().trim().max(20).nullish(),
});
export type AddAffiliateBody = z.infer<typeof AddAffiliateSchema>;

export const AffiliateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
  reason: z.string().trim().max(500).nullish(),
});
export type AffiliateStatusBody = z.infer<typeof AffiliateStatusSchema>;

/** The buyer checks a code before placing the order. */
export const ValidateCodeSchema = z.object({
  code: z.string().trim().min(1, 'Enter a code').max(40),
  paymentType: z.enum(['DIRECT', 'BNPL']),
});
export type ValidateCodeBody = z.infer<typeof ValidateCodeSchema>;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional();

/** A period of days in Addis Ababa time, both ends included (YYYY-MM-DD). */
export const PeriodQuery = z.object({ from: day, to: day });
export type PeriodQueryDto = z.infer<typeof PeriodQuery>;

export const ReferredOrdersQuery = PeriodQuery.extend({
  affiliateId: z.string().trim().min(1).max(64).optional(),
  status: z.enum(['ATTRIBUTED', 'EARNED', 'NOT_ELIGIBLE', 'CANCELLED']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  // Up to 1,000 a page so a report can be exported in a few calls.
  pageSize: z.coerce.number().int().min(1).max(1000).default(50),
});
export type ReferredOrdersQueryDto = z.infer<typeof ReferredOrdersQuery>;

export const PageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQueryDto = z.infer<typeof PageQuery>;

/** The days `from`..`to` (Addis Ababa, UTC+3, both included) as [from, to). */
export function periodOf(query: PeriodQueryDto): { from?: Date; to?: Date } {
  const start = (d: string) => new Date(`${d}T00:00:00+03:00`);
  return {
    from: query.from ? start(query.from) : undefined,
    to: query.to ? new Date(start(query.to).getTime() + 24 * 60 * 60 * 1000) : undefined,
  };
}
