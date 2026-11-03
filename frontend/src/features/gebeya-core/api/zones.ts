/**
 * Which session a Gebeya URL needs (read by proxy.ts). Everything not listed
 * here is a staff route (the AppCore session, as before).
 *
 *   public    integration callbacks (they authenticate themselves), the
 *             Telegram Mini App (initData on every call), the mini-app sign-in,
 *             YagoutPay's hand-off pages (a customer's browser, with no session)
 *   borrower  the mini app (super app users): pages redirect to /loan/connect
 *   either    URLs both a staff screen and the mini app call
 *   shopper   the web shop (/store): open to everyone; the shopper session (a
 *             phone verified by a one-time code) is refreshed when present, and
 *             the routes that need it answer 401 without it
 */
export type GebeyaZone = 'public' | 'borrower' | 'either' | 'shopper';

const PUBLIC_PREFIXES = [
  '/tg',
  '/api/tg',
  '/telegram-web-app.js',
  '/loan/connect',
  '/api/auth/connect',
  '/api/payment-callback',
  '/api/direct-payment/callback',
  '/api/nib-push',
  '/api/payments/yagout',
  '/pay/yagout',
  '/api/telegram/webhook',
  '/api/cbs/notifications/credit',
  '/api/ussd',
  '/api/admin/data-fixes',
  '/api/marketplace/items',
  '/api/marketplace/merchants',
];

/** Mini-app pages (original middleware: protectedMiniAppRoutes, plus the apply flow). */
export const BORROWER_PAGE_PREFIXES = [
  '/loan',
  '/dashboard',
  '/history',
  '/apply',
  '/bnpl',
  '/check-eligibility',
  '/earn',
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
  '/api/earn',
  '/api/referral-code',
];

/** The web shop's pages and BFF routes. */
const SHOPPER_PREFIXES = ['/store', '/api/store'];

/** One shop item: the mini app's item page, and the admin item page's preview. */
const isEither = (path: string) => path.startsWith('/api/shop/');

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export function gebeyaZone(path: string): GebeyaZone | null {
  if (PUBLIC_PREFIXES.some((p) => under(path, p))) return 'public';
  if (SHOPPER_PREFIXES.some((p) => under(path, p))) return 'shopper';
  if (isEither(path)) return 'either';
  if ([...BORROWER_PAGE_PREFIXES, ...BORROWER_API_PREFIXES].some((p) => under(path, p))) {
    return 'borrower';
  }
  return null;
}

/** The Telegram Mini App is framed by Telegram Web; nothing else may be framed. */
export const isTelegramMiniApp = (path: string) => under(path, '/tg');

/** The one page that posts a form to another site: the customer's request to YagoutPay. */
export const isYagoutHandoff = (path: string) => under(path, '/pay/yagout');

export const BORROWER_CONNECT_PATH = '/loan/connect';
