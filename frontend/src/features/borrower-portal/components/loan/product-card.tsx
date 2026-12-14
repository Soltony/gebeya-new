'use client';

/* Moved from gebeya/src/components/loan/product-card.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import { useState, useMemo } from 'react';
import type {
  LoanProduct,
  LoanDetails,
  FeeRule,
  Tax,
  PenaltyRule,
} from '@/shared/gebeya/lib/types';
import { AlertTriangle, CalendarClock, ChevronDown, Info, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/shared/gebeya/lib/utils';
import {
  computeActiveInstallmentDue,
  computeLoanLevelDue,
} from '@/shared/gebeya/lib/repayment-due';
import { isMergedStatus, isSettledStatus } from '@/shared/gebeya/lib/installment-status';
import {
  btn,
  card,
  daysBetween,
  Money,
  Pill,
  inkOf,
  readableOn,
} from '@/features/borrower-portal/components/mini/ui';
import { formatDate } from '@/shared/lib/format';

const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined || isNaN(amount)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

const formatFee = (feeRule: FeeRule | undefined, t: Translate, daily = false): string => {
  if (!feeRule || feeRule.value === '' || feeRule.value === null) return t('notAvailable');
  const numericValue = Number(feeRule.value);
  if (isNaN(numericValue)) return t('notAvailable');

  if (feeRule.type === 'percentage') {
    return daily ? t('percentDaily', { value: numericValue }) : `${numericValue}%`;
  }
  return formatCurrency(numericValue) + ' ETB';
};

const formatPenaltyRule = (
  rule: PenaltyRule | undefined,
  t: Translate,
  type: 'summary' | 'full' = 'full',
): string => {
  if (!rule || rule.value === '' || rule.value === null) return t('notAvailable');
  const value = Number(rule.value);
  if (isNaN(value)) return t('notAvailable');

  let valueString = '';
  if (rule.type === 'fixed') {
    valueString = formatCurrency(value) + ' ETB';
  } else {
    valueString = `${value}%`;
  }

  if (type === 'summary') {
    const frequency = rule.frequency || 'daily';
    return t('penalty.summary', {
      value: valueString,
      frequency: ['daily', 'one-time'].includes(frequency)
        ? t(`penalty.frequency.${frequency}`)
        : frequency,
    });
  }

  let conditionString = '';
  if (rule.type === 'percentageOfPrincipal') {
    valueString = t('penalty.ofPrincipal', { value: valueString });
  } else if (rule.type === 'percentageOfCompound') {
    valueString = t('penalty.ofOutstanding', { value: valueString });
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

interface ProductCardProps {
  product: LoanProduct;
  taxConfigs: Tax[];
  providerColor?: string;
  activeLoan?: LoanDetails;
  onApply: () => void;
  onRepay: (loan: LoanDetails, balanceDue: number) => void;
  IconDisplayComponent: React.ComponentType<{
    iconName: string;
    className?: string;
    style?: React.CSSProperties;
  }>;
  isEligible: boolean;
  eligibilityReason: string;
  availableToBorrow: number;
  asOfDate: Date;
  /** Eligibility is still being worked out. */
  checking?: boolean;
  /** The button's wording: "Apply", or "Choose" when picking a plan for a purchase. */
  actionLabel?: string;
  /** Picking a plan for a purchase: the amount the loan would pay the shop. */
  orderAmount?: number;
  /** Picking a plan for a purchase: false when the plan's provider has too little money to finance it. */
  providerCanFund?: boolean;
}

/** Amounts compared in whole cents, so 8 and 7.999999 count as the same. */
const cents = (amount: number) => Math.round(amount * 100);

