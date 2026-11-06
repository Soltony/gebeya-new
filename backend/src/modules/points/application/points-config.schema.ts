import { z } from 'zod';
import type { PointsConfig } from '../domain/points-config.js';

/**
 * Validation of the global points settings (see domain/points-config.ts),
 * with their defaults: version 0 is 10 points = 1 ETB with redemption off.
 */

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

export const pointsConfigSchema = z.object({
  /** ratePoints points are worth rateBirrCents cents. */
  ratePoints: z
    .number({ error: 'Enter a whole number of points' })
    .int('Enter a whole number of points')
    .min(1)
    .max(1_000_000)
    .default(10),
  rateBirrCents: z
    .number({ error: 'Enter an amount in cents' })
    .int('Enter whole cents')
    .min(1, 'Must be at least 1 cent')
    .max(100_000_000)
    .default(100),
  redemptionEnabled: z.boolean().default(false),
  /** The fewest points one order can use. */
  minRedemptionPoints: z.number().int().min(1).max(100_000_000).default(100),
  /** Most of an order's amount points can pay (100 = the whole order). */
  maxRedemptionPercent: z
    .number({ error: 'Enter a percentage' })
    .gt(0, 'Must be more than 0')
    .max(100, 'Cannot be more than 100')
    .refine(twoDecimals, 'Use at most 2 decimals')
    .default(100),
});

// The schema produces exactly the domain type.
const _matchesDomain: z.ZodType<PointsConfig> = pointsConfigSchema;
void _matchesDomain;

/** Version 0: before any change is approved. 10 points = 1 ETB; redemption off. */
export const DEFAULT_POINTS_CONFIG: PointsConfig = pointsConfigSchema.parse({});

export type ConfigParseResult =
  { ok: true; config: PointsConfig } | { ok: false; problems: string[] };

const LABELS: Record<string, string> = {
  ratePoints: 'Points',
  rateBirrCents: 'Worth (cents)',
  minRedemptionPoints: 'Minimum points per order',
  maxRedemptionPercent: 'Most of an order points can pay (%)',
};

export function parsePointsConfig(input: unknown): ConfigParseResult {
  const result = pointsConfigSchema.safeParse(input);
  if (result.success) return { ok: true, config: result.data };
  return {
    ok: false,
    problems: result.error.issues.map((issue) => {
      const key = String(issue.path[0] ?? '');
      return LABELS[key] ? `${LABELS[key]}: ${issue.message}` : issue.message;
    }),
  };
}
