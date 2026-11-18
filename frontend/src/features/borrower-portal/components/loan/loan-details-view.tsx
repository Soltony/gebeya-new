'use client';

/* Moved from gebeya/src/components/loan/loan-details-view.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import type { LoanDetails, LoanProduct, PenaltyRule } from '@/shared/gebeya/lib/types';
import { format } from 'date-fns';
import { cn } from '@/shared/lib/cn';
import { ActionBar } from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  readableOn,
  Row,
  SuccessMark,
} from '@/features/borrower-portal/components/mini/ui';
import { formatDate } from '@/shared/lib/format';

interface LoanDetailsViewProps {
  details: LoanDetails;
  product: LoanProduct;
  onReset: () => void;
  providerColor?: string;
  isBnplOrder?: boolean;
}

const formatCurrency = (amount: number) => {
  return (
    new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      amount,
    ) + ' ETB'
  );
};

const formatPenaltyRule = (rule: PenaltyRule, t: Translate): string => {
  const value = rule.value === '' ? 0 : Number(rule.value);
  let valueString = '';
  let conditionString = '';

  if (rule.type === 'fixed') {
    valueString = formatCurrency(value);
  } else if (rule.type === 'percentageOfPrincipal') {
    valueString = t('penalty.percentOfPrincipal', { value });
  } else if (rule.type === 'percentageOfCompound') {
    valueString = t('penalty.percentOfOutstanding', { value });
  }

  const fromDay = rule.fromDay === '' ? 1 : Number(rule.fromDay);
  const toDay = rule.toDay === '' || rule.toDay === null ? Infinity : Number(rule.toDay);

  if (toDay === Infinity) {
    conditionString = t('penalty.fromDayOnwards', { fromDay });
  } else {
    conditionString = t('penalty.fromDayToDay', { fromDay, toDay });
  }

  return t('penalty.rule', { value: valueString, condition: conditionString });
};

export function LoanDetailsView({
  details,
  product,
  onReset,
  providerColor = '#fdb913',
  isBnplOrder = false,
}: LoanDetailsViewProps) {
  const locale = useLocale();
  const t = useTranslations('borrowerPortal.loanDetailsView');
  const color = /^#[0-9a-f]{6}$/i.test(providerColor) ? providerColor : '#fdb913';
  return (
    <div className="space-y-5">
      <div className="mini-rise flex flex-col items-center pt-4 text-center">
        <SuccessMark />
        <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-stone-900">
          {isBnplOrder ? t('orderPlaced') : t('yourLoanIsOn')}
        </h2>
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-stone-600">
          {isBnplOrder ? t('theShopWillConfirm') : t('weAreSendingThe')}
        </p>
      </div>

      <div className={cn(card, 'space-y-2.5 p-5')}>
        <p className="text-[13px] font-semibold text-stone-500">
          {details.productName} · {details.providerName}
        </p>
        <Row strong label={t('loanAmount')} value={formatCurrency(details.loanAmount)} />
        <Row label={t('serviceFee')} value={formatCurrency(details.serviceFee)} />
        <Row
          label={t('dailyFee')}
          value={
            product.dailyFee.value
              ? `${product.dailyFee.value}${product.dailyFee.type === 'percentage' ? '%' : ' ETB'}`
              : 'None'
          }
        />
        <Row
          label={isBnplOrder ? t('dueIfDeliveredToday') : t('dueDate')}
          value={formatDate(details.dueDate, locale)}
        />
        {product.penaltyRulesEnabled && product.penaltyRules.length > 0 && (
          <div className="border-t border-stone-100 pt-2.5">
            <p className="text-[13px] font-semibold text-stone-700">{t('ifYouPayLate')}</p>
            <ul className="mt-1 space-y-0.5 text-[13px] text-stone-600">
              {(product.penaltyRules || []).map((rule) => (
                <li key={rule.id}>• {formatPenaltyRule(rule, t)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <ActionBar spacer="h-24">
        <button
          type="button"
          className={cn(btn.primary, 'w-full')}
          onClick={onReset}
          style={{ backgroundColor: color, color: readableOn(color) }}
        >
          {isBnplOrder ? t('viewMyOrders') : t('done')}
        </button>
      </ActionBar>
    </div>
  );
}