export function ProductCard({
  product,
  taxConfigs,
  providerColor = '#fdb913',
  activeLoan,
  onApply,
  onRepay,
  IconDisplayComponent,
  isEligible,
  eligibilityReason,
  availableToBorrow,
  asOfDate,
  checking = false,
  actionLabel,
  orderAmount,
  providerCanFund = true,
}: ProductCardProps) {
  const locale = useLocale();
  const t = useTranslations('borrowerPortal.productCard');
  const [isExpanded, setIsExpanded] = useState(false);
  const onColor = readableOn(providerColor);

  const activeInstallment =
    activeLoan && Array.isArray((activeLoan as any).installments)
      ? (activeLoan as any).installments.find((i: any) => i.isActive && !isSettledStatus(i.status))
      : undefined;
  const mergedNextInstallment =
    activeLoan && activeInstallment && Array.isArray((activeLoan as any).installments)
      ? (activeLoan as any).installments.find(
          (i: any) =>
            i &&
            isMergedStatus(i.status) &&
            i.installmentNumber === activeInstallment.installmentNumber + 1,
        )
      : undefined;
  const isOverdue = activeInstallment
    ? asOfDate > new Date(activeInstallment.dueDate)
    : activeLoan
      ? asOfDate > new Date(activeLoan.dueDate)
      : false;

  // Same computation the server uses to accept/reject the payment, so the
  // quoted amount can neither over- nor under-shoot what the API allows.
  const balanceDue = useMemo(() => {
    if (!activeLoan) return 0;
    const installments = Array.isArray((activeLoan as any).installments)
      ? (activeLoan as any).installments
      : [];
    if (installments.length > 0) {
      const due = computeActiveInstallmentDue(
        activeLoan,
        activeLoan.product,
        taxConfigs,
        installments,
        asOfDate,
      );
      if (due) return due.total;
    }
    return computeLoanLevelDue(activeLoan, activeLoan.product, taxConfigs, asOfDate);
  }, [activeLoan, taxConfigs, asOfDate]);

  const trueAvailableLimit = useMemo(() => {
    // The available limit for this specific product is the smaller of the product's general
    // available limit and the user's overall available credit.
    return Math.min(product.availableLimit || 0, availableToBorrow);
  }, [product.availableLimit, availableToBorrow]);

  const maxPenaltyRule = useMemo(() => {
    if (!product.penaltyRules || product.penaltyRules.length === 0) return undefined;
    return product.penaltyRules.reduce((maxRule, currentRule) => {
      const maxValue = Number(maxRule.value) || 0;
      const currentValue = Number(currentRule.value) || 0;
      return currentValue > maxValue ? currentRule : maxRule;
    }, product.penaltyRules[0]!);
  }, [product.penaltyRules]);

  const applicableTax = useMemo(() => {
    if (!taxConfigs || taxConfigs.length === 0) return null;
    // For simplicity, we'll assume the first tax config is the one to display.
    // A more complex system might link specific taxes to products.
    const tax = taxConfigs[0]!;
    const appliedTo = JSON.parse(tax.appliedTo || '[]') as string[];
    const isTaxable = appliedTo.some((item) => ['serviceFee', 'interest'].includes(item));

    if (!isTaxable) return null;

    const taxableComponents = appliedTo
      .map((component) =>
        ['serviceFee', 'interest'].includes(component) ? t(`taxComponent.${component}`) : '',
      )
      .filter(Boolean);

    let componentsString = '';
    if (taxableComponents.length === 1) {
      componentsString = taxableComponents[0]!;
    } else if (taxableComponents.length > 1) {
      const last = taxableComponents.pop();
      componentsString = `${taxableComponents.join(', ')} & ${last}`;
    }

    return {
      ...tax,
      componentsString,
    };
  }, [taxConfigs, t]);

  if (activeLoan) {
    const instOutstanding = activeInstallment
      ? Math.max(0, (activeInstallment.amount || 0) - (activeInstallment.paidAmount || 0))
      : null;
    const instPenalty = activeInstallment ? Math.max(0, activeInstallment.penaltyAmount || 0) : 0;
    const dueDate = new Date(activeInstallment ? activeInstallment.dueDate : activeLoan.dueDate);
    const daysLeft = daysBetween(asOfDate, dueDate);
    return (
      <div className={cn(card, 'overflow-hidden')}>
        <div className="flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold" style={{ color: inkOf(providerColor) }}>
              {product.name}
            </p>
            <p className="mt-1 text-xs text-stone-500">{t('dueNow')}</p>
            <Money
              amount={balanceDue}
              className="text-[26px] font-extrabold leading-tight text-stone-900"
            />
          </div>
          {isOverdue ? (
            <Pill tone="red">
              <AlertTriangle className="h-3 w-3" />
              {t('overdue')}
            </Pill>
          ) : (
            <Pill tone={daysLeft <= 3 ? 'amber' : 'green'}>
              {daysLeft <= 0 ? t('dueToday') : t('dueInDay', { daysLeft })}
            </Pill>
          )}
        </div>
        <div className="space-y-1.5 border-t border-stone-100 px-4 py-3 text-[13px]">
          <p className="flex items-center gap-1.5 text-stone-600">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
            {isOverdue ? t('wasDue') : t('due')} {formatDate(dueDate, locale)}
          </p>
          {activeInstallment && (
            <p className="text-stone-600">
              {t('installment', { installmentNumber: activeInstallment.installmentNumber })}
              {mergedNextInstallment ? t('mergedWithTheNext') : ''}
              {instOutstanding !== null
                ? t('principalEtb', { instOutstanding: formatCurrency(instOutstanding) })
                : ''}
              {instPenalty > 0 ? t('penaltyEtb', { instPenalty: formatCurrency(instPenalty) }) : ''}
            </p>
          )}
        </div>
        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={() => onRepay(activeLoan, balanceDue)}
            className={cn(btn.primary, 'w-full')}
            style={{ backgroundColor: providerColor, color: onColor }}
          >
            {t('repay')}
          </button>
        </div>
      </div>
    );
  }

  const maxShown =
    product.maxLoan && product.maxLoan > 0 ? product.maxLoan : (product.availableLimit ?? 0);
  // For a purchase the loan is the order's amount. Below the plan's minimum it
  // can never be used (loyalty points only lower the amount); above the limit
  // it is said here, and points on the next step may still bring it within.
  const minLoan = product.minLoan ?? 0;
  const planMax = Math.min(
    product.maxLoan && product.maxLoan > 0 ? product.maxLoan : Infinity,
    trueAvailableLimit,
  );
  const belowMin = !!orderAmount && cents(orderAmount) < cents(minLoan);
  const aboveLimit = !!orderAmount && !belowMin && cents(orderAmount) > cents(planMax);
  const fundsShort = !!orderAmount && !providerCanFund;
  const blocked = !isEligible || availableToBorrow <= 0 || belowMin || fundsShort;
  const reason = checking
    ? null
    : !isEligible
      ? eligibilityReason || t('notEligible')
      : availableToBorrow <= 0
        ? t('limitUsed')
        : belowMin
          ? t('orderBelowMin', { min: formatCurrency(minLoan) })
          : fundsShort
            ? t('providerCantFund')
            : aboveLimit
              ? t('orderAboveLimit')
              : null;
  const fees = [
    Number(product.serviceFee?.value) > 0 && {
      label: t('serviceFee'),
      value: formatFee(product.serviceFee, t),
    },
    Number(product.dailyFee?.value) > 0 && {
      label: t('dailyFee'),
      value: formatFee(product.dailyFee, t, true),
    },
    product.penaltyRules.length > 0 && {
      label: t('latePenalty'),
      value: formatPenaltyRule(maxPenaltyRule, t, 'summary'),
    },
    applicableTax && {
      label: t('tax'),
      value: t('taxRateOn', {
        rate: applicableTax.rate,
        components: applicableTax.componentsString,
      }),
    },
  ].filter(Boolean) as Array<{ label: string; value: string }>;

  return (
    <div className={cn(card, 'p-4')}>
      <div className="flex items-start gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
          style={{ backgroundColor: `${providerColor}22`, color: inkOf(providerColor) }}
        >
          <IconDisplayComponent iconName={product.icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-stone-900">{product.name}</p>
          <p className="mt-0.5 text-[13px] text-stone-600">
            {t('borrowEtb', {
              minLoan: formatCurrency(product.minLoan ?? 0),
              maxShown: formatCurrency(maxShown),
            })}
            {product.duration ? t('days', { duration: product.duration }) : ''}
          </p>
          {!checking && !blocked && trueAvailableLimit > 0 && (
            <p className="mt-1 text-[13px] font-semibold text-emerald-700">
              {t('upToEtbAvailable', { trueAvailableLimit: formatCurrency(trueAvailableLimit) })}
            </p>
          )}
        </div>
      </div>

      {reason && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-[13px] leading-snug text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {reason}
        </p>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        {fees.length > 0 ? (
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center gap-1 text-[13px] font-semibold text-stone-600"
            aria-expanded={isExpanded}
          >
            {t('feesAndTerms')}
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', isExpanded && 'rotate-180')}
            />
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onApply}
          disabled={blocked || checking}
          className={cn(btn.small, 'h-10 px-5 text-sm')}
          style={
            blocked || checking ? undefined : { backgroundColor: providerColor, color: onColor }
          }
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-label={t('checking')} />
          ) : (
            (actionLabel ?? t('apply'))
          )}
        </button>
      </div>

      {isExpanded && fees.length > 0 && (
        <dl className="mt-3 space-y-1.5 rounded-2xl bg-stone-50 p-3 text-[13px]">
          {fees.map((fee) => (
            <div key={fee.label} className="flex justify-between gap-3">
              <dt className="text-stone-500">{fee.label}</dt>
              <dd className="text-right font-medium text-stone-800">{fee.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
