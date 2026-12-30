'use client';

/* Moved from gebeya/src/components/telegram/order-screen.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import { itemName } from '@/shared/i18n/bilingual';
import type { Translate } from '@/shared/i18n/translate';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  CircleX,
  Clock,
  ExternalLink,
  Landmark,
  Loader2,
  Package,
  PackageCheck,
  Phone,
  ShoppingBag,
  Smartphone,
  Truck,
  Wallet,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  formatEtb,
  orderRef,
  orderStatusCopy,
  type OrderStatus,
} from '@/shared/gebeya/lib/order-status';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import { useBackButton, useMainButton } from '@/features/telegram/components/use-telegram-buttons';
import { PointsDelivery } from '@/features/telegram/components/points-delivery';
import { lineBeforePoints } from '@/features/referral-points/lib/order-lines';
import { BackBar } from '@/features/telegram/components/back-bar';
import { statusTone } from '@/features/telegram/components/order-status-badge';
import {
  dateTime,
  EmptyState,
  Section,
  Skeleton,
  ToneIcon,
  type Tone,
} from '@/features/telegram/components/ui';
import type { CustomerOrder } from '@/features/telegram/components/types';
import { useServerText } from '@/shared/gebeya/hooks/use-labels';
import {
  PAYMENT_PROMPT_ANSWERED_SECONDS,
  type PaymentOption,
  type TelegramOrderPayment,
} from '@/shared/gebeya/lib/payment-summary';

const REFRESH_INTERVAL_MS = 20_000;
// While the customer answers the prompt; the server asks the bank at most every 10 s.
const PAYMENT_POLL_MS = 3_000;
// After that, until the bank reports back.
const PAYMENT_SLOW_POLL_MS = 15_000;
const PROCESSING_POLL_MS = 10_000;

/** True once the prompt has been out long enough to have been answered. */
function promptAnswered(promptSentAt: string | null): boolean {
  return (
    Boolean(promptSentAt) &&
    Date.now() - new Date(promptSentAt!).getTime() >= PAYMENT_PROMPT_ANSWERED_SECONDS * 1000
  );
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

type Question = { message: string; title: string; okText: string };

/**
 * The confirmation before a first payment (Telegram's popup: title ≤ 64, message ≤ 256;
 * the popup.* messages keep to that in every language).
 */
function payQuestion(order: CustomerOrder, option: PaymentOption, t: Translate): Question {
  const { payment } = order;
  const what = t('popup.forOrder', {
    order: orderRef(order.id),
    shop: clip(order.merchant?.name ?? t('popup.theShop'), 40),
  });
  if (option.kind === 'YAGOUT_CHECKOUT') {
    return {
      title: t('popup.payWithTitle', { amount: formatEtb(payment.amount), method: option.label }),
      message: t('popup.payWithMessage', { what, method: option.label }),
      okText: t('popup.continueTo', { method: option.label }),
    };
  }
  return {
    title: t('popup.payTitle', { amount: formatEtb(payment.amount) }),
    message: t('popup.payMessage', { what, phone: payment.phone }),
    okText: t('popup.sendPrompt'),
  };
}

/** The confirmation before replacing a prompt that has no result. */
function resendQuestion(
  payment: TelegramOrderPayment,
  option: PaymentOption,
  t: Translate,
): Question {
  if (option.kind === 'YAGOUT_CHECKOUT') {
    return {
      title: t('popup.newPaymentTitle', { method: option.label }),
      message: t('popup.newPaymentMessage', { method: option.label }),
      okText: t('popup.startNewPayment'),
    };
  }
  return {
    title: t('popup.newPromptTitle'),
    message: t('popup.newPromptMessage', { phone: payment.phone }),
    okText: t('popup.sendNewPrompt'),
  };
}

/** The tracker's steps, named under telegram.orderScreen.step. */
const STEPS: Array<{ key: string; reachedAt: OrderStatus[] }> = [
  {
    key: 'placed',
    reachedAt: ['PENDING_MERCHANT_CONFIRMATION', 'ON_DELIVERY', 'DELIVERED'],
  },
  { key: 'confirmed', reachedAt: ['ON_DELIVERY', 'DELIVERED'] },
  { key: 'delivered', reachedAt: ['DELIVERED'] },
];

const STATUS_ICONS: Record<string, typeof Clock> = {
  PENDING_MERCHANT_CONFIRMATION: Clock,
  ON_DELIVERY: Truck,
  DELIVERED: PackageCheck,
  CANCELLED: CircleX,
};

export function OrderScreen({ orderId, justPlaced }: { orderId: string; justPlaced: boolean }) {
  const t = useTranslations('telegram.orderScreen');
  const tg = useTranslations('gebeya.labels');
  const locale = useLocale();
  const router = useRouter();
  const { api, alert, confirm, haptic, webApp } = useTelegram();
  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [paying, setPaying] = useState(false);
  // How the customer chose to pay; until they choose, the last method tried, else the first.
  const [methodId, setMethodId] = useState<string | null>(null);
  const methods = order?.payment.methods ?? [];
  const chosen: PaymentOption | null =
    methods.find((m) => m.id === methodId) ??
    methods.find((m) => m.id === order?.payment.via?.id) ??
    methods[0] ??
    null;

  // After placing an order, "back" should not return to the checkout.
  const goBack = useCallback(() => {
    if (justPlaced || window.history.length <= 1) router.replace('/tg/orders');
    else router.back();
  }, [router, justPlaced]);
  const nativeBack = useBackButton(goBack);

  const load = useCallback(() => {
    return api<{ order: CustomerOrder }>(`/api/tg/orders/${encodeURIComponent(orderId)}`)
      .then(({ order }) => {
        setOrder(order);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, [api, orderId]);

  const isFinal = order?.status === 'DELIVERED' || order?.status === 'CANCELLED';

  useEffect(() => {
    load();
  }, [load]);

  // Merchants update the status from the admin panel; keep the screen current while it is open.
  useEffect(() => {
    if (isFinal) return;
    const timer = setInterval(load, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [load, isFinal]);

  const refreshPayment = useCallback(() => {
    return api<{ order: CustomerOrder }>(`/api/tg/orders/${encodeURIComponent(orderId)}/pay`)
      .then(({ order }) => setOrder(order))
      .catch(() => {}); // The next poll tries again.
  }, [api, orderId]);

  const paymentState = order?.payment.state;
  const answered =
    paymentState === 'AWAITING_PIN' && promptAnswered(order?.payment.promptSentAt ?? null);
  useEffect(() => {
    if (paymentState !== 'AWAITING_PIN' && paymentState !== 'PROCESSING') return;
    const interval =
      paymentState === 'PROCESSING'
        ? PROCESSING_POLL_MS
        : answered
          ? PAYMENT_SLOW_POLL_MS
          : PAYMENT_POLL_MS;
    const timer = setInterval(refreshPayment, interval);
    return () => clearInterval(timer);
  }, [paymentState, answered, refreshPayment]);

  const previousPaymentState = useRef(paymentState);
  useEffect(() => {
    if (previousPaymentState.current === 'AWAITING_PIN' && paymentState === 'PAID')
      haptic('success');
    previousPaymentState.current = paymentState;
  }, [paymentState, haptic]);

  // A browser outside Telegram: the Mini App stays open and shows the result when it comes.
  const openCheckout = useCallback(
    (url: string) => {
      const absolute = new URL(url, window.location.origin).href;
      if (webApp) webApp.openLink(absolute);
      else window.open(absolute, '_blank', 'noopener');
    },
    [webApp],
  );

  const pay = useCallback(async () => {
    if (!order || paying) return;
    const { payment } = order;
    const resending = payment.state === 'AWAITING_PIN';
    // A resend uses the method of the prompt it replaces.
    const option = (resending ? payment.via : null) ?? chosen;
    if (!option) return;
    const question = resending ? resendQuestion(payment, option, t) : payQuestion(order, option, t);
    const ok = await confirm(question.message, {
      title: question.title,
      okText: question.okText,
    });
    if (!ok) return;
    setPaying(true);
    try {
      const { order: updated } = await api<{ order: CustomerOrder }>(
        `/api/tg/orders/${encodeURIComponent(order.id)}/pay`,
        {
          method: 'POST',
          body: JSON.stringify({ method: option.id }),
        },
      );
      setOrder(updated);
      haptic('success');
      // Telegram may want a tap of its own for this; the card's button is there for that.
      if (updated.payment.checkoutUrl) openCheckout(updated.payment.checkoutUrl);
    } catch (e: any) {
      haptic('error');
      setPaying(false);
      // The server's own words for no answer from the bank or YagoutPay are not for customers.
      const noAnswer = e?.status === 502 || e?.status === 504;
      const reason = noAnswer ? t('couldnTReach', { method: option.label }) : e?.message;
      await alert(reason || t('pleaseTryAgain'), t('couldnTStartThe'));
      await load();
    } finally {
      setPaying(false);
    }
  }, [order, paying, chosen, confirm, api, haptic, alert, load, openCheckout, t]);

  // The big bottom button is only for paying; resending a prompt is a small
  // action on the payment card, so a customer who already paid is not urged
  // to pay again while the bank is slow to confirm.
  const canPay = Boolean(order?.payment.canPay) && paymentState === 'UNPAID';
  const canResend = Boolean(order?.payment.canPay) && paymentState === 'AWAITING_PIN';
  const payLabel =
    chosen && methods.length > 1
      ? t('payAmountWith', { amount: formatEtb(order?.payment.amount ?? 0), method: chosen.label })
      : t('payAmount', { amount: formatEtb(order?.payment.amount ?? 0) });
  const nativeMainButton = useMainButton({
    text: payLabel,
    visible: canPay,
    progress: paying,
    // Draw the eye once the order is on its way and can be paid.
    shine: canPay && order?.status === 'ON_DELIVERY',
    onClick: pay,
  });

  const cancel = async () => {
    if (!order) return;
    const ok = await confirm(t('theShopWillBe'), {
      title: t('cancelOrder', { id: orderRef(order.id) }),
      okText: t('cancelOrder2'),
      destructive: true,
    });
    if (!ok) return;
    setCancelling(true);
    try {
      await api(`/api/tg/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by customer' }),
      });
      haptic('success');
      await load();
    } catch (e: any) {
      haptic('error');
      setCancelling(false);
      await alert(e?.message || t('pleaseTryAgain'), t('couldnTCancelThe'));
      await load();
    } finally {
      setCancelling(false);
    }
  };

  const backBar = (
    <BackBar
      onBack={goBack}
      hidden={nativeBack}
      title={order ? t('order', { id: orderRef(order.id) }) : t('order2')}
    />
  );

  if (error) {
    return (
      <>
        {backBar}
        <EmptyState
          tone="red"
          icon={<Package className="h-7 w-7" />}
          title={t('weCouldnTOpen')}
          text={error}
        />
        <OrderScreenLinks />
      </>
    );
  }
  if (!order) {
    return (
      <>
        {backBar}
        <div className="space-y-4 px-3 pt-3">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      </>
    );
  }

  const copy = orderStatusCopy(order.status, tg);
  const paymentBusy =
    order.payment.state === 'AWAITING_PIN' || order.payment.state === 'PROCESSING';
  const cancellable =
    CUSTOMER_CANCELLABLE_STATUSES.includes(order.status as OrderStatus) && !paymentBusy;
  const StatusIcon = STATUS_ICONS[order.status] ?? Package;
  const tone = statusTone(order.status);

  return (
    <>
      {backBar}
      <div className="space-y-4 px-3 pb-2 pt-3">
        {justPlaced && order.status !== 'CANCELLED' && (
          <div className="tg-section tg-rise flex flex-col items-center px-5 py-6 text-center">
            <span
              className="tg-pop flex h-14 w-14 items-center justify-center rounded-full"
              style={{ background: 'var(--tg-green)' }}
              aria-hidden
            >
              <svg viewBox="0 0 24 24" className="tg-check h-7 w-7" fill="none">
                <path
                  d="M5 12.5l4.5 4.5L19 7.5"
                  stroke="var(--tg-section-bg)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <p className="mt-3 text-[19px] font-bold">{t('orderPlaced')}</p>
            <p className="tg-hint mt-1 max-w-xs text-[14px] leading-snug">{t('weLlMessageYou')}</p>
          </div>
        )}

        <div className="tg-section p-4">
          <div className="flex items-start gap-3">
            <ToneIcon tone={tone} className="h-11 w-11">
              <StatusIcon className="h-[22px] w-[22px]" />
            </ToneIcon>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[19px] font-bold leading-tight">{copy.label}</p>
                <span className="tg-hint shrink-0 text-[13px] font-medium tabular-nums">
                  {orderRef(order.id)}
                </span>
              </div>
              <p className="tg-hint mt-1 text-[14px] leading-snug">
                {order.status === 'CANCELLED'
                  ? order.cancelReason
                    ? t('cancelledByWithReason', {
                        by: order.cancelledBy === 'BORROWER' ? 'you' : 'shop',
                        reason: order.cancelReason,
                      })
                    : t('cancelledBy', { by: order.cancelledBy === 'BORROWER' ? 'you' : 'shop' })
                  : copy.description}
              </p>
            </div>
          </div>
          {order.status !== 'CANCELLED' && <Tracker status={order.status as OrderStatus} />}
        </div>

        {order.pointsOnly ? (
          <PointsDelivery order={order} onDelivered={setOrder} />
        ) : (
          <PaymentCard
            order={order}
            answered={answered}
            onResend={canResend ? pay : null}
            resending={paying}
            onOpenCheckout={openCheckout}
          />
        )}

        {canPay && methods.length > 1 && (
          <MethodPicker
            methods={methods}
            selected={chosen}
            phone={order.payment.phone}
            onSelect={setMethodId}
            disabled={paying}
          />
        )}

        {canPay && !nativeMainButton && (
          <button
            type="button"
            className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold disabled:opacity-50"
            onClick={pay}
            disabled={paying}
          >
            {paying ? <Loader2 className="h-5 w-5 animate-spin" /> : payLabel}
          </button>
        )}

        <Section title={t('items')} bodyClassName="tg-divide">
          {order.orderItems.map((line) => {
            const options = [
              line.variant?.name,
              ...line.optionSelections.map(
                (s) => `${s.optionValue.group.name}: ${s.optionValue.label}`,
              ),
            ].filter(Boolean);
            return (
              <div key={line.id} className="flex items-start gap-3 p-3.5">
                <span className="tg-fill flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg px-1.5 text-[13px] font-semibold tabular-nums">
                  {line.quantity}×
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-[15px] font-medium leading-tight">
                    {itemName(line.item, locale)}
                  </p>
                  {options.length > 0 && (
                    <p className="tg-hint mt-0.5 text-[13px]">{options.join(' · ')}</p>
                  )}
                </div>
                {/* Before points: they have their own row, so the rows add up. */}
                <span className="shrink-0 pt-1 text-[15px] tabular-nums">
                  {formatEtb(lineBeforePoints(line))}
                </span>
              </div>
            );
          })}
          {order.loyaltyPoints ? (
            <div className="flex items-baseline justify-between p-3.5 text-[15px]">
              <span>{t('loyaltyPoints')}</span>
              <span className="tg-tone tg-tone-text tabular-nums" data-tone="green">
                −{formatEtb(order.loyaltyPoints.amount)}
              </span>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between p-3.5 text-[17px] font-semibold">
            <span>{t('total')}</span>
            <span className="tabular-nums">{formatEtb(order.totalAmount)}</span>
          </div>
        </Section>

        {order.merchant && (
          <Section title={t('shop')}>
            <div className="flex items-center gap-3 p-3.5">
              <span
                className="tg-primary-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-bold"
                aria-hidden
              >
                {order.merchant.name.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{order.merchant.name}</p>
                {(order.merchant.contactPersonName || order.merchant.contactPersonPhone) && (
                  <p className="tg-hint truncate text-[13px]">
                    {[order.merchant.contactPersonName, order.merchant.contactPersonPhone]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              {order.merchant.contactPersonPhone && (
                <a
                  href={`tel:${order.merchant.contactPersonPhone}`}
                  className="tg-secondary-button tg-pressable flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold"
                  aria-label={t('call2', { contactPersonPhone: order.merchant.contactPersonPhone })}
                >
                  <Phone className="tg-accent h-4 w-4" />
                  {t('call')}
                </a>
              )}
            </div>
          </Section>
        )}

        <p className="tg-hint text-center text-[12px]">
          {t('placed', { createdAt: dateTime(order.createdAt, locale) })}
        </p>

        {cancellable && (
          <button
            type="button"
            className="tg-section tg-destructive tg-pressable flex h-12 w-full items-center justify-center rounded-2xl text-[15px] font-medium"
            onClick={cancel}
            disabled={cancelling}
          >
            {cancelling ? <Loader2 className="h-5 w-5 animate-spin" /> : t('cancelOrder2')}
          </button>
        )}
      </div>
      <OrderScreenLinks />
    </>
  );
}

/** Placed → confirmed → delivered, as a progress line. */
function Tracker({ status }: { status: OrderStatus }) {
  const t = useTranslations('telegram.orderScreen');
  const reached = STEPS.map((step) => step.reachedAt.includes(status));
  const current = reached.lastIndexOf(true);
  return (
    <ol className="mt-4 grid grid-cols-3" aria-label={t('orderProgress')}>
      {STEPS.map((step, i) => {
        const done = reached[i]!;
        return (
          <li key={step.key} className="relative flex flex-col items-center gap-1.5 text-center">
            {i > 0 && (
              <span
                aria-hidden
                className="absolute right-1/2 top-[11px] h-[3px] w-full -translate-x-3 rounded-full"
                style={{ background: done ? 'var(--tg-green)' : 'var(--tg-fill-strong)' }}
              />
            )}
            <span
              className={cn(
                'relative z-[1] flex h-6 w-6 items-center justify-center rounded-full',
                !done && 'tg-fill',
              )}
              style={
                done ? { background: 'var(--tg-green)', color: 'var(--tg-section-bg)' } : undefined
              }
            >
              {done ? (
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              ) : (
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: 'var(--tg-fill-strong)' }}
                />
              )}
            </span>
            <span
              className={cn(
                'text-[12px]',
                done ? 'font-semibold' : 'tg-hint',
                i === current && 'tg-tone tg-tone-text',
              )}
              data-tone="green"
            >
              {t(`step.${step.key}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A payment card: an icon in the state's colour, a heading, then the details. */
function PaymentNote({
  tone,
  icon,
  title,
  busy,
  children,
}: {
  tone: Tone;
  icon: ReactNode;
  title: ReactNode;
  busy?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('telegram.orderScreen');
  return (
    <Section title={t('payment')}>
      <div className="flex items-start gap-3 p-4">
        <ToneIcon tone={tone}>{icon}</ToneIcon>
        <div className="min-w-0 flex-1 space-y-1 pt-0.5">
          <p className="flex items-center gap-1.5 text-[15px] font-semibold leading-tight">
            {title}
            {busy ? <Loader2 className="tg-hint h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          </p>
          {children}
        </div>
      </div>
    </Section>
  );
}

/** Where paying for the order stands, and what the customer does next. */
function PaymentCard({
  order,
  answered,
  onResend,
  resending,
  onOpenCheckout,
}: {
  order: CustomerOrder;
  /** The prompt has been out long enough to have been answered. */
  answered: boolean;
  onResend: (() => void) | null;
  resending: boolean;
  onOpenCheckout: (url: string) => void;
}) {
  const locale = useLocale();
  const t = useTranslations('telegram.orderScreen');
  const { payment } = order;
  const message = useServerText()(payment.message);
  // A YagoutPay payment is confirmed by YagoutPay, not by the bank.
  const yagout = payment.via?.kind === 'YAGOUT_CHECKOUT' ? payment.via.label : null;
  const confirmer = yagout ?? t('theBank');
  const actionClass =
    'tg-secondary-button tg-pressable mt-2.5 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold disabled:opacity-50';

  if (payment.state === 'PAID') {
    return (
      <PaymentNote
        tone="green"
        icon={<Check className="h-[18px] w-[18px]" strokeWidth={2.5} />}
        title={
          <>
            {yagout
              ? t('paidWith', { amount: formatEtb(payment.amount), method: yagout })
              : t('paid', { amount: formatEtb(payment.amount) })}
          </>
        }
      >
        {payment.cbsReference && (
          <p className="tg-hint select-all break-all text-[13px]">
            {yagout ? t('payment') : t('bank')}{' '}
            {t('reference', { cbsReference: payment.cbsReference })}
          </p>
        )}
        {payment.paidAt && (
          <p className="tg-hint text-[12px]">{dateTime(payment.paidAt, locale)}</p>
        )}
      </PaymentNote>
    );
  }

  if (payment.state === 'PROCESSING') {
    return (
      <PaymentNote
        tone="amber"
        icon={<Clock className="h-[18px] w-[18px]" />}
        title={t('confirmingYourPayment')}
        busy
      >
        <p className="tg-hint text-[14px] leading-snug">
          {yagout ? t('weReConfirmingYour', { yagout }) : t('theBankIsConfirming')}{' '}
          {t('thisCanTakeA')}
        </p>
      </PaymentNote>
    );
  }

  if (payment.state === 'AWAITING_PIN') {
    // The customer may still be paying on YagoutPay's page, or may have closed it.
    if (payment.checkoutUrl) {
      const checkoutUrl = payment.checkoutUrl;
      return (
        <PaymentNote
          tone="blue"
          icon={<ExternalLink className="h-[18px] w-[18px]" />}
          title={<>{t('finishPayingOn', { yagout: yagout ?? '' })}</>}
          busy
        >
          <p className="tg-hint text-[14px] leading-snug">
            {t('payOnSPage', { amount: formatEtb(payment.amount), yagout: yagout ?? '' })}
          </p>
          <button type="button" className={actionClass} onClick={() => onOpenCheckout(checkoutUrl)}>
            {t('continueTo', { yagout: yagout ?? '' })}
          </button>
        </PaymentNote>
      );
    }

    const resend = onResend && (
      <button type="button" className={actionClass} onClick={onResend} disabled={resending}>
        {resending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : yagout ? (
          t('startANewPayment', { yagout })
        ) : (
          t('iDidNotGet')
        )}
      </button>
    );

    if (yagout || answered) {
      // The customer may have paid; only the confirmation can tell.
      return (
        <PaymentNote
          tone="amber"
          icon={<Clock className="h-[18px] w-[18px]" />}
          title={<>{t('waitingForToConfirm', { confirmer })}</>}
        >
          <p className="tg-hint text-[14px] leading-snug">
            {t('ifYouApprovedThe', { amount: formatEtb(payment.amount), confirmer })}
          </p>
          {message && <p className="tg-hint text-[14px] leading-snug">{message}</p>}
          {resend}
        </PaymentNote>
      );
    }

    return (
      <PaymentNote
        tone="blue"
        icon={<Smartphone className="h-[18px] w-[18px]" />}
        title={t('checkYourPhone')}
        busy
      >
        <p className="tg-hint text-[14px] leading-snug">
          {t('approveThePaymentPrompt', {
            amount: formatEtb(payment.amount),
            phone: payment.phone,
          })}
        </p>
        {message && <p className="tg-hint text-[14px] leading-snug">{message}</p>}
        {resend ?? <p className="tg-hint text-[12px]">{t('didnTGetIt')}</p>}
      </PaymentNote>
    );
  }

  // A backend from before payment methods sends none.
  const methods = payment.methods ?? [];
  const choosing = methods.length > 1;
  const onlyYagout = !choosing && methods[0]?.kind === 'YAGOUT_CHECKOUT';
  let title: string;
  let text: string;
  let tone: Tone = 'brand';
  if (order.status === 'CANCELLED') {
    title = t('card.noPaymentTakenTitle');
    text = t('card.noPaymentTaken');
    tone = 'neutral';
  } else if (!payment.enabled) {
    title = t('card.nothingToPayTitle');
    text = t('card.nothingToPay');
    tone = 'neutral';
  } else if (!payment.merchantCanReceive && order.status !== 'DELIVERED') {
    title = t('card.payShopDirectlyTitle');
    text = t('card.payShopDirectly');
    tone = 'amber';
  } else if (order.status === 'PENDING_MERCHANT_CONFIRMATION') {
    title = t('card.payOnDeliveryTitle');
    text = choosing
      ? t('card.willPayChoose', { phone: payment.phone })
      : onlyYagout
        ? t('card.willPayYagout')
        : t('card.willPayPrompt', { phone: payment.phone });
  } else if (order.status === 'ON_DELIVERY') {
    title = t('card.payOnDeliveryTitle');
    text = choosing
      ? t('card.payChoose')
      : onlyYagout
        ? t('card.payYagout')
        : t('card.payPrompt', { phone: payment.phone });
  } else {
    title = t('card.notPaidInTelegramTitle');
    text = t('card.notPaidInTelegram');
    tone = 'neutral';
  }

  return (
    <PaymentNote tone={tone} icon={<Wallet className="h-[18px] w-[18px]" />} title={title}>
      <p className="tg-hint text-[14px] leading-snug">{text}</p>
      {message && order.status === 'ON_DELIVERY' && (
        <p className="tg-destructive text-[14px] leading-snug">
          {t('lastAttempt', { value: yagout ? ` (${yagout})` : '', message })}
        </p>
      )}
    </PaymentNote>
  );
}

/** How to pay: the NIB USSD prompt or YagoutPay's page. */
function MethodPicker({
  methods,
  selected,
  phone,
  onSelect,
  disabled,
}: {
  methods: PaymentOption[];
  selected: PaymentOption | null;
  phone: string;
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations('telegram.orderScreen');
  const { tap } = useTelegram();
  return (
    <Section title={<span id="pay-with">{t('payWith')}</span>}>
      <div className="tg-divide" role="radiogroup" aria-labelledby="pay-with">
        {methods.map((method) => {
          const active = method.id === selected?.id;
          const yagout = method.kind === 'YAGOUT_CHECKOUT';
          return (
            <button
              key={method.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={method.label}
              aria-describedby={`pay-with-${method.id}`}
              disabled={disabled}
              onClick={() => {
                tap?.();
                onSelect(method.id);
              }}
              className="tg-pressable flex w-full items-center gap-3 p-3.5 text-left"
            >
              <ToneIcon tone={yagout ? 'blue' : 'brand'}>
                {yagout ? (
                  <Wallet className="h-[18px] w-[18px]" />
                ) : (
                  <Landmark className="h-[18px] w-[18px]" />
                )}
              </ToneIcon>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-tight">
                  {method.label}
                </span>
                <span
                  id={`pay-with-${method.id}`}
                  className="tg-hint mt-0.5 block text-[13px] leading-snug"
                >
                  {yagout
                    ? t('onSPageYou', { label: method.label })
                    : t('aPromptToWhich', { phone })}
                </span>
              </span>
              <span
                aria-hidden
                className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full"
                style={{
                  boxShadow: active
                    ? 'inset 0 0 0 7px var(--tg-brand)'
                    : 'inset 0 0 0 2px var(--tg-fill-strong)',
                }}
              />
            </button>
          );
        })}
      </div>
    </Section>
  );
}

/** Ways out of an order screen, so it is never a dead end. */
function OrderScreenLinks() {
  const t = useTranslations('telegram.orderScreen');
  return (
    <div className="grid grid-cols-2 gap-2 px-3 pb-4 pt-3">
      <Link
        href="/tg"
        className="tg-section tg-pressable flex h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-medium"
      >
        <ShoppingBag className="h-4 w-4" />
        {t('continueShopping')}
      </Link>
      <Link
        href="/tg/orders"
        className="tg-section tg-pressable flex h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-medium"
      >
        <Package className="h-4 w-4" />
        {t('myOrders')}
      </Link>
    </div>
  );
}
