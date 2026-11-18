'use client';

/* Moved from gebeya/src/app/history/[loanId]/client.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import React, { useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import type { LoanDetails } from '@/shared/gebeya/lib/types';
import { format } from 'date-fns';
import { ArrowDownLeft, CalendarClock, ReceiptText } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { MiniHeader } from '@/features/borrower-portal/components/mini/mini-shell';
import {
  card,
  Money,
  Pill,
  Row,
  shortRef,
  ToneIcon,
} from '@/features/borrower-portal/components/mini/ui';
import { formatDate } from '@/shared/lib/format';

const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

interface LoanDetailClientProps {
  loanDetails: LoanDetails;
}

export function LoanDetailClient({ loanDetails }: LoanDetailClientProps) {
  const locale = useLocale();
  const t = useTranslations('borrowerPortal.loanHistoryDetailClient');
  const searchParams = useSearchParams();
  const backHref = `/history?${new URLSearchParams(searchParams.toString()).toString()}`;

  const { total, principal, interest, penalty, serviceFee, tax } = useMemo(() => {
    if (loanDetails.calculatedRepayment) {
      return loanDetails.calculatedRepayment;
    }
    // Fallback for older data that might not have the pre-calculated value
    const estimate = {
      total: loanDetails.loanAmount + loanDetails.serviceFee,
      principal: loanDetails.loanAmount,
      interest: 0,
      penalty: 0,
      serviceFee: loanDetails.serviceFee,
      tax: 0,
    };
    return estimate;
  }, [loanDetails]);

  const totalOutstanding = Math.max(0, total - (loanDetails.repaidAmount || 0));
  const paid = loanDetails.repaymentStatus === 'Paid';
  const overdue = !paid && new Date() > new Date(loanDetails.dueDate);

  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader back={backHref} title={t('loanDetails')} subtitle={loanDetails.productName} />

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 pb-10 pt-4">
        <div className={cn(card, 'mini-rise p-5')}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-stone-500">
                {loanDetails.productName}
                {loanDetails.providerName ? ` · ${loanDetails.providerName}` : ''}
              </p>
              <p className="mt-2 text-xs text-stone-500">
                {paid ? t('repaidInFull') : t('leftToPay')}
              </p>
              <Money
                amount={paid ? total : totalOutstanding}
                className="block text-[30px] font-extrabold leading-tight text-stone-900"
              />
            </div>
            {paid ? (
              <Pill tone="green">{t('repaid')}</Pill>
            ) : overdue ? (
              <Pill tone="red">{t('overdue')}</Pill>
            ) : (
              <Pill tone="blue">{t('active')}</Pill>
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-stone-100 pt-3 text-[13px]">
            <div>
              <p className="text-stone-500">{t('borrowed')}</p>
              <p className="font-semibold tabular-nums text-stone-900">
                {t('etb', { loanAmount: formatCurrency(loanDetails.loanAmount) })}
              </p>
            </div>
            {!paid && (
              <div className="text-right">
                <p className="text-stone-500">{t('repaidSoFar')}</p>
                <p className="font-semibold tabular-nums text-stone-900">
                  {t('etb2', { repaidAmount: formatCurrency(loanDetails.repaidAmount || 0) })}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className={cn(card, 'flex items-center gap-3 p-4')}>
          <ToneIcon tone={overdue ? 'red' : paid ? 'green' : 'amber'}>
            <CalendarClock className="h-[18px] w-[18px]" />
          </ToneIcon>
          <div>
            <p className="text-xs text-stone-500">{t('dueDate')}</p>
            <p className="text-[15px] font-semibold text-stone-900">
              {formatDate(loanDetails.dueDate, locale, { dateStyle: 'long' })}
            </p>
          </div>
        </div>

        <section className={cn(card, 'space-y-2.5 p-5')}>
          <h2 className="text-[15px] font-semibold text-stone-900">{t('whatMakesUpThe')}</h2>
          <Row label={t('principal')} value={`${formatCurrency(principal)} ETB`} />
          <Row
            label={t('serviceFee', {
              value:
                loanDetails.product.serviceFee.type === 'percentage'
                  ? `${loanDetails.product.serviceFee.value}%`
                  : 'fixed',
            })}
            value={`${formatCurrency(serviceFee)} ETB`}
          />
          <Row label={t('dailyFee')} value={`${formatCurrency(interest)} ETB`} />
          <Row label={t('penalty')} value={`${formatCurrency(penalty)} ETB`} />
          {tax > 0 && <Row label={t('tax')} value={`${formatCurrency(tax)} ETB`} />}
          <div className="border-t border-stone-100 pt-2.5">
            <Row strong label={t('total')} value={`${formatCurrency(total)} ETB`} />
          </div>
        </section>

        <section className={cn(card, 'overflow-hidden')}>
          <h2 className="px-5 pb-1 pt-4 text-[15px] font-semibold text-stone-900">
            {t('repayments')}
          </h2>
          {loanDetails.payments.length === 0 ? (
            <p className="flex items-center gap-2 px-5 pb-5 pt-2 text-sm text-stone-500">
              <ReceiptText className="h-4 w-4" />
              {t('noRepaymentsYet')}
            </p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {loanDetails.payments.map((payment) => (
                <li key={payment.id} className="flex items-center gap-3 px-5 py-3">
                  <ToneIcon tone="green" className="h-9 w-9">
                    <ArrowDownLeft className="h-4 w-4" />
                  </ToneIcon>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-stone-900">{t('repayment')}</p>
                    <p className="text-xs text-stone-500">
                      {formatDate(payment.date, locale, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-emerald-700">
                    {t('etb3', { amount: formatCurrency(payment.amount) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="text-center text-xs text-stone-500">
          {t('loanReference', { id: shortRef(loanDetails.id) })}
          <span className="mt-0.5 block select-all font-mono text-[11px] text-stone-400">
            {loanDetails.id}
          </span>
        </p>
      </main>
    </div>
  );
}
