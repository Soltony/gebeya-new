import { z } from 'zod';

/**
 * What a tax change request may carry. Taxes reach the database only through
 * the maker–checker queue, whose payloads are free-form JSON: these rules are
 * checked when the change is submitted and again when it is approved (a change
 * queued before they existed), and only these fields are written.
 */

/** The loan components a tax can apply to (the names loan-calculator.ts reads). */
export const TAX_COMPONENTS = ['serviceFee', 'interest', 'penalty'] as const;

/** A rate is a percentage of the components it applies to. */
export const MAX_TAX_RATE = 100;

export interface TaxFields {
  name: string | null;
  rate: number;
  /** JSON array of TAX_COMPONENTS, as the Tax table stores it. */
  appliedTo: string;
  isInclusive: boolean;
}

const componentList = z
  .string()
  .max(200)
  .transform((raw, ctx) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const list = z.array(z.enum(TAX_COMPONENTS)).max(TAX_COMPONENTS.length).safeParse(parsed);
    if (!list.success) {
      ctx.addIssue({
        code: 'custom',
        message: `must list loan components among ${TAX_COMPONENTS.join(', ')}`,
      });
      return z.NEVER;
    }
    return JSON.stringify([...new Set(list.data)]);
  });

const taxFields = z.object({
  name: z.string().trim().min(1).max(100).nullish(),
  rate: z
    .number({ error: 'must be a number' })
    .min(0, 'cannot be negative')
    .max(MAX_TAX_RATE, `cannot be more than ${MAX_TAX_RATE}%`),
  appliedTo: componentList,
  isInclusive: z.boolean({ error: 'must be true or false' }),
});

export type TaxCheck = { ok: true; fields: TaxFields } | { ok: false; message: string };

/** The fields of a tax being created or updated (`created` / `updated` of the payload), checked. */
export function checkTaxFields(value: unknown): TaxCheck {
  const result = taxFields.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0]!;
    const field = issue.path.map(String).join('.') || 'tax';
    return { ok: false, message: `Invalid tax: ${field} ${issue.message}.` };
  }
  const { name, rate, appliedTo, isInclusive } = result.data;
  return { ok: true, fields: { name: name ?? null, rate, appliedTo, isInclusive } };
}

/** The part of a change payload holding the tax's new fields, for a CREATE or an UPDATE. */
export function taxFieldsOf(changeType: string, payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') return undefined;
  const data = payload as { created?: unknown; updated?: unknown };
  return changeType === 'CREATE' ? data.created : data.updated;
}
