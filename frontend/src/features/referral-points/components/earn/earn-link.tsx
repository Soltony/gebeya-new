'use client';

import Link from 'next/link';
import { Gift } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { miniHref } from '@/features/borrower-portal/components/mini/mini-shell';
import { useMyPoints, useMyReferral } from '../../hooks/use-earn';

/**
 * The "Earn" chip of the mini app's headers. Shown when the referral program
 * is open, the customer is an affiliate, or they have points; a dot shows when
 * they have points to spend at checkout.
 */
export function EarnLink({
  borrowerId,
  className,
}: Readonly<{ borrowerId: string; className?: string }>) {
  const referral = useMyReferral();
  const points = useMyPoints();
  const spendable = !!points.data?.redemptionEnabled && (points.data?.availablePoints ?? 0) > 0;
  const visible =
    !!referral.data?.open ||
    !!referral.data?.affiliate ||
    (points.data?.availablePoints ?? 0) > 0 ||
    (points.data?.pendingPoints ?? 0) > 0;
  if (!visible) return null;
  return (
    <Link
      href={miniHref('/earn', borrowerId)}
      className={cn(
        'mini-pressable relative flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-shop-soft px-3 text-sm font-semibold text-shop-deeper ring-1 ring-inset ring-shop-deep/20',
        className,
      )}
    >
      <Gift className="h-4 w-4" aria-hidden />
      Earn
      {spendable ? (
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white">
          <span className="sr-only">Points to spend</span>
        </span>
      ) : null}
    </Link>
  );
}
