/* Moved from gebeya/src/app/api/tg/orders/[id]/cancel/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import {
  after,
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import {
  TelegramOrderError,
  type ChannelCheckoutExtensions,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** POST /api/tg/orders/:id/cancel — cancel an order. */
export function tgOrderCancelRoute(deps: ScriptDeps, extensions: ChannelCheckoutExtensions = {}) {
  const { requireLinkedTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  // Cancelling gives the order's loyalty points back.
  const { cancelTelegramOrder } = telegramOrdersScript(deps, undefined, extensions);
  const { notifyTelegramOrderUpdate } = telegramNotificationsScript(deps);
  /** POST /api/tg/orders/:id/cancel — Body: { reason?: string } */
  async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      const { borrowerId, telegramUser } = await requireLinkedTelegramUser(req);
      const { id } = await params;

      const body = await req.json().catch(() => ({}));
      const reason =
        typeof body?.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 500)
          : 'Cancelled by customer';

      await cancelTelegramOrder(
        { borrowerId, telegramUserId: telegramUser.telegramUserId },
        id,
        reason,
      );
      after(() => notifyTelegramOrderUpdate(id, 'STATUS_CHANGED'));

      return NextResponse.json({ ok: true });
    } catch (error) {
      if (error instanceof TelegramOrderError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      return telegramErrorResponse(error, 'api/tg/orders/[id]/cancel');
    }
  }

  return { POST };
}

export type TgOrderCancelRoute = ReturnType<typeof tgOrderCancelRoute>;
