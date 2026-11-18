'use client';

import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Coins, Loader2, Tag, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { card } from '@/features/borrower-portal/components/mini/ui';
import { useMyReferral, useValidateCode } from '../../hooks/use-earn';
import { miniAppEarnApi, type CheckoutApi, type CheckoutLine } from '../../lib/earn-api';
import { errorMessage, formatEtb, formatPoints, localRateText } from '../../lib/format';

export type { CheckoutLine } from '../../lib/earn-api';

/**
 * A referral code and loyalty points at checkout, on every channel: the mini
 * app's direct order sheet and pay-later confirmation, the web shop's checkout
 * and the Telegram Mini App's order sheet (`api` says which). The server prices
 * the basket with the points as the last discount; the order sends the same
 * points, the code and a request id kept for retries, and is checked again
 * when it is placed.
 */

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** The checkout's code and points, and what the order sends with them. */
export function useCheckoutExtras(input: {
  items: CheckoutLine[];
  paymentType: 'DIRECT' | 'BNPL';
  productId?: string | null;
  enabled?: boolean;
  /** The channel (default: the super-app mini app). */
  api?: CheckoutApi;
}) {
  const api = input.api ?? miniAppEarnApi;
  const [requestId] = useState(() => globalThis.crypto.randomUUID());
  const [code, setCode] = useState<{ code: string; affiliateName: string } | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [points, setPoints] = useState(0);
  const asked = usePoints ? points : 0;
  const redeemPoints = useDebounced(asked, 350);
  const itemsKey = JSON.stringify(input.items);

  const quote = useQuery({
    queryKey: [
      'checkout-quote',
      api.key,
      itemsKey,
      input.paymentType,
      input.productId ?? null,
      redeemPoints,
    ],
    queryFn: ({ signal }) =>
      api.quote(
        {
          items: input.items,
          paymentType: input.paymentType,
          productId: input.productId,
          redeemPoints,
        },
        signal,
      ),
    enabled: (input.enabled ?? true) && input.items.length > 0,
    placeholderData: keepPreviousData,
    meta: { backgroundErrorToast: false },
  });

  const data = quote.data;
  const limits = data?.points ?? null;
  // The price on screen is the one the order will be charged: the points asked
  // for are the points priced, and the server accepted them.
  const settled = !quote.isFetching && redeemPoints === asked;
  const pointsOk = !asked || (!!limits?.applied && limits.applied.points === asked);

  return {
    api,
    requestId,
    code,
    setCode,
    usePoints,
    setUsePoints: (on: boolean) => {
      setUsePoints(on);
      if (on && limits && points === 0) setPoints(limits.maxPoints);
    },
    points,
    setPoints,
    limits,
    quote: data ?? null,
    quoteError: quote.error,
    loading: quote.isLoading,
    /** Ready to place: priced with exactly the points chosen (or none). */
    ready: !!data && settled && pointsOk,
    /** What is left to pay or finance (the server's figure). */
    total: data?.totalAmount ?? null,
    /** What POST /api/bnpl/orders adds for the code and points. */
    orderFields: () => ({
      ...(code ? { referralCode: code.code } : {}),
      ...(asked > 0 && pointsOk ? { redeemPoints: asked, requestId } : {}),
    }),
  };
}

export type CheckoutExtrasState = ReturnType<typeof useCheckoutExtras>;

function ReferralCodeField({
  extras,
  paymentType,
}: Readonly<{ extras: CheckoutExtrasState; paymentType: 'DIRECT' | 'BNPL' }>) {
  const te = useTranslations('errors');
  const t = useTranslations('referralPoints.checkoutExtras');
  const referral = useMyReferral(extras.api);
  const validate = useValidateCode(extras.api);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!referral.data?.open) return null;

  if (extras.code) {
    return (
      <div className="flex items-center gap-3 p-4">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
        <p className="min-w-0 flex-1 text-[14px] text-stone-800">
          {t('code')} <span className="font-mono font-semibold">{extras.code.code}</span>{' '}
          {t('from', { affiliateName: extras.code.affiliateName })}
        </p>
        <button
          type="button"
          aria-label={t('removeTheCode')}
          className="rounded-full p-1.5 text-stone-500 hover:bg-stone-100"
          onClick={() => {
            extras.setCode(null);
            setText('');
            validate.reset();
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 p-4 text-left text-[14px] font-semibold text-shop-deeper"
      >
        <Tag className="h-[18px] w-[18px]" aria-hidden />
        {t('haveAReferralCode')}
      </button>
    );
  }
  return (
    <form
      className="space-y-2 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const code = text.trim();
        if (!code) return;
        validate.mutate({ code, paymentType }, { onSuccess: (result) => extras.setCode(result) });
      }}
    >
      <label htmlFor="referral-code" className="text-[14px] font-semibold text-stone-900">
        {t('referralCode')}
      </label>
      <div className="flex gap-2">
        <input
          id="referral-code"
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={20}
          value={text}
          onChange={(e) => setText(e.target.value.toUpperCase())}
          placeholder={t('eGAli123')}
          className="h-11 min-w-0 flex-1 rounded-2xl border border-stone-300 bg-white px-3 font-mono text-[15px] uppercase tracking-wider outline-none focus:border-stone-900"
        />
        <button
          type="submit"
          disabled={validate.isPending || !text.trim()}
          className="h-11 shrink-0 rounded-2xl bg-stone-900 px-4 text-[14px] font-semibold text-white disabled:opacity-50"
        >
          {validate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t('apply')}
        </button>
      </div>
      {validate.error ? (
        <p className="text-[13px] text-red-700">{errorMessage(validate.error, te('generic'))}</p>
      ) : (
        <p className="text-[12px] text-stone-500">{t('thePersonWhoGave')}</p>
      )}
    </form>
  );
}

