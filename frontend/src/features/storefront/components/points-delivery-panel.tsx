'use client';

import { Coins, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toaster';
import { useConfirmDelivery, useSendDeliveryCode } from '../hooks/use-storefront';
import { storeErrorMessage } from '../lib/store-errors';
import type { StoreOrder } from '../types';
import { buttonClass, cardClass, Money } from './ui';

/**
 * An order paid entirely with loyalty points: nothing to pay. When it arrives,
 * the customer confirms the delivery with a code texted to their phone.
 */
export function PointsDeliveryPanel({ order }: Readonly<{ order: StoreOrder }>) {
  const t = useTranslations('storefront');
  const send = useSendDeliveryCode(order.id);
  const confirm = useConfirmDelivery(order.id);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const onTheWay = order.status === 'ON_DELIVERY';

  return (
    <section className={cn(cardClass, 'space-y-4 p-5')}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700">
          <Coins className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-stone-900">
            {order.status === 'DELIVERED' ? t('order.delivered') : t('order.paidWithPoints')}
          </p>
          {order.loyaltyPoints ? (
            <p className="text-sm text-stone-600">
              {order.loyaltyPoints.points.toLocaleString('en-US')} ·{' '}
              <Money amount={order.loyaltyPoints.amount} />
            </p>
          ) : null}
        </div>
      </div>
      {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' ? (
        <p className="text-sm text-stone-600">{t('order.pointsOnlyText')}</p>
      ) : null}
      {onTheWay ? (
        sent ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              confirm.mutate(code.trim(), {
                onSuccess: () => toast.success(t('order.delivered')),
                onError: (error) => toast.error(storeErrorMessage(error, t)),
              });
            }}
          >
            <label htmlFor="delivery-code" className="text-sm font-medium text-stone-800">
              {t('order.codeLabel')}
            </label>
            <input
              id="delivery-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="h-12 w-full rounded-2xl border border-stone-300 px-4 text-center text-lg tracking-[0.4em] tabular-nums outline-none focus:border-stone-900"
            />
            <button
              type="submit"
              disabled={confirm.isPending || code.length < 6}
              className={cn(buttonClass.primary, 'w-full')}
            >
              {confirm.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t('order.confirmDelivery')}
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={send.isPending}
            className={cn(buttonClass.primary, 'w-full')}
            onClick={() =>
              send.mutate(undefined, {
                onSuccess: (result) => {
                  setSent(true);
                  // Development SMS bypass only: the code comes back, since no SMS went out.
                  if (result.devCode) setCode(result.devCode);
                  toast.success(t('order.codeSent'));
                },
                onError: (error) => toast.error(storeErrorMessage(error, t)),
              })
            }
          >
            {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t('order.sendCode')}
          </button>
        )
      ) : null}
    </section>
  );
}
