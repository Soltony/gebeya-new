/* Moved from gebeya/src/app/api/telegram/webhook/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { timingSafeEqual } from 'node:crypto';
import { TelegramConfigError } from '#modules/telegram/infrastructure/scripts/config.script.js';
import { telegramConfigScript } from '#modules/telegram/infrastructure/scripts/config.script.js';
import { telegramBotScript } from '#modules/telegram/infrastructure/scripts/bot.script.js';
import type { TelegramUpdate } from '#modules/telegram/infrastructure/scripts/bot-api.script.js';
import type { BotEarn } from '#modules/telegram/infrastructure/scripts/messages.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** POST /api/telegram/webhook — Telegram bot updates (secret token header). */
export function telegramWebhookRoute(deps: ScriptDeps, earn?: BotEarn) {
  const { console } = deps;
  const { getUpdateMode, getWebhookSecret, isTelegramEnabled } = telegramConfigScript(deps);
  const { handleTelegramUpdate } = telegramBotScript(deps, earn);
  /**
   * POST /api/telegram/webhook
   *
   * Receives bot updates when TELEGRAM_UPDATE_MODE=webhook. Telegram proves the
   * request is genuine by echoing the secret_token given to setWebhook in the
   * X-Telegram-Bot-Api-Secret-Token header (see scripts/telegram-setup.ts).
   */
  function secretMatches(received: string | null, expected: string) {
    if (!received) return false;
    const a = Buffer.from(received);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async function POST(req: NextRequest) {
    let expectedSecret: string;
    try {
      if (!isTelegramEnabled() || getUpdateMode() !== 'webhook') {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }
      expectedSecret = getWebhookSecret();
    } catch (error) {
      if (error instanceof TelegramConfigError) {
        console.error('[telegram/webhook] misconfigured:', error.message);
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }
      throw error;
    }

    if (!secretMatches(req.headers.get('x-telegram-bot-api-secret-token'), expectedSecret)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let update: TelegramUpdate;
    try {
      update = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    try {
      await handleTelegramUpdate(update);
    } catch (error) {
      // Acknowledge anyway: a non-2xx makes Telegram redeliver the same update
      // repeatedly and hold back newer ones behind it.
      console.error('[telegram/webhook] update handling failed', {
        updateId: update?.update_id,
        error,
      });
    }

    return NextResponse.json({ ok: true });
  }

  return { POST };
}

export type TelegramWebhookRoute = ReturnType<typeof telegramWebhookRoute>;
