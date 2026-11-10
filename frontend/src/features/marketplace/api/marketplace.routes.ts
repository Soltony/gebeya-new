import { borrowerForward, sessionForward, staffForward } from '@/features/gebeya-core/api/forward';
import { relayRoute } from '@/features/gebeya-core/api/relay';

/** Route handlers for the marketplace — re-exported by the thin files under app/api. */

// ── Staff (merchant administration; changes go through maker–checker) ───────

/** /api/merchants — merchant records, for bank staff (merchant users are refused). */
export const merchants = staffForward('/merchants');

/** /api/merchants/options — id, name and BNPL of the merchants a picker may offer (merchant users: their own). */
export const merchantOptions = staffForward('/merchants/options');

/** /api/merchants/categories */
export const categories = staffForward('/merchants/categories');

/** /api/merchants/items */
export const items = staffForward('/merchants/items');

/** /api/merchants/variants */
export const variants = staffForward('/merchants/variants');

/** /api/merchants/discount-rules */
export const discountRules = staffForward('/merchants/discount-rules');

/** /api/merchants/orders */
export const merchantOrders = staffForward('/merchants/orders');

/** /api/merchants/pending-changes */
export const pendingChanges = staffForward('/merchants/pending-changes');

/** /api/merchants/dashboard */
export const merchantDashboard = staffForward('/merchants/dashboard');

/** /api/inventory */
export const inventory = staffForward('/inventory');

/** /api/inventory/movements */
export const inventoryMovements = staffForward('/inventory/movements');

// ── Mini app (borrower session) ───────────────────────────────────────────────

/** /api/shop */
export const shop = borrowerForward('/shop');

/**
 * /api/shop/[id] — the mini app's item page, and the admin item page's preview
 * (which the backend serves to staff as the catalogue view of the item).
 */
export const shopItem = sessionForward<{ id: string }>({
  borrower: ({ params }) => `/shop/${encodeURIComponent(params.id)}`,
  staff: ({ params }) => `/merchants/items/${encodeURIComponent(params.id)}/catalog`,
});

/** /api/bnpl/orders (GET, POST place, PUT update) */
export const bnplOrders = borrowerForward('/bnpl/orders');

/** /api/bnpl/quote (POST) — a basket priced as /api/bnpl/orders will charge it. */
export const bnplQuote = borrowerForward('/bnpl/quote');

/** /api/bnpl/delivery-agreement */
export const deliveryAgreement = borrowerForward('/bnpl/delivery-agreement');

/** /api/delivery-otp (POST send, PUT verify) */
export const deliveryOtp = borrowerForward('/delivery-otp');

// ── Catalogue photos (public: <img> tags carry no session) ───────────────────

/** /api/marketplace/items/[id]/images/[index] */
export const itemImage = relayRoute<{ id: string; index: string }>({
  to: ({ id, index }) =>
    `/marketplace/items/${encodeURIComponent(id)}/images/${encodeURIComponent(index)}`,
  passHeaders: ['if-none-match'],
});

/** /api/marketplace/merchants/[id]/logo */
export const merchantLogo = relayRoute<{ id: string }>({
  to: ({ id }) => `/marketplace/merchants/${encodeURIComponent(id)}/logo`,
  passHeaders: ['if-none-match'],
});
