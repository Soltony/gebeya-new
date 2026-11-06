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
  /** Orders paid entirely with loyalty points: the delivery code. */
  sendDeliveryCode: RouteHandler<IdParams>;
  confirmDelivery: RouteHandler<IdParams>;
  /** The Earn screen: points, the referral code and the orders placed with it. */
  earn: RouteHandler;
  earnPoints: RouteHandler;
  earnOrders: RouteHandler;
  earnRegister: RouteHandler;
  earnValidateCode: RouteHandler;
}
export const TELEGRAM_HANDLERS = Symbol('TelegramHandlers');
