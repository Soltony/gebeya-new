'use client';

import { Coins, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import type { CustomerOrder } from '@/features/telegram/components/types';

/**
 * An order paid entirely with loyalty points: nothing to pay. When it arrives,
 * the customer confirms the delivery with a code texted to their phone.
 */
export function PointsDelivery({
  order,
  onDelivered,
}: Readonly<{ order: CustomerOrder; onDelivered: (order: CustomerOrder) => void }>) {
  const { api, alert, haptic } = useTelegram();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const onTheWay = order.status === 'ON_DELIVERY';
  const path = `/api/tg/orders/${encodeURIComponent(order.id)}`;

  const sendCode = async () => {
    setBusy(true);
    try {
      const result = await api<{ sent: true; devCode?: string }>(`${path}/delivery-code`, {
        method: 'POST',
      });
      setSent(true);
      // Development SMS bypass only: the code comes back, since no SMS went out.
      if (result.devCode) setCode(result.devCode);
    } catch (e) {
      await alert(e instanceof Error ? e.message : 'Please try again.', "Couldn't send the code");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const { order: updated } = await api<{ order: CustomerOrder }>(`${path}/confirm-delivery`, {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      haptic('success');
      onDelivered(updated);
    } catch (e) {
      haptic('error');
      await alert(e instanceof Error ? e.message : 'Please try again.', "Couldn't confirm");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tg-section space-y-3 p-4">
      <div className="flex items-center gap-3">
        <span
          className="tg-tone flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
          data-tone="amber"
        >
          <Coins className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">
            {order.status === 'DELIVERED' ? 'Delivered' : 'Paid with your points'}
          </p>
          {order.loyaltyPoints ? (
            <p className="tg-hint text-[13px]">
              {order.loyaltyPoints.points.toLocaleString('en-US')} points ·{' '}
              {formatEtb(order.loyaltyPoints.amount)}
            </p>
          ) : null}
        </div>
      </div>
      {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' ? (
        <p className="tg-hint text-[14px] leading-snug">
          Nothing to pay. When it arrives, confirm the delivery with the code we text you.
        </p>
      ) : null}
      {onTheWay ? (
        sent ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void confirm();
            }}
          >
            <input
              aria-label="Delivery code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="tg-fill h-12 w-full rounded-xl px-4 text-center text-lg tracking-[0.4em] tabular-nums outline-none"
            />
            <button
              type="submit"
              disabled={busy || code.length < 6}
              className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Confirm delivery'}
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendCode()}
            className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Text me the delivery code'}
          </button>
        )
      ) : null}
    </div>
  );
}
