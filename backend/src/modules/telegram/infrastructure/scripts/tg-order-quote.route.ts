/* Moved from gebeya/src/app/api/tg/orders/quote/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import {
  telegramCartSchema,
  TelegramOrderError,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** POST /api/tg/orders/quote — price a cart. */
export function tgOrderQuoteRoute(deps: ScriptDeps) {
  const { requireTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { quoteTelegramOrder } = telegramOrdersScript(deps);
  /**
   * POST /api/tg/orders/quote — price a cart without placing it, so the Mini
   * App shows exactly what the order will total (discounts included).
   */
  async function POST(req: NextRequest) {
    try {
      await requireTelegramUser(req);

      const parsed = telegramCartSchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Invalid order.', details: parsed.error.flatten() },
          { status: 400 },
        );
      }

      return NextResponse.json({ quote: await quoteTelegramOrder(parsed.data) });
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
