'use client';

import { ArrowLeft, Phone, SearchX, ShoppingBag, Store } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { isApiClientError } from '@/shared/errors/api-client-error';
import { itemName } from '@/shared/i18n/bilingual';
import { CUSTOMER_CANCELLABLE_STATUSES } from '@/shared/gebeya/lib/order-status';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toaster';
import {
  useCancelOrder,
  useOrder,
  usePay,
  usePaymentPoll,
  useShopper,
} from '../hooks/use-storefront';
import { orderRef } from '../lib/format';
import { useJustPlacedOnce } from '../lib/just-placed';
import { useSeenOrders } from '../lib/seen-orders';
import { payErrorMessage, storeErrorMessage } from '../lib/store-errors';
import type { StoreOrder } from '../types';
import {
  CancelledBanner,
  ConfirmDialog,
  isOrderStatus,
  OrderProgress,
  StatusPill,
} from './order-status';
import { useActionBar } from '../lib/action-bar';
import {
  chosenPaymentOption,
  NibNote,
  PaymentBar,
  PaymentPanel,
  paymentPollInterval,
  payNowMethods,
} from './payment-panel';
import { PlacedBanner } from './placed-banner';
import { lineBeforePoints } from '@/features/referral-points/lib/order-lines';
import { PointsDeliveryPanel } from './points-delivery-panel';
import { SignInGate } from './sign-in-gate';
import { buttonClass, cardClass, EmptyState, Money, useMoney } from './ui';

export function OrderPage({ orderId }: Readonly<{ orderId: string }>) {
  const t = useTranslations('storefront');
  const shopper = useShopper();
  const signedIn = !!shopper.data?.phone;
  const query = useOrder(orderId, signedIn);
  const order = query.data;
  // Straight from checkout: say once that the order went through.
  const justPlaced = useJustPlacedOnce().includes(orderId);
  usePaymentPoll(orderId, signedIn && order ? paymentPollInterval(order.payment) : false);

  // Opening the order is seeing its news: the badge on Orders clears (and stays clear while it's open).
  const markSeen = useSeenOrders((s) => s.markSeen);
  const seenReady = useSeenOrders((s) => s.ready);
  const status = order?.status;
  useEffect(() => {
    if (seenReady && status) markSeen(orderId, status);
  }, [markSeen, orderId, seenReady, status]);

  // Tell the customer the moment the bank confirms their payment.
  const previous = useRef(order?.payment.state);
  useEffect(() => {
    const state = order?.payment.state;
    if (previous.current && previous.current !== 'PAID' && state === 'PAID') {
      toast.success(t('payment.paidToast'));
    }
    previous.current = state;
  }, [order?.payment.state, t]);

  if (shopper.isLoading) return <OrderSkeleton />;
  if (!signedIn)
    return <SignInGate title={t('orders.signInTitle')} text={t('orders.signInText')} />;
  if (query.error && !order) {
    const missing = isApiClientError(query.error) && query.error.status === 404;
    return (
      <EmptyState
        icon={<SearchX className="h-9 w-9" />}
        title={missing ? t('order.notFoundTitle') : t('errors.loadFailed')}
        text={missing ? t('order.notFoundText') : storeErrorMessage(query.error, t)}
        action={
          <Link href="/store/orders" className={buttonClass.dark}>
            {t('order.back')}
          </Link>
        }
      />
    );
  }
  if (!order) return <OrderSkeleton />;
  return <OrderView order={order} placedBy={justPlaced ? (shopper.data?.phone ?? '') : null} />;
}

