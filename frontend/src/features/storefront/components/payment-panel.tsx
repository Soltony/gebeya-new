'use client';

import { CircleCheck, Clock, Info, Loader2, Smartphone, Wallet } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { PAYMENT_PROMPT_ANSWERED_SECONDS } from '@/shared/gebeya/lib/payment-summary';
import { cn } from '@/shared/lib/cn';
import type { OrderPayment, StoreOrder } from '../types';
import { buttonClass, cardClass, Money, useMoney } from './ui';

// While the customer answers the prompt; the server asks the bank at most every 10 s.
const AWAITING_POLL_MS = 3_000;
// After that, until the bank reports back.
const AWAITING_SLOW_POLL_MS = 15_000;
const PROCESSING_POLL_MS = 10_000;

/** True once the prompt has been out long enough to have been answered. */
export function promptAnswered(payment: OrderPayment, now = Date.now()): boolean {
  return (
    !!payment.promptSentAt &&
    now - Date.parse(payment.promptSentAt) >= PAYMENT_PROMPT_ANSWERED_SECONDS * 1000
  );
}

/** How often to ask about the payment, or false when nothing is in flight. */
export function paymentPollInterval(payment: OrderPayment): number | false {
  if (payment.state === 'PROCESSING') return PROCESSING_POLL_MS;
  if (payment.state === 'AWAITING_PIN')
    return promptAnswered(payment) ? AWAITING_SLOW_POLL_MS : AWAITING_POLL_MS;
  return false;
}

/** Where paying for the order stands, and what the customer does next. */
export function PaymentPanel({
  order,
  busy,
  onPay,
  onResend,
}: Readonly<{
  order: StoreOrder;
  busy: boolean;
  onPay: () => void;
  onResend: () => void;
}>) {
  const t = useTranslations('storefront.payment');
  const format = useFormatter();
  const money = useMoney();
  const { payment } = order;
  const amount = money(payment.amount);

  if (payment.state === 'PAID') {
    return (
      <section className="store-rise overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-500 to-emerald-600 p-5 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <span className="store-pop flex h-12 w-12 items-center justify-center rounded-full bg-white/20">
            <CircleCheck className="h-7 w-7" />
          </span>
          <div>
            <p className="text-lg font-bold">{t('paid', { amount })}</p>
            {payment.paidAt ? (
              <p className="text-sm text-white/80">
                {format.dateTime(new Date(payment.paidAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
            ) : null}
          </div>
        </div>
        {payment.cbsReference ? (
          <p className="mt-4 rounded-xl bg-white/15 px-3 py-2 font-mono text-xs tracking-wide">
            {t('bankReference', { reference: payment.cbsReference })}
          </p>
        ) : null}
      </section>
    );
  }

  if (payment.state === 'PROCESSING') {
    return (
      <Panel
        tone="info"
        icon={<Clock className="h-5 w-5 animate-pulse" />}
        title={t('processingTitle')}
      >
        <p>{t('processingText')}</p>
      </Panel>
    );
  }

  if (payment.state === 'AWAITING_PIN') {
    const resend = payment.canPay ? (
      <button
        type="button"
        onClick={onResend}
        disabled={busy}
        className={cn(buttonClass.outline, 'mt-3 h-10 w-full text-xs')}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t('resend')}
      </button>
    ) : null;

    if (promptAnswered(payment)) {
      // The customer may have paid: only the bank's confirmation can tell.
      return (
        <Panel tone="info" icon={<Clock className="h-5 w-5" />} title={t('waitingBankTitle')}>
          <p>{t('waitingBankText', { amount })}</p>
          {payment.message ? <p className="mt-1">{payment.message}</p> : null}
          {resend}
        </Panel>
      );
    }

    return (
      <section className={cn(cardClass, 'p-5')}>
        <div className="flex flex-col items-center text-center">
          <span className="relative flex h-20 w-20 items-center justify-center" aria-hidden>
            <span className="absolute inset-0 animate-ping rounded-full bg-shop/40" />
            <span className="absolute inset-2 rounded-full bg-shop/30" />
            <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-shop text-stone-900">
              <Smartphone className="h-7 w-7" />
            </span>
          </span>
          <p className="mt-4 text-lg font-bold text-stone-900">{t('checkPhoneTitle')}</p>
          <p className="mt-1 text-sm text-stone-600">
            {t('checkPhoneText', { amount, phone: payment.phone })}
          </p>
          {payment.message ? (
            <p className="mt-2 text-sm text-stone-500">{payment.message}</p>
          ) : null}
        </div>
        {resend ?? <p className="mt-4 text-center text-xs text-stone-500">{t('resendLater')}</p>}
      </section>
    );
  }

  let text: string;
  if (order.status === 'CANCELLED') text = t('cancelledText');
  else if (!payment.enabled) text = t('disabledText');
  else if (!payment.merchantCanReceive && order.status !== 'DELIVERED')
    text = t('merchantCantReceive');
  else if (order.status === 'PENDING_MERCHANT_CONFIRMATION')
    text = t('pendingText', { phone: payment.phone });
  else if (order.status === 'ON_DELIVERY') text = t('onDeliveryText', { phone: payment.phone });
  else text = t('deliveredUnpaidText');

  const canPay = payment.canPay && payment.state === 'UNPAID';
  return (
    <section className={cn(cardClass, 'p-5')}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
          <Wallet className="h-5 w-5 text-shop-deep" />
          {t('title')}
        </h2>
        <Money amount={payment.amount} className="text-base font-bold text-stone-900" />
      </div>
      <p className="mt-2 text-sm leading-relaxed text-stone-600">{text}</p>
      {payment.message && order.status === 'ON_DELIVERY' ? (
        <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {t('lastAttempt', { message: payment.message })}
        </p>
      ) : null}
      {canPay ? (
        <button
          type="button"
          onClick={onPay}
          disabled={busy}
          className={cn(buttonClass.primary, 'mt-4 h-12 w-full text-base')}
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : t('pay', { amount })}
        </button>
      ) : null}
    </section>
  );
}

function Panel({
  tone,
  icon,
  title,
  children,
}: Readonly<{ tone: 'info'; icon: ReactNode; title: string; children: ReactNode }>) {
  return (
    <section
      className={cn(
        'rounded-3xl p-5 text-sm leading-relaxed ring-1',
        tone === 'info' && 'bg-sky-50 text-sky-900 ring-sky-100',
      )}
    >
      <p className="flex items-center gap-2 text-base font-bold">
        {icon}
        {title}
      </p>
      <div className="mt-2 text-sky-900/80">{children}</div>
    </section>
  );
}

/** Shown under the Pay action: USSD push needs a number registered with NIB. */
export function NibNote({ text }: Readonly<{ text: string }>) {
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-stone-500">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {text}
    </p>
  );
}
