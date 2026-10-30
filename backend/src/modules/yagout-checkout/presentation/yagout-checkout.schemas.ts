import { z } from 'zod';

/** The reference we gave the attempt: letters and digits, as YagoutPay's order_no. */
export const TransactionRefSchema = z.string().regex(/^[A-Za-z0-9]{1,70}$/);

/** Base64 of an encrypted section; far longer than any YagoutPay sends is not one of its answers. */
const encrypted = z.string().max(8_000).optional();

export const YagoutReturnSchema = z.object({
  outcome: z.string().max(20),
  txn_response: encrypted,
  me_id: z.string().max(40).optional(),
  pg_details: encrypted,
  txn_details: encrypted,
  other_details: encrypted,
  fraud_details: encrypted,
});
export type YagoutReturnBody = z.infer<typeof YagoutReturnSchema>;
