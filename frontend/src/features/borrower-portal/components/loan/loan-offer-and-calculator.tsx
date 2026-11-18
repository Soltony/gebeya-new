'use client';

/* Moved from gebeya/src/components/loan/loan-offer-and-calculator.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import { useState, useEffect } from 'react';
import type {
  LoanProduct,
  LoanDetails,
  CheckLoanEligibilityOutput,
  FeeRule,
  PenaltyRule,
  Tax,
} from '@/shared/gebeya/lib/types';
import { addDays, format, endOfDay } from 'date-fns';
import { AlertCircle, ChevronDown, Info, Loader2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import {
  calculateTotalRepayable,
  calculateInclusiveTax,
} from '@/shared/gebeya/lib/loan-calculator';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/shadcn/collapsible';
import { ActionBar } from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  inkOf,
  Money,
  readableOn,
  Row,
  Skeleton,
} from '@/features/borrower-portal/components/mini/ui';
import { formatDate } from '@/shared/lib/format';

interface LoanOfferAndCalculatorProps {
  product: LoanProduct;
  taxConfigs: Tax[];
  isLoading: boolean;
  eligibilityResult: CheckLoanEligibilityOutput | null;
  onAccept: (
    details: Omit<LoanDetails, 'id' | 'providerName' | 'productName' | 'payments'>,
  ) => void;
  providerColor?: string;
  isSubmitting?: boolean;
  isBnplOrder?: boolean;
  bnplAmount?: number;
  /** Pay later: back to the loan plans, offered when this plan can't lend the order's amount. */
  onChangePlan?: () => void;
}

/** Amounts compared in whole cents, so 8 and 7.999999 count as the same. */
const cents = (amount: number) => Math.round(amount * 100);

const formatCurrency = (amount: number) => {
  if (amount === null || amount === undefined || isNaN(amount)) return '0.00 ETB';
  return (
    new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount) + ' ETB'
  );
};

