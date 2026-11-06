import { describeRate, formatPoints } from './rate.js';

/**
 * The global points settings: the exchange rate and the redemption policy.
 * One set for the whole bank (never per program), versioned and changed
 * through maker–checker (PointsConfigurationVersion).
 */
export interface PointsConfig {
  /** ratePoints points are worth rateBirrCents cents. */
  ratePoints: number;
  rateBirrCents: number;
  redemptionEnabled: boolean;
  /** The fewest points one order can use. */
  minRedemptionPoints: number;
  /** Most of an order's amount points can pay (100 = the whole order). */
  maxRedemptionPercent: number;
}

/** The settings in plain words, one line each: shown to approvers and admins. */
export function describePointsConfig(config: PointsConfig): string[] {
  return [
    `Exchange rate: ${describeRate(config)}.`,
    config.redemptionEnabled
      ? 'Redemption: customers can use points as a discount at checkout.'
      : 'Redemption: off.',
    `Minimum per order: ${formatPoints(config.minRedemptionPoints)}.`,
    config.maxRedemptionPercent >= 100
      ? 'Maximum per order: the whole order (full redemption allowed).'
      : `Maximum per order: ${config.maxRedemptionPercent}% of the order.`,
  ];
}

/** Only what changes, as "before → after" lines. */
export function describePointsConfigChanges(before: PointsConfig, after: PointsConfig): string[] {
  const a = describePointsConfig(before);
  const b = describePointsConfig(after);
  return a.flatMap((line, i) => (line === b[i] ? [] : [`${line} → ${b[i]}`]));
}
