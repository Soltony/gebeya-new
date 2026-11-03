import { staffForward } from '@/features/gebeya-core/api/forward';

/**
 * Route handlers for bank discount settlements — re-exported by the thin files
 * under app/api/discount-settlements. Staff sessions; the backend scopes
 * merchant users to their merchant and branch staff to their branch.
 */

type IdParams = { id: string };
const BASE = '/discount-settlements';
const byId = (suffix = '') =>
  staffForward<IdParams>(({ params }) => `${BASE}/${encodeURIComponent(params.id)}${suffix}`);

/** GET /api/discount-settlements/overview */
export const overview = staffForward(`${BASE}/overview`);

/** GET /api/discount-settlements/overview/export (Excel) */
export const overviewExport = staffForward(`${BASE}/overview/export`);

/** GET /api/discount-settlements/lines */
export const lines = staffForward(`${BASE}/lines`);

/** GET /api/discount-settlements/lines/export (Excel) */
export const linesExport = staffForward(`${BASE}/lines/export`);

/** GET /api/discount-settlements/due */
export const due = staffForward(`${BASE}/due`);

/** GET (list) and POST (prepare) /api/discount-settlements */
export const settlements = staffForward(BASE);

/** GET /api/discount-settlements/export (Excel) */
export const settlementsExport = staffForward(`${BASE}/export`);

/** POST /api/discount-settlements/approve */
export const approve = staffForward(`${BASE}/approve`);

/** GET /api/discount-settlements/[id] */
export const settlement = byId();

/** GET /api/discount-settlements/[id]/statement (Excel) */
export const statement = byId('/statement');

/** POST /api/discount-settlements/[id]/payment */
export const payment = byId('/payment');

/** POST /api/discount-settlements/[id]/void */
export const voidSettlement = byId('/void');
