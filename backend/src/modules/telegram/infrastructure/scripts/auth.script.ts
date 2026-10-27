/* Moved from gebeya/src/lib/telegram/auth.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { TelegramConfigError } from '#modules/telegram/infrastructure/scripts/config.script.js';
import { telegramConfigScript } from '#modules/telegram/infrastructure/scripts/config.script.js';
import { InitDataError, validateInitData } from '#modules/telegram/infrastructure/init-data.js';
import { telegramIdentityScript } from '#modules/telegram/infrastructure/scripts/identity.script.js';
import type { TelegramUser as TelegramProfile } from '#modules/telegram/infrastructure/scripts/bot-api.script.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Authentication for /api/tg/* routes. The Mini App sends its raw initData on
 * every request in the `X-Telegram-Init-Data` header (`Authorization: tma
 * <initData>` is also accepted); it is validated against the bot token here
 * rather than exchanged for a cookie, because cookies are unreliable inside
 * Telegram's webviews and the Telegram Web iframe.
 */

export class TelegramAuthError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export type TelegramRequestContext = {
  telegramUser: Awaited<
    ReturnType<ReturnType<typeof telegramIdentityScript>['upsertTelegramUser']>
  >;
  startParam: string | null;
};

export type LinkedTelegramRequestContext = TelegramRequestContext & { borrowerId: string };

/** Mini App request authentication by Telegram initData. */
export function telegramAuthScript(deps: ScriptDeps) {
  const { console } = deps;
  const { getBotToken, getDevBypassTelegramUserId, getInitDataMaxAgeSeconds } =
    telegramConfigScript(deps);
  const { upsertTelegramUser } = telegramIdentityScript(deps);
  function readInitData(req: NextRequest): string | null {
    const custom = req.headers.get('x-telegram-init-data')?.trim();
    if (custom) return custom;
    const match = (req.headers.get('authorization') || '').match(/^tma\s+(.+)$/i);
    return match ? match[1]!.trim() : null;
  }

  async function requireTelegramUser(req: NextRequest): Promise<TelegramRequestContext> {
    const initData = readInitData(req);

    let profile: TelegramProfile;
    let startParam: string | null = null;

    if (!initData) {
      const devUserId = getDevBypassTelegramUserId();
      if (!devUserId) {
        console.warn('[telegram-auth] request without initData', {
          path: new URL(req.url).pathname,
        });
        throw new TelegramAuthError(401, 'Open this page from the Telegram bot.', 'NO_INIT_DATA');
      }
      profile = { id: Number(devUserId), first_name: 'Dev', username: 'dev_bypass' };
    } else {
      try {
        const validated = validateInitData(initData, getBotToken(), {
          maxAgeSeconds: getInitDataMaxAgeSeconds(),
        });
        profile = validated.user;
        startParam = validated.startParam;
      } catch (error) {
        if (error instanceof InitDataError) {
          // "signature does not match" here almost always means TELEGRAM_BOT_TOKEN
          // in this process belongs to a different bot than the one that opened the app.
          console.warn('[telegram-auth] initData rejected', {
            path: new URL(req.url).pathname,
            reason: error.message,
          });
          throw new TelegramAuthError(401, error.message, 'INVALID_INIT_DATA');
        }
        throw error;
      }
    }

    const telegramUser = await upsertTelegramUser(profile);
    return { telegramUser, startParam };
  }

  async function requireLinkedTelegramUser(
    req: NextRequest,
  ): Promise<LinkedTelegramRequestContext> {
    const ctx = await requireTelegramUser(req);
    if (!ctx.telegramUser.borrowerId) {
      throw new TelegramAuthError(
        403,
        'Share your phone number with the bot to continue.',
        'PHONE_NOT_LINKED',
      );
    }
    return { ...ctx, borrowerId: ctx.telegramUser.borrowerId };
  }

  /** Maps errors thrown by Telegram route handlers to JSON responses. */
  function telegramErrorResponse(error: unknown, logLabel: string) {
    if (error instanceof TelegramAuthError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    if (error instanceof TelegramConfigError) {
      console.error(`[${logLabel}] Telegram is not configured:`, error.message);
      return NextResponse.json(
        { error: 'Telegram is not configured on the server.' },
        { status: 503 },
      );
    }
    console.error(`[${logLabel}]`, error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }

  return { requireTelegramUser, requireLinkedTelegramUser, telegramErrorResponse };
}

export type TelegramAuthScript = ReturnType<typeof telegramAuthScript>;
