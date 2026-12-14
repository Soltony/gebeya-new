'use client';

import { useLocale, useTranslations } from 'next-intl';
import {
  Check,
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
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { toast as appToast } from '@/shared/ui/toaster';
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
import { describeForCustomer } from '../../lib/describe';
import {
  codeLabel,
  errorMessage,
  formatCents,
  formatCount,
  formatPoints,
  localRateText,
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
  const tr = useTranslations('referralPoints.earnPage');
  if (page === 1 && !more) return null;
  return (
    <div className="flex justify-between p-2">
      <button
        type="button"
        className="rounded-full px-3 py-2 text-sm font-semibold text-shop-deeper disabled:opacity-40"
        disabled={page === 1}
        onClick={() => onPage(page - 1)}
      >
        {tr('newer')}
      </button>
      <button
        type="button"
        className="rounded-full px-3 py-2 text-sm font-semibold text-shop-deeper disabled:opacity-40"
        disabled={!more}
        onClick={() => onPage(page + 1)}
      >
        {tr('older')}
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
  const tLabels = useTranslations('referralPoints.labels');
  const tr = useTranslations('referralPoints.earnPage');
  const points = useMyPoints(1, api);
  if (points.isLoading) return <Skeleton className="h-40 w-full rounded-3xl" />;
  if (!points.data) {
    return (
      <div className={cn(card, 'p-4 text-sm text-stone-600')}>
        {errorMessage(points.error, tr('pointsCouldNotLoad'))}{' '}
        <button
          type="button"
          className="font-semibold text-shop-deeper"
          onClick={() => void points.refetch()}
        >
          {tr('tryAgain')}
        </button>
      </div>
    );
  }
  const p = points.data;
  return (
    <section
      aria-label={tr('yourPoints')}
      className="mini-rise rounded-3xl bg-stone-900 p-5 text-white shadow-lg shadow-stone-900/10"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/60">
        <Coins className="h-3.5 w-3.5" aria-hidden /> {tr('yourPoints')}
      </p>
      <p className="mt-1 text-[34px] font-extrabold leading-tight tracking-tight tabular-nums">
        {formatCount(Math.max(0, p.availablePoints))}
      </p>
      <p className="text-[13px] text-white/70">
        {tr('worth', {
          availableValueCents: formatCents(p.availableValueCents),
          rateText: localRateText(p.rateText, tLabels),
        })}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[13px]">
        <div>
          <p className="text-white/60">{tr('pending')}</p>
          <p className="font-semibold tabular-nums">{formatPoints(p.pendingPoints, tLabels)}</p>
        </div>
        <div>
          <p className="text-white/60">{tr('heldForOpenOrders')}</p>
          <p className="font-semibold tabular-nums">{formatPoints(p.reservedPoints, tLabels)}</p>
        </div>
      </div>
      <p className="mt-3 text-[13px] text-white/70">
        {p.redemptionEnabled
          ? tr('useThemAtCheckout', {
              minRedemptionPoints: formatPoints(p.minRedemptionPoints, tLabels),
            })
          : tr('payingWithPointsAt')}
      </p>
    </section>
  );
}

/**
 * How a channel shares the customer's code. The NIB app has no link to share;
 * the web shop and Telegram send friends to where they shop, Telegram through
 * its own share sheet.
 */
export interface EarnShare {
  channel: 'web' | 'telegram';
  /** Where friends shop (read when sharing); null when there is no link. */
  link: () => string | null;
  /** The channel's own share sheet; false when it can't open (then the browser's, or a copy). */
  open?: (text: string, link: string) => boolean;
}

/** A message confirming what the customer did, or why it didn't work. */
export interface EarnMessage {
  title: string;
  description?: string;
  error?: boolean;
}

/**
 * How a channel shows the Earn page's messages. The NIB app has its own toasts
 * (the default); the web shop and Telegram pass `appToasts`, the toasts
 * mounted on their pages.
 */
export type EarnNotify = (message: EarnMessage) => void;

/** The application's toasts (mounted on every page). */
export const appToasts: EarnNotify = ({ title, description, error }) => {
  if (error) appToast.error(title, { description });
  else appToast.success(title, { description });
};

/** The channel's messages, or the NIB app's toasts. */
function useNotify(notify?: EarnNotify): EarnNotify {
  const { toast } = useToast();
  return (
    notify ??
    (({ title, description, error }) =>
      toast({ title, description, variant: error ? 'destructive' : undefined }))
  );
}

/** How long a button says "Copied" after it worked. */
const COPIED_MS = 2500;

/** The customer's code: copy and share it. */
function CodeCard({
  affiliate,
  share,
  notify,
}: Readonly<{
  affiliate: NonNullable<MyReferral['affiliate']>;
  share?: EarnShare;
  notify?: EarnNotify;
}>) {
  const tr = useTranslations('referralPoints.earnPage');
  const say = useNotify(notify);
  const { code } = affiliate;
  const inactive = affiliate.status !== 'ACTIVE';
  // The button itself says it worked for a moment, wherever the messages show.
  const [copied, setCopied] = useState<'code' | 'message' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyCode = async () => {
    if (await copyText(code)) {
      setCopied('code');
      say({ title: tr('codeCopied') });
    } else {
      say({ title: tr('couldNotCopy'), description: tr('yourCodeIs', { code }), error: true });
    }
  };
  const shareCode = async () => {
    const link = share?.link() ?? null;
    const text = !share
      ? tr('shareText', { code })
      : share.channel === 'telegram'
        ? tr('shareTextTelegram', { code })
        : tr('shareTextWeb', { code });
    if (link && share?.open?.(text, link)) return;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(link ? { text, url: link } : { text });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
      }
    }
    if (await copyText(link ? `${text} ${link}` : text)) {
      setCopied('message');
      say({ title: tr('messageCopied'), description: tr('pasteItInAny') });
    } else {
      say({ title: tr('couldNotShare'), description: tr('yourCodeIs', { code }), error: true });
    }
  };

  return (
    <section aria-label={tr('yourCode')} className={cn(card, 'mini-rise p-5')}>
      <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
        {tr('yourReferralCode')}
      </p>
      <p className="mt-1 break-all font-mono text-[30px] font-bold leading-tight tracking-[0.12em] text-stone-900">
        {code}
      </p>
      {inactive ? (
        <p className="mt-2 flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-[13px] text-amber-900 ring-1 ring-inset ring-amber-600/20">
          <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {tr('yourCodeIsPaused')}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void copyCode()}
          className={cn(
            btn.outline,
            'transition-colors',
            copied === 'code' && 'border-emerald-600/40 bg-emerald-50 text-emerald-800',
          )}
        >
          {copied === 'code' ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Copy className="h-4 w-4" aria-hidden />
          )}{' '}
          {copied === 'code' ? tr('copied') : tr('copy')}
        </button>
        <button
          type="button"
          onClick={() => void shareCode()}
          disabled={inactive}
          className={cn(btn.primary, 'px-3')}
        >
          {copied === 'message' ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Share2 className="h-4 w-4" aria-hidden />
          )}{' '}
          {copied === 'message' ? tr('copied') : tr('share')}
        </button>
      </div>
      {/* Read out by screen readers when a copy worked. */}
      <p role="status" className="sr-only">
        {copied === 'code' ? tr('codeCopied') : copied === 'message' ? tr('messageCopied') : ''}
      </p>
    </section>
  );
}