function OrderView({ order, placedBy }: Readonly<{ order: StoreOrder; placedBy: string | null }>) {
  const t = useTranslations('storefront');
  const locale = useLocale();
  const format = useFormatter();
  const money = useMoney();
  const pay = usePay(order.id);
  const cancel = useCancelOrder(order.id);
  const [asking, setAsking] = useState<'pay' | 'resend' | 'cancel' | null>(null);
  const [pickedMethod, setPickedMethod] = useState<string | null>(null);

  const { payment } = order;
  const paymentBusy = payment.state === 'AWAITING_PIN' || payment.state === 'PROCESSING';
  const cancellable =
    isOrderStatus(order.status) &&
    CUSTOMER_CANCELLABLE_STATUSES.includes(order.status) &&
    !paymentBusy &&
    payment.state !== 'PAID';
  const shop = order.merchant?.name ?? '';
  const chosen = chosenPaymentOption(payment, pickedMethod);
  // A resend uses the method of the prompt it replaces.
  const resendWith = payment.via ?? chosen;
  const chosenYagout = chosen?.kind === 'YAGOUT_CHECKOUT';
  const resendYagout = resendWith?.kind === 'YAGOUT_CHECKOUT';
  useActionBar(payNowMethods(order).length > 0);

  // Paid from the phone bar: the next step (check your phone) is in the panel further down.
  const paymentState = payment.state;
  const lastPaymentState = useRef(paymentState);
  useEffect(() => {
    if (lastPaymentState.current === 'UNPAID' && paymentState === 'AWAITING_PIN') {
      document
        .getElementById('order-payment')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    lastPaymentState.current = paymentState;
  }, [paymentState]);

  const startPayment = (option: typeof chosen) => {
    if (!option) return;
    pay.mutate(option.id, {
      onSuccess: (updated) => {
        // YagoutPay's page, by way of our own link; the panel links there too.
        if (updated.payment.checkoutUrl) window.location.assign(updated.payment.checkoutUrl);
        else toast.success(t('payment.promptSent'));
      },
      onError: (error) => toast.error(payErrorMessage(error, t, option.id)),
    });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 sm:pt-8">
      <Link
        href="/store/orders"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('order.back')}
      </Link>

      {placedBy !== null ? <PlacedBanner count={1} phone={placedBy} className="mb-5 mt-4" /> : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            {t('order.title', { ref: orderRef(order.id) })}
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            {t('order.placedAt', {
              date: format.dateTime(new Date(order.createdAt), {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            })}
          </p>
        </div>
        <StatusPill status={order.status} className="text-sm" />
      </div>

      {/* min-w-0: grid columns may shrink below their content, so long Amharic text wraps on narrow phones. */}
      <div className="mt-6 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0 space-y-5">
          <section className={cn(cardClass, 'p-5 sm:p-6')}>
            {order.status === 'CANCELLED' ? (
              <CancelledBanner
                byCustomer={order.cancelledBy === 'BORROWER'}
                reason={order.cancelReason}
              />
            ) : (
              <>
                <OrderProgress status={order.status} />
                {isOrderStatus(order.status) ? (
                  <p className="mt-5 text-center text-sm text-stone-600">
                    {/* Paid when ordered ("Buy now"): on its way, nothing left to pay. */}
                    {order.status === 'ON_DELIVERY' && payment.state === 'PAID'
                      ? t('status.ON_DELIVERY_paid_text')
                      : t(`status.${order.status}_text`)}
                  </p>
                ) : null}
              </>
            )}
          </section>

          <section className={cn(cardClass, 'overflow-hidden')}>
            <h2 className="px-5 pt-5 text-base font-bold text-stone-900">{t('order.items')}</h2>
            <ul className="divide-y divide-stone-100 px-5">
              {order.orderItems.map((line) => {
                const options = [
                  line.variant?.name,
                  ...line.optionSelections.map(
                    (s) => `${s.optionValue.group.name}: ${s.optionValue.label}`,
                  ),
                ].filter(Boolean);
                return (
                  <li key={line.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div className="min-w-0">
                      <Link
                        href={`/store/items/${encodeURIComponent(line.item.id)}`}
                        className="text-sm font-medium text-stone-900 hover:underline"
                      >
                        {line.quantity} × {itemName(line.item, locale)}
                      </Link>
                      {options.length ? (
                        <p className="mt-0.5 text-xs text-stone-500">{options.join(' · ')}</p>
                      ) : null}
                    </div>
                    {/* Before points: they have their own row, so the rows add up. */}
                    <Money
                      amount={lineBeforePoints(line)}
                      className="shrink-0 text-sm font-semibold text-stone-900"
                    />
                  </li>
                );
              })}
            </ul>
            {order.loyaltyPoints ? (
              <div className="flex items-baseline justify-between border-t border-stone-100 px-5 py-3 text-sm text-emerald-700">
                <span>{t('order.loyaltyPoints')}</span>
                <span>
                  −<Money amount={order.loyaltyPoints.amount} />
                </span>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between border-t border-stone-100 bg-stone-50/70 px-5 py-4">
              <span className="font-semibold text-stone-800">{t('order.total')}</span>
              <Money amount={order.totalAmount} className="text-lg font-extrabold text-stone-900" />
            </div>
          </section>

          {order.merchant ? (
            <section className={cn(cardClass, 'flex items-center gap-4 p-5')}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-shop-soft text-shop-deep">
                <Store className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-stone-500">{t('order.seller')}</p>
                <p className="truncate font-semibold text-stone-900">{shop}</p>
                {order.merchant.contactPersonName ? (
                  <p className="truncate text-sm text-stone-600">
                    {order.merchant.contactPersonName}
                  </p>
                ) : null}
              </div>
              {order.merchant.contactPersonPhone ? (
                <a
                  href={`tel:${order.merchant.contactPersonPhone}`}
                  className={cn(buttonClass.outline, 'h-10 px-4')}
                >
                  <Phone className="h-4 w-4" />
                  {t('order.call')}
                </a>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside
          id="order-payment"
          className="min-w-0 scroll-mt-28 space-y-4 lg:sticky lg:top-24 lg:self-start"
        >
          {order.pointsOnly ? (
            <PointsDeliveryPanel order={order} />
          ) : (
            <PaymentPanel
              order={order}
              busy={pay.isPending}
              chosen={chosen}
              onChoose={setPickedMethod}
              onPay={() => setAsking('pay')}
              onResend={() => setAsking('resend')}
            />
          )}
          {!order.pointsOnly && payment.state === 'UNPAID' && payment.canPay && chosen ? (
            <NibNote text={chosenYagout ? t('checkout.yagoutNote') : t('checkout.nibNote')} />
          ) : null}
          {cancellable ? (
            <button
              type="button"
              onClick={() => setAsking('cancel')}
              disabled={cancel.isPending}
              className={cn(buttonClass.danger, 'w-full')}
            >
              {t('order.cancel')}
            </button>
          ) : null}
          <Link href="/store" className={cn(buttonClass.ghost, 'w-full')}>
            <ShoppingBag className="h-4 w-4" />
            {t('order.continueShopping')}
          </Link>
        </aside>
      </div>

      <PaymentBar
        order={order}
        busy={pay.isPending}
        chosen={chosen}
        onPay={(methodId) => {
          setPickedMethod(methodId);
          setAsking('pay');
        }}
      />

      <ConfirmDialog
        open={asking === 'pay'}
        onOpenChange={(open) => setAsking(open ? 'pay' : null)}
        title={t('payment.payTitle', { amount: money(payment.amount), shop })}
        confirmLabel={chosenYagout ? t('payment.yagoutContinue') : t('payment.payConfirm')}
        cancelLabel={t('payment.notNow')}
        onConfirm={() => startPayment(chosen)}
      >
        <p>
          {/* A "Buy now" order is paid before it arrives: no "once you have your items". */}
          {chosenYagout
            ? order.prepaid
              ? t('payment.payNowYagoutText')
              : t('payment.payYagoutText')
            : order.prepaid
              ? t('payment.payNowText', { phone: payment.phone })
              : t('payment.payText', { phone: payment.phone })}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'resend'}
        onOpenChange={(open) => setAsking(open ? 'resend' : null)}
        title={resendYagout ? t('payment.yagoutRetryTitle') : t('payment.resendTitle')}
        confirmLabel={resendYagout ? t('payment.yagoutRetryConfirm') : t('payment.resendConfirm')}
        cancelLabel={t('payment.notNow')}
        onConfirm={() => startPayment(resendWith)}
      >
        <p>{resendYagout ? t('payment.yagoutRetryText') : t('payment.resendText')}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'cancel'}
        onOpenChange={(open) => setAsking(open ? 'cancel' : null)}
        title={t('order.cancelTitle')}
        confirmLabel={t('order.confirmCancel')}
        cancelLabel={t('order.keep')}
        tone="danger"
        onConfirm={() =>
          cancel.mutate(undefined, {
            onSuccess: () => toast.success(t('order.cancelled')),
            onError: (error) => toast.error(storeErrorMessage(error, t)),
          })
        }
      >
        <p>{t('order.cancelText')}</p>
      </ConfirmDialog>
    </div>
  );
}

function OrderSkeleton() {
  return (
    <div className="mx-auto max-w-5xl animate-pulse space-y-5 px-4 pt-10 sm:px-6" aria-hidden>
      <div className="h-8 w-56 rounded-lg bg-stone-200/70" />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <div className="h-36 rounded-3xl bg-stone-200/70" />
          <div className="h-48 rounded-3xl bg-stone-200/70" />
        </div>
        <div className="h-48 rounded-3xl bg-stone-200/70" />
      </div>
    </div>
  );
}
