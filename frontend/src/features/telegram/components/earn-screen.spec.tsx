// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMessages } from '@/infrastructure/i18n/messages';
import { renderApp } from '@/testing/render';

const telegram = vi.hoisted(() => ({
  api: vi.fn(),
  me: {
    firstName: 'Abebe',
    phoneLinked: true,
    phoneMasked: '2519****0002',
    canMessage: true,
    startPath: '',
    shareLink: 'https://t.me/gebeya_bot/shop' as string | null,
  },
  linkPhone: vi.fn(),
  tap: vi.fn(),
  haptic: vi.fn(),
  webApp: { openTelegramLink: vi.fn() } as { openTelegramLink: (url: string) => void } | null,
}));

vi.mock('next/navigation', () => ({ usePathname: () => '/tg/earn' }));
vi.mock('@/features/telegram/components/telegram-provider', () => ({
  useTelegram: () => telegram,
}));
vi.mock('@/features/telegram/components/use-telegram-buttons', () => ({
  useBackButton: () => false,
  useMainButton: () => false,
}));

const { EarnScreen } = await import('./earn-screen');

const POINTS = {
  pendingPoints: 0,
  availablePoints: 1200,
  reservedPoints: 0,
  totalEarned: 1200,
  totalRedeemed: 0,
  totalReversed: 0,
  availableValueCents: 12_000,
  pendingValueCents: 0,
  rateText: '10 points = 1 ETB',
  redemptionEnabled: true,
  minRedemptionPoints: 100,
  history: { rows: [], total: 0 },
};

beforeEach(() => {
  telegram.me.phoneLinked = true;
  telegram.me.shareLink = 'https://t.me/gebeya_bot/shop';
  telegram.webApp = { openTelegramLink: vi.fn() };
  telegram.api.mockReset();
  telegram.api.mockImplementation(async (path: string) => {
    if (path === '/api/tg/earn')
      return {
        referral: {
          open: true,
          affiliate: { code: 'ALI123', name: 'Abebe', status: 'ACTIVE', source: 'SELF' },
          registration: null,
          howItWorks: [],
        },
      };
    if (path.startsWith('/api/tg/earn/points')) return POINTS;
    if (path.startsWith('/api/tg/earn/orders')) return { rows: [], total: 0 };
    throw new Error(`unexpected ${path}`);
  });
});

describe('the Telegram Earn tab', () => {
  it('shows the same wallet and code, and shares through Telegram’s share sheet', async () => {
    renderApp(<EarnScreen />);

    await screen.findByText('ALI123');
    expect(screen.getByText('1,200')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(telegram.webApp!.openTelegramLink).toHaveBeenCalledTimes(1));
    const url = new URL(vi.mocked(telegram.webApp!.openTelegramLink).mock.calls[0]![0]);
    expect(url.origin + url.pathname).toBe('https://t.me/share/url');
    expect(url.searchParams.get('url')).toBe('https://t.me/gebeya_bot/shop');
    expect(url.searchParams.get('text')).toBe(
      'Shop on Gebeya in Telegram and enter my code ALI123 when you place your order.',
    );
  });

  it('copies the code with a Copied button and a haptic tap', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp(<EarnScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));

    await screen.findByRole('button', { name: 'Copied' });
    expect(writeText).toHaveBeenCalledWith('ALI123');
    expect(telegram.haptic).toHaveBeenCalledWith('success');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('asks for the phone number first, without reading points', async () => {
    telegram.me.phoneLinked = false;
    renderApp(<EarnScreen />);

    await screen.findByText('Link your phone number');
    expect(screen.getByRole('button', { name: 'Share phone number' })).toBeTruthy();
    expect(telegram.api).not.toHaveBeenCalled();
  });

  it('names its tabs in the customer’s language', async () => {
    const messages = await loadMessages('am');
    render(
      <NextIntlClientProvider locale="am" messages={messages} timeZone="UTC">
        <QueryClientProvider client={new QueryClient()}>
          <EarnScreen />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const tabs = within(screen.getByRole('navigation'));
    expect(tabs.getByText('ሱቅ')).toBeTruthy();
    expect(tabs.getByText('የእኔ ትዕዛዞች')).toBeTruthy();
    expect(tabs.getByText('ያግኙ')).toBeTruthy();
    expect(tabs.queryByText('My orders')).toBeNull();
  });
});
