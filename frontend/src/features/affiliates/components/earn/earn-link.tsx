'use client';

import Link from 'next/link';
import { Gift } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { miniHref } from '@/features/borrower-portal/components/mini/mini-shell';
import { useEarnEntry } from '../../hooks/use-earn';

/**
 * The "Earn" chip of the mini app's headers. Hidden unless the person is an
 * affiliate, has rewards or points, or can get their own code; a dot shows
 * when money is available to withdraw.
 */
export function EarnLink({
  borrowerId,
  className,
}: Readonly<{ borrowerId: string; className?: string }>) {
  const { data } = useEarnEntry();
  if (!data?.visible) return null;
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
      {data.available > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white">
          <span className="sr-only">Money available</span>
        </span>
      ) : null}
    </Link>
  );
}