/** Not an affiliate yet: get a code, or why not yet. */
function GetCodeCard({
  referral,
  api,
  notify,
}: Readonly<{ referral: MyReferral; api: EarnApi; notify?: EarnNotify }>) {
  const tr = useTranslations('referralPoints.earnPage');
  const say = useNotify(notify);
  const register = useRegisterReferral(api);
  const reasons = referral.registration?.reasons ?? [];
  const eligible = referral.open && !!referral.registration?.eligible;

  return (
    <section className={cn(card, 'mini-rise p-5 text-center')}>
      <ToneIcon tone="brand" className="mx-auto h-14 w-14">
        <Gift className="h-7 w-7" />
      </ToneIcon>
      <h2 className="mt-3 text-lg font-bold text-stone-900">{tr('shareYourCodeEarn')}</h2>
      <p className="mt-1 text-sm text-stone-600">{tr('friendsEnterYourCode')}</p>
      {eligible ? (
        <button
          type="button"
          onClick={() =>
            register.mutate(undefined, {
              onSuccess: (result) =>
                say({
                  title: tr('yourCodeIsReady'),
                  description: tr('shareWithYourFriends', { code: result.code }),
                }),
              onError: (e) =>
                say({
                  title: tr('couldNotGetYour'),
                  description: errorMessage(e, tr('pleaseTryAgain')),
                  error: true,
                }),
            })
          }
          disabled={register.isPending}
          className={cn(btn.primary, 'mt-4 w-full')}
        >
          {register.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : tr('getMyCode')}
        </button>
      ) : (
        <ul className="mt-4 space-y-2 rounded-2xl bg-amber-50 p-4 text-left text-sm text-amber-900 ring-1 ring-inset ring-amber-600/20">
          {(reasons.length ? reasons : [tr('invitesNotOpen')]).map((reason) => (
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
  const locale = useLocale();
  const tLabels = useTranslations('referralPoints.labels');
  const tr = useTranslations('referralPoints.earnPage');
  const [page, setPage] = useState(1);
  const orders = useMyReferredOrders(page, api);
  if (orders.isLoading) return <Skeleton className="h-24 w-full rounded-3xl" />;
  const rows = orders.data?.rows ?? [];
  if (!rows.length) {
    return <p className={cn(card, 'p-4 text-sm text-stone-600')}>{tr('noOrdersWithYour')}</p>;
  }
  const more = (orders.data?.total ?? 0) > page * 20;
  return (
    <div className={cn(card, 'divide-y divide-stone-100')}>
      {rows.map((o) => (
        <div key={`${o.reference}-${o.placedAt}`} className="flex items-start gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-stone-900">
              {tr('order', { reference: o.reference })}
              <Pill tone={STATE_TONES[o.state]}>{codeLabel(tLabels, 'myOrderState', o.state)}</Pill>
            </p>
            <p className="mt-0.5 text-[13px] text-stone-500">
              {shortDate(o.placedAt, locale)} · {o.note}
              {o.availableOn
                ? tr('available', { availableOn: shortDate(o.availableOn, locale) })
                : ''}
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
  const locale = useLocale();
  const tLabels = useTranslations('referralPoints.labels');
  const tr = useTranslations('referralPoints.earnPage');
  const [page, setPage] = useState(1);
  const points = useMyPoints(page, api);
  const rows = points.data?.history.rows ?? [];
  if (points.isLoading) return <Skeleton className="h-24 w-full rounded-3xl" />;
  if (!rows.length) {
    return <p className={cn(card, 'p-4 text-sm text-stone-600')}>{tr('nothingYet')}</p>;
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
                {codeLabel(tLabels, 'customerEntry', t.type)}
              </p>
              <p className="text-[13px] text-stone-500">
                {shortDate(t.createdAt, locale)}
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
export function EarnContent({
  api,
  share,
  notify,
  className,
}: Readonly<{ api: EarnApi; share?: EarnShare; notify?: EarnNotify; className?: string }>) {
  const tr = useTranslations('referralPoints.earnPage');
  const td = useTranslations('referralPoints.describe');
  const referral = useMyReferral(api);
  const howItWorks = referral.data?.terms
    ? describeForCustomer(referral.data.terms, td)
    : (referral.data?.howItWorks ?? []);

  return (
    <div className={cn('space-y-6', className)}>
      <PointsCard api={api} />

      {referral.isLoading ? (
        <Skeleton className="h-40 w-full rounded-3xl" />
      ) : !referral.data ? (
        <EmptyState
          tone="red"
          icon={<RefreshCw className="h-8 w-8" />}
          title={tr('couldnTLoadYour')}
          text={errorMessage(referral.error, tr('pleaseTryAgain'))}
          action={
            <button
              type="button"
              className={cn(btn.primary, 'w-full')}
              onClick={() => void referral.refetch()}
            >
              {tr('tryAgain')}
            </button>
          }
        />
      ) : (
        <>
          {referral.data.affiliate ? (
            <CodeCard affiliate={referral.data.affiliate} share={share} notify={notify} />
          ) : (
            <GetCodeCard referral={referral.data} api={api} notify={notify} />
          )}

          {howItWorks.length ? (
            <Section title={tr('howItWorks')}>
              <ul className={cn(card, 'space-y-2 p-4 text-sm text-stone-700')}>
                {howItWorks.map((line) => (
                  <li key={line} className="flex gap-2">
                    <ShoppingBag className="mt-0.5 h-4 w-4 shrink-0 text-shop-deeper" aria-hidden />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {referral.data.affiliate ? (
            <Section title={tr('ordersWithYourCode')}>
              <ReferredOrders api={api} />
            </Section>
          ) : null}
        </>
      )}

      <Section title={tr('pointsHistory')}>
        <History api={api} />
      </Section>
    </div>
  );
}

/** The mini app's Earn page. */
export function EarnPage() {
  const tr = useTranslations('referralPoints.earnPage');
  const borrowerId = useBorrowerId();
  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader
        back={tabHref.shop(borrowerId)}
        title={tr('earn')}
        subtitle={tr('pointsAndReferrals')}
      />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-10 pt-4">
        <EarnContent api={miniAppEarnApi} />
      </main>
    </div>
  );
}
