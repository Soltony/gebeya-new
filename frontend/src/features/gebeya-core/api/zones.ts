/**
 * Which session a Gebeya URL needs (read by proxy.ts). Everything not listed
 * here is a staff route (the AppCore session, as before).
 *
 *   public    integration callbacks (they authenticate themselves), the
 *             Telegram Mini App (initData on every call), the mini-app sign-in
 *   borrower  the mini app (super app users): pages redirect to /loan/connect
 *   either    URLs both a staff screen and the mini app call
 */
export type GebeyaZone = 'public' | 'borrower' | 'either';

const PUBLIC_PREFIXES = [
  '/tg',
  '/api/tg',
  '/telegram-web-app.js',
  '/loan/connect',
  '/api/auth/connect',
  '/api/payment-callback',
  '/api/direct-payment/callback',
  '/api/nib-push',
  '/api/telegram/webhook',
  '/api/cbs/notifications/credit',
  '/api/ussd',
  '/api/admin/data-fixes',
  '/api/marketplace/items',
];

/** Mini-app pages (original middleware: protectedMiniAppRoutes, plus the apply flow). */
export const BORROWER_PAGE_PREFIXES = [
  '/loan',
  '/dashboard',
  '/history',
  '/apply',
  '/bnpl',
  '/check-eligibility',
];

const BORROWER_API_PREFIXES = [
  '/api/loan-accounts',
  '/api/phone-accounts',
  '/api/borrowers/agreements',
  '/api/bnpl',
  '/api/delivery-otp',
  '/api/direct-payment/initiate',
  '/api/initiate-payment',
  '/api/loans',
  '/api/external/disbursement',
  '/api/applications',
  '/api/eligibility',
  '/api/shop',
];

/** One shop item: the mini app's item page, and the admin item page's preview. */
const isEither = (path: string) => path.startsWith('/api/shop/');

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export function gebeyaZone(path: string): GebeyaZone | null {
  if (PUBLIC_PREFIXES.some((p) => under(path, p))) return 'public';
  if (isEither(path)) return 'either';
  if ([...BORROWER_PAGE_PREFIXES, ...BORROWER_API_PREFIXES].some((p) => under(path, p))) {
    return 'borrower';
  }
  return null;
}

/** The Telegram Mini App is framed by Telegram Web; nothing else may be framed. */
export const isTelegramMiniApp = (path: string) => under(path, '/tg');

export const BORROWER_CONNECT_PATH = '/loan/connect';