function PointsField({ extras }: Readonly<{ extras: CheckoutExtrasState }>) {
  const tLabels = useTranslations('referralPoints.labels');
  const t = useTranslations('referralPoints.checkoutExtras');
  const limits = extras.limits;
  if (!limits?.enabled || limits.available <= 0) return null;
  if (limits.maxPoints <= 0) {
    return (
      <div className="flex items-start gap-3 p-4 text-[13px] text-stone-600">
        <Coins className="mt-0.5 h-[18px] w-[18px] shrink-0 text-stone-400" aria-hidden />
        <p>
          {t('youHaveTheyCan', { available: formatPoints(limits.available, tLabels) })}
          {limits.available < limits.minPoints
            ? t('atLeastPerOrder', { minPoints: formatPoints(limits.minPoints, tLabels) })
            : '.'}
        </p>
      </div>
    );
  }
  const applied = limits.applied;
  const error = extras.usePoints ? limits.error : null;
  return (
    <div className="space-y-3 p-4">
      <label className="flex items-center gap-3">
        <Coins className="h-[18px] w-[18px] shrink-0 text-amber-600" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-stone-900">{t('useMyPoints')}</span>
          <span className="block text-[12px] text-stone-500">
            {formatPoints(limits.available, tLabels)} · {localRateText(limits.rateText, tLabels)}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="h-5 w-9 shrink-0 cursor-pointer accent-stone-900"
          checked={extras.usePoints}
          onChange={(e) => extras.setUsePoints(e.target.checked)}
        />
      </label>
      {extras.usePoints ? (
        <div className="space-y-2">
          <input
            type="range"
            aria-label={t('pointsToUse')}
            className="w-full accent-stone-900"
            min={limits.minPoints}
            max={limits.maxPoints}
            step={1}
            value={Math.min(Math.max(extras.points, limits.minPoints), limits.maxPoints)}
            onChange={(e) => extras.setPoints(Number(e.target.value))}
          />
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <input
              type="number"
              inputMode="numeric"
              aria-label={t('points')}
              min={limits.minPoints}
              max={limits.maxPoints}
              step={1}
              value={extras.points}
              onChange={(e) =>
                extras.setPoints(Math.max(0, Math.trunc(Number(e.target.value) || 0)))
              }
              className="h-9 w-28 rounded-xl border border-stone-300 px-2 text-right tabular-nums"
            />
            <button
              type="button"
              className="font-semibold text-shop-deeper"
              onClick={() => extras.setPoints(limits.maxPoints)}
            >
              {t('useTheMost', { maxPoints: formatPoints(limits.maxPoints, tLabels) })}
            </button>
          </div>
          {error ? (
            <p className="text-[13px] text-red-700">{error}</p>
          ) : applied ? (
            <p className="text-[13px] font-medium text-emerald-700">
              {t('takeOff', {
                points: formatPoints(applied.points, tLabels),
                discount: formatEtb(applied.discount),
              })}
            </p>
          ) : (
            <p className="text-[13px] text-stone-500">{t('workingOutTheDiscount')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The code and points rows, for a checkout card. */
export function CheckoutExtras({
  extras,
  paymentType,
  className,
}: Readonly<{
  extras: CheckoutExtrasState;
  paymentType: 'DIRECT' | 'BNPL';
  className?: string;
}>) {
  return (
    <div className={cn(card, 'divide-y divide-stone-100 empty:hidden', className)}>
      <PointsField extras={extras} />
      <ReferralCodeField extras={extras} paymentType={paymentType} />
    </div>
  );
}
