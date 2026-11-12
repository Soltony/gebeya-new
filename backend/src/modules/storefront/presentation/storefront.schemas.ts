import { z } from 'zod';

const MAX_LINE_QUANTITY = 99;
const MAX_LINES = 20;

export const RequestOtpSchema = z.object({
  /** Any common spelling of an Ethiopian mobile number (09…, 9…, +2519…). */
  phone: z.string().trim().min(9).max(20),
});
export type RequestOtpBody = z.infer<typeof RequestOtpSchema>;

export const VerifyOtpSchema = RequestOtpSchema.extend({
  code: z.string().trim().min(1).max(12),
});
export type VerifyOtpBody = z.infer<typeof VerifyOtpSchema>;

export const CatalogQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  categoryId: z.string().max(64).optional(),
  merchantId: z.string().max(64).optional(),
});
export type CatalogQuery = z.infer<typeof CatalogQuerySchema>;

/** One merchant's items (the web shop splits a cart by merchant, as orders are per merchant). */
export const CartSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().min(1).max(64),
        variantId: z.string().min(1).max(64).nullish(),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        optionSelections: z
          .array(z.object({ optionValueId: z.string().min(1).max(64) }))
          .max(50)
          .default([]),
      }),
    )
    .min(1)
    .max(MAX_LINES),
});
export type CartBody = z.infer<typeof CartSchema>;

/** The cart, and the loyalty points the customer wants to use. */
export const CustomerQuoteSchema = CartSchema.extend({
  redeemPoints: z.number().int().min(0).max(1_000_000_000).nullish(),
});
export type CustomerQuoteBody = z.infer<typeof CustomerQuoteSchema>;

/**
 * The cart with an optional referral code and loyalty points (a request id with
 * points); payNow for "Buy now": the customer pays right after placing it.
 */
export const PlaceOrderSchema = CartSchema.extend({
  referralCode: z.string().trim().min(1).max(40).nullish(),
  redeemPoints: z.number().int().min(1).max(1_000_000_000).nullish(),
  requestId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .nullish(),
  payNow: z.boolean().nullish(),
});
export type PlaceOrderBody = z.infer<typeof PlaceOrderSchema>;

export const DeliveryCodeSchema = z.object({ code: z.string().trim().min(1).max(12) });
export type DeliveryCodeBody = z.infer<typeof DeliveryCodeSchema>;

export const EarnPageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type EarnPageQueryDto = z.infer<typeof EarnPageQuery>;

export const ValidateCodeSchema = z.object({ code: z.string().trim().min(1).max(40) });
export type ValidateCodeBody = z.infer<typeof ValidateCodeSchema>;

export const CancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type CancelOrderBody = z.infer<typeof CancelOrderSchema>;

/** How to pay: "nib" (NIB USSD push, the default) or "yagout" (YagoutPay's page). */
export const PayOrderSchema = z
  .strictObject({
    method: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,29}$/, 'Unknown payment method')
      .optional(),
  })
  .optional()
  .default({});
export type PayOrderBody = z.infer<typeof PayOrderSchema>;
