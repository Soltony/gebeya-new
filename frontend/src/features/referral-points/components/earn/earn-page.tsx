'use client';

import {
  Clock,
  Coins,
  Copy,
  Gift,
  Loader2,
  PauseCircle,
  RefreshCw,
  Share2,
  ShoppingBag,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  MiniHeader,
  tabHref,
  useBorrowerId,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  Pill,
  shortDate,
  Skeleton,
  ToneIcon,
  type Tone,
} from '@/features/borrower-portal/components/mini/ui';
import {
  useMyPoints,
  useMyReferral,
  useMyReferredOrders,
  useRegisterReferral,
} from '../../hooks/use-earn';
import { miniAppEarnApi, type EarnApi } from '../../lib/earn-api';
import {
  CUSTOMER_ENTRY_LABELS,
  MY_ORDER_STATE_LABELS,
  errorMessage,
  formatCents,
  formatCount,
  formatPoints,
} from '../../lib/format';
import type { EntryType, MyReferral, MyReferredOrderState } from '../../types';

/** Clipboard API first; the textarea fallback covers super-app web views without it. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

const STATE_TONES: Record<MyReferredOrderState, Tone> = {
  WAITING: 'neutral',
  PENDING: 'blue',
  AVAILABLE: 'green',
  NOT_ELIGIBLE: 'amber',
  CANCELLED: 'neutral',
  TAKEN_BACK: 'red',
};

/** + adds to what can be spent, − takes from it; moves between balances show no sign. */
function signed(type: EntryType, points: number): { text: string; tone: string } {
  const plus =
    ['EARN_PENDING', 'RESERVE_RELEASE', 'REDEEM_REFUND'].includes(type) ||
    (type === 'ADJUST' && points > 0);
  const minus =
    ['EARN_CANCEL', 'REVERSAL', 'RESERVE'].includes(type) || (type === 'ADJUST' && points < 0);
  const n = formatCount(Math.abs(points));
  if (plus) return { text: `+${n}`, tone: 'text-emerald-700' };
  if (minus) return { text: `−${n}`, tone: 'text-stone-900' };
  return { text: n, tone: 'text-stone-500' };
}

/** Newer / older pages of a list. */
function MorePager({
  page,
  more,
  onPage,
}: Readonly<{ page: number; more: boolean; onPage: (page: number) => void }>) {
  if (page === 1 && !more) return null;
  return (
    <div className="flex justify-between p-2">
      <button
        type="button"
        className="rounded-full px-3 py-2 text-sm font-semibold text-shop-deeper disabled:opacity-40"
        disabled={page === 1}
        onClick={() => onPage(page - 1)}
      >
        Newer
      </button>
      <button
        type="button"
        className="rounded-full px-3 py-2 text-sm font-semibold text-shop-deeper disabled:opacity-40"
        disabled={!more}
        onClick={() => onPage(page + 1)}
      >
        Older
      </button>
    </div>
  );
}

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-[15px] font-semibold text-stone-900">{title}</h2>
      {children}
    </section>
  );
}

/** The wallet: what can be spent now, and what is on its way. */
function PointsCard({ api }: Readonly<{ api: EarnApi }>) {
  const points = useMyPoints(1, api);
  if (points.isLoading) return <Skeleton className="h-40 w-full rounded-3xl" />;
  if (!points.data) {
    return (
      <div className={cn(card, 'p-4 text-sm text-stone-600')}>
        {errorMessage(points.error, 'Your points could not be loaded.')}{' '}
        <button
          type="button"
          className="font-semibold text-shop-deeper"
          onClick={() => void points.refetch()}
        >
          Try again
        </button>
      </div>
    );
  }
  const p = points.data;
  return (
    <section
      aria-label="Your points"
      className="mini-rise rounded-3xl bg-stone-900 p-5 text-white shadow-lg shadow-stone-900/10"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/60">
        <Coins className="h-3.5 w-3.5" aria-hidden /> Your points
      </p>
      <p className="mt-1 text-[34px] font-extrabold leading-tight tracking-tight tabular-nums">
        {formatCount(Math.max(0, p.availablePoints))}
      </p>
      <p className="text-[13px] text-white/70">
        Worth {formatCents(p.availableValueCents)} · {p.rateText}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[13px]">
        <div>
          <p className="text-white/60">Pending</p>
          <p className="font-semibold tabular-nums">{formatPoints(p.pendingPoints)}</p>
        </div>
        <div>
          <p className="text-white/60">Held for open orders</p>
          <p className="font-semibold tabular-nums">{formatPoints(p.reservedPoints)}</p>
        </div>
      </div>
      <p className="mt-3 text-[13px] text-white/70">
        {p.redemptionEnabled
          ? `Use them at checkout for a discount (at least ${formatPoints(p.minRedemptionPoints)}).`
          : 'Paying with points at checkout will open soon.'}
      </p>
    </section>
  );
}