const formatFee = (feeRule: FeeRule | undefined, suffix?: string): string => {
  if (!feeRule || feeRule.value === '' || feeRule.value === null) return 'N/A';
  const numericValue = Number(feeRule.value);
  if (isNaN(numericValue)) return 'N/A';

  if (feeRule.type === 'percentage') {
    return `${numericValue}%${suffix || ''}`;
  }
  return formatCurrency(numericValue);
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

export function LoanOfferAndCalculator({
  product,
  taxConfigs,
  isLoading,
  eligibilityResult,
  onAccept,
  providerColor = 'var(--brand-primary)',
  isSubmitting = false,
  isBnplOrder = false,
  bnplAmount,
  onChangePlan,
}: LoanOfferAndCalculatorProps) {
  const locale = useLocale();
  const tr = useTranslations('borrowerPortal.loanOfferAndCalculator');
  const [loanAmount, setLoanAmount] = useState<number | string>('');
  const [amountError, setAmountError] = useState('');
  const [isPenaltyDetailsOpen, setIsPenaltyDetailsOpen] = useState(false);
  const [calculationResult, setCalculationResult] = useState<any>(null);

  const { suggestedLoanAmountMin = 0, suggestedLoanAmountMax = 0 } = eligibilityResult || {};

  // If product.maxLoan is not configured (0 or negative), treat it as no cap and rely on suggestedLoanAmountMax
  const effectiveProductMax =
    typeof product.maxLoan === 'number' && product.maxLoan > 0 ? product.maxLoan : Infinity;
  const minLoan = Math.max(product.minLoan ?? 0, suggestedLoanAmountMin);
  const maxLoan = Math.min(effectiveProductMax, suggestedLoanAmountMax);

  useEffect(() => {
    if (isBnplOrder && bnplAmount && bnplAmount > 0) {
      setLoanAmount(bnplAmount);
    } else {
      const initialAmount = Math.min(product.availableLimit ?? maxLoan, maxLoan);
      setLoanAmount(initialAmount);
    }
  }, [product.id, product.availableLimit, maxLoan, isBnplOrder, bnplAmount]);

  useEffect(() => {
    const calculate = () => {
      const numericLoanAmount =
        typeof loanAmount === 'string' ? parseFloat(loanAmount) : loanAmount;
      if (!eligibilityResult?.isEligible || isNaN(numericLoanAmount) || numericLoanAmount <= 0) {
        setCalculationResult(null);
        return;
      }

      const disbursedDate = new Date();
      const duration = product.duration ?? 30;
      const dueDate = duration === 0 ? endOfDay(disbursedDate) : addDays(disbursedDate, duration);

      let serviceFee = 0;
      if (product.serviceFeeEnabled && product.serviceFee && product.serviceFee.value) {
        const feeValue =
          typeof product.serviceFee.value === 'string'
            ? parseFloat(product.serviceFee.value)
            : product.serviceFee.value || 0;
        serviceFee =
          product.serviceFee.type === 'fixed' ? feeValue : numericLoanAmount * (feeValue / 100);
      }

      const tempLoan: LoanDetails = {
        id: 'temp',
        borrowerId: '',
        loanAmount: numericLoanAmount,
        serviceFee: serviceFee,
        disbursedDate,
        dueDate,
        repaymentStatus: 'Unpaid',
        payments: [],
        productName: product.name,
        providerName: '',
        repaidAmount: 0,
        penaltyAmount: 0,
        product: product,
      };

      const result = calculateTotalRepayable(tempLoan, product, taxConfigs, dueDate);

      const inclusiveTax = calculateInclusiveTax(numericLoanAmount, taxConfigs);
      const inclusiveTaxItems = taxConfigs
        .filter((t) => t.isInclusive && t.rate > 0 && (!t.status || t.status === 'ACTIVE'))
        .map((t) => ({
          name: t.name || tr('inclusiveTax'),
          amount: Math.round(numericLoanAmount * (t.rate / 100) * 100) / 100,
        }));

      setCalculationResult({
        ...result,
        disbursedDate,
        dueDate,
        penaltyAmount: 0,
        inclusiveTax,
        inclusiveTaxItems,
        netDisbursedAmount: numericLoanAmount - inclusiveTax,
      });
    };

    calculate();
  }, [loanAmount, eligibilityResult, product, taxConfigs, tr]);

  const validateAmount = (amount: number | string) => {
    const numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount;
    if (isNaN(numericAmount) || numericAmount > maxLoan || numericAmount < minLoan) {
      setAmountError(
        tr('amountBetween', { min: formatCurrency(minLoan), max: formatCurrency(maxLoan) }),
      );
      return false;
    }
    setAmountError('');
    return true;
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (value === '') {
      setLoanAmount('');
      setAmountError(
        tr('amountBetween', { min: formatCurrency(minLoan), max: formatCurrency(maxLoan) }),
      );
    } else {
      setLoanAmount(value);
      validateAmount(value);
    }
  };

  const numericLoanAmount = typeof loanAmount === 'string' ? parseFloat(loanAmount) : loanAmount;
  const fixedAmount = Boolean(isBnplOrder && bnplAmount);
  // Pay later: the order sets the amount and there is no field to change it,
  // so a plan that can't lend it says why (and the way back to the plans)
  // instead of leaving a button that stops working. Worked out on every render:
  // loyalty points can still bring the amount within the plan's limit.
  const planProblem =
    !fixedAmount || isNaN(numericLoanAmount)
      ? null
      : maxLoan <= 0
        ? tr('planNotAvailableNow')
        : cents(numericLoanAmount) < cents(minLoan)
          ? tr('orderBelowPlanMin', {
              min: formatCurrency(minLoan),
              amount: formatCurrency(numericLoanAmount),
            })
          : cents(numericLoanAmount) > cents(maxLoan)
            ? tr('orderAbovePlanLimit', {
                max: formatCurrency(maxLoan),
                amount: formatCurrency(numericLoanAmount),
              })
            : null;

  const handleAccept = () => {
    if (calculationResult && !isNaN(numericLoanAmount)) {
      if (fixedAmount ? planProblem : !validateAmount(numericLoanAmount)) {
        return;
      }
      onAccept({
        loanAmount: numericLoanAmount,
        repaymentStatus: 'Unpaid',
        repaidAmount: 0,
        ...calculationResult,
      });
    }
  };

  // The provider's brand colour (a hex value), else Gebeya gold.
  const color = /^#[0-9a-f]{6}$/i.test(providerColor) ? providerColor : '#fdb913';
  const onColor = readableOn(color);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 rounded-3xl" />
        <Skeleton className="h-32 rounded-3xl" />
      </div>
    );
  }

  if (!eligibilityResult) {
    return null; // Or some other placeholder
  }

  if (!eligibilityResult.isEligible) {
    return (
      <div className="flex items-start gap-3 rounded-3xl bg-red-50 p-5 text-red-900">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">{tr('notEligibleForThis')}</p>
          <p className="mt-1 text-sm">{eligibilityResult.reason || tr('weReSorryBut')}</p>
        </div>
      </div>
    );
  }

  const cannotAccept =
    (fixedAmount ? !!planProblem : !!amountError) || isSubmitting || !calculationResult;

  return (
    <div className="space-y-4">
      <div className={cn(card, 'p-5')}>
        <p className="text-[13px] font-semibold" style={{ color: inkOf(color) }}>
          {product.name}
        </p>
        {fixedAmount ? (
          <>
            <p className="mt-3 text-xs font-medium text-stone-500">{tr('orderAmount')}</p>
            <Money
              amount={Number(loanAmount)}
              className="mt-0.5 block text-[32px] font-extrabold leading-tight text-stone-900"
            />
            <p className="mt-1 text-[13px] leading-snug text-stone-500">{tr('yourLoanPaysThe')}</p>
          </>
        ) : (
          <>
            <label htmlFor="loanAmount" className="mt-3 block text-xs font-medium text-stone-500">
              {tr('howMuchDoYou')}
            </label>
            <div
              className="mt-1 flex items-baseline gap-2 border-b-2 pb-1 transition-colors"
              style={{ borderColor: amountError ? '#dc2626' : color }}
            >
              <input
                id="loanAmount"
                type="number"
                inputMode="decimal"
                value={loanAmount}
                onChange={handleAmountChange}
                min={minLoan}
                max={maxLoan}
                aria-invalid={Boolean(amountError)}
                aria-describedby="loanAmount-hint"
                className="w-full min-w-0 bg-transparent text-[34px] font-extrabold tabular-nums text-stone-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="text-lg font-semibold text-stone-400">{tr('etb')}</span>
            </div>
            {amountError ? (
              <p id="loanAmount-hint" className="mt-2 text-sm text-red-600">
                {amountError}
              </p>
            ) : (
              <div id="loanAmount-hint" className="mt-2 flex flex-wrap items-center gap-2">
                <p className="text-[13px] text-stone-500">
                  {tr('youCanBorrow', {
                    minLoan: formatCurrency(minLoan ?? 0),
                    maxLoan: formatCurrency(maxLoan ?? 0),
                  })}
                </p>
                {Number.isFinite(maxLoan) && maxLoan > 0 && Number(loanAmount) !== maxLoan ? (
                  <button
                    type="button"
                    onClick={() => {
                      setLoanAmount(maxLoan);
                      validateAmount(maxLoan);
                    }}
                    className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-200"
                  >
                    {tr('useTheMaximum')}
                  </button>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>

      {calculationResult && (
        <>
          <div className={cn(card, 'space-y-2.5 p-5')}>
            <p className="text-[15px] font-semibold text-stone-900">{tr('costOfThisLoan')}</p>
            <Row
              label={isBnplOrder ? tr('loanAmount') : tr('youBorrow')}
              value={formatCurrency(Number(loanAmount))}
            />
            {Number(product.serviceFee?.value) > 0 && (
              <Row
                label={tr('serviceFee', { serviceFee: formatFee(product.serviceFee) })}
                value={formatCurrency(calculationResult.serviceFee)}
              />
            )}
            {Number(product.dailyFee?.value) > 0 && (
              <Row
                label={tr('dailyFee', { dailyFee: formatFee(product.dailyFee) })}
                value={formatCurrency(calculationResult.interest)}
              />
            )}
            {calculationResult.tax > 0 && (
              <Row label={tr('tax')} value={formatCurrency(calculationResult.tax)} />
            )}

            {calculationResult.inclusiveTax > 0 && (
              <div className="space-y-1.5 rounded-2xl bg-amber-50 p-3">
                {(calculationResult.inclusiveTaxItems?.length > 0
                  ? calculationResult.inclusiveTaxItems
                  : [{ name: tr('inclusiveTax'), amount: calculationResult.inclusiveTax }]
                ).map((item: { name: string; amount: number }, idx: number) => (
                  <div key={idx} className="flex justify-between gap-3 text-[13px] text-amber-900">
                    <span>
                      {item.name}{' '}
                      <span className="text-amber-800/70">{tr('takenFromTheAmount')}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      −{formatCurrency(item.amount)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-amber-200 pt-1.5 text-[13px] font-semibold text-amber-950">
                  <span>{tr('youReceive')}</span>
                  <span className="tabular-nums">
                    {formatCurrency(calculationResult.netDisbursedAmount)}
                  </span>
                </div>
              </div>
            )}

            {product.penaltyRules && product.penaltyRules.length > 0 && (
              <Collapsible open={isPenaltyDetailsOpen} onOpenChange={setIsPenaltyDetailsOpen}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between pt-1 text-[13px] font-semibold text-stone-700"
                  >
                    <span className="flex items-center gap-1.5">
                      <Info className="h-3.5 w-3.5" />
                      {tr('ifYouPayLate')}
                    </span>
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 transition-transform',
                        isPenaltyDetailsOpen && 'rotate-180',
                      )}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="mt-2 space-y-1 rounded-2xl bg-stone-50 p-3 text-[13px] text-stone-600">
                    {(product.penaltyRules || []).map((rule) => (
                      <li key={rule.id}>• {formatPenaltyRule(rule, tr)}</li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>

          <div className="rounded-3xl p-5" style={{ backgroundColor: `${color}26` }}>
            <p className="text-[13px] font-medium text-stone-700">{tr('youLlRepay')}</p>
            <Money
              amount={calculationResult.total}
              className="block text-[30px] font-extrabold leading-tight text-stone-900"
            />
            <p className="text-[13px] text-stone-700">
              {tr('by')} {formatDate(calculationResult.dueDate, locale, { dateStyle: 'long' })}
            </p>
          </div>
        </>
      )}

      <ActionBar spacer={planProblem ? 'h-48' : 'h-32'}>
        {planProblem ? (
          <>
            <p
              role="status"
              className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-[13px] leading-snug text-amber-900"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              {planProblem}
            </p>
            {onChangePlan ? (
              <button
                type="button"
                className={cn(btn.primary, 'mt-3 w-full')}
                onClick={onChangePlan}
                style={{ backgroundColor: color, color: onColor }}
              >
                {tr('chooseAnotherPlan')}
              </button>
            ) : null}
          </>
        ) : (
          <>
            <button
              type="button"
              className={cn(btn.primary, 'w-full')}
              onClick={handleAccept}
              disabled={cannotAccept}
              style={cannotAccept ? undefined : { backgroundColor: color, color: onColor }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  {tr('processing')}
                </>
              ) : isBnplOrder ? (
                tr('acceptAndPlaceOrder')
              ) : (
                tr('acceptAndGetThe')
              )}
            </button>
            <p className="mt-2 text-center text-[11px] text-stone-500">
              {tr('byAcceptingYouAgree')}
            </p>
          </>
        )}
      </ActionBar>
    </div>
  );
}
