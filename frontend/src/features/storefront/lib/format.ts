import { normalizeEthiopianPhone } from '@/shared/gebeya/lib/phone';

export { orderRef } from '@/shared/gebeya/lib/order-status';

const amountFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "1,250.00" — the currency word comes from the messages ("{amount} ETB" / "{amount} ብር"). */
export const formatAmount = (amount: number): string => amountFormat.format(amount);

/** +251 91 234 5678 for a 251XXXXXXXXX borrower id (anything else as given). */
export function formatPhone(phone: string): string {
  const normalized = normalizeEthiopianPhone(phone);
  if (!normalized) return phone;
  const n = normalized.slice(3);
  return `+251 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`;
}

/** What the customer typed after "+251", grouped as they type: "91 234 5678". */
export function groupLocalDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^251/, '').replace(/^0/, '').slice(0, 9);
  return [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5)].filter(Boolean).join(' ');
}

/** The percentage a discount takes off (rounded), for the "-15%" badges. */
export function discountPercent(price: number, discounted: number | null): number | null {
  if (discounted == null || discounted >= price || price <= 0) return null;
  return Math.round(((price - discounted) / price) * 100);
}

/** Initials for shops and categories without a picture. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : name.slice(0, 2)).toUpperCase();
}

/** A stable warm tint per name (shop and category avatars). */
const TINTS = [
  'bg-amber-100 text-amber-900',
  'bg-orange-100 text-orange-900',
  'bg-yellow-100 text-yellow-900',
  'bg-lime-100 text-lime-900',
  'bg-emerald-100 text-emerald-900',
  'bg-sky-100 text-sky-900',
  'bg-rose-100 text-rose-900',
  'bg-stone-200 text-stone-800',
];
export function tintFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return TINTS[Math.abs(hash) % TINTS.length]!;
}

const NEW_FOR_DAYS = 14;
export const isNew = (createdAt: string, now = Date.now()): boolean =>
  now - Date.parse(createdAt) < NEW_FOR_DAYS * 24 * 3600 * 1000;
