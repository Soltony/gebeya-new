'use client';

import { Check, ClipboardList, PackageCheck, Truck, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/shadcn/alert-dialog';
import type { OrderStatus } from '../types';
import { buttonClass } from './ui';

const PILL: Record<OrderStatus, string> = {
  PENDING_MERCHANT_CONFIRMATION: 'bg-amber-50 text-amber-800 ring-amber-200',
  ON_DELIVERY: 'bg-sky-50 text-sky-800 ring-sky-200',
  DELIVERED: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  CANCELLED: 'bg-stone-100 text-stone-600 ring-stone-200',
};

export const isOrderStatus = (status: string): status is OrderStatus => status in PILL;

export function StatusPill({
  status,
  className,
}: Readonly<{ status: string; className?: string }>) {
  const t = useTranslations('storefront.status');
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1',
        isOrderStatus(status) ? PILL[status] : PILL.CANCELLED,
        className,
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full bg-current',
          (status === 'PENDING_MERCHANT_CONFIRMATION' || status === 'ON_DELIVERY') &&
            'animate-pulse',
        )}
      />
      {isOrderStatus(status) ? t(status) : status}
    </span>
  );
}

/** Where the order is: placed → confirmed (on the way) → delivered. */
export function OrderProgress({ status }: Readonly<{ status: string }>) {
  const t = useTranslations('storefront.order');
  if (status === 'CANCELLED') return null;
  const reached = status === 'DELIVERED' ? 3 : status === 'ON_DELIVERY' ? 2 : 1;
  const steps = [
    { label: t('stepPlaced'), icon: ClipboardList },
    { label: t('stepConfirmed'), icon: Truck },
    { label: t('stepDelivered'), icon: PackageCheck },
  ];
  return (
    <div className="relative">
      <div
        className="absolute left-[16.66%] right-[16.66%] top-5 h-1 rounded-full bg-stone-200"
        aria-hidden
      >
        <div
          className="h-full rounded-full bg-emerald-500 transition-all duration-700"
          style={{ width: `${((reached - 1) / 2) * 100}%` }}
        />
      </div>
      <ol className="relative grid grid-cols-3">
        {steps.map(({ label, icon: Icon }, i) => {
          const done = i < reached;
          const current = i === reached - 1 && status !== 'DELIVERED';
          return (
            <li key={label} className="relative flex flex-col items-center gap-2 text-center">
              <span
                className={cn(
                  'flex h-10 w-10 items-center justify-center rounded-full ring-4 ring-white transition-colors',
                  done ? 'bg-emerald-500 text-white' : 'bg-stone-200 text-stone-500',
                  current && 'shadow-[0_0_0_6px_rgba(16,185,129,0.18)]',
                )}
              >
                {done && !current ? (
                  <Check className="h-5 w-5" strokeWidth={3} />
                ) : (
                  <Icon className="h-5 w-5" />
                )}
              </span>
              <span
                className={cn('text-xs font-semibold', done ? 'text-stone-900' : 'text-stone-500')}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function CancelledBanner({
  byCustomer,
  reason,
}: Readonly<{ byCustomer: boolean; reason: string | null }>) {
  const t = useTranslations('storefront.order');
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-stone-100 p-4 text-sm text-stone-700">
      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-stone-500" />
      <div>
        <p className="font-semibold text-stone-900">
          {byCustomer ? t('cancelledByYou') : t('cancelledByMerchant')}
        </p>
        {reason && !byCustomer ? <p className="mt-0.5">{reason}</p> : null}
      </div>
    </div>
  );
}

/** A yes/no question before something that cannot be taken back. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  tone = 'primary',
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  tone?: 'primary' | 'danger';
}>) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md rounded-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm leading-relaxed text-stone-600">{children}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel className={cn(buttonClass.outline, 'mt-0')}>
            {cancelLabel}
          </AlertDialogCancel>
          <button
            type="button"
            className={
              tone === 'danger'
                ? cn(buttonClass.dark, 'bg-red-600 hover:bg-red-700')
                : buttonClass.primary
            }
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
