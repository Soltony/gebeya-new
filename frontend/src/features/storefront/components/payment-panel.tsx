'use client';

import {
  CircleCheck,
  Clock,
  ExternalLink,
  Info,
  Landmark,
  Loader2,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useServerText } from '@/shared/gebeya/hooks/use-labels';
import {
  PAYMENT_PROMPT_ANSWERED_SECONDS,
  type PaymentOption,
} from '@/shared/gebeya/lib/payment-summary';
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

/**
 * The option a new payment uses: the one the customer picked, else the one
 * they tried last, else the first on offer.
 */
export function chosenPaymentOption(
  payment: OrderPayment,
  pickedId: string | null,
): PaymentOption | null {
  // A backend from before payment methods sends none.
  const methods = payment.methods ?? [];
  return (
    methods.find((m) => m.id === pickedId) ??
    methods.find((m) => m.id === payment.via?.id) ??
    methods[0] ??
    null
  );
}

/** A payment option's name; NIB's is translated, YagoutPay keeps its brand name. */
export function usePaymentOptionLabel() {
  const t = useTranslations('storefront.payment');
  return (option: PaymentOption) => (option.kind === 'NIB_PUSH' ? t('methodNib') : option.label);
}

/** Where paying for the order stands, and what the customer does next. */
export function PaymentPanel({
  order,
  busy,
  chosen,
  onChoose,
  onPay,
  onResend,
}: Readonly<{
  order: StoreOrder;
  busy: boolean;
  /** The method a new payment uses (see chosenPaymentOption). */
  chosen: PaymentOption | null;
  onChoose: (id: string) => void;
  onPay: () => void;
  onResend: () => void;
}>) {
  const t = useTranslations('storefront.payment');
  const format = useFormatter();
  const money = useMoney();
  const optionLabel = usePaymentOptionLabel();
  const serverText = useServerText();
  const { payment } = order;
  const amount = money(payment.amount);
  const message = serverText(payment.message);
  // A YagoutPay payment is confirmed by YagoutPay, not by the bank.
  const yagout = payment.via?.kind === 'YAGOUT_CHECKOUT';

  if (payment.state === 'PAID') {
    return (
      <section className="store-rise overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-500 to-emerald-600 p-5 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <span className="store-pop flex h-12 w-12 items-center justify-center rounded-full bg-white/20">
            <CircleCheck className="h-7 w-7" />
          </span>
          <div>
            <p className="text-lg font-bold">
              {yagout ? t('paidWithYagout', { amount }) : t('paid', { amount })}
            </p>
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
            {yagout
              ? t('paymentReference', { reference: payment.cbsReference })
              : t('bankReference', { reference: payment.cbsReference })}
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
        <p>{yagout ? t('processingYagoutText') : t('processingText')}</p>
      </Panel>
    );
  }

  if (payment.state === 'AWAITING_PIN') {
    // The customer may still be paying on YagoutPay's page, or may have closed it.
    if (payment.checkoutUrl) {
      return (
        <section className={cn(cardClass, 'p-5')}>
          <div className="flex flex-col items-center text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-shop text-stone-900">
              <ExternalLink className="h-7 w-7" />
            </span>
            <p className="mt-4 text-lg font-bold text-stone-900">{t('yagoutOpenTitle')}</p>
            <p className="mt-1 text-sm text-stone-600">{t('yagoutOpenText', { amount })}</p>
          </div>
          <a
            href={payment.checkoutUrl}
            className={cn(buttonClass.primary, 'mt-4 h-12 w-full text-base')}
          >
            {t('yagoutContinue')}
          </a>
        </section>
      );
    }

    const resend = payment.canPay ? (
      <button
        type="button"
        onClick={onResend}
        disabled={busy}
        className={cn(buttonClass.outline, 'mt-3 h-10 w-full text-xs')}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : yagout ? (
          t('yagoutRetry')
        ) : (
          t('resend')
        )}
      </button>
    ) : null;

    if (yagout || promptAnswered(payment)) {
      // The customer may have paid: only the confirmation can tell.
      return (
        <Panel
          tone="info"
          icon={<Clock className="h-5 w-5" />}
          title={yagout ? t('yagoutWaitingTitle') : t('waitingBankTitle')}
        >
          <p>{yagout ? t('yagoutWaitingText', { amount }) : t('waitingBankText', { amount })}</p>
          {message ? <p className="mt-1">{message}</p> : null}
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
          {message ? <p className="mt-2 text-sm text-stone-500">{message}</p> : null}
        </div>
        {resend ?? <p className="mt-4 text-center text-xs text-stone-500">{t('resendLater')}</p>}
      </section>
    );
  }

  const methods = payment.methods ?? [];
  const choosing = methods.length > 1;
  const onlyYagout = !choosing && methods[0]?.kind === 'YAGOUT_CHECKOUT';
  let text: string;
  if (order.status === 'CANCELLED') text = t('cancelledText');
  else if (!payment.enabled) text = t('disabledText');
  else if (!payment.merchantCanReceive && order.status !== 'DELIVERED')
    text = t('merchantCantReceive');
  else if (order.status === 'PENDING_MERCHANT_CONFIRMATION')
    text = choosing
      ? t('pendingChooseText', { phone: payment.phone })
      : onlyYagout
        ? t('pendingYagoutText')
        : t('pendingText', { phone: payment.phone });
  else if (order.status === 'ON_DELIVERY' && order.prepaid) text = t('prepaidUnpaidText');
  else if (order.status === 'ON_DELIVERY')
    text = choosing
      ? t('onDeliveryChooseText')
      : onlyYagout
        ? t('onDeliveryYagoutText')
        : t('onDeliveryText', { phone: payment.phone });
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
      {message && order.status === 'ON_DELIVERY' ? (
        <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {t('lastAttempt', {
            message: yagout ? `${message} (${payment.via?.label})` : message,
          })}
        </p>
      ) : null}
      {/* Phones pay from the bottom bar (PaymentBar). */}
      {canPay && choosing ? (
        <fieldset className="mt-4 hidden md:block">
          <legend className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            {t('methodsTitle')}
          </legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {methods.map((method) => {
              const active = method.id === chosen?.id;
              return (
                <label
                  key={method.id}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-medium ring-1 transition',
                    active
                      ? 'bg-shop-soft text-stone-900 ring-2 ring-shop-deep'
                      : 'bg-white text-stone-700 ring-stone-200 hover:ring-stone-300',
                  )}
                >
                  <input
                    type="radio"
                    name="payment-method"
                    value={method.id}
                    checked={active}
                    onChange={() => onChoose(method.id)}
                    disabled={busy}
                    className="sr-only"
                  />
                  {method.kind === 'YAGOUT_CHECKOUT' ? (
                    <Wallet className="h-4 w-4 shrink-0 text-shop-deep" />
                  ) : (
                    <Landmark className="h-4 w-4 shrink-0 text-shop-deep" />
                  )}
                  <span className="truncate">{optionLabel(method)}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      {canPay ? (
        <button
          type="button"
          onClick={onPay}
          disabled={busy || !chosen}
          className={cn(buttonClass.primary, 'mt-4 hidden h-12 w-full text-base md:flex')}
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : chosen && choosing ? (
            t('payWithMethod', { amount, method: optionLabel(chosen) })
          ) : (
            t('pay', { amount })
          )}
        </button>
      ) : null}
    </section>
  );
}

/** Ways to pay right now: none unless the order is waiting for a new payment. */
export function payNowMethods(order: StoreOrder): PaymentOption[] {
  const { payment } = order;
  if (order.pointsOnly || !payment.canPay || payment.state !== 'UNPAID') return [];
  return payment.methods ?? [];
}

/**
 * Phones: paying stays in reach at the bottom of the screen. One button per
 * method, so picking one is paying with it (the page then asks to confirm).
 */
export function PaymentBar({
  order,
  busy,
  chosen,
  onPay,
}: Readonly<{
  order: StoreOrder;
  busy: boolean;
  chosen: PaymentOption | null;
  onPay: (methodId: string) => void;
}>) {
  const t = useTranslations('storefront.payment');
  const money = useMoney();
  const optionLabel = usePaymentOptionLabel();
  const methods = payNowMethods(order);
  if (methods.length === 0) return null;
  const choosing = methods.length > 1;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-lg md:hidden">
      {choosing ? (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <p className="text-xs text-stone-500">{t('methodsTitle')}</p>
          <Money
            amount={order.payment.amount}
            className="truncate text-base font-extrabold text-stone-900"
          />
        </div>
      ) : null}
      <div className={cn('grid gap-2.5', choosing && 'grid-cols-2')}>
        {methods.map((method, i) => (
          <button
            key={method.id}
            type="button"
            onClick={() => onPay(method.id)}
            disabled={busy}
            className={cn(i === 0 ? buttonClass.primary : buttonClass.brown, 'h-12 px-3')}
          >
            {busy && method.id === chosen?.id ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            ) : method.kind === 'YAGOUT_CHECKOUT' ? (
              <Wallet className="h-4 w-4 shrink-0" />
            ) : (
              <Landmark className="h-4 w-4 shrink-0" />
            )}
            {choosing ? optionLabel(method) : t('pay', { amount: money(order.payment.amount) })}
          </button>
        ))}
      </div>
    </div>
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

/** Shown under the Pay action: USSD push needs a number registered with NIB; YagoutPay's page offers wallets. */
export function NibNote({ text }: Readonly<{ text: string }>) {
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-stone-500">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {text}
    </p>
  );
}
