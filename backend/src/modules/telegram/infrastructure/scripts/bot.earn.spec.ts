import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import type { TelegramUpdate } from './bot-api.script.js';
import type { BotEarn, EarnOverview } from './messages.script.js';

// The bot's replies, as sent to Telegram.
const sent: Array<Record<string, any>> = [];
let linkedPhone: string | null = '251911000001';

vi.mock('#modules/telegram/infrastructure/scripts/bot-api.script.js', () => ({
  telegramBotApiScript: () => ({
    sendMessage: vi.fn(async (message: Record<string, any>) => {
      sent.push(message);
    }),
    escapeHtml: (value: string) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  }),
}));
vi.mock('#modules/telegram/infrastructure/scripts/identity.script.js', () => ({
  telegramIdentityScript: () => ({
    upsertTelegramUser: vi.fn(async () => ({ telegramUserId: '42', borrowerId: linkedPhone })),
    linkTelegramPhone: vi.fn(),
    setBotBlocked: vi.fn(),
  }),
}));

const { telegramBotScript } = await import('./bot.script.js');

const MINI_APP = 'https://shop.example/tg';
const previousUrl = process.env.TELEGRAM_MINIAPP_URL;
beforeAll(() => {
  process.env.TELEGRAM_MINIAPP_URL = MINI_APP;
});
afterAll(() => {
  if (previousUrl === undefined) delete process.env.TELEGRAM_MINIAPP_URL;
  else process.env.TELEGRAM_MINIAPP_URL = previousUrl;
});
beforeEach(() => {
  sent.length = 0;
  linkedPhone = '251911000001';
});

function overview(over: Partial<EarnOverview['referral']> = {}, points = {}): EarnOverview {
  return {
    points: {
      availablePoints: 1250,
      pendingPoints: 100,
      reservedPoints: 0,
      availableValueCents: 12_500,
      rateText: '10 points = 1 ETB',
      redemptionEnabled: true,
      minRedemptionPoints: 100,
      ...points,
    },
    referral: {
      open: true,
      affiliate: { code: 'ALI123', status: 'ACTIVE' },
      registration: null,
      ...over,
    },
  };
}

function message(text: string): TelegramUpdate {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      date: 0,
      text,
      chat: { id: 7, type: 'private' },
      from: { id: 42, is_bot: false, first_name: 'Abebe' },
    },
  } as TelegramUpdate;
}

function botWith(result: EarnOverview | Error) {
  const earn: BotEarn = {
    overview: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  };
  return { earn, bot: telegramBotScript(fakeScriptDeps(), earn) };
}

/** The Mini App button of a reply. */
const button = (reply: Record<string, any>) => reply.reply_markup.inline_keyboard[0][0];

describe('the bot’s /earn', () => {
  it('shows the points, their value and the referral code, with a button to the Earn tab', async () => {
    const { earn, bot } = botWith(overview());

    await bot.handleTelegramUpdate(message('/earn'));

    expect(earn.overview).toHaveBeenCalledWith('251911000001');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.parse_mode).toBe('HTML');
    expect(sent[0]!.text).toContain('Points: <b>1,250</b> (worth 125.00 ETB · 10 points = 1 ETB)');
    expect(sent[0]!.text).toContain('Pending: 100 · Held for open orders: 0');
    expect(sent[0]!.text).toContain('at least 100 points');
    expect(sent[0]!.text).toContain('Your referral code: <code>ALI123</code>');
    expect(button(sent[0]!)).toEqual({
      text: '🎁 Open Earn',
      web_app: { url: `${MINI_APP}/earn` },
    });
  });

  it('answers /points the same way', async () => {
    const { bot } = botWith(overview());

    await bot.handleTelegramUpdate(message('/points'));

    expect(sent[0]!.text).toContain('Your referral code: <code>ALI123</code>');
  });

  it('says a paused code is paused, and points can’t be spent before checkout opens', async () => {
    const { bot } = botWith(
      overview(
        { affiliate: { code: 'ALI123', status: 'INACTIVE' } },
        { redemptionEnabled: false, pendingPoints: 0 },
      ),
    );

    await bot.handleTelegramUpdate(message('/earn'));

    expect(sent[0]!.text).toContain('Your code is paused');
    expect(sent[0]!.text).toContain('Paying with points at checkout will open soon.');
    expect(sent[0]!.text).not.toContain('Pending:');
  });

  it('points a customer without a code to the app when they can get one', async () => {
    const { bot } = botWith(
      overview({ affiliate: null, registration: { eligible: true, reasons: [] } }),
    );

    await bot.handleTelegramUpdate(message('/earn'));

    expect(sent[0]!.text).toContain('Get your referral code in the app');
  });

  it('lists why a customer can’t get a code yet, escaped for Telegram', async () => {
    const { bot } = botWith(
      overview({
        affiliate: null,
        registration: { eligible: false, reasons: ['Repay <2> loans first.'] },
      }),
    );

    await bot.handleTelegramUpdate(message('/earn'));

    expect(sent[0]!.text).toContain('• Repay &lt;2&gt; loans first.');
  });

  it('says invites are not open when the program is closed', async () => {
    const { bot } = botWith(overview({ open: false, affiliate: null, registration: null }));

    await bot.handleTelegramUpdate(message('/earn'));

    expect(sent[0]!.text).toContain('Invites are not open right now.');
  });

  it('asks for the phone number first, without reading any points', async () => {
    linkedPhone = null;
    const { earn, bot } = botWith(overview());

    await bot.handleTelegramUpdate(message('/earn'));

    expect(earn.overview).not.toHaveBeenCalled();
    expect(sent[0]!.text).toContain('please share your phone number');
    expect(sent[0]!.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });

  it('still offers the Earn tab when the points can’t be read', async () => {
    const { bot } = botWith(new Error('database down'));

    await bot.handleTelegramUpdate(message('/earn'));

    expect(sent[0]!.text).toBe(
      "Your points couldn't be loaded right now. Open the Earn tab to see them.",
    );
    expect(button(sent[0]!).web_app.url).toBe(`${MINI_APP}/earn`);
  });

  it('lists /earn in the help', async () => {
    const { bot } = botWith(overview());

    await bot.handleTelegramUpdate(message('/help'));

    expect(sent[0]!.text).toContain('/earn — your points and referral code');
  });

  it('opens the Earn tab from a start link (t.me/<bot>?start=earn or ?startapp=earn)', () => {
    const { bot } = botWith(overview());

    expect(bot.startParamToPath('earn')).toBe('/earn');
    expect(bot.startParamToPath('item_abc')).toBe('/items/abc');
    expect(bot.startParamToPath('earnings')).toBe('');
  });
});
