import { staffForward } from '@/features/gebeya-core/api/forward';

/**
 * Route handlers for merchant payouts, re-exported by the thin files under
 * app/api/merchant-payouts. Staff sessions; the backend scopes merchant users to
 * their merchant and branch staff to their branch.
 */

type IdParams = { id: string };
const BASE = '/merchant-payouts';
const byId = (suffix = '') =>
  staffForward<IdParams>(({ params }) => `${BASE}/${encodeURIComponent(params.id)}${suffix}`);

/** GET /api/merchant-payouts/overview */
export const overview = staffForward(`${BASE}/overview`);

/** GET /api/merchant-payouts/overview/export (Excel) */
export const overviewExport = staffForward(`${BASE}/overview/export`);

/** GET /api/merchant-payouts/payments */
export const payments = staffForward(`${BASE}/payments`);

/** GET /api/merchant-payouts/payments/export (Excel) */
export const paymentsExport = staffForward(`${BASE}/payments/export`);

/** GET /api/merchant-payouts/due */
export const due = staffForward(`${BASE}/due`);

/** GET (list) and POST (prepare) /api/merchant-payouts */
export const payouts = staffForward(BASE);

/** GET /api/merchant-payouts/export (Excel) */
export const payoutsExport = staffForward(`${BASE}/export`);

/** POST /api/merchant-payouts/approve */
export const approve = staffForward(`${BASE}/approve`);

/** GET /api/merchant-payouts/[id] */
export const payout = byId();

/** GET /api/merchant-payouts/[id]/statement (Excel) */
export const statement = byId('/statement');

/** POST /api/merchant-payouts/[id]/transfer */
export const transfer = byId('/transfer');

/** POST /api/merchant-payouts/[id]/void */
export const voidPayout = byId('/void');
