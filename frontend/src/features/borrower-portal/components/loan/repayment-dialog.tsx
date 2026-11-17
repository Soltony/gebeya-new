'use client';

/* Moved from gebeya/src/components/loan/repayment-dialog.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useMemo, useEffect } from 'react';
import type { LoanDetails, LoanProduct, Tax } from '@/shared/gebeya/lib/types';
import { AlertCircle, Delete, Loader2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { calculateTotalRepayable } from '@/shared/gebeya/lib/loan-calculator';
import { computeActiveInstallmentDue } from '@/shared/gebeya/lib/repayment-due';
import { isMergedStatus, isSettledStatus } from '@/shared/gebeya/lib/installment-status';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { btn, MiniSheet, readableOn, Row } from '@/features/borrower-portal/components/mini/ui';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
const formatCurrency = (amount: number) => {
  if (amount === null || amount === undefined || isNaN(amount)) return '0.00';
  return (
    new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      amount,
    ) + ' ETB'
  );
};

interface RepaymentDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (amount: number) => void;
  loan: LoanDetails;
  totalBalanceDue: number;
  providerColor?: string;
  taxConfigs: Tax[];
  asOfDate: Date;
}

// Extend the window type to include myJsChannel
declare global {
  interface Window {
    myJsChannel?: { postMessage: (msg: string) => void };
  }
}

export function RepaymentDialog({
  isOpen,
  onClose,
  onConfirm,
  loan,
  totalBalanceDue,
  providerColor = '#fdb913',
  taxConfigs,
  asOfDate,
}: RepaymentDialogProps) {
  const t = useTranslations('borrowerPortal.repaymentDialog');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (isOpen) {
      setAmount(totalBalanceDue.toFixed(2));
      setError('');
      setIsProcessing(false);
    }
  }, [isOpen, totalBalanceDue]);

  const remainingAmount = useMemo(() => {
    const enteredAmount = parseFloat(amount) || 0;
    return totalBalanceDue - enteredAmount;
  }, [amount, totalBalanceDue]);

  const validateAmount = (value: string) => {
    const numericAmount = parseFloat(value);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      setError(t('pleaseEnterAValid'));
      return false;
    }
    if (numericAmount > totalBalanceDue + 1e-9) {
      // Use a small epsilon for float comparison
      setError(t('amountCannotBeMore', { totalBalanceDue: formatCurrency(totalBalanceDue) }));
      return false;
    }
    setError('');
    return true;
  };

  const handleNumberClick = (num: string) => {
    if (num === '.' && amount.includes('.')) return;
    const newAmount = amount + num;
    setAmount(newAmount);
    validateAmount(newAmount);
  };

  const handleBackspace = () => {
    const newAmount = amount.slice(0, -1);
    setAmount(newAmount);
    validateAmount(newAmount);
  };

  const handleConfirm = async () => {
    const numericAmount = parseFloat(amount);
    if (!validateAmount(amount) || isNaN(numericAmount)) {
      return;
    }

    setIsProcessing(true);
    setError('');

    try {
      // Step 1: Call our backend to get the payment token
      const initiateResponse = await bffFetch('/api/initiate-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: numericAmount, loanId: loan.id }),
      });

      if (!initiateResponse.ok) {
        const errorData = await initiateResponse.json();
        throw new Error(errorData.error || t('failedToInitiatePayment'));
      }

      const { paymentToken, transactionId } = await initiateResponse.json();

      // Step 2: Post the payment token to the Super App via JS Channel
      if (typeof window !== 'undefined' && window.myJsChannel?.postMessage) {
        window.myJsChannel.postMessage(JSON.stringify({ token: paymentToken }));

        toast({
          title: t('processingPayment'),
          description: t('yourPaymentRequestHas'),
        });

        // NOTE: The actual loan update will happen when the callback is received.
        // For a better UX, we optimistically close the dialog.
        onClose();
      } else {
        console.error('NIB Super App channel (window.myJsChannel) not found.');
        throw new Error(t('couldNotCommunicateWith'));
      }
    } catch (err: any) {
      setError(err.message || t('anUnknownErrorOccurred'));
    } finally {
      setIsProcessing(false);
    }
  };

  const numberPadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  const activeInstallment = useMemo(() => {
    const installments = Array.isArray((loan as any)?.installments)
      ? (loan as any).installments
      : [];
    return installments.find((i: any) => i && i.isActive && !isSettledStatus(i.status));
  }, [loan]);

  const mergedNextInstallment = useMemo(() => {
    const installments = Array.isArray((loan as any)?.installments)
      ? (loan as any).installments
      : [];
    if (!activeInstallment) return undefined;
    return installments.find(
      (i: any) =>
        i &&
        isMergedStatus(i.status) &&
        i.installmentNumber === activeInstallment.installmentNumber + 1,
    );
  }, [loan, activeInstallment]);

  const isInstallmentPayment = !!activeInstallment;

  const breakdown = useMemo(() => {
    if (!loan || !loan.product)
      return { principal: 0, interest: 0, penalty: 0, serviceFee: 0, tax: 0 };

    // Installment loans: identical computation to the server's payment
    // guard, so the quoted breakdown always matches what will be accepted.
    const installments = Array.isArray((loan as any)?.installments)
      ? (loan as any).installments
      : [];
    if (isInstallmentPayment && installments.length > 0) {
      const due = computeActiveInstallmentDue(
        loan,
        loan.product,
        taxConfigs,
        installments,
        asOfDate,
      );
      if (due) {
        return {
          principal: due.principalRemaining,
          interest: due.interestDue,
          penalty: due.penaltyRemaining,
          serviceFee: due.serviceFeeDue,
          tax: due.taxDue,
        };
      }
    }

    // For non-installment loans, estimate the remaining buckets by
    // replaying the payment priority over what has been repaid.
    const totals = calculateTotalRepayable(loan, loan.product, taxConfigs, asOfDate);
    const alreadyRepaid = loan.repaidAmount || 0;
    let remaining = alreadyRepaid;

    const penaltyPaid = Math.min(totals.penalty, remaining);
    remaining = Math.max(0, remaining - penaltyPaid);

    const serviceFeePaid = Math.min(totals.serviceFee, remaining);
    remaining = Math.max(0, remaining - serviceFeePaid);

    const interestPaid = Math.min(totals.interest, remaining);
    remaining = Math.max(0, remaining - interestPaid);

    const taxPaid = Math.min(totals.tax, remaining);
    remaining = Math.max(0, remaining - taxPaid);

    const principalPaid = remaining;

    return {
      principal: Math.max(0, totals.principal - principalPaid),
      serviceFee: Math.max(0, totals.serviceFee - serviceFeePaid),
      interest: Math.max(0, totals.interest - interestPaid),
      penalty: Math.max(0, totals.penalty - penaltyPaid),
      tax: Math.max(0, totals.tax - taxPaid),
    };
  }, [loan, taxConfigs, isInstallmentPayment, asOfDate]);

  const color = /^#[0-9a-f]{6}$/i.test(providerColor) ? providerColor : '#fdb913';
  const numeric = parseFloat(amount) || 0;
  const keyClass =
    'mini-pressable flex h-14 items-center justify-center rounded-2xl bg-stone-100 text-2xl font-semibold text-stone-900 hover:bg-stone-200 active:bg-stone-200';

  return (
    <MiniSheet
      open={isOpen}
      onOpenChange={(open) => !open && !isProcessing && onClose()}
      title={t('repayYourLoan')}
      description={
        isInstallmentPayment && activeInstallment
          ? t('installment', {
              productName: loan.productName,
              installmentNumber: activeInstallment.installmentNumber,
            })
          : loan.productName
      }
      footer={
        <button
          type="button"
          className={cn(btn.primary, 'w-full')}
          onClick={handleConfirm}
          disabled={!!error || isProcessing || numeric <= 0}
          style={
            !!error || isProcessing || numeric <= 0
              ? undefined
              : { backgroundColor: color, color: readableOn(color) }
          }
        >
          {isProcessing ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            t('pay', { numeric: formatCurrency(numeric) })
          )}
        </button>
      }
    >
      <div className="text-center">
        <p className="text-xs font-medium text-stone-500">{t('amountToPay')}</p>
        <p className="mt-1 break-all text-[38px] font-extrabold leading-tight tabular-nums text-stone-900">
          {amount || '0'}
          <span className="ml-1.5 text-lg font-semibold text-stone-400">{t('etb')}</span>
        </p>
        <div className="mt-2 flex justify-center">
          <button
            type="button"
            onClick={() => {
              const full = totalBalanceDue.toFixed(2);
              setAmount(full);
              validateAmount(full);
            }}
            className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-200"
          >
            {t('payTheFull', { totalBalanceDue: formatCurrency(totalBalanceDue) })}
          </button>
        </div>
        {error ? (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-red-600">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        ) : (
          <p className="mt-3 text-[13px] text-stone-500">
            {t('leftAfterThisPayment', { value: formatCurrency(Math.max(0, remainingAmount)) })}
          </p>
        )}
      </div>

      <details className="mt-4 rounded-2xl bg-stone-50 p-3.5 text-[13px]">
        <summary className="cursor-pointer font-semibold text-stone-700">
          {t('whatYouOwe', { totalBalanceDue: formatCurrency(totalBalanceDue) })}
        </summary>
        <div className="mt-2 space-y-1.5">
          {isInstallmentPayment && activeInstallment && (
            <p className="text-xs text-stone-500">
              {t('installmentPenaltyAsOf', {
                installmentNumber: activeInstallment.installmentNumber,
              })}
              {mergedNextInstallment
                ? t('includesInstallment', {
                    installmentNumber: mergedNextInstallment.installmentNumber,
                  })
                : ''}
            </p>
          )}
          <Row label={t('principal')} value={formatCurrency(breakdown.principal)} />
          <Row label={t('serviceFee')} value={formatCurrency(breakdown.serviceFee)} />
          <Row label={t('dailyFee')} value={formatCurrency(breakdown.interest)} />
          <Row label={t('penalty')} value={formatCurrency(breakdown.penalty)} />
          <Row label={t('tax')} value={formatCurrency(breakdown.tax)} />
        </div>
      </details>

      <div className="mt-4 grid grid-cols-3 gap-2" aria-label={t('keypad')}>
        {numberPadKeys.map((key) => (
          <button
            key={key}
            type="button"
            className={keyClass}
            onClick={() => handleNumberClick(key)}
          >
            {key}
          </button>
        ))}
        <button type="button" className={keyClass} onClick={() => handleNumberClick('.')}>
          .
        </button>
        <button type="button" className={keyClass} onClick={() => handleNumberClick('0')}>
          0
        </button>
        <button
          type="button"
          className={keyClass}
          onClick={handleBackspace}
          aria-label={t('deleteTheLastDigit')}
        >
          <Delete className="h-6 w-6" />
        </button>
      </div>
    </MiniSheet>
  );
}
