'use client';

/* Moved from gebeya/src/components/telegram/order-screen.tsx; imports adapted to AppCore. */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  Clock,
  Landmark,
  Loader2,
  Package,
  Phone,
  ShoppingBag,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { Button } from '@/shared/shadcn/button';
import { Skeleton } from '@/shared/shadcn/skeleton';
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  formatEtb,
  orderRef,
  orderStatusCopy,
  type OrderStatus,
} from '@/shared/gebeya/lib/order-status';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import { useBackButton, useMainButton } from '@/features/telegram/components/use-telegram-buttons';
import { BackBar } from '@/features/telegram/components/back-bar';
import { OrderStatusBadge } from '@/features/telegram/components/order-status-badge';
import type { CustomerOrder } from '@/features/telegram/components/types';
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

/** The confirmation before a first payment prompt. */
function payQuestion(order: CustomerOrder, option: PaymentOption): string {
  const { payment } = order;
  const head = `Pay ${formatEtb(payment.amount)} to ${order.merchant?.name ?? 'the merchant'} for order ${orderRef(order.id)}`;
  if (option.kind === 'WALLET') {
    return (
      `${head} with ${option.label}?\n\n` +
      `We'll send a ${option.label} payment request to ${payment.phone} — approve it with your ${option.label} PIN. Only pay once you have your items.`
    );
  }
  return (
    `${head}?\n\n` +
    `We'll send a prompt to ${payment.phone} — approve it with your PIN. Only pay once you have your items.`
  );
}

/** The confirmation before replacing a prompt that has no result. */
function resendQuestion(payment: TelegramOrderPayment, option: PaymentOption): string {
  if (option.kind === 'WALLET') {
    return (
      `We didn't get a result for your last ${option.label} payment.\n\n` +
      `If money left your account, don't pay again — we'll confirm it, or you may pay twice.\n\n` +
      `Send a new ${option.label} request to ${payment.phone}?`
    );
  }
  return (
    `Only send a new prompt if you did NOT approve the last one.\n\n` +
    `If you already entered your PIN, the money has left your account: wait for the bank's confirmation instead, ` +
    `or you may pay twice.\n\nSend a new prompt to ${payment.phone}?`
  );
}

const STEPS: Array<{ label: string; reachedAt: OrderStatus[] }> = [
  {
    label: 'Order placed',
    reachedAt: ['PENDING_MERCHANT_CONFIRMATION', 'ON_DELIVERY', 'DELIVERED'],
  },
  { label: 'Confirmed by merchant', reachedAt: ['ON_DELIVERY', 'DELIVERED'] },
  { label: 'Delivered', reachedAt: ['DELIVERED'] },
];

