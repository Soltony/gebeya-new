import { Inject, Injectable } from '@nestjs/common';
import {
  CHECKOUT_POINTS,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';
import {
  CHECKOUT_REFERRALS,
  type CheckoutReferrals,
} from '#modules/marketplace/application/checkout-referrals.port.js';
import { CustomerEarnService } from '#modules/referrals/application/customer-earn.service.js';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { TelegramHandlers } from '../application/telegram.ports.js';
import { telegramWebhookRoute } from './scripts/telegram-webhook.route.js';
import { tgCatalogItemRoute } from './scripts/tg-catalog-item.route.js';
import { tgCatalogRoute } from './scripts/tg-catalog.route.js';
import { tgEarnRoute } from './scripts/tg-earn.route.js';
import { tgOrderDeliveryRoute } from './scripts/tg-order-delivery.route.js';
import { tgMeRoute } from './scripts/tg-me.route.js';
import { tgOrderCancelRoute } from './scripts/tg-order-cancel.route.js';
import { tgOrderPayRoute } from './scripts/tg-order-pay.route.js';
import { tgOrderQuoteRoute } from './scripts/tg-order-quote.route.js';
import { tgOrderRoute } from './scripts/tg-order.route.js';
import { tgOrdersRoute } from './scripts/tg-orders.route.js';

type IdParams = { id: string };

/** The moved Telegram route handlers, bound to this backend. */
@Injectable()
export class ScriptTelegramHandlers implements TelegramHandlers {
  readonly webhook: RouteHandler;
  readonly me: RouteHandler;
  readonly catalog: RouteHandler;
  readonly catalogItem: RouteHandler<IdParams>;
  readonly listOrders: RouteHandler;
  readonly placeOrder: RouteHandler;
  readonly quote: RouteHandler;
  readonly order: RouteHandler<IdParams>;
  readonly cancelOrder: RouteHandler<IdParams>;
  readonly paymentStatus: RouteHandler<IdParams>;
  readonly pay: RouteHandler<IdParams>;
  readonly sendDeliveryCode: RouteHandler<IdParams>;
  readonly confirmDelivery: RouteHandler<IdParams>;
  readonly earn: RouteHandler;
  readonly earnPoints: RouteHandler;
  readonly earnOrders: RouteHandler;
  readonly earnRegister: RouteHandler;
  readonly earnValidateCode: RouteHandler;

  constructor(
    scripts: ScriptDepsFactory,
    @Inject(CHECKOUT_POINTS) points: CheckoutPoints,
    @Inject(CHECKOUT_REFERRALS) referrals: CheckoutReferrals,
    earn: CustomerEarnService,
  ) {
    const deps = scripts.create('Telegram');
    // Loyalty points and referral codes at checkout (modules/points, modules/referrals).
    const checkout = { points, referrals };
    // The bot's /earn shows the same points and code as the Earn tab.
    this.webhook = telegramWebhookRoute(deps, earn).POST;
    this.me = tgMeRoute(deps).GET;
    this.catalog = tgCatalogRoute(deps).GET;
    this.catalogItem = tgCatalogItemRoute(deps).GET;
    const orders = tgOrdersRoute(deps, checkout);
    this.listOrders = orders.GET;
    this.placeOrder = orders.POST;
    this.quote = tgOrderQuoteRoute(deps, checkout).POST;
    this.order = tgOrderRoute(deps).GET;
    this.cancelOrder = tgOrderCancelRoute(deps, checkout).POST;
    const pay = tgOrderPayRoute(deps);
    this.paymentStatus = pay.GET;
    this.pay = pay.POST;
    const delivery = tgOrderDeliveryRoute(deps, checkout);
    this.sendDeliveryCode = delivery.sendCode;
    this.confirmDelivery = delivery.confirm;
    const earnRoutes = tgEarnRoute(deps, earn);
    this.earn = earnRoutes.overview;
    this.earnPoints = earnRoutes.pointsHistory;
    this.earnOrders = earnRoutes.referredOrders;
    this.earnRegister = earnRoutes.register;
    this.earnValidateCode = earnRoutes.validateCode;
  }
}
