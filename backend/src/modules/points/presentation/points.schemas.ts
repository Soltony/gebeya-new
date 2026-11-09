import { z } from 'zod';
import { ENTRY_TYPES } from '../domain/ledger.js';

/** A new exchange rate and redemption policy (checked against domain/points-config.ts). */
export const ConfigChangeSchema = z.object({
  config: z.record(z.string(), z.unknown()),
  note: z.string().trim().max(1000).nullish(),
});
export type ConfigChangeBody = z.infer<typeof ConfigChangeSchema>;

/** A manual adjustment: positive adds, negative removes. */
export const AdjustmentSchema = z.object({
  phone: z.string().trim().min(9, 'Enter the phone number').max(20),
  points: z.number().int('Enter a whole number of points'),
  reason: z.string().trim().min(5, 'Give the reason for this adjustment').max(500),
});
export type AdjustmentBody = z.infer<typeof AdjustmentSchema>;

export const WalletListQuery = z.object({
  search: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type WalletListQueryDto = z.infer<typeof WalletListQuery>;

export const TransactionListQuery = z.object({
  customerId: z.string().trim().max(30).optional(),
  type: z.enum(ENTRY_TYPES).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type TransactionListQueryDto = z.infer<typeof TransactionListQuery>;

export const HistoryQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});
export type HistoryQueryDto = z.infer<typeof HistoryQuery>;
