import { Inject, Injectable } from '@nestjs/common';
import { CHECKOUT_POINTS, type CheckoutPoints } from '../application/checkout-points.port.js';
import {
  CHECKOUT_REFERRALS,
  type CheckoutReferrals,
} from '../application/checkout-referrals.port.js';
import type {
  RouteHandler,
  RouteMethods,
} from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { MarketplaceHandlers } from '../application/marketplace-handlers.port.js';
import { bnplOrdersRoute } from './scripts/bnpl-orders.route.js';
import { deliveryAgreementRoute } from './scripts/delivery-agreement.route.js';
import { deliveryOtpRoute } from './scripts/delivery-otp.route.js';
import { discountRulesRoute } from './scripts/discount-rules.route.js';
import { inventoryMovementsRoute, inventoryRoute } from './scripts/inventory.route.js';
import { itemImageRoute } from './scripts/item-image.route.js';
import { merchantCategoriesRoute } from './scripts/merchant-categories.route.js';
import { merchantDashboardRoute } from './scripts/merchant-dashboard.route.js';
import { merchantItemsRoute } from './scripts/merchant-items.route.js';
import { merchantLogoRoute } from './scripts/merchant-logo.route.js';
import { merchantOrdersRoute } from './scripts/merchant-orders.route.js';
import { merchantPendingChangesRoute } from './scripts/merchant-pending-changes.route.js';
import { merchantVariantsRoute } from './scripts/merchant-variants.route.js';
import { merchantOptionsRoute } from './scripts/merchant-options.route.js';
import { merchantsRoute } from './scripts/merchants.route.js';
import { orderQuoteRoute } from './scripts/order-quote.route.js';
import { shopItemRoute } from './scripts/shop-item.route.js';
import { shopRoute } from './scripts/shop.route.js';

/** The moved marketplace route handlers, bound to this backend. */
@Injectable()
export class ScriptMarketplaceHandlers implements MarketplaceHandlers {
  readonly merchants: RouteMethods;
  readonly merchantOptions: RouteHandler;
  readonly categories: RouteMethods;
  readonly items: RouteMethods;
  readonly variants: RouteMethods;
  readonly discountRules: RouteMethods;
  readonly orders: RouteMethods;
  readonly pendingChanges: RouteMethods;
  readonly dashboard: RouteMethods;
  readonly inventory: RouteMethods;
  readonly inventoryMovements: RouteMethods;
  readonly shop: RouteMethods;
  readonly shopItem: RouteHandler<{ id: string }>;
  readonly orderQuote: RouteMethods;
  readonly bnplOrders: RouteMethods;
  readonly deliveryAgreement: RouteMethods;
  readonly deliveryOtp: RouteMethods;
  readonly itemImage: RouteHandler<{ id: string; index: string }>;
  readonly merchantLogo: RouteHandler<{ id: string }>;

  constructor(
    scripts: ScriptDepsFactory,
    @Inject(CHECKOUT_REFERRALS) referrals: CheckoutReferrals,
    @Inject(CHECKOUT_POINTS) points: CheckoutPoints,
  ) {
    const deps = scripts.create('Marketplace');
    this.merchants = merchantsRoute(deps);
    this.merchantOptions = merchantOptionsRoute(deps).GET;
    this.categories = merchantCategoriesRoute(deps);
    this.items = merchantItemsRoute(deps);
    this.variants = merchantVariantsRoute(deps);
    this.discountRules = discountRulesRoute(deps);
    this.orders = merchantOrdersRoute(deps, { points });
    this.pendingChanges = merchantPendingChangesRoute(deps);
    this.dashboard = merchantDashboardRoute(deps);
    this.inventory = inventoryRoute(deps);
    this.inventoryMovements = inventoryMovementsRoute(deps);
    this.shop = shopRoute(deps);
    this.shopItem = shopItemRoute(deps).GET;
    this.orderQuote = orderQuoteRoute(deps, { points });
    this.bnplOrders = bnplOrdersRoute(deps, { referrals, points });
    this.deliveryAgreement = deliveryAgreementRoute(deps);
    this.deliveryOtp = deliveryOtpRoute(deps);
    this.itemImage = itemImageRoute(deps).GET;
    this.merchantLogo = merchantLogoRoute(deps).GET;
  }
}
