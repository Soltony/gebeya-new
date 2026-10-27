/* Moved from gebeya/src/lib/telegram/bot.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import type {
  TelegramMessage,
  TelegramUpdate,
} from '#modules/telegram/infrastructure/scripts/bot-api.script.js';
import { telegramBotApiScript } from '#modules/telegram/infrastructure/scripts/bot-api.script.js';
import { telegramIdentityScript } from '#modules/telegram/infrastructure/scripts/identity.script.js';
import {
  askForPhoneText,
  phoneMismatchText,
  shareContactKeyboard,
  unsupportedPhoneText,
} from '#modules/telegram/infrastructure/scripts/messages.script.js';
import { telegramMessagesScript } from '#modules/telegram/infrastructure/scripts/messages.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { maskPhone } from '#modules/telegram/domain/phone.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** Bot update handling (/start, contact sharing, order list). */
export function telegramBotScript(deps: ScriptDeps) {
  const { sendMessage } = telegramBotApiScript(deps);
  const { linkTelegramPhone, setBotBlocked, upsertTelegramUser } = telegramIdentityScript(deps);
  const { helpText, openAppKeyboard, phoneLinkedText, recentOrdersText, welcomeText } =
    telegramMessagesScript(deps);
  const { listTelegramOrders } = telegramOrdersScript(deps);
  /**
   * Handles one Telegram update. Used by both the webhook route and the polling
   * worker, so behaviour is identical whichever delivery mode is configured.
   */

  /** /start payloads and Mini App start_params share this format: item_<id> or order_<id>. */
  function startParamToPath(param: string | null | undefined): string {
    const match = /^(item|order)_([A-Za-z0-9-]{1,60})$/.exec(param || '');
    if (!match) return '';
    return match[1] === 'item' ? `/items/${match[2]}` : `/orders/${match[2]}`;
  }

  function parseCommand(text: string): { command: string; payload: string } | null {
    const match = /^\/([a-z]+)(?:@\w+)?(?:\s+(.+))?$/i.exec(text.trim());
    return match ? { command: match[1]!.toLowerCase(), payload: (match[2] || '').trim() } : null;
  }

  async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
    if (update.my_chat_member) {
      const { chat, new_chat_member } = update.my_chat_member;
      if (chat.type === 'private') {
        await setBotBlocked(String(chat.id), new_chat_member.status === 'kicked');
      }
      return;
    }

    const message = update.message;
    // The bot only serves customers in private chats; group messages are ignored.
    if (!message?.from || message.from.is_bot || message.chat.type !== 'private') return;

    const telegramUser = await upsertTelegramUser(message.from, { chatId: message.chat.id });

    if (message.contact) {
      await handleContact(message, telegramUser.telegramUserId);
      return;
    }

    const command = parseCommand(message.text || '');
    const chatId = message.chat.id;
    const linked = Boolean(telegramUser.borrowerId);

    switch (command?.command) {
      case 'start': {
        const path = startParamToPath(command.payload);
        await sendMessage({
          chat_id: chatId,
          text: welcomeText(message.from.first_name),
          parse_mode: 'HTML',
          reply_markup: openAppKeyboard(path ? '🛍 Open in Gebeya' : undefined, path),
        });
        if (!linked) {
          await sendMessage({
            chat_id: chatId,
            text: askForPhoneText,
            reply_markup: shareContactKeyboard,
          });
        }
        return;
      }
      case 'shop':
        await sendMessage({
          chat_id: chatId,
          text: 'Tap below to browse the shop.',
          reply_markup: openAppKeyboard(),
        });
        return;
      case 'orders': {
        if (!telegramUser.borrowerId) {
          await sendMessage({
            chat_id: chatId,
            text: askForPhoneText,
            reply_markup: shareContactKeyboard,
          });
          return;
        }
        const orders = await listTelegramOrders(telegramUser.borrowerId, 5);
        await sendMessage({
          chat_id: chatId,
          text: recentOrdersText(orders),
          parse_mode: 'HTML',
          reply_markup: openAppKeyboard('View all orders', '/orders'),
        });
        return;
      }
      case 'phone':
        await sendMessage({
          chat_id: chatId,
          text: linked
            ? `Your linked number is ${maskPhone(telegramUser.borrowerId!)}. Share a contact again to change it.`
            : askForPhoneText,
          reply_markup: shareContactKeyboard,
        });
        return;
      default:
        await sendMessage({
          chat_id: chatId,
          text: helpText(),
          parse_mode: 'HTML',
          reply_markup: openAppKeyboard(),
        });
    }
  }

  async function handleContact(message: TelegramMessage, telegramUserId: string) {
    const chatId = message.chat.id;
    const contact = message.contact!;

    // Telegram sets contact.user_id when the user shares their own account's
    // number; a forwarded or typed contact would let anyone claim any phone.
    if (contact.user_id !== message.from!.id) {
      await sendMessage({
        chat_id: chatId,
        text: phoneMismatchText,
        parse_mode: 'HTML',
        reply_markup: shareContactKeyboard,
      });
      return;
    }

    const result = await linkTelegramPhone(telegramUserId, contact.phone_number);
    if (!result.ok) {
      await sendMessage({
        chat_id: chatId,
        text: unsupportedPhoneText,
        reply_markup: { remove_keyboard: true },
      });
      return;
    }

    await sendMessage({
      chat_id: chatId,
      text: phoneLinkedText(maskPhone(result.borrowerId)),
      parse_mode: 'HTML',
      reply_markup: { remove_keyboard: true },
    });
  }

  return { startParamToPath, handleTelegramUpdate };
}

export type TelegramBotScript = ReturnType<typeof telegramBotScript>;
