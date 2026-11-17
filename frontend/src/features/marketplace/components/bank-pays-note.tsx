import { useTranslations } from 'next-intl';
import { cn } from '@/shared/gebeya/lib/utils';
import {
  bankPaysLabel,
  type BankPays,
  type BankPaysTone,
  type OrdersViewer,
} from '@/features/marketplace/lib/bank-pays';

const TONES: Record<BankPaysTone, { box: string; dot: string }> = {
  neutral: { box: 'border-slate-300 bg-slate-50 text-slate-700', dot: 'bg-slate-400' },
  waiting: { box: 'border-amber-300 bg-amber-50 text-amber-900', dot: 'bg-amber-500' },
  approved: { box: 'border-sky-300 bg-sky-50 text-sky-900', dot: 'bg-sky-500' },
  paid: { box: 'border-emerald-300 bg-emerald-50 text-emerald-900', dot: 'bg-emerald-500' },
};

/**
 * Under an order's total: what the bank pays the merchant for it (bank
 * discounts and loyalty points) and where that payment stands.
 */
export function BankPaysNote({
  pays,
  viewer,
  formatAmount,
}: Readonly<{ pays: BankPays; viewer: OrdersViewer; formatAmount: (amount: number) => string }>) {
  const t = useTranslations('marketplace.bankPays');
  const label = bankPaysLabel(pays, viewer, formatAmount, t);
  const tone = TONES[label.tone];
  return (
    <div className="mt-1.5 max-w-[15rem] whitespace-normal font-normal" title={label.explanation}>
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-xs font-medium',
          tone.box,
        )}
      >
        <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', tone.dot)} />
        {label.title}
      </span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{label.detail}</span>
      {label.warning ? (
        <span className="mt-0.5 block text-xs text-destructive">{label.warning}</span>
      ) : null}
    </div>
  );
}
