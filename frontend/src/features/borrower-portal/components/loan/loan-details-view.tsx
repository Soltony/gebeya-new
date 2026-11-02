'use client';

/* Moved from gebeya/src/components/loan/loan-details-view.tsx; imports adapted to AppCore. */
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

const formatPenaltyRule = (rule: PenaltyRule): string => {
  const value = rule.value === '' ? 0 : Number(rule.value);
  let valueString = '';
  let conditionString = '';

  if (rule.type === 'fixed') {
    valueString = formatCurrency(value);
  } else if (rule.type === 'percentageOfPrincipal') {
    valueString = `${value}% of principal`;
  } else if (rule.type === 'percentageOfCompound') {
    valueString = `${value}% of outstanding balance`;
  }

  const fromDay = rule.fromDay === '' ? 1 : Number(rule.fromDay);
  const toDay = rule.toDay === '' || rule.toDay === null ? Infinity : Number(rule.toDay);

  if (toDay === Infinity) {
    conditionString = `from day ${fromDay} onwards`;
  } else {
    conditionString = `from day ${fromDay} to day ${toDay}`;
  }

  return `${valueString} ${conditionString}`;
};

export function LoanDetailsView({
  details,
  product,
  onReset,
  providerColor = '#fdb913',
  isBnplOrder = false,
}: LoanDetailsViewProps) {
  const color = /^#[0-9a-f]{6}$/i.test(providerColor) ? providerColor : '#fdb913';
  return (
    <div className="space-y-5">
      <div className="mini-rise flex flex-col items-center pt-4 text-center">
        <SuccessMark />
        <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-stone-900">
          {isBnplOrder ? 'Order placed!' : 'Your loan is on its way'}
        </h2>
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-stone-600">
          {isBnplOrder
            ? 'The shop will confirm your order. Your loan starts only when you confirm the delivery in My orders.'
            : 'We are sending the money to your account. Here is a summary of your loan.'}
        </p>
      </div>

      <div className={cn(card, 'space-y-2.5 p-5')}>
        <p className="text-[13px] font-semibold text-stone-500">
          {details.productName} · {details.providerName}
        </p>
        <Row strong label="Loan amount" value={formatCurrency(details.loanAmount)} />
        <Row label="Service fee" value={formatCurrency(details.serviceFee)} />
        <Row
          label="Daily fee"
          value={
            product.dailyFee.value
              ? `${product.dailyFee.value}${product.dailyFee.type === 'percentage' ? '%' : ' ETB'}`
              : 'None'
          }
        />
        <Row
          label={isBnplOrder ? 'Due (if delivered today)' : 'Due date'}
          value={format(details.dueDate, 'MMM d, yyyy')}
        />
        {product.penaltyRulesEnabled && product.penaltyRules.length > 0 && (
          <div className="border-t border-stone-100 pt-2.5">
            <p className="text-[13px] font-semibold text-stone-700">If you pay late</p>
            <ul className="mt-1 space-y-0.5 text-[13px] text-stone-600">
              {(product.penaltyRules || []).map((rule) => (
                <li key={rule.id}>• {formatPenaltyRule(rule)}</li>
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
          {isBnplOrder ? 'View my orders' : 'Done'}
        </button>
      </ActionBar>
    </div>
  );
}
