import type {
  RouteHandler,
  RouteMethods,
} from '#modules/gebeya-core/application/handler-response.js';

type IdParams = { id: string };

/**
 * The marketplace API of the original application, moved unchanged
 * (infrastructure/scripts): merchants and their catalogue (merchant scoped for
 * merchant users), orders and the merchant dashboard; for borrowers the shop,
 * BNPL / direct orders and delivery confirmation; item photos.
 */
export interface MarketplaceHandlers {
  /** Merchant records: bank staff only. */
  merchants: RouteMethods;
  /** The merchants a picker may offer (id, name, BNPL); merchant users: their own. */
  merchantOptions: RouteHandler;
  categories: RouteMethods;
  items: RouteMethods;
  variants: RouteMethods;
  discountRules: RouteMethods;
  orders: RouteMethods;
  pendingChanges: RouteMethods;
  dashboard: RouteMethods;
  inventory: RouteMethods;
  inventoryMovements: RouteMethods;
  shop: RouteMethods;
  shopItem: RouteHandler<IdParams>;
  orderQuote: RouteMethods;
  bnplOrders: RouteMethods;
  deliveryAgreement: RouteMethods;
  deliveryOtp: RouteMethods;
  itemImage: RouteHandler<{ id: string; index: string }>;
  merchantLogo: RouteHandler<IdParams>;
}
export const MARKETPLACE_HANDLERS = Symbol('MarketplaceHandlers');
