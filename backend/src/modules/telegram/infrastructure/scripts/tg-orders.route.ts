/* Moved from gebeya/src/app/api/tg/orders/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import {
  after,
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import {
  channelOrderSchema,
  TelegramOrderError,
  type ChannelCheckoutExtensions,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import { takeRateLimit } from '#modules/telegram/infrastructure/rate-limit.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const ORDERS_PER_WINDOW = 5;

const ORDER_WINDOW_MS = 10 * 60 * 1000;

/** /api/tg/orders — the linked customer’s orders; placing an order. */
export function tgOrdersRoute(deps: ScriptDeps, extensions: ChannelCheckoutExtensions = {}) {
  const { requireLinkedTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { createTelegramOrder, listTelegramOrders } = telegramOrdersScript(
    deps,
    undefined,
    extensions,
  );
  const { notifyTelegramOrderUpdate } = telegramNotificationsScript(deps);
  /** GET /api/tg/orders — the customer's Telegram orders, newest first. */
  async function GET(req: NextRequest) {
    try {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      return NextResponse.json({ orders: await listTelegramOrders(borrowerId) });
    } catch (error) {
      return telegramErrorResponse(error, 'api/tg/orders GET');
    }
  }

  /**
   * POST /api/tg/orders — place a direct order.
   * Body: { items: [{ itemId, quantity, optionSelections?: [{ optionValueId }], variantId? }],
   *         referralCode?, redeemPoints?, requestId? (required with points) }
   * The amount is always computed on the server.
   */
  async function POST(req: NextRequest) {
    try {
      const { borrowerId, telegramUser } = await requireLinkedTelegramUser(req);

      const parsed = channelOrderSchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Invalid order.', details: parsed.error.flatten() },
          { status: 400 },
        );
      }

      if (
        !takeRateLimit(
          `tg-order:${telegramUser.telegramUserId}`,
          ORDERS_PER_WINDOW,
          ORDER_WINDOW_MS,
        )
      ) {
        return NextResponse.json(
          { error: 'Too many orders in a short time. Please try again in a few minutes.' },
          { status: 429 },
        );
      }

      const { redeemPoints, requestId, referralCode, ...cart } = parsed.data;
      const order = await createTelegramOrder(
        { borrowerId, telegramUserId: telegramUser.telegramUserId },
        cart,
        { redeemPoints, requestId, referralCode },
      );
      after(() => notifyTelegramOrderUpdate(order.id, 'CREATED'));

      return NextResponse.json({ order }, { status: 201 });
    } catch (error) {
      if (error instanceof TelegramOrderError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      return telegramErrorResponse(error, 'api/tg/orders POST');
    }
  }

  return { GET, POST };
}

export type TgOrdersRoute = ReturnType<typeof tgOrdersRoute>;
