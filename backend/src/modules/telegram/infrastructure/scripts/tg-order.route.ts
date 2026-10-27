/* Moved from gebeya/src/app/api/tg/orders/[id]/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/tg/orders/:id — one order. */
export function tgOrderRoute(deps: ScriptDeps) {
  const { requireLinkedTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { getTelegramOrder } = telegramOrdersScript(deps);
  /** GET /api/tg/orders/:id — one of the customer's Telegram orders. */
  async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      const { id } = await params;

      const order = await getTelegramOrder(borrowerId, id);
      if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

      return NextResponse.json({ order });
    } catch (error) {
      return telegramErrorResponse(error, 'api/tg/orders/[id]');
    }
  }

  return { GET };
}

export type TgOrderRoute = ReturnType<typeof tgOrderRoute>;
