'use client';

/* Moved from gebeya/src/components/loan/product-card.tsx; imports adapted to AppCore. */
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

const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined || isNaN(amount)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

const formatFee = (feeRule: FeeRule | undefined, suffix?: string): string => {
  if (!feeRule || feeRule.value === '' || feeRule.value === null) return 'N/A';
  const numericValue = Number(feeRule.value);
  if (isNaN(numericValue)) return 'N/A';

  if (feeRule.type === 'percentage') {
    return `${numericValue}%${suffix || ''}`;
  }
  return formatCurrency(numericValue) + ' ETB';
};

const formatPenaltyRule = (
  rule: PenaltyRule | undefined,
  type: 'summary' | 'full' = 'full',
): string => {
  if (!rule || rule.value === '' || rule.value === null) return 'N/A';
  const value = Number(rule.value);
  if (isNaN(value)) return 'N/A';

  let valueString = '';
  if (rule.type === 'fixed') {
    valueString = formatCurrency(value) + ' ETB';
  } else {
    valueString = `${value}%`;
  }

  if (type === 'summary') {
    return `${valueString} ${rule.frequency || 'daily'}`;
  }

  let conditionString = '';
  if (rule.type === 'percentageOfPrincipal') {
    valueString += ' of principal';
  } else if (rule.type === 'percentageOfCompound') {
    valueString += ' of outstanding';
  }

  const fromDay = rule.fromDay === '' ? 1 : Number(rule.fromDay);
  const toDay = rule.toDay === '' || rule.toDay === null ? Infinity : Number(rule.toDay);

  if (toDay === Infinity) {
    conditionString = ` from day ${fromDay} onwards`;
  } else {
    conditionString = ` from day ${fromDay} to day ${toDay}`;
  }

  return `${valueString}${conditionString}`;
};

const taxComponentLabels: Record<string, string> = {
  serviceFee: 'Service Fee',
  interest: 'Daily Fee',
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
}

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
  actionLabel = 'Apply',
}: ProductCardProps) {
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
      .map((component) => taxComponentLabels[component])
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
  }, [taxConfigs]);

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
            <p className="mt-1 text-xs text-stone-500">Due now</p>
            <Money
              amount={balanceDue}
              className="text-[26px] font-extrabold leading-tight text-stone-900"
            />
          </div>
          {isOverdue ? (
            <Pill tone="red">
              <AlertTriangle className="h-3 w-3" />
              Overdue
            </Pill>
          ) : (
            <Pill tone={daysLeft <= 3 ? 'amber' : 'green'}>
              {daysLeft <= 0 ? 'Due today' : `Due in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}
            </Pill>
          )}
        </div>
        <div className="space-y-1.5 border-t border-stone-100 px-4 py-3 text-[13px]">
          <p className="flex items-center gap-1.5 text-stone-600">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
            {isOverdue ? 'Was due' : 'Due'} {format(dueDate, 'MMM d, yyyy')}
          </p>
          {activeInstallment && (
            <p className="text-stone-600">
              Installment {activeInstallment.installmentNumber}
              {mergedNextInstallment ? ' · merged with the next one' : ''}
              {instOutstanding !== null
                ? ` · principal ${formatCurrency(instOutstanding)} ETB`
                : ''}
              {instPenalty > 0 ? ` · penalty ${formatCurrency(instPenalty)} ETB` : ''}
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
            Repay
          </button>
        </div>
      </div>
    );
  }

  const maxShown =
    product.maxLoan && product.maxLoan > 0 ? product.maxLoan : (product.availableLimit ?? 0);
  const blocked = !isEligible || availableToBorrow <= 0;
  const reason = checking
    ? null
    : !isEligible
      ? eligibilityReason || 'You are not eligible for this plan right now.'
      : availableToBorrow <= 0
        ? 'You have used your available limit. Repay to borrow again.'
        : null;
  const fees = [
    Number(product.serviceFee?.value) > 0 && {
      label: 'Service fee',
      value: formatFee(product.serviceFee),
    },
    Number(product.dailyFee?.value) > 0 && {
      label: 'Daily fee',
      value: formatFee(product.dailyFee, ' daily'),
    },
    product.penaltyRules.length > 0 && {
      label: 'Late penalty',
      value: formatPenaltyRule(maxPenaltyRule, 'summary'),
    },
    applicableTax && {
      label: 'Tax',
      value: `${applicableTax.rate}% on ${applicableTax.componentsString}`,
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
            Borrow {formatCurrency(product.minLoan ?? 0)} – {formatCurrency(maxShown)} ETB
            {product.duration ? ` · ${product.duration} days` : ''}
          </p>
          {!checking && !blocked && trueAvailableLimit > 0 && (
            <p className="mt-1 text-[13px] font-semibold text-emerald-700">
              Up to {formatCurrency(trueAvailableLimit)} ETB available to you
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
            Fees and terms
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
            <Loader2 className="h-4 w-4 animate-spin" aria-label="Checking" />
          ) : (
            actionLabel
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
