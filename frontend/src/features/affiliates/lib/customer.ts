/** Small helpers of the mini app's affiliate screens (Earn page, code box, paying with points). */

/** The server's message for a failed call (already in customer words), or `fallback`. */
export function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Clipboard API first; the textarea fallback covers super-app web views without it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** The most points one use allows now: the balance and today's / this month's limits. */
export function maxPoints(
  balance: number,
  option: { leftToday: number | null; leftThisMonth: number | null },
): number {
  return Math.max(
    0,
    Math.min(balance, option.leftToday ?? Infinity, option.leftThisMonth ?? Infinity),
  );
}
