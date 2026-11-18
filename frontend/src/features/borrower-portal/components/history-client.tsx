'use client';

/* Moved from gebeya/src/components/history/history-client.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import React, { useState, useMemo, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import type { LoanDetails, LoanProvider, Tax } from '@/shared/gebeya/lib/types';
import { format } from 'date-fns';
import { ChevronRight, HandCoins, ReceiptText, ShoppingBag } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { IconDisplay } from '@/shared/gebeya/components/icons';
import { RepaymentDialog } from '@/features/borrower-portal/components/loan/repayment-dialog';
import { EarnLink } from '@/features/referral-points/components/earn/earn-link';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  computeActiveInstallmentDue,
  computeLoanLevelDue,
} from '@/shared/gebeya/lib/repayment-due';
import {
  MiniHeader,
  MiniTabBar,
  miniHref,
  tabHref,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  daysBetween,
  EmptyState,
  inkOf,
  Money,
  Pill,
  readableOn,
} from '@/features/borrower-portal/components/mini/ui';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';
const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

interface HistoryClientProps {
  initialLoanHistory: LoanDetails[];
  providers: LoanProvider[];
  taxConfigs: Tax[];
  asOfDate: Date;
}

export function HistoryClient({
  initialLoanHistory,
  providers,
  taxConfigs,
  asOfDate,
}: HistoryClientProps) {
  const locale = useLocale();
  const t = useTranslations('borrowerPortal.historyClient');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const borrowerId = searchParams.get('borrowerId') || '';

  const [loanHistory, setLoanHistory] = useState(initialLoanHistory);
  const [activeTab, setActiveTab] = useState<'active' | 'closed'>('active');
  const [isRepayDialogOpen, setIsRepayDialogOpen] = useState(false);
  const [repayingLoanInfo, setRepayingLoanInfo] = useState<{
    loan: LoanDetails;
    balanceDue: number;
    installmentId?: string;
  } | null>(null);

  useEffect(() => {
    setLoanHistory(initialLoanHistory);
  }, [initialLoanHistory]);

  const handleViewDetails = (loanId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    router.push(`/history/${loanId}?${params.toString()}`);
  };

  const { activeLoans, closedLoans } = useMemo(() => {
    const active = loanHistory.filter((loan) => loan.repaymentStatus === 'Unpaid');
    const closed = loanHistory.filter((loan) => loan.repaymentStatus === 'Paid');
    return { activeLoans: active, closedLoans: closed };
  }, [loanHistory]);

  const totalOutstanding = useMemo(() => {
    return activeLoans.reduce((acc, loan) => {
      const balance = loan.totalRepayableAmount ?? 0;
      return acc + Math.max(0, balance - (loan.repaidAmount || 0));
    }, 0);
  }, [activeLoans]);

  const totalCreditAmount = useMemo(() => {
    return loanHistory.reduce((acc, loan) => acc + loan.loanAmount, 0);
  }, [loanHistory]);

  const totalRepaidAmount = useMemo(() => {
    return loanHistory.reduce((acc, loan) => acc + (loan.repaidAmount || 0), 0);
  }, [loanHistory]);

  const handleRepay = (loan: LoanDetails) => {
    // Same computation the dashboard and the server use, so every surface
    // quotes the identical amount (fees already collected are never re-billed).
    const installments = Array.isArray(loan.installments) ? loan.installments : [];
    if (installments.length > 0) {
      const due = computeActiveInstallmentDue(
        loan,
        loan.product,
        taxConfigs,
        installments,
        asOfDate,
      );
      if (due) {
        setRepayingLoanInfo({ loan, balanceDue: due.total, installmentId: due.installmentId });
        setIsRepayDialogOpen(true);
        return;
      }
    }

    const balanceDue = computeLoanLevelDue(loan, loan.product, taxConfigs, asOfDate);
    setRepayingLoanInfo({ loan, balanceDue });
    setIsRepayDialogOpen(true);
  };

  const handleConfirmRepayment = async (amount: number) => {
    if (!repayingLoanInfo) return;
    try {
      const payload: any = { loanId: repayingLoanInfo.loan.id, amount };
      if (repayingLoanInfo.installmentId) payload.installmentId = repayingLoanInfo.installmentId;
      const response = await bffFetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('failedToProcessPayment'));
      }

      const updatedLoanData = await response.json();

      const finalLoanObject: LoanDetails = {
        ...updatedLoanData,
        providerName: repayingLoanInfo.loan.providerName,
        productName: repayingLoanInfo.loan.productName,
        product: repayingLoanInfo.loan.product,
        provider: repayingLoanInfo.loan.provider,
        disbursedDate: new Date(updatedLoanData.disbursedDate),
        dueDate: new Date(updatedLoanData.dueDate),
        payments: updatedLoanData.payments,
      };

      setLoanHistory((prevHistory) =>
        prevHistory.map((l) => (l.id === updatedLoanData.id ? finalLoanObject : l)),
      );

      toast({
        title: t('paymentSuccessful'),
        description: t('etbHasBeenPaid', { amount: formatCurrency(amount) }),
      });

      try {
        if (typeof window !== 'undefined') {
          const event = new CustomEvent('payment:completed', {
            detail: { loanId: updatedLoanData.id },
          });
          window.dispatchEvent(event);
          try {
            const bc = new BroadcastChannel('payments');
            bc.postMessage({ loanId: updatedLoanData.id });
            bc.close();
          } catch (e) {
            // ignore
          }
        }
      } catch (e) {
        // ignore
      }
    } catch (error: any) {
      toast({
        title: t('paymentError'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsRepayDialogOpen(false);
      setRepayingLoanInfo(null);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPayment = () => {
      // Simply reload server data by refreshing the router
      try {
        // dynamic import to avoid circular client/server issues
        // using window.location.reload as fallback if router isn't available in this component
        window.location.reload();
      } catch (e) {
        // ignore
      }
    };

    window.addEventListener('payment:completed', onPayment as EventListener);
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('payments');
      bc.addEventListener('message', onPayment as EventListener);
    } catch (e) {
      // ignore
    }

    return () => {
      window.removeEventListener('payment:completed', onPayment as EventListener);
      try {
        bc?.close();
      } catch (e) {}
    };
  }, []);

  const shown = activeTab === 'active' ? activeLoans : closedLoans;

  const renderLoanCard = (loan: LoanDetails) => {
    const balanceDue = (loan.totalRepayableAmount ?? 0) - (loan.repaidAmount || 0);
    const provider = providers.find((p) => p.id === loan.product.providerId);
    const color = provider?.colorHex || '#fdb913';
    const active = loan.repaymentStatus === 'Unpaid';
    const activeInstallment = Array.isArray(loan.installments)
      ? loan.installments.find((i: any) => i.isActive)
      : undefined;
    const dueDate = new Date(activeInstallment ? activeInstallment.dueDate : loan.dueDate);
    const daysLeft = daysBetween(asOfDate, dueDate);

    return (
      <div key={loan.id} className={cn(card, 'overflow-hidden')}>
        <button
          type="button"
          onClick={() => handleViewDetails(loan.id)}
          className="mini-pressable flex w-full items-start gap-3 p-4 text-left"
        >
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
            style={{ backgroundColor: `${color}22`, color: inkOf(color) }}
          >
            <IconDisplay iconName={loan.product.icon} className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-stone-900">
                  {loan.productName}
                </span>
                <span className="block truncate text-[13px] text-stone-500">
                  {provider?.name ?? loan.providerName} ·{' '}
                  {formatDate(new Date(loan.disbursedDate), locale)}
                </span>
              </span>
              {active ? (
                daysLeft < 0 ? (
                  <Pill tone="red">{t('overdue')}</Pill>
                ) : (
                  <Pill tone={daysLeft <= 3 ? 'amber' : 'blue'}>
                    {daysLeft === 0
                      ? t('dueToday')
                      : t('dueOn', {
                          date: formatDate(dueDate, locale, { month: 'short', day: 'numeric' }),
                        })}
                  </Pill>
                )
              ) : (
                <Pill tone="green">{t('repaid')}</Pill>
              )}
            </span>
            <span className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-xs text-stone-500">
                {active ? t('leftToPay') : t('borrowed')}
              </span>
              <Money
                amount={active && balanceDue > 0 ? balanceDue : loan.loanAmount}
                className="text-lg font-extrabold text-stone-900"
              />
            </span>
          </span>
        </button>
        {active && (
          <div className="grid grid-cols-2 gap-2 border-t border-stone-100 px-4 py-3">
            <button
              type="button"
              className={cn(btn.outline, 'h-11')}
              onClick={() => handleViewDetails(loan.id)}
            >
              {t('details')}
            </button>
            <button
              type="button"
              className={cn(btn.primary, 'h-11')}
              style={{ backgroundColor: color, color: readableOn(color) }}
              onClick={() => handleRepay(loan)}
            >
              {t('repay')}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader
        title={t('myLoans')}
        right={
          <>
            <EarnLink borrowerId={borrowerId} />
            {activeLoans.length > 0 ? (
              <Link
                href={miniHref('/loan', borrowerId)}
                className="flex h-9 items-center gap-1 rounded-full px-3 text-sm font-semibold text-shop-deeper hover:bg-shop-soft"
              >
                {t('limitPlans')}
                <ChevronRight className="h-4 w-4" />
              </Link>
            ) : null}
          </>
        }
      />

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 pb-6 pt-4">
        <div className="mini-rise rounded-3xl bg-stone-900 p-5 text-white shadow-sm">
          <p className="text-[13px] text-white/70">{t('leftToPay')}</p>
          <Money
            amount={totalOutstanding}
            className="block text-[30px] font-extrabold leading-tight"
          />
          <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/15 pt-3 text-[13px]">
            <div>
              <p className="text-white/60">{t('borrowed')}</p>
              <p className="font-semibold tabular-nums">{formatCurrency(totalCreditAmount)}</p>
            </div>
            <div>
              <p className="text-white/60">{t('repaid')}</p>
              <p className="font-semibold tabular-nums">{formatCurrency(totalRepaidAmount)}</p>
            </div>
            <div>
              <p className="text-white/60">{t('loans')}</p>
              <p className="font-semibold tabular-nums">{loanHistory.length}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 rounded-full bg-stone-200/70 p-1" role="tablist">
          {(
            [
              ['active', t('activeCount', { count: activeLoans.length })],
              ['closed', t('closedCount', { count: closedLoans.length })],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={activeTab === value}
              onClick={() => setActiveTab(value)}
              className={cn(
                'h-10 rounded-full text-sm font-semibold transition',
                activeTab === value ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {shown.length > 0 ? (
            shown.map(renderLoanCard)
          ) : activeTab === 'active' ? (
            <EmptyState
              icon={<HandCoins className="h-8 w-8" />}
              title={t('noActiveLoans')}
              text={t('whenYouBuyWith')}
              action={
                <Link href={tabHref.shop(borrowerId)} className={cn(btn.primary, 'w-full')}>
                  <ShoppingBag className="h-4 w-4" />
                  {t('goToTheShop')}
                </Link>
              }
            />
          ) : (
            <EmptyState
              tone="neutral"
              icon={<ReceiptText className="h-8 w-8" />}
              title={t('noClosedLoansYet')}
              text={t('loansYouHaveFully')}
            />
          )}
        </div>
      </main>

      <MiniTabBar active="loans" borrowerId={borrowerId} />

      {repayingLoanInfo && (
        <RepaymentDialog
          isOpen={isRepayDialogOpen}
          onClose={() => setIsRepayDialogOpen(false)}
          onConfirm={handleConfirmRepayment}
          loan={repayingLoanInfo.loan}
          totalBalanceDue={repayingLoanInfo.balanceDue}
          providerColor={
            providers.find((p) => p.id === repayingLoanInfo.loan.product.providerId)?.colorHex
          }
          taxConfigs={taxConfigs}
          asOfDate={asOfDate}
        />
      )}
    </div>
  );
}
