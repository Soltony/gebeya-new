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

/** /api/telegram/webhook — Telegram's updates (public URL; its secret-token header). */
export const webhook = relayRoute({
  to: '/telegram/webhook',
  passHeaders: ['x-telegram-bot-api-secret-token'],
});
