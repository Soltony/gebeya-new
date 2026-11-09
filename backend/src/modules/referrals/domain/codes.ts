/**
 * Referral codes: what a code may look like, how what a buyer typed is read,
 * and how one is generated. Pure functions.
 */

/** A stored code: 4–16 upper-case letters or digits. */
export const CODE_PATTERN = /^[A-Z0-9]{4,16}$/;

/**
 * Words that could make a code pass for the bank or its staff, matched
 * anywhere in a code. Generated codes are checked too: the alphabet below
 * can still spell BANK or STAFF.
 */
export const RESERVED_CODE_WORDS = ['NIB', 'BANK', 'ADMIN', 'OFFICIAL', 'SUPPORT', 'STAFF'];

/** No 0/O or 1/I, so a code read aloud or from a screen is not mistyped. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const GENERATED_CODE_LENGTH = 7;

/** What a buyer typed, as stored: upper case, without spaces or dashes. */
export function normalizeCode(input: string | null | undefined): string {
  return String(input ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, '');
}

/** Why a code chosen by staff can't be used, or null when it can. Expects a normalized code. */
export function codeProblem(code: string): string | null {
  if (!CODE_PATTERN.test(code)) return 'Use 4 to 16 letters or numbers, with no spaces.';
  if (!/[A-Z]/.test(code)) return 'Include at least one letter.';
  if (RESERVED_CODE_WORDS.some((word) => code.includes(word)))
    return 'This code is reserved. Please choose another one.';
  return null;
}

/**
 * A random code. `randomIndex(n)` returns an integer in [0, n): crypto's
 * randomInt in production, a fixed sequence in tests.
 */
export function generateCode(
  randomIndex: (n: number) => number,
  length = GENERATED_CODE_LENGTH,
): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < length; i++) code += CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)];
    if (codeProblem(code) === null) return code;
  }
}

/** "ABEBE KEBEDE ALEMU" -> "Abebe Kebede Alemu". */
export function toTitleCase(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ');
}

/** "Abebe Kebede Alemu" -> "Abebe K.": how a customer affiliate is shown to buyers. */
export function shortPersonName(name: string): string {
  const [first, second] = name.trim().split(/\s+/);
  if (!first) return name;
  return second ? `${first} ${second[0]!.toUpperCase()}.` : first;
}
