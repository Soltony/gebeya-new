import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

type IdParams = { id: string };

/**
 * Telegram of the original application, moved unchanged (infrastructure/scripts):
 * the bot webhook and the Mini App API (every request authenticated by its
 * Telegram initData, customers linked to a borrower by their phone number).
 */
export interface TelegramHandlers {
  webhook: RouteHandler;
  me: RouteHandler;
  catalog: RouteHandler;
  catalogItem: RouteHandler<IdParams>;
  listOrders: RouteHandler;
  placeOrder: RouteHandler;
  quote: RouteHandler;
  order: RouteHandler<IdParams>;
  cancelOrder: RouteHandler<IdParams>;
  paymentStatus: RouteHandler<IdParams>;
  pay: RouteHandler<IdParams>;
}
export const TELEGRAM_HANDLERS = Symbol('TelegramHandlers');
