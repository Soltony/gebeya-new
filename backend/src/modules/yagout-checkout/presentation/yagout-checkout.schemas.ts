import { z } from 'zod';

/** The reference we gave the attempt: letters and digits, as YagoutPay's requestId. */
export const TransactionRefSchema = z.string().regex(/^[A-Za-z0-9]{1,70}$/);

export const YagoutReturnSchema = z.object({ ref: TransactionRefSchema });
export type YagoutReturnBody = z.infer<typeof YagoutReturnSchema>;

/** The BFF refuses anything longer; an event is a small JSON object. */
const EVENT_MAX_LENGTH = 64 * 1024;

export const YagoutWebhookSchema = z.object({
  /** The body's exact text, which the signature covers. */
  rawBody: z.string().max(EVENT_MAX_LENGTH),
  /** X-YagoutPay-Signature. */
  signature: z.string().max(200),
});
export type YagoutWebhookBody = z.infer<typeof YagoutWebhookSchema>;