/** The customer's code: copy and share it. */
function CodeCard({ affiliate }: Readonly<{ affiliate: NonNullable<MyReferral['affiliate']> }>) {
  const { toast } = useToast();
  const { code } = affiliate;
  const inactive = affiliate.status !== 'ACTIVE';

  const copyCode = async () => {
    const ok = await copyText(code);
    toast(
      ok
        ? { title: 'Code copied' }
        : { title: 'Could not copy', description: `Your code is ${code}.`, variant: 'destructive' },
    );
  };
  const shareCode = async () => {
    const text = `Shopping in the NIB app? Enter my code ${code} when you place your order.`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
      }
    }
    const ok = await copyText(text);
    toast(
      ok
        ? { title: 'Message copied', description: 'Paste it in any chat to share your code.' }
        : {
            title: 'Could not share',
            description: `Your code is ${code}.`,
            variant: 'destructive',
          },
    );
  };

  return (
    <section aria-label="Your code" className={cn(card, 'mini-rise p-5')}>
      <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
        Your referral code
      </p>
      <p className="mt-1 break-all font-mono text-[30px] font-bold leading-tight tracking-[0.12em] text-stone-900">
        {code}
      </p>
      {inactive ? (
        <p className="mt-2 flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-[13px] text-amber-900 ring-1 ring-inset ring-amber-600/20">
          <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Your code is paused, so it can’t be used on orders right now. Points you already have stay
          yours.
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void copyCode()} className={btn.outline}>
          <Copy className="h-4 w-4" aria-hidden /> Copy
        </button>
        <button
          type="button"
          onClick={() => void shareCode()}
          disabled={inactive}
          className={cn(btn.primary, 'px-3')}
        >
          <Share2 className="h-4 w-4" aria-hidden /> Share
        </button>
      </div>
    </section>
  );
}

