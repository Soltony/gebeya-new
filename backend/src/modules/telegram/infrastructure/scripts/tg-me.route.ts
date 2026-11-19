/* Moved from gebeya/src/app/api/tg/me/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import { telegramBotScript } from '#modules/telegram/infrastructure/scripts/bot.script.js';
import { telegramConfigScript } from '#modules/telegram/infrastructure/scripts/config.script.js';
import { maskPhone } from '#modules/telegram/domain/phone.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/tg/me — the Telegram user and their link to a borrower. */
export function tgMeRoute(deps: ScriptDeps) {
  const { requireTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { startParamToPath } = telegramBotScript(deps);
  const { buildMiniAppDeepLink } = telegramConfigScript(deps);
  /**
   * GET /api/tg/me
   *
   * The Mini App's identity check. Also tells the app whether the phone is
   * linked yet (polled after requestContact while the bot processes the contact)
   * and which screen a start_param deep link should open.
   */
  async function GET(req: NextRequest) {
    try {
      const { telegramUser, startParam } = await requireTelegramUser(req);
      return NextResponse.json({
        firstName: telegramUser.firstName,
        phoneLinked: Boolean(telegramUser.borrowerId),
        phoneMasked: telegramUser.borrowerId ? maskPhone(telegramUser.borrowerId) : null,
        canMessage: Boolean(telegramUser.chatId) && !telegramUser.botBlockedAt,
        startPath: startParamToPath(startParam),
        // The link that opens the shop in Telegram (shared with a referral
        // code); null until the bot's username is configured.
        shareLink: buildMiniAppDeepLink(),
      });
    } catch (error) {
      return telegramErrorResponse(error, 'api/tg/me');
    }
  }

  return { GET };
}

export type TgMeRoute = ReturnType<typeof tgMeRoute>;
