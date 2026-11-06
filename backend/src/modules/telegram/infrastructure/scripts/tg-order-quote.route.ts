/* Moved from gebeya/src/app/api/tg/orders/quote/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import { z } from 'zod';
import {
  telegramCartSchema,
  TelegramOrderError,
  type ChannelCheckoutExtensions,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** POST /api/tg/orders/quote — price a cart. */
/** The cart, and the loyalty points the customer wants to use (optional). */
const quoteSchema = telegramCartSchema.extend({
  redeemPoints: z.number().int().min(0).max(1_000_000_000).nullish(),
});

export function tgOrderQuoteRoute(deps: ScriptDeps, extensions: ChannelCheckoutExtensions = {}) {
  const { requireTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { quoteTelegramOrder } = telegramOrdersScript(deps, undefined, extensions);
  /**
   * POST /api/tg/orders/quote — price a cart without placing it, so the Mini
   * App shows exactly what the order will total (discounts included).
   */
  async function POST(req: NextRequest) {
    try {
      // A customer linked to a phone also sees their loyalty points.
      const { telegramUser } = await requireTelegramUser(req);

      const parsed = quoteSchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Invalid order.', details: parsed.error.flatten() },
          { status: 400 },
        );
      }

      const { redeemPoints, ...cart } = parsed.data;
      return NextResponse.json({
        quote: await quoteTelegramOrder(cart, {
          customerId: telegramUser.borrowerId ?? null,
          redeemPoints,
        }),
      });
    } catch (error) {
      if (error instanceof TelegramOrderError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      return telegramErrorResponse(error, 'api/tg/orders/quote');
    }
  }

  return { POST };
}

export type TgOrderQuoteRoute = ReturnType<typeof tgOrderQuoteRoute>;
