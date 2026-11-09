import { telegramForward } from '@/features/gebeya-core/api/forward';
import { relayRoute } from '@/features/gebeya-core/api/relay';

/**
 * Route handlers for the Telegram bot and Mini App — re-exported by the thin
 * files under app/api. Mini App calls carry Telegram's signed initData, which
 * the backend verifies on every call.
 */

type IdParams = { id: string };
const id = (params: IdParams) => encodeURIComponent(params.id);

/** /api/tg/me */
export const me = telegramForward('/tg/me');

/** /api/tg/catalog */
export const catalog = telegramForward('/tg/catalog');

/** /api/tg/catalog/[id] */
export const catalogItem = telegramForward<IdParams>(({ params }) => `/tg/catalog/${id(params)}`);

/** /api/tg/orders (GET mine, POST place) */
export const orders = telegramForward('/tg/orders');

/** /api/tg/orders/quote */
export const quote = telegramForward('/tg/orders/quote');

/** /api/tg/orders/[id] */
export const order = telegramForward<IdParams>(({ params }) => `/tg/orders/${id(params)}`);

/** /api/tg/orders/[id]/cancel */
export const cancelOrder = telegramForward<IdParams>(
  ({ params }) => `/tg/orders/${id(params)}/cancel`,
);

/** /api/tg/orders/[id]/pay (GET status, POST push payment) */
export const pay = telegramForward<IdParams>(({ params }) => `/tg/orders/${id(params)}/pay`);

/** /api/tg/orders/[id]/delivery-code — an order paid entirely with points: text the code. */
export const deliveryCode = telegramForward<IdParams>(
  ({ params }) => `/tg/orders/${id(params)}/delivery-code`,
);

/** /api/tg/orders/[id]/confirm-delivery — an order paid entirely with points: { code }. */
export const confirmDelivery = telegramForward<IdParams>(
  ({ params }) => `/tg/orders/${id(params)}/confirm-delivery`,
);

/** /api/tg/earn — points and the referral code. */
export const earn = telegramForward('/tg/earn');

/** /api/tg/earn/points — the points history (?page=). */
export const earnPoints = telegramForward('/tg/earn/points');

/** /api/tg/earn/orders — orders placed with the customer's code (?page=). */
export const earnOrders = telegramForward('/tg/earn/orders');

/** /api/tg/earn/register — get a referral code. */
export const earnRegister = telegramForward('/tg/earn/register');

/** /api/tg/earn/validate-code — check a referral code before ordering. */
export const earnValidateCode = telegramForward('/tg/earn/validate-code');

/** /api/telegram/webhook — Telegram's updates (public URL; its secret-token header). */
export const webhook = relayRoute({
  to: '/telegram/webhook',
  passHeaders: ['x-telegram-bot-api-secret-token'],
});