/** Not an affiliate yet: get a code, or why not yet. */
function GetCodeCard({ referral, api }: Readonly<{ referral: MyReferral; api: EarnApi }>) {
  const { toast } = useToast();
  const register = useRegisterReferral(api);
  const reasons = referral.registration?.reasons ?? [];
  const eligible = referral.open && !!referral.registration?.eligible;

  return (
    <section className={cn(card, 'mini-rise p-5 text-center')}>
      <ToneIcon tone="brand" className="mx-auto h-14 w-14">
        <Gift className="h-7 w-7" />
      </ToneIcon>
      <h2 className="mt-3 text-lg font-bold text-stone-900">Share your code, earn points</h2>
      <p className="mt-1 text-sm text-stone-600">
        Friends enter your code when they place an order. When it’s delivered and paid, you earn
        points to spend in the shop.
      </p>
      {eligible ? (
        <button
          type="button"
          onClick={() =>
            register.mutate(undefined, {
              onSuccess: (result) =>
                toast({
                  title: 'Your code is ready',
                  description: `Share ${result.code} with your friends.`,
                }),
              onError: (e) =>
                toast({
                  title: 'Could not get your code',
                  description: errorMessage(e, 'Please try again.'),
                  variant: 'destructive',
                }),
            })
          }
          disabled={register.isPending}
          className={cn(btn.primary, 'mt-4 w-full')}
        >
          {register.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Get my code'}
        </button>
      ) : (
        <ul className="mt-4 space-y-2 rounded-2xl bg-amber-50 p-4 text-left text-sm text-amber-900 ring-1 ring-inset ring-amber-600/20">
          {(reasons.length
            ? reasons
            : ['Invites are not open right now. Please check again later.']
          ).map((reason) => (
            <li key={reason} className="flex gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReferredOrders({ api }: Readonly<{ api: EarnApi }>) {
  const [page, setPage] = useState(1);
  const orders = useMyReferredOrders(page, api);
  if (orders.isLoading) return <Skeleton className="h-24 w-full rounded-3xl" />;
  const rows = orders.data?.rows ?? [];
  if (!rows.length) {
    return (
      <p className={cn(card, 'p-4 text-sm text-stone-600')}>
        No orders with your code yet. Share it, and the orders show up here.
      </p>
    );
  }
  const more = (orders.data?.total ?? 0) > page * 20;
  return (
    <div className={cn(card, 'divide-y divide-stone-100')}>
      {rows.map((o) => (
        <div key={`${o.reference}-${o.placedAt}`} className="flex items-start gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-stone-900">
              Order {o.reference}
              <Pill tone={STATE_TONES[o.state]}>{MY_ORDER_STATE_LABELS[o.state]}</Pill>
            </p>
            <p className="mt-0.5 text-[13px] text-stone-500">
              {shortDate(o.placedAt)} · {o.note}
              {o.availableOn ? ` Available ${shortDate(o.availableOn)}.` : ''}
            </p>
          </div>
          {o.points != null ? (
            <p className="shrink-0 text-[15px] font-bold tabular-nums text-stone-900">
              {formatCount(o.points)}
            </p>
          ) : null}
        </div>
      ))}
      <MorePager page={page} more={more} onPage={setPage} />
    </div>
  );
}

function History({ api }: Readonly<{ api: EarnApi }>) {
  const [page, setPage] = useState(1);
  const points = useMyPoints(page, api);
  const rows = points.data?.history.rows ?? [];
  if (points.isLoading) return <Skeleton className="h-24 w-full rounded-3xl" />;
  if (!rows.length) {
    return <p className={cn(card, 'p-4 text-sm text-stone-600')}>Nothing yet.</p>;
  }
  const more = (points.data?.history.total ?? 0) > page * 20;
  return (
    <div className={cn(card, 'divide-y divide-stone-100')}>
      {rows.map((t) => {
        const amount = signed(t.type, t.points);
        return (
          <div key={t.reference} className="flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium text-stone-900">
                {CUSTOMER_ENTRY_LABELS[t.type]}
              </p>
              <p className="text-[13px] text-stone-500">
                {shortDate(t.createdAt)}
                {t.birrCents ? ` · ${formatCents(t.birrCents)}` : ''}
              </p>
            </div>
            <p className={cn('shrink-0 text-[15px] font-bold tabular-nums', amount.tone)}>
              {amount.text}
            </p>
          </div>
        );
      })}
      <MorePager page={page} more={more} onPage={setPage} />
    </div>
  );
}

/**
 * The customer's points, their referral code and what it earned: the body of
 * the Earn page on every channel (the mini app, the web shop, Telegram).
 */
export function EarnContent({ api, className }: Readonly<{ api: EarnApi; className?: string }>) {
  const referral = useMyReferral(api);

  return (
    <div className={cn('space-y-6', className)}>
      <PointsCard api={api} />

      {referral.isLoading ? (
        <Skeleton className="h-40 w-full rounded-3xl" />
      ) : !referral.data ? (
        <EmptyState
          tone="red"
          icon={<RefreshCw className="h-8 w-8" />}
          title="Couldn’t load your referral code"
          text={errorMessage(referral.error, 'Please try again.')}
          action={
            <button
              type="button"
              className={cn(btn.primary, 'w-full')}
              onClick={() => void referral.refetch()}
            >
              Try again
            </button>
          }
        />
      ) : (
        <>
          {referral.data.affiliate ? (
            <CodeCard affiliate={referral.data.affiliate} />
          ) : (
            <GetCodeCard referral={referral.data} api={api} />
          )}

          {referral.data.howItWorks.length ? (
            <Section title="How it works">
              <ul className={cn(card, 'space-y-2 p-4 text-sm text-stone-700')}>
                {referral.data.howItWorks.map((line) => (
                  <li key={line} className="flex gap-2">
                    <ShoppingBag className="mt-0.5 h-4 w-4 shrink-0 text-shop-deeper" aria-hidden />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {referral.data.affiliate ? (
            <Section title="Orders with your code">
              <ReferredOrders api={api} />
            </Section>
          ) : null}
        </>
      )}

      <Section title="Points history">
        <History api={api} />
      </Section>
    </div>
  );
}

/** The mini app's Earn page. */
export function EarnPage() {
  const borrowerId = useBorrowerId();
  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader back={tabHref.shop(borrowerId)} title="Earn" subtitle="Points and referrals" />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-10 pt-4">
        <EarnContent api={miniAppEarnApi} />
      </main>
    </div>
  );
}