export function OrderScreen({ orderId, justPlaced }: { orderId: string; justPlaced: boolean }) {
  const router = useRouter();
  const { api, alert, confirm, haptic } = useTelegram();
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

  const pay = useCallback(async () => {
    if (!order || paying) return;
    const { payment } = order;
    const resending = payment.state === 'AWAITING_PIN';
    // A resend uses the method of the prompt it replaces.
    const option = (resending ? payment.via : null) ?? chosen;
    if (!option) return;
    const ok = await confirm(
      resending ? resendQuestion(payment, option) : payQuestion(order, option),
    );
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
    } catch (e: any) {
      haptic('error');
      await alert(e?.message || 'Could not start the payment.');
      await load();
    } finally {
      setPaying(false);
    }
  }, [order, paying, chosen, confirm, api, haptic, alert, load]);

  // The big bottom button is only for paying; resending a prompt is a small
  // action on the payment card, so a customer who already paid is not urged
  // to pay again while the bank is slow to confirm.
  const canPay = Boolean(order?.payment.canPay) && paymentState === 'UNPAID';
  const canResend = Boolean(order?.payment.canPay) && paymentState === 'AWAITING_PIN';
  const payLabel =
    chosen && methods.length > 1
      ? `Pay ${formatEtb(order?.payment.amount ?? 0)} with ${chosen.label}`
      : `Pay ${formatEtb(order?.payment.amount ?? 0)}`;
  const nativeMainButton = useMainButton({
    text: payLabel,
    visible: canPay,
    progress: paying,
    onClick: pay,
  });

  const cancel = async () => {
    if (!order) return;
    const ok = await confirm(`Cancel order ${orderRef(order.id)}?`);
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
      await alert(e?.message || 'Could not cancel the order.');
      await load();
    } finally {
      setCancelling(false);
    }
  };

  const backBar = (
    <BackBar
      onBack={goBack}
      hidden={nativeBack}
      title={order ? `Order ${orderRef(order.id)}` : 'Order'}
    />
  );

  if (error) {
    return (
      <>
        {backBar}
        <p className="px-6 py-16 text-center text-sm tg-destructive">{error}</p>
        <OrderScreenLinks />
      </>
    );
  }
  if (!order) {
    return (
      <>
        {backBar}
        <div className="space-y-3 p-4">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      </>
    );
  }

  const copy = orderStatusCopy(order.status);
  const paymentBusy =
    order.payment.state === 'AWAITING_PIN' || order.payment.state === 'PROCESSING';
  const cancellable =
    CUSTOMER_CANCELLABLE_STATUSES.includes(order.status as OrderStatus) && !paymentBusy;

  return (
    <>
      {backBar}
      <div className="space-y-3 p-4">
        {justPlaced && order.status !== 'CANCELLED' && (
          <div className="tg-section border border-green-300 p-4 text-sm">
            <p className="font-semibold text-green-700">Order placed</p>
            <p className="mt-1 tg-hint">
              We'll message you in this chat whenever its status changes.
            </p>
          </div>
        )}

        <div className="tg-section space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-semibold">Order {orderRef(order.id)}</span>
            <OrderStatusBadge status={order.status} />
          </div>
          <p className="text-sm tg-hint">{copy.description}</p>

          {order.status === 'CANCELLED' ? (
            <p className="text-sm">
              Cancelled by {order.cancelledBy === 'BORROWER' ? 'you' : 'the merchant'}
              {order.cancelReason ? ` — ${order.cancelReason}` : ''}
            </p>
          ) : (
            <ol className="space-y-2 pt-1">
              {STEPS.map((step) => {
                const reached = step.reachedAt.includes(order.status as OrderStatus);
                return (
                  <li key={step.label} className="flex items-center gap-2 text-sm">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full ${reached ? 'bg-green-500 text-white' : 'tg-chip'}`}
                    >
                      {reached && <Check className="h-3 w-3" />}
                    </span>
                    <span className={reached ? 'font-medium' : 'tg-hint'}>{step.label}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="tg-section divide-y tg-separator">
          {order.orderItems.map((line) => (
            <div key={line.id} className="flex gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {line.quantity} × {line.item.name}
                </p>
                {(line.variant || line.optionSelections.length > 0) && (
                  <p className="text-xs tg-hint">
                    {[
                      line.variant?.name,
                      ...line.optionSelections.map(
                        (s) => `${s.optionValue.group.name}: ${s.optionValue.label}`,
                      ),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-sm">{formatEtb(line.lineTotal)}</span>
            </div>
          ))}
          <div className="flex justify-between p-4 text-base font-semibold">
            <span>Total</span>
            <span>{formatEtb(order.totalAmount)}</span>
          </div>
        </div>

        <PaymentCard
          order={order}
          answered={answered}
          onResend={canResend ? pay : null}
          resending={paying}
        />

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
          <Button
            className="tg-primary-button h-11 w-full rounded-xl font-semibold"
            onClick={pay}
            disabled={paying}
          >
            {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : payLabel}
          </Button>
        )}

        {order.merchant && (
          <div className="tg-section space-y-1 p-4 text-sm">
            <p className="font-medium">{order.merchant.name}</p>
            {order.merchant.contactPersonName && (
              <p className="tg-hint">{order.merchant.contactPersonName}</p>
            )}
            {order.merchant.contactPersonPhone && (
              <a
                href={`tel:${order.merchant.contactPersonPhone}`}
                className="inline-flex items-center gap-1.5 tg-link"
              >
                <Phone className="h-4 w-4" />
                {order.merchant.contactPersonPhone}
              </a>
            )}
          </div>
        )}

        <p className="text-center text-xs tg-hint">
          Placed {new Date(order.createdAt).toLocaleString()}
        </p>

        {cancellable && (
          <Button
            variant="ghost"
            className="w-full tg-destructive"
            onClick={cancel}
            disabled={cancelling}
          >
            {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cancel order'}
          </Button>
        )}
      </div>
      <OrderScreenLinks />
    </>
  );
}

/** Where paying for the order stands, and what the customer does next. */
function PaymentCard({
  order,
  answered,
  onResend,
  resending,
}: {
  order: CustomerOrder;
  /** The prompt has been out long enough to have been answered. */
  answered: boolean;
  onResend: (() => void) | null;
  resending: boolean;
}) {
  const { payment } = order;
  // A wallet payment is confirmed by YagoutPay, not by the bank.
  const wallet = payment.via?.kind === 'WALLET' ? payment.via.label : null;
  const confirmer = wallet ?? 'the bank';

  if (payment.state === 'PAID') {
    return (
      <div className="tg-section space-y-1 p-4 text-sm">
        <p className="flex items-center gap-1.5 font-medium text-green-700">
          <Check className="h-4 w-4" />
          Paid {formatEtb(payment.amount)}
          {wallet ? ` with ${wallet}` : ''}
        </p>
        {payment.cbsReference && (
          <p className="tg-hint">
            {wallet ? 'Payment' : 'Bank'} reference {payment.cbsReference}
          </p>
        )}
        {payment.paidAt && (
          <p className="text-xs tg-hint">{new Date(payment.paidAt).toLocaleString()}</p>
        )}
      </div>
    );
  }

  if (payment.state === 'PROCESSING') {
    return (
      <div className="tg-section space-y-1 p-4 text-sm">
        <p className="flex items-center gap-1.5 font-medium">
          <Clock className="h-4 w-4" />
          Confirming your payment
        </p>
        <p className="tg-hint">
          {wallet
            ? `We're confirming your ${wallet} payment.`
            : 'The bank is confirming your payment.'}{' '}
          This can take a few minutes — please don't pay again.
        </p>
      </div>
    );
  }

  if (payment.state === 'AWAITING_PIN') {
    const resend = onResend && (
      <Button
        variant="outline"
        size="sm"
        className="mt-2 w-full rounded-xl"
        onClick={onResend}
        disabled={resending}
      >
        {resending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : wallet ? (
          `Send a new ${wallet} request`
        ) : (
          'I did not get a prompt, send a new one'
        )}
      </Button>
    );

    if (answered) {
      // The customer may have paid; only the confirmation can tell.
      return (
        <div className="tg-section space-y-1 p-4 text-sm">
          <p className="flex items-center gap-1.5 font-medium">
            <Clock className="h-4 w-4" />
            Waiting for {confirmer} to confirm
          </p>
          <p className="tg-hint">
            If you approved the {formatEtb(payment.amount)} payment, it will show here as soon as{' '}
            {confirmer} confirms it, and we'll message you in this chat. Please don't pay again.
          </p>
          {payment.message && <p className="tg-hint">{payment.message}</p>}
          {resend}
        </div>
      );
    }

    return (
      <div className="tg-section space-y-1 p-4 text-sm">
        <p className="flex items-center gap-1.5 font-medium">
          <Smartphone className="h-4 w-4" />
          Check your phone
          <Loader2 className="h-3.5 w-3.5 animate-spin tg-hint" />
        </p>
        <p className="tg-hint">
          {wallet
            ? `Approve the ${formatEtb(payment.amount)} ${wallet} payment request sent to ${payment.phone} with your ${wallet} PIN.`
            : `Approve the ${formatEtb(payment.amount)} payment prompt sent to ${payment.phone} with your PIN.`}
        </p>
        {payment.message && <p className="tg-hint">{payment.message}</p>}
        {resend ??
          (wallet ? (
            <p className="text-xs tg-hint">
              It ends when you approve or decline it, or when it times out.
            </p>
          ) : (
            <p className="text-xs tg-hint">Didn't get it? You can send a new one after a minute.</p>
          ))}
      </div>
    );
  }

  // A backend from before payment methods sends none.
  const choosing = (payment.methods ?? []).length > 1;
  let text: string;
  if (order.status === 'CANCELLED') text = 'No payment was taken for this order.';
  else if (!payment.enabled)
    text =
      'No payment has been taken for this order. Paying and confirming delivery in Telegram is coming soon.';
  else if (!payment.merchantCanReceive && order.status !== 'DELIVERED') {
    text =
      "This merchant can't take payments in Telegram yet. Please arrange payment with the merchant.";
  } else if (order.status === 'PENDING_MERCHANT_CONFIRMATION') {
    text = choosing
      ? `You'll pay when your order arrives, from your bank or mobile wallet: we'll send a payment prompt to ${payment.phone}, and you approve it with your PIN.`
      : `You'll pay when your order arrives: we'll send a payment prompt to ${payment.phone}, and you approve it with your PIN.`;
  } else if (order.status === 'ON_DELIVERY') {
    text = choosing
      ? `Pay when your order arrives. Choose how to pay below; we'll send a payment prompt to ${payment.phone} — approve it with your PIN.`
      : `Pay when your order arrives. We'll send a payment prompt to ${payment.phone} — approve it with your PIN.`;
  } else text = 'No payment was taken in Telegram for this order.';

  return (
    <div className="tg-section space-y-1 p-4 text-sm">
      <p className="font-medium">Payment</p>
      <p className="tg-hint">{text}</p>
      {payment.message && order.status === 'ON_DELIVERY' && (
        <p className="tg-destructive">
          Last attempt{wallet ? ` (${wallet})` : ''}: {payment.message}
        </p>
      )}
    </div>
  );
}

/** How to pay: the NIB USSD prompt or a mobile wallet through YagoutPay. */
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
  return (
    <div className="tg-section space-y-2 p-4 text-sm">
      <p className="font-medium" id="pay-with">
        Pay with
      </p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="pay-with">
        {methods.map((method) => {
          const active = method.id === selected?.id;
          return (
            <button
              key={method.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-active={active}
              disabled={disabled}
              onClick={() => onSelect(method.id)}
              className="tg-chip flex items-center gap-2 rounded-xl px-3 py-2.5 text-left font-medium"
            >
              {method.kind === 'WALLET' ? (
                <Wallet className="h-4 w-4 shrink-0" />
              ) : (
                <Landmark className="h-4 w-4 shrink-0" />
              )}
              <span className="truncate">{method.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs tg-hint">
        {selected?.kind === 'WALLET'
          ? `Your ${selected.label} account must be registered to ${phone}.`
          : `Your number ${phone} must be registered with NIB International Bank.`}
      </p>
    </div>
  );
}

/** Ways out of an order screen, so it is never a dead end. */
function OrderScreenLinks() {
  return (
    <div className="flex gap-2 px-4 pb-4">
      <Link
        href="/tg"
        className="tg-chip flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium"
      >
        <ShoppingBag className="h-4 w-4" />
        Continue shopping
      </Link>
      <Link
        href="/tg/orders"
        className="tg-chip flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium"
      >
        <Package className="h-4 w-4" />
        My orders
      </Link>
    </div>
  );
}
