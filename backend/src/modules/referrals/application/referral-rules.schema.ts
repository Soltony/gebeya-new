import { z } from 'zod';
import type { ReferralRules } from '../domain/referral-rules.js';

/**
 * Validation of the earning rules (see domain/referral-rules.ts for what they
 * mean): what staff submit and what is stored is parsed here, with defaults.
 */

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

const wholePoints = (max: number) =>
  z
    .number({ error: 'Enter a whole number of points' })
    .int('Enter a whole number of points')
    .min(1, 'Must be at least 1 point')
    .max(max);

const rewardSchema = z.discriminatedUnion('type', [
  /** The same points for every qualifying order. */
  z.object({ type: z.literal('FIXED'), points: wholePoints(1_000_000) }),
  /** Points for every 100 ETB of eligible amount (up to 2 decimals), rounded down to whole points. */
  z.object({
    type: z.literal('PER_AMOUNT'),
    pointsPer100Etb: z
      .number({ error: 'Enter a number' })
      .positive('Must be more than 0')
      .max(100_000)
      .refine(twoDecimals, 'Use at most 2 decimals'),
  }),
]);

export const referralRulesSchema = z
  .object({
    /** Codes are accepted at checkout. Orders placed while on keep their rules if it is turned off. */
    enabled: z.boolean().default(false),
    /** Which purchases can carry a code and earn. */
    paymentTypes: z
      .object({ direct: z.boolean().default(true), bnpl: z.boolean().default(true) })
      .prefault({}),
    reward: rewardSchema.default({ type: 'FIXED', points: 100 }),
    minPointsPerOrder: wholePoints(1_000_000).nullable().default(null),
    maxPointsPerOrder: wholePoints(1_000_000).nullable().default(null),
    /**
     * Orders whose eligible amount (paid or financed in money, after all
     * discounts and points) is below this earn nothing, so points never earn points.
     */
    minEligibleAmount: z
      .number({ error: 'Enter an amount' })
      .min(0.01, 'Must be at least 0.01 ETB')
      .max(10_000_000)
      .refine(twoDecimals, 'Use at most 2 decimals')
      .default(1),
    /** Return window: earned points stay pending this many days after the order qualifies. */
    holdDays: z.number().int().min(0).max(90).default(7),
    /** Most points one affiliate can earn in a calendar month (Addis Ababa). */
    monthlyCapPoints: wholePoints(1_000_000_000).nullable().default(null),
    /** Most points the whole program can give (cancelled and reversed points don't count). */
    budgetPoints: wholePoints(2_000_000_000).nullable().default(null),
    /** Most orders one affiliate's code can be used on per day. */
    maxReferredOrdersPerAffiliatePerDay: z
      .number()
      .int()
      .min(1)
      .max(100_000)
      .nullable()
      .default(null),
    /** Customers get their own code on the Earn page, without an approval each. */
    selfRegistration: z
      .object({
        enabled: z.boolean().default(true),
        /** Fully repaid loans needed first; 0 lets any customer join. */
        minRepaidLoans: z.number().int().min(0).max(100).default(0),
        /** Customers with an overdue loan or installment wait until they pay. NPL customers never join. */
        blockIfOverdue: z.boolean().default(true),
      })
      .prefault({}),
  })
  .superRefine((rules, ctx) => {
    if (!rules.paymentTypes.direct && !rules.paymentTypes.bnpl) {
      ctx.addIssue({
        code: 'custom',
        path: ['paymentTypes'],
        message: 'Choose at least one payment type',
      });
    }
    if (
      rules.minPointsPerOrder != null &&
      rules.maxPointsPerOrder != null &&
      rules.maxPointsPerOrder < rules.minPointsPerOrder
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxPointsPerOrder'],
        message: 'Must be at least the minimum points per order',
      });
    }
    if (
      rules.monthlyCapPoints != null &&
      rules.maxPointsPerOrder != null &&
      rules.monthlyCapPoints < rules.maxPointsPerOrder
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['monthlyCapPoints'],
        message: 'Must be at least the maximum points per order',
      });
    }
  });

// The schema produces exactly the domain type.
const _matchesDomain: z.ZodType<ReferralRules> = referralRulesSchema;
void _matchesDomain;

export type ReferralRulesInput = z.input<typeof referralRulesSchema>;

/** Version 0: the rules before any change was approved. Codes are not accepted. */
export const DEFAULT_RULES: ReferralRules = referralRulesSchema.parse({});

const PATH_LABELS: Record<string, string> = {
  paymentTypes: 'Payment types',
  reward: 'Reward',
  points: 'Points',
  pointsPer100Etb: 'Points per 100 ETB',
  minPointsPerOrder: 'Minimum points per order',
  maxPointsPerOrder: 'Maximum points per order',
  minEligibleAmount: 'Minimum eligible amount',
  holdDays: 'Return window (days)',
  monthlyCapPoints: 'Monthly limit per affiliate',
  budgetPoints: 'Program budget',
  maxReferredOrdersPerAffiliatePerDay: 'Orders per code per day',
  selfRegistration: 'Customer sign-up',
  minRepaidLoans: 'Repaid loans needed',
};

export type RulesParseResult =
  { ok: true; rules: ReferralRules } | { ok: false; problems: string[] };

/** Validates submitted or stored rules; problems are readable labels with messages. */
export function parseRules(input: unknown): RulesParseResult {
  const result = referralRulesSchema.safeParse(input);
  if (result.success) return { ok: true, rules: result.data };
  return {
    ok: false,
    problems: result.error.issues.map((issue) => {
      const where = issue.path
        .filter((p): p is string => typeof p === 'string')
        .map((p) => PATH_LABELS[p] ?? p)
        .join(' › ');
      return where ? `${where}: ${issue.message}` : issue.message;
    }),
  };
}
