/* Moved from gebeya/src/app/api/tg/orders/[id]/pay/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import {
  after,
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { PushTransition } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import { TelegramOrderError } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramPaymentsScript } from '#modules/telegram/infrastructure/scripts/payments.script.js';
import { takeRateLimit } from '#modules/telegram/infrastructure/rate-limit.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const PROMPTS_PER_WINDOW = 5;

const PROMPT_WINDOW_MS = 10 * 60 * 1000;

/** /api/tg/orders/:id/pay — pay an order by USSD push; payment status. */
export function tgOrderPayRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { requireLinkedTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { notifyTelegramPaymentUpdate } = telegramNotificationsScript(deps);
  const { getTelegramOrder } = telegramOrdersScript(deps);
  const { payTelegramOrder, refreshTelegramOrderPayment } = telegramPaymentsScript(deps);
  function notifyAfterResponse(transitions: PushTransition[]) {
    if (transitions.length === 0) return;
    after(async () => {
      for (const transition of transitions) await notifyTelegramPaymentUpdate(transition);
    });
  }

  /**
   * GET /api/tg/orders/:id/pay — the order with its payment state. Polled while
   * the customer enters their PIN. The bank is asked about unfinished prompts
   * after responding, so a slow or unreachable bank never holds up the screen;
   * the next poll shows what it settled.
   */
  async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      const { id } = await params;

      after(async () => {
        try {
          for (const transition of await refreshTelegramOrderPayment(borrowerId, id)) {
            await notifyTelegramPaymentUpdate(transition);
          }
        } catch (error) {
          console.error('[telegram-pay] background status check failed', {
            orderId: id,
            error: String(error),
          });
        }
      });

      const order = await getTelegramOrder(borrowerId, id);
      if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
      return NextResponse.json({ order });
    } catch (error) {
      return telegramErrorResponse(error, 'api/tg/orders/[id]/pay GET');
    }
  }

  /**
   * POST /api/tg/orders/:id/pay — send (or resend) a payment prompt to the
   * customer's linked phone, or start paying on YagoutPay's page. Body { method }:
   * "nib" (NIB USSD push, the default) or "yagout" (see order.payment.methods;
   * order.payment.checkoutUrl then takes the customer to YagoutPay). The amount
   * is always the order total.
   */
  async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      const { borrowerId, telegramUser } = await requireLinkedTelegramUser(req);
      const { id } = await params;
      const body = (await req.json().catch(() => null)) as { method?: unknown } | null;
      const method = typeof body?.method === 'string' ? body.method.slice(0, 40) : undefined;

      if (
        !takeRateLimit(
          `tg-pay:${telegramUser.telegramUserId}`,
          PROMPTS_PER_WINDOW,
          PROMPT_WINDOW_MS,
        )
      ) {
        return NextResponse.json(
          { error: 'Too many payment attempts. Please try again in a few minutes.' },
          { status: 429 },
        );
      }

      // Settle what the bank already knows before sending another prompt.
      notifyAfterResponse(await refreshTelegramOrderPayment(borrowerId, id));

      await payTelegramOrder(
        { borrowerId, telegramUserId: telegramUser.telegramUserId },
        id,
        {
          ipAddress: req.headers.get('x-forwarded-for') || undefined,
          userAgent: req.headers.get('user-agent') || undefined,
        },
        { method },
      );

      const order = await getTelegramOrder(borrowerId, id);
      return NextResponse.json({ order });
    } catch (error) {
      if (error instanceof TelegramOrderError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      return telegramErrorResponse(error, 'api/tg/orders/[id]/pay POST');
    }
  }

  return { GET, POST };
}

export type TgOrderPayRoute = ReturnType<typeof tgOrderPayRoute>;
