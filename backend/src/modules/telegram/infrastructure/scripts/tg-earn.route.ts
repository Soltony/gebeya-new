import { AppError } from '#core/domain/errors/app-error.js';
import { ErrorHttpStatus } from '#core/presentation/http/error-http-status.js';
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import {
  isBlocked,
  recordFailedAttempt,
  resetAttempts,
} from '#modules/gebeya-core/infrastructure/rate-limiter.js';
import { CheckoutReferralRefused } from '#modules/marketplace/application/checkout-referrals.port.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** What the Telegram Earn screen needs from the referral program and Points & Rewards. */
export interface TelegramEarn {
  overview(customerId: string): Promise<unknown>;
  pointsOf(customerId: string, page: number, pageSize: number): Promise<unknown>;
  referredOrders(customerId: string, page: number, pageSize: number): Promise<unknown>;
  register(customerId: string): Promise<unknown>;
  checkCode(
    customerId: string,
    code: string,
    paymentType: 'DIRECT' | 'BNPL',
  ): Promise<{ code: string; affiliateName: string }>;
}

type Reply = ReturnType<typeof NextResponse.json>;

const pageOf = (req: NextRequest) => {
  const n = Number(new URL(req.url).searchParams.get('page'));
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
};

/** A refusal of the services in the customer's words (status and message), else null. */
function refusal(error: unknown) {
  if (error instanceof CheckoutReferralRefused)
    return NextResponse.json({ error: error.message }, { status: error.status });
  // Gebeya errors (refused, conflict): their status and message are for the customer.
  if (error instanceof AppError) {
    const status = ErrorHttpStatus[error.code];
    if (status >= 400 && status < 500)
      return NextResponse.json({ error: error.message, details: error.details }, { status });
  }
  return null;
}

/**
 * /api/tg/earn — the Telegram customer's points, referral code and the orders
 * placed with it: the same wallet and code as in the super app and the web shop.
 */
export function tgEarnRoute(deps: ScriptDeps, earn: TelegramEarn) {
  const { requireLinkedTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);

  async function run(label: string, work: () => Promise<Reply>) {
    try {
      return await work();
    } catch (error) {
      return refusal(error) ?? telegramErrorResponse(error, label);
    }
  }

  /** GET /api/tg/earn — points (first page of history) and the referral code. */
  const overview = (req: NextRequest) =>
    run('api/tg/earn', async () => {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      return NextResponse.json(await earn.overview(borrowerId));
    });

  /** GET /api/tg/earn/points?page= — the points history. */
  const pointsHistory = (req: NextRequest) =>
    run('api/tg/earn/points', async () => {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      return NextResponse.json(await earn.pointsOf(borrowerId, pageOf(req), 20));
    });

  /** GET /api/tg/earn/orders?page= — orders placed with the customer's code. */
  const referredOrders = (req: NextRequest) =>
    run('api/tg/earn/orders', async () => {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      return NextResponse.json(await earn.referredOrders(borrowerId, pageOf(req), 20));
    });

  /** POST /api/tg/earn/register — get a referral code. */
  const register = (req: NextRequest) =>
    run('api/tg/earn/register', async () => {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      return NextResponse.json(await earn.register(borrowerId));
    });

  /** POST /api/tg/earn/validate-code — { code }: check a referral code before ordering. */
  const validateCode = (req: NextRequest) =>
    run('api/tg/earn/validate-code', async () => {
      const { borrowerId } = await requireLinkedTelegramUser(req);
      const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
      const code = typeof body?.code === 'string' ? body.code.trim().slice(0, 40) : '';
      if (!code) return NextResponse.json({ error: 'Enter a code.' }, { status: 400 });
      // The same limit as the other channels: 5 failures in 15 minutes lock for a minute.
      const key = `referral-code:${borrowerId}`;
      if (isBlocked(key))
        return NextResponse.json(
          { error: 'Too many attempts. Please wait a minute and try again.' },
          { status: 429 },
        );
      try {
        const result = await earn.checkCode(borrowerId, code, 'DIRECT');
        resetAttempts(key);
        return NextResponse.json(result);
      } catch (error) {
        if (error instanceof CheckoutReferralRefused) recordFailedAttempt(key);
        throw error;
      }
    });

  return { overview, pointsHistory, referredOrders, register, validateCode };
}

export type TgEarnRoute = ReturnType<typeof tgEarnRoute>;
