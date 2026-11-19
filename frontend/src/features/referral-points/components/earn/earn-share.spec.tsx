// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/testing/render';
import type { EarnApi } from '../../lib/earn-api';
import type { MyPoints, MyReferral } from '../../types';
import { appToasts, EarnContent, type EarnShare } from './earn-page';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());
const appToast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/shared/ui/toaster', () => ({ toast: appToast, Toaster: () => null }));

const REFERRAL: MyReferral = {
  open: true,
  affiliate: { code: 'ALI123', name: 'Ali M.', status: 'ACTIVE', source: 'SELF' },
  registration: null,
  howItWorks: [],
};

const POINTS: MyPoints = {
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

/** A channel that answers from memory. */
const api: EarnApi = {
  key: 'share-test',
  referral: async () => REFERRAL,
  points: async () => POINTS,
  referredOrders: async () => ({ rows: [], total: 0 }),
  register: vi.fn(),
  validateCode: vi.fn(),
};

const share = vi.fn(async (_data: ShareData) => undefined);
const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  share.mockClear();
  writeText.mockClear();
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'clipboard');
});

async function shareCode(channel?: EarnShare) {
  renderApp(<EarnContent api={api} share={channel} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Share' }));
}

describe('sharing a referral code', () => {
  it('in the NIB app: the message says to use the code in the app', async () => {
    await shareCode();

    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        text: 'Shopping in the NIB app? Enter my code ALI123 when you place your order.',
      }),
    );
  });

  it('on the web shop: the message sends friends to the shop', async () => {
    await shareCode({ channel: 'web', link: () => 'https://shop.example/store' });

    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        text: 'Shop on Gebeya and enter my code ALI123 when you place your order.',
        url: 'https://shop.example/store',
      }),
    );
  });

  it('in Telegram: Telegram’s own share sheet, with the link to the shop in Telegram', async () => {
    const open = vi.fn(() => true);
    await shareCode({ channel: 'telegram', link: () => 'https://t.me/gebeya_bot/shop', open });

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        'Shop on Gebeya in Telegram and enter my code ALI123 when you place your order.',
        'https://t.me/gebeya_bot/shop',
      ),
    );
    expect(share).not.toHaveBeenCalled();
  });

  it('copies the message and the link where nothing can share them', async () => {
    Reflect.deleteProperty(navigator, 'share');
    await shareCode({
      channel: 'telegram',
      link: () => 'https://t.me/gebeya_bot',
      open: () => false,
    });

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'Shop on Gebeya in Telegram and enter my code ALI123 when you place your order. https://t.me/gebeya_bot',
      ),
    );
  });
});

describe('copying the referral code', () => {
  it('says "Copied" on the button, tells the customer, then goes back to Copy', async () => {
    const notify = vi.fn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderApp(<EarnContent api={api} notify={notify} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));

      await screen.findByRole('button', { name: 'Copied' });
      expect(writeText).toHaveBeenCalledWith('ALI123');
      expect(notify).toHaveBeenCalledWith({ title: 'Code copied' });
      // Screen readers hear it too.
      expect(screen.getByRole('status').textContent).toBe('Code copied');

      // About 2.5 seconds later (the clock also runs on its own here).
      await act(async () => {
        vi.advanceTimersByTime(2600);
      });
      await screen.findByRole('button', { name: 'Copy' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('says when the code couldn’t be copied, and shows it to copy by hand', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
    const notify = vi.fn();
    renderApp(<EarnContent api={api} notify={notify} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith({
        title: 'Could not copy',
        description: 'Your code is ALI123.',
        error: true,
      }),
    );
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('shows the message with the app’s toasts on the web shop and in Telegram', async () => {
    renderApp(<EarnContent api={api} notify={appToasts} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(appToast.success).toHaveBeenCalledWith('Code copied', {}));
  });
});
