'use client';

/* Moved from gebeya/src/components/admin/manual-repayment/shared.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import { Badge } from '@/shared/shadcn/badge';
import {
  MANUAL_REPAYMENT_STATUS_LABELS,
  PAYMENT_SOURCE_LABELS,
  type ManualRepaymentStatus,
  type PaymentSource,
} from '@/shared/gebeya/lib/manual-repayment';
import type { OutstandingBreakdown } from '@/features/repayments/components/manual-repayment/types';

const STATUS_CLASSES: Record<string, string> = {
  PENDING_APPROVAL: 'bg-amber-500 text-white hover:bg-amber-500/90',
  APPROVED: 'bg-emerald-600 text-white hover:bg-emerald-600/90',
  REJECTED: 'bg-red-600 text-white hover:bg-red-600/90',
  PENDING_REVERSAL: 'bg-orange-600 text-white hover:bg-orange-600/90',
  REVERSED: 'bg-slate-600 text-white hover:bg-slate-600/90',
};

export function StatusBadge({ status }: { status: string }) {
  const tg = useTranslations('gebeya.labels');
  const label =
    status in MANUAL_REPAYMENT_STATUS_LABELS ? tg(`manualRepaymentStatus.${status}`) : status;
  const className = STATUS_CLASSES[status];
  return className ? (
    <Badge className={className}>{label}</Badge>
  ) : (
    <Badge variant="outline">{label}</Badge>
  );
}

/** A payment source's name; `tg` is bound to gebeya.labels. */
export function sourceLabel(source: string, tg: Translate) {
  return source in PAYMENT_SOURCE_LABELS ? tg(`paymentSource.${source as PaymentSource}`) : source;
}

/** A manual repayment status's name; `tg` is bound to gebeya.labels. */
export function manualStatusLabel(status: string, tg: Translate) {
  return status in MANUAL_REPAYMENT_STATUS_LABELS ? tg(`manualRepaymentStatus.${status}`) : status;
}

const birrFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function money(amount: number | null | undefined) {
  return birrFormat.format(Number(amount ?? 0));
}

export function dateTime(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export function dateOnly(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

/**
 * The balance the Maker and Checker both work from.
 *
 * The headline figure is what a repayment may settle NOW, because that is what
 * the posting engine guards with. The whole-loan balance is shown beneath it so
 * a part-paid loan is not mistaken for a settled one.
 */
export function BalanceBreakdown({
  balance,
  title,
}: {
  balance: OutstandingBreakdown;
  title?: string;
}) {
  const t = useTranslations('repayments.shared');
  const rows: [string, number][] = [
    [t('component.principal'), balance.principal],
    [t('component.interest'), balance.interest],
    [t('component.serviceFee'), balance.serviceFee],
    [t('component.penalty'), balance.penalty],
    [t('component.tax'), balance.tax],
  ];
  const payable = balance.payableNow ?? balance.total;
  const showsPartOfLoan = balance.payableNow != null && balance.total > payable + 0.01;

  return (
    <div className="rounded-lg border bg-muted/30 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title ?? t('amountDueNow')}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums">
        {t('etb', { payable: money(payable) })}
      </p>
      {showsPartOfLoan && (
        <p className="text-xs text-muted-foreground">
          {t('installmentOfAEtb', {
            installmentNumber: balance.installmentNumber ?? '',
            total: money(balance.total),
          })}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-col">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{money(value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
