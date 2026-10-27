import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { TelegramHandlers } from '../application/telegram.ports.js';
import { telegramWebhookRoute } from './scripts/telegram-webhook.route.js';
import { tgCatalogItemRoute } from './scripts/tg-catalog-item.route.js';
import { tgCatalogRoute } from './scripts/tg-catalog.route.js';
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

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Telegram');
    this.webhook = telegramWebhookRoute(deps).POST;
    this.me = tgMeRoute(deps).GET;
    this.catalog = tgCatalogRoute(deps).GET;
    this.catalogItem = tgCatalogItemRoute(deps).GET;
    const orders = tgOrdersRoute(deps);
    this.listOrders = orders.GET;
    this.placeOrder = orders.POST;
    this.quote = tgOrderQuoteRoute(deps).POST;
    this.order = tgOrderRoute(deps).GET;
    this.cancelOrder = tgOrderCancelRoute(deps).POST;
    const pay = tgOrderPayRoute(deps);
    this.paymentStatus = pay.GET;
    this.pay = pay.POST;
  }
}
