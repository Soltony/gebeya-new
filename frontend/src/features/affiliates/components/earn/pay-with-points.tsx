'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Coins, Loader2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { tabHref } from '@/features/borrower-portal/components/mini/mini-shell';
import { btn, MiniSheet, Row, ToneIcon } from '@/features/borrower-portal/components/mini/ui';
import { newRequestId, useEarnAction, useEarnEntry } from '../../hooks/use-earn';
import { formatMoney, formatPoints } from '../../lib/config';
import { pointsNeeded } from '../../lib/earn-rules';
import { messageOf } from '../../lib/customer';
import type { TransferSummary } from '../../types';

/**
 * "Pay with points" as one of an item's ways to pay: paid in full from the
 * customer's points through the Affiliate Program account. The points are held
 * with the order, and the merchant is paid when the customer confirms delivery.
 * Shows only when the bank has switched it on and the customer has points.
 */
export function PayWithPoints({
  borrowerId,
  merchantId,
  merchantName,
  itemId,
  itemName,
  quantity,
  optionValueIds,
  total,
  blocked,
  ready,
}: Readonly<{
  borrowerId: string;
  merchantId: string;
  merchantName: string;
  itemId: string;
  itemName: string;
  quantity: number;
  optionValueIds: string[];
  /** The order's total, in ETB. */
  total: number;
  /** Sold out, not enough stock, or the server's price is not in yet. */
  blocked: boolean;
  /** Every option chosen, or the screen points to the one missing. */
  ready: () => boolean;
}>) {
  const router = useRouter();
  const { toast } = useToast();
  const { data: entry } = useEarnEntry();
  const action = useEarnAction<{ orderId: string; transfer: TransferSummary }>();
  const [requestId, setRequestId] = useState<string | null>(null);

  const rate = entry?.shopPointValue;
  if (!entry || !rate || !(total > 0) || entry.points <= 0) return null;

  const needed = pointsNeeded(total, rate);
  const enough = entry.points >= needed;

  const placeOrder = () => {
    if (!requestId) return;
    action.mutate(
      {
        action: 'SHOP_ORDER',
        merchantId,
        items: [
          {
            itemId,
            quantity,
            optionSelections: optionValueIds.map((optionValueId) => ({ optionValueId })),
          },
        ],
        requestId,
      },
      {
        onSuccess: () => {
          setRequestId(null);
          toast({
            title: 'Order placed',
            description: `${formatPoints(needed)} held. They are used when you confirm the delivery.`,
          });
          router.push(tabHref.orders(borrowerId));
        },
        onError: (e) =>
          toast({
            title: "Couldn't place the order",
            description: messageOf(e, 'Please try again.'),
            variant: 'destructive',
          }),
      },
    );
  };

  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <ToneIcon tone="amber">
          <Coins className="h-[18px] w-[18px]" />
        </ToneIcon>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-stone-900">Pay with points</p>
          <p className="mt-0.5 text-[13px] leading-snug text-stone-600">
            {enough
              ? `Uses ${formatPoints(needed)} of your ${formatPoints(entry.points)}. They are held now and used when you confirm the delivery.`
              : `You need ${formatPoints(needed)}; you have ${formatPoints(entry.points)}.`}
          </p>
        </div>
      </div>
      {enough ? (
        <button
          type="button"
          className={cn(btn.soft, 'mt-3 w-full')}
          disabled={blocked}
          // One id per confirmation: a repeated tap never spends twice.
          onClick={() => ready() && setRequestId(newRequestId())}
        >
          <Coins className="h-4 w-4" aria-hidden />
          Pay with {formatPoints(needed)}
        </button>
      ) : null}

      <MiniSheet
        open={requestId !== null}
        onOpenChange={(open) => !open && !action.isPending && setRequestId(null)}
        title="Pay with points?"
        description="Your points are held now and used when you confirm the delivery."
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={btn.outline}
              onClick={() => setRequestId(null)}
              disabled={action.isPending}
            >
              Not now
            </button>
            <button
              type="button"
              className={cn(btn.primary, 'px-3')}
              onClick={placeOrder}
              disabled={action.isPending}
            >
              {action.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Place order'}
            </button>
          </div>
        }
      >
        <p className="line-clamp-2 text-[15px] font-semibold text-stone-900">{itemName}</p>
        <p className="mt-0.5 text-[13px] text-stone-500">Qty {quantity}</p>
        <div className="mt-4 space-y-2 rounded-2xl bg-stone-50 p-4">
          <Row label="Total" value={formatMoney(total)} />
          <Row strong label="Points" value={formatPoints(needed)} />
        </div>
        <p className="mt-3 text-[13px] leading-snug text-stone-600">
          {merchantName} confirms your order and arranges delivery. If the order is cancelled, your
          points come back.
        </p>
      </MiniSheet>
    </div>
  );
}
