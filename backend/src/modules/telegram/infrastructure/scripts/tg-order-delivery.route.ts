import {
  after,
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import {
  TelegramOrderError,
  telegramOrdersScript,
  type ChannelCheckoutExtensions,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

type IdParams = { params: Promise<{ id: string }> };

/**
 * An order paid entirely with loyalty points has nothing to pay: the customer
 * confirms its delivery with a code sent by SMS to their phone.
 *   POST /api/tg/orders/:id/delivery-code     — send the code
 *   POST /api/tg/orders/:id/confirm-delivery  — { code }
 */
export function tgOrderDeliveryRoute(deps: ScriptDeps, extensions: ChannelCheckoutExtensions) {
  const { requireLinkedTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { sendDeliveryCode, confirmDelivery } = telegramOrdersScript(deps, undefined, extensions);
  const { notifyTelegramOrderUpdate } = telegramNotificationsScript(deps);

  async function sendCode(req: NextRequest, { params }: IdParams) {
    try {
      const { borrowerId, telegramUser } = await requireLinkedTelegramUser(req);
      const { id } = await params;
      const sent = await sendDeliveryCode(
        { borrowerId, telegramUserId: telegramUser.telegramUserId },
        id,
      );
      return NextResponse.json({ sent: true, ...sent });
    } catch (error) {
      if (error instanceof TelegramOrderError)
        return NextResponse.json({ error: error.message }, { status: error.status });
      return telegramErrorResponse(error, 'api/tg/orders/[id]/delivery-code');
    }
  }

  async function confirm(req: NextRequest, { params }: IdParams) {
    try {
      const { borrowerId, telegramUser } = await requireLinkedTelegramUser(req);
      const { id } = await params;
      const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
      const code = typeof body?.code === 'string' ? body.code : '';
      if (!code.trim()) return NextResponse.json({ error: 'Enter the code.' }, { status: 400 });
      const order = await confirmDelivery(
        { borrowerId, telegramUserId: telegramUser.telegramUserId },
        id,
        code,
      );
      after(() => notifyTelegramOrderUpdate(id, 'STATUS_CHANGED'));
      return NextResponse.json({ order });
    } catch (error) {
      if (error instanceof TelegramOrderError)
        return NextResponse.json({ error: error.message }, { status: error.status });
      return telegramErrorResponse(error, 'api/tg/orders/[id]/confirm-delivery');
    }
  }

  return { sendCode, confirm };
}

export type TgOrderDeliveryRoute = ReturnType<typeof tgOrderDeliveryRoute>;
