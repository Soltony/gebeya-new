import { orderedFields, type FieldDef, type RegistrationPolicy } from './policy';
import type { BuilderOptions, ResolvedOption } from '../types';

/** Each choice question's choices, from its source (as the server resolves them). */
export function builderChoices(
  policy: Pick<RegistrationPolicy, 'fields'>,
  options: BuilderOptions,
): Record<string, ResolvedOption[]> {
  const result: Record<string, ResolvedOption[]> = {};
  for (const field of policy.fields) {
    const source = field.options;
    if (!source) continue;
    result[field.key] =
      source.kind === 'static'
        ? source.options
        : source.kind === 'productCategories'
          ? options.productCategories
          : source.kind === 'branches'
            ? options.branches
            : source.kind === 'districts'
              ? options.districts
              : (options.referenceLists.find((l) => l.code === source.typeCode)?.items ?? []);
  }
  return result;
}

/** Questions above `key` in the order applicants see them ("show when" may only use these). */
export function questionsAbove(
  policy: Pick<RegistrationPolicy, 'sections' | 'fields'>,
  key: string,
): FieldDef[] {
  const order = orderedFields(policy);
  const index = order.findIndex((f) => f.key === key);
  return index < 0 ? order : order.slice(0, index);
}

/** Where a question is used: rules, and other questions' conditions. */
export function usesOf(policy: RegistrationPolicy, key: string): string[] {
  const mentions = (condition: unknown): boolean =>
    JSON.stringify(condition ?? null).includes(`"field":"${key}"`);
  return [
    ...policy.rules
      .filter((r) => mentions(r.requirement) || mentions(r.appliesWhen))
      .map((r) => `rule “${r.name}”`),
    ...policy.fields
      .filter((f) => f.key !== key && (mentions(f.visibleWhen) || mentions(f.requiredWhen)))
      .map((f) => `question “${f.label.en}”`),
  ];
}

/** A key not used yet: prefix, prefix2, prefix3… */
export function uniqueKey(prefix: string, taken: ReadonlySet<string>): string {
  if (!taken.has(prefix)) return prefix;
  let n = 2;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/** "Trade license number" → "tradeLicenseNumber" (letters and digits, starting small). */
export function keyFromLabel(label: string): string {
  const words = label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  const key = words
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
  return /^[a-z]/.test(key) ? key.slice(0, 40) : `q${key}`.slice(0, 40);
}
