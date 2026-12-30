'use client';

import {
  CircleCheck,
  CircleX,
  Clock,
  Coins,
  ExternalLink,
  Info,
  Landmark,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  Truck,
  Wallet,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useServerText } from '@/shared/gebeya/hooks/use-labels';
import type { PaymentOption } from '@/shared/gebeya/lib/payment-summary';
import { cn } from '@/shared/lib/cn';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
import { toast } from '@/shared/ui/toaster';
import {
  CheckoutExtras,
  useCheckoutExtras,
} from '@/features/referral-points/components/checkout/checkout-extras';
import { webShopEarnApi } from '@/features/referral-points/lib/earn-api';
import {
  useCancelOrder,
  useOrder,
  usePaymentPoll,
  usePayOrder,
  usePlaceOrder,
  useShopper,
} from '../hooks/use-storefront';
import { formatPhone, orderRef } from '../lib/format';
import { useJustPlaced } from '../lib/just-placed';
import { payErrorMessage, storeErrorMessage } from '../lib/store-errors';
import { useIsPhone } from '../lib/use-is-phone';
import type { CartRequest, ItemDetail, StoreOrder } from '../types';
import {
  NibNote,
  paymentPollInterval,
  promptAnswered,
  usePaymentOptionLabel,
} from './payment-panel';
import { PhoneVerification } from './phone-verification';
import { buttonClass, Money, StoreImage, useMoney } from './ui';

type PayOrder = ReturnType<typeof usePayOrder>;

/** The item as chosen on its page: what "Buy now" orders. */
export interface BuyNowLine {
  request: CartRequest;
  quantity: number;
  maxQuantity: number;
  /** The chosen options, e.g. "Size: 42". */
  options: string[];
  /** What it costs: the quote once it is in, the catalogue's price until then. */
  total: number;
  /** Before discounts, shown struck through when there are some. */
  regular: number;
  /** The quote for this exact choice is in (the total is what will be charged). */
  priced: boolean;
  /** Why this choice can't be priced (e.g. no longer in stock), if it can't. */
  problem?: string | null;
}

const orderHref = (orderId: string) => `/store/orders/${encodeURIComponent(orderId)}`;

/** Whether "Buy now" can take the payment right away. */
export function canPayNow(
  item: Pick<ItemDetail, 'requiresMerchantConfirmation' | 'paymentMethods'>,
) {
  return !item.requiresMerchantConfirmation && (item.paymentMethods?.length ?? 0) > 0;
}

/**
 * "Buy now": this item alone, without the cart. The customer chooses to pay now
 * or on delivery (and verifies their phone if needed). Paying now places the
 * order as prepaid and starts the payment in one go, then follows it until the
 * bank (or YagoutPay) confirms it; paying on delivery places the order and
 * opens it, as checkout does. Pay now isn't offered for an item the shop must
 * confirm first, or when the shop can't take payments online.
 *
 * A centered dialog on larger screens (a side panel would read as the cart), a
 * bottom sheet on phones. The placed order is kept while it is closed, so
 * reopening it shows the payment in progress rather than placing a second order.
 */
export function BuyNowSheet({
  item,
  line,
  open,
  onOpenChange,
}: Readonly<{
  item: ItemDetail;
  line: BuyNowLine | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>) {
  const t = useTranslations('storefront');
  const isPhone = useIsPhone();
  const [orderId, setOrderId] = useState<string | null>(null);
  // One payment request for both steps: the first is sent from the review, then followed here.
  const pay = usePayOrder();
  // Finished (paid or cancelled): closing the sheet starts the next "Buy now" afresh.
  const finished = useRef(false);

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next && finished.current) {
      finished.current = false;
      setOrderId(null);
    }
  };

  const title = t('buyNow.title');
  const subtitle = canPayNow(item) ? t('buyNow.subtitle') : t('buyNow.subtitleOrder');
  const body = orderId ? (
    <PlacedOrder
      orderId={orderId}
      item={item}
      pay={pay}
      onFinished={() => (finished.current = true)}
      onClose={() => close(false)}
    />
  ) : line ? (
    <Review
      item={item}
      line={line}
      pay={pay}
      onPlaced={setOrderId}
      onLeave={() => onOpenChange(false)}
    />
  ) : null;

  if (isPhone) {
    return (
      <Sheet open={open} onOpenChange={close}>
        <SheetContent
          side="bottom"
          className="flex max-h-[92dvh] flex-col gap-0 rounded-t-3xl bg-white p-0"
        >
          <SheetHeader className="px-5 pb-1 pt-5 text-left">
            <SheetTitle className="text-lg font-extrabold text-stone-900">{title}</SheetTitle>
            <SheetDescription className="sr-only">{subtitle}</SheetDescription>
          </SheetHeader>
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[min(48rem,92dvh)] w-[calc(100%-2rem)] max-w-md flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 sm:rounded-3xl">
        <DialogHeader className="px-6 pb-1 pt-6 text-left">
          <DialogTitle className="text-xl font-extrabold text-stone-900">{title}</DialogTitle>
          <DialogDescription className="sr-only">{subtitle}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Before ordering: the item, when to pay (now, or when it arrives) and the
 * phone number. Paying now places the order and starts the payment in one tap;
 * paying on delivery places it and opens it, as checkout does.
 */
function Review({
  item,
  line,
  pay,
  onPlaced,
  onLeave,
}: Readonly<{
  item: ItemDetail;
  line: BuyNowLine;
  pay: PayOrder;
  onPlaced: (orderId: string) => void;
  onLeave: () => void;
}>) {
  const t = useTranslations('storefront');
  const money = useMoney();
  const router = useRouter();
  const optionLabel = usePaymentOptionLabel();
  const shopper = useShopper();
  const placeOrder = usePlaceOrder();
  const markPlaced = useJustPlaced((s) => s.mark);
  const payable = canPayNow(item);
  const [when, setWhen] = useState<'NOW' | 'DELIVERY'>(payable ? 'NOW' : 'DELIVERY');
  const [changingPhone, setChangingPhone] = useState(false);
  const [methodId, setMethodId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const phoneBox = useRef<HTMLDivElement>(null);

  const phone = changingPhone ? null : (shopper.data?.phone ?? null);
  // Loyalty points and a referral code, as at checkout (the shopper's phone verified).
  const extras = useCheckoutExtras({
    items: line.request.items,
    paymentType: 'DIRECT',
    enabled: !!phone && line.priced,
    api: webShopEarnApi,
  });
  const pointsChosen = extras.usePoints && extras.points > 0;
  const pointsDiscount = pointsChosen ? (extras.quote?.pointsDiscount ?? 0) : 0;
  const toPay = pointsChosen && extras.total !== null ? extras.total : line.total;
  // Points pay for all of it: nothing to pay now or on delivery (confirmed with a code).
  const paidByPoints = pointsChosen && extras.ready && toPay === 0;
  const methods = item.paymentMethods ?? [];
  const method = methods.find((m) => m.id === methodId) ?? methods[0] ?? null;
  const payNow = when === 'NOW' && payable && !!method && !paidByPoints;
  const busy = placeOrder.isPending || pay.isPending;
  const amount = money(toPay);
  const shop = item.merchant.name;

  const focusPhone = () => {
    phoneBox.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    phoneBox.current?.querySelector('input')?.focus({ preventScroll: true });
  };

  const submit = async () => {
    if (!phone) {
      focusPhone();
      return;
    }
    // Priced with exactly the points chosen before anything is placed.
    if (pointsChosen && !extras.ready) return;
    setError(null);
    let placedId: string;
    try {
      const placed = await placeOrder.mutateAsync({
        ...line.request,
        ...extras.orderFields(),
        ...(payNow ? { payNow: true } : {}),
      });
      placedId = placed.id;
    } catch (e) {
      setError(storeErrorMessage(e, t));
      return;
    }
    if (!payNow || !method) {
      // Paid on delivery: the order page takes it from here, as after checkout.
      markPlaced([placedId]);
      onLeave();
      router.push(orderHref(placedId));
      return;
    }
    onPlaced(placedId);
    try {
      const order = await pay.mutateAsync({ id: placedId, method: method.id });
      // YagoutPay's page, by way of our own link.
      if (order.payment.checkoutUrl) window.location.assign(order.payment.checkoutUrl);
    } catch {
      // The order is placed; the sheet now shows it, with the reason and a retry.
    }
  };

  const label = !phone
    ? t('buyNow.verifyFirst')
    : placeOrder.isPending
      ? t('buyNow.placing')
      : paidByPoints
        ? t('buyNow.placeOrderPoints')
        : !payNow
          ? t('buyNow.placeOrderAmount', { amount })
          : method && methods.length > 1
            ? t('payment.payWithMethod', { amount, method: optionLabel(method) })
            : t('payment.pay', { amount });

  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-3 sm:px-6">
        {/* What is being bought, in one line: the quantity is chosen on the item's page. */}
        <section className="flex items-center gap-3 rounded-2xl bg-stone-50 p-3">
          <StoreImage
            src={item.images[0]?.thumb ?? null}
            alt=""
            className="h-12 w-12 shrink-0 rounded-xl bg-white"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-stone-900">{item.name}</p>
            <p className="truncate text-xs text-stone-500">
              {[t('buyNow.quantity', { count: line.quantity }), ...line.options, shop].join(' · ')}
            </p>
          </div>
          <div className="shrink-0 text-right">
            {line.regular > line.total ? (
              <Money amount={line.regular} className="block text-xs text-stone-400 line-through" />
            ) : null}
            <Money
              amount={line.total}
              className={cn('font-extrabold text-stone-900', !line.priced && 'opacity-60')}
            />
          </div>
        </section>

        {paidByPoints ? (
          // Nothing to pay, now or on delivery: the delivery is confirmed with a code.
          <p className="flex items-start gap-2 rounded-2xl bg-emerald-50 p-3 text-sm leading-snug text-emerald-900 ring-1 ring-inset ring-emerald-600/20">
            <Coins className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            {t('buyNow.paidByPointsText')}
          </p>
        ) : (
          <div>
            <WhenToggle chosen={when} onChoose={setWhen} payable={payable} disabled={busy} />
            {/* What the choice means, in a line; or why paying now isn't offered. */}
            <p className="mt-2.5 flex items-start gap-2 text-sm leading-snug text-stone-600">
              {payable ? null : <Info className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />}
              {when === 'NOW'
                ? t('buyNow.payNowText', { shop })
                : !payable
                  ? item.requiresMerchantConfirmation
                    ? t('buyNow.confirmFirstText', { shop })
                    : `${t('buyNow.payNowOff')} ${t('buyNow.payLaterText')}`
                  : t('buyNow.payLaterText')}
            </p>
          </div>
        )}

        {when === 'NOW' && payable && !paidByPoints ? (
          <MethodList methods={methods} chosen={method} onChoose={setMethodId} disabled={busy} />
        ) : null}

        <div ref={phoneBox} className="scroll-mt-6">
          {phone ? (
            <div className="flex items-center justify-between gap-3 border-t border-stone-100 pt-4">
              <p className="flex min-w-0 items-center gap-2.5 text-sm">
                <CircleCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="text-stone-500">{t('buyNow.payingAs')}</span>
                <span className="truncate font-semibold tabular-nums text-stone-900">
                  {formatPhone(phone)}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setChangingPhone(true)}
                disabled={busy}
                className="shrink-0 text-sm font-semibold text-secondary hover:underline"
              >
                {t('checkout.change')}
              </button>
            </div>
          ) : (
            <section className="space-y-3 border-t border-stone-100 pt-4">
              <div>
                <h3 className="text-sm font-bold text-stone-900">{t('checkout.phoneTitle')}</h3>
                <p className="mt-0.5 text-sm text-stone-600">{t('buyNow.phoneText')}</p>
              </div>
              <PhoneVerification onVerified={() => setChangingPhone(false)} />
              {changingPhone && shopper.data?.phone ? (
                <button
                  type="button"
                  onClick={() => setChangingPhone(false)}
                  className="text-sm font-medium text-stone-500 hover:text-stone-900"
                >
                  {t('payment.notNow')}
                </button>
              ) : null}
            </section>
          )}
        </div>

        {phone ? (
          <div className="space-y-2">
            <CheckoutExtras extras={extras} paymentType="DIRECT" />
            {pointsDiscount > 0 ? (
              <dl className="space-y-1 px-1 text-sm">
                <div className="flex items-baseline justify-between text-emerald-700">
                  <dt>{t('cart.loyaltyPoints')}</dt>
                  <dd>
                    −<Money amount={pointsDiscount} />
                  </dd>
                </div>
                <div className="flex items-baseline justify-between font-semibold text-stone-900">
                  <dt>{t('buyNow.toPay')}</dt>
                  <dd>
                    <Money amount={toPay} className={cn(!extras.ready && 'opacity-60')} />
                  </dd>
                </div>
              </dl>
            ) : null}
          </div>
        ) : null}

        {error || line.problem ? (
          <p
            role="alert"
            className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
          >
            {error ?? line.problem}
          </p>
        ) : null}
      </div>

      <div className="border-t border-stone-200 bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-6">
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!!phone && (busy || !line.priced || (pointsChosen && !extras.ready))}
          aria-disabled={!phone}
          className={cn(
            buttonClass.primary,
            'h-12 w-full text-base',
            !phone && 'bg-stone-200 text-stone-600 shadow-none hover:bg-stone-200',
          )}
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
          {!phone ? <Lock className="h-4 w-4" /> : null}
          {label}
        </button>
        <p className="mt-2 text-center text-xs leading-relaxed text-stone-500">
          <ShieldCheck className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5 text-emerald-600" />
          {payNow
            ? method?.kind === 'YAGOUT_CHECKOUT'
              ? t('buyNow.secureYagout', { shop })
              : t('buyNow.secureNib', { shop })
            : t('cart.noChargeYet')}
        </p>
      </div>
    </>
  );
}

/**
 * Pay now or on delivery, as a two-way switch. Pay now is greyed out when it
 * isn't offered (the line under the switch says why).
 */
function WhenToggle({
  chosen,
  onChoose,
  payable,
  disabled = false,
}: Readonly<{
  chosen: 'NOW' | 'DELIVERY';
  onChoose: (value: 'NOW' | 'DELIVERY') => void;
  payable: boolean;
  disabled?: boolean;
}>) {
  const t = useTranslations('storefront');
  const options = [
    { value: 'NOW', icon: Zap, label: t('buyNow.payNowTitle'), off: !payable },
    { value: 'DELIVERY', icon: Truck, label: t('buyNow.payLaterTitle'), off: false },
  ] as const;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-stone-900">{t('buyNow.howToPay')}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-stone-100 p-1">
        {options.map(({ value, icon: Icon, label, off }) => {
          const active = chosen === value;
          return (
            <label
              key={value}
              className={cn(
                'flex h-11 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-shop-deep',
                active
                  ? 'bg-white text-stone-900 shadow-sm ring-1 ring-black/5'
                  : off
                    ? 'cursor-not-allowed text-stone-400'
                    : 'cursor-pointer text-stone-600 hover:text-stone-900',
              )}
            >
              <input
                type="radio"
                name="buy-now-when"
                value={value}
                checked={active}
                onChange={() => onChoose(value)}
                disabled={off || disabled}
                className="sr-only"
              />
              <Icon className={cn('h-4 w-4 shrink-0', active && 'text-shop-deep')} />
              <span className="truncate">{label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Under Pay now: the ways to pay as one list, a row each. NIB's row says the
 * number must be registered with the bank, so no separate note is needed.
 */
function MethodList({
  methods,
  chosen,
  onChoose,
  disabled,
}: Readonly<{
  methods: PaymentOption[];
  chosen: PaymentOption | null;
  onChoose: (id: string) => void;
  disabled?: boolean;
}>) {
  const t = useTranslations('storefront');
  const optionLabel = usePaymentOptionLabel();
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-stone-900">{t('buyNow.payWith')}</legend>
      <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl ring-1 ring-stone-200">
        {methods.map((method) => {
          const active = method.id === chosen?.id;
          const yagout = method.kind === 'YAGOUT_CHECKOUT';
          const Icon = yagout ? Wallet : Landmark;
          return (
            <label
              key={method.id}
              className={cn(
                'flex items-center gap-3 px-4 py-3 transition has-[:focus-visible]:bg-shop-soft/40',
                active ? 'bg-shop-soft/40' : 'bg-white hover:bg-stone-50',
                disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
              )}
            >
              <input
                type="radio"
                name="buy-now-method"
                value={method.id}
                checked={active}
                onChange={() => onChoose(method.id)}
                disabled={disabled}
                className="sr-only"
              />
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-shop-soft text-shop-deeper">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-stone-900">
                  {optionLabel(method)}
                </span>
                <span className="block text-xs text-stone-500">
                  {yagout ? t('buyNow.yagoutHint') : t('buyNow.nibHintShort')}
                </span>
              </span>
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2',
                  active ? 'bg-shop-deep ring-shop-deep' : 'ring-stone-300',
                )}
                aria-hidden
              >
                {active ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** After a failed payment: the ways to pay as cards, with the note on NIB numbers. */
function MethodChoice({
  methods,
  chosen,
  onChoose,
  disabled,
}: Readonly<{
  methods: PaymentOption[];
  chosen: PaymentOption | null;
  onChoose: (id: string) => void;
  disabled?: boolean;
}>) {
  const t = useTranslations('storefront');
  const optionLabel = usePaymentOptionLabel();
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-bold text-stone-900">{t('buyNow.howToPay')}</legend>
      {methods.map((method) => {
        const active = method.id === chosen?.id;
        const yagout = method.kind === 'YAGOUT_CHECKOUT';
        return (
          <label
            key={method.id}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-2xl bg-white px-4 py-3 ring-1 transition',
              active ? 'ring-2 ring-shop-deep' : 'ring-stone-200 hover:ring-stone-300',
              disabled && 'cursor-not-allowed opacity-70',
            )}
          >
            <input
              type="radio"
              name="buy-now-method"
              value={method.id}
              checked={active}
              onChange={() => onChoose(method.id)}
              disabled={disabled}
              className="sr-only"
            />
            <span
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                active ? 'bg-shop text-stone-900' : 'bg-shop-soft text-shop-deeper',
              )}
            >
              {yagout ? <Wallet className="h-5 w-5" /> : <Landmark className="h-5 w-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-stone-900">
                {optionLabel(method)}
              </span>
              <span className="block text-xs text-stone-500">
                {yagout ? t('buyNow.yagoutHint') : t('buyNow.nibHint')}
              </span>
            </span>
            <span
              className={cn(
                'flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2',
                active ? 'bg-shop-deep ring-shop-deep' : 'ring-stone-300',
              )}
              aria-hidden
            >
              {active ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
            </span>
          </label>
        );
      })}
      <NibNote
        text={chosen?.kind === 'YAGOUT_CHECKOUT' ? t('checkout.yagoutNote') : t('checkout.nibNote')}
      />
    </fieldset>
  );
}

/**
 * After ordering: the payment as it goes, from the prompt to the bank's
 * confirmation; a failed one can be tried again (any way to pay) or the order
 * cancelled.
 */
function PlacedOrder({
  orderId,
  item,
  pay,
  onFinished,
  onClose,
}: Readonly<{
  orderId: string;
  item: ItemDetail;
  pay: PayOrder;
  onFinished: () => void;
  onClose: () => void;
}>) {
  const t = useTranslations('storefront');
  const serverText = useServerText();
  const money = useMoney();
  const query = useOrder(orderId, true);
  const order = query.data;
  const cancel = useCancelOrder(orderId);
  const [methodId, setMethodId] = useState<string | null>(null);
  usePaymentPoll(orderId, order ? paymentPollInterval(order.payment) : false);
  const done = order?.status === 'CANCELLED' || order?.payment.state === 'PAID';
  useEffect(() => {
    if (done) onFinished();
  }, [done, onFinished]);

  if (!order || (pay.isPending && order.payment.state === 'UNPAID')) {
    return (
      <Centered>
        <Loader2 className="h-8 w-8 animate-spin text-stone-400" />
        <p className="mt-4 font-semibold text-stone-900">{t('buyNow.starting')}</p>
      </Centered>
    );
  }

  const { payment } = order;
  const amount = money(payment.amount);
  const ref = orderRef(order.id);
  const shop = order.merchant?.name ?? item.merchant.name;
  const links = (
    <div className="grid gap-2">
      <Link href={orderHref(order.id)} onClick={onClose} className={cn(buttonClass.dark, 'w-full')}>
        {t('buyNow.viewOrder')}
      </Link>
      <button type="button" onClick={onClose} className={cn(buttonClass.ghost, 'w-full')}>
        {t('order.continueShopping')}
      </button>
    </div>
  );

  if (order.status === 'CANCELLED') {
    return (
      <Centered>
        <Badge tone="stone" icon={<CircleX className="h-8 w-8" />} />
        <p className="mt-4 text-lg font-bold text-stone-900">{t('order.cancelled')}</p>
        <p className="mt-1 text-sm text-stone-600">{t('order.cancelledByYou')}</p>
        <button type="button" onClick={onClose} className={cn(buttonClass.ghost, 'mt-6 w-full')}>
          {t('order.continueShopping')}
        </button>
      </Centered>
    );
  }

  if (payment.state === 'PAID') {
    return (
      <Centered>
        <Badge tone="green" icon={<CircleCheck className="h-9 w-9" />} />
        <p className="mt-4 text-xl font-extrabold text-stone-900">{t('buyNow.paidTitle')}</p>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">
          {t('buyNow.paidText', { amount, ref, shop })}
        </p>
        {payment.cbsReference ? (
          <p className="mt-3 rounded-xl bg-stone-100 px-3 py-2 font-mono text-xs text-stone-600">
            {payment.via?.kind === 'YAGOUT_CHECKOUT'
              ? t('payment.paymentReference', { reference: payment.cbsReference })
              : t('payment.bankReference', { reference: payment.cbsReference })}
          </p>
        ) : null}
        <div className="mt-6 w-full">{links}</div>
      </Centered>
    );
  }

  if (payment.state === 'PROCESSING') {
    return (
      <Centered>
        <Badge tone="sky" icon={<Clock className="h-8 w-8 animate-pulse" />} />
        <p className="mt-4 text-lg font-bold text-stone-900">{t('payment.processingTitle')}</p>
        <p className="mt-1 text-sm text-stone-600">
          {payment.via?.kind === 'YAGOUT_CHECKOUT'
            ? t('payment.processingYagoutText')
            : t('payment.processingText')}
        </p>
        <div className="mt-6 w-full">{links}</div>
      </Centered>
    );
  }

  if (payment.state === 'AWAITING_PIN') {
    if (payment.checkoutUrl) {
      return (
        <Centered>
          <Badge tone="gold" icon={<ExternalLink className="h-8 w-8" />} />
          <p className="mt-4 text-lg font-bold text-stone-900">{t('payment.yagoutOpenTitle')}</p>
          <p className="mt-1 text-sm text-stone-600">{t('payment.yagoutOpenText', { amount })}</p>
          <a href={payment.checkoutUrl} className={cn(buttonClass.primary, 'mt-6 h-12 w-full')}>
            {t('payment.yagoutContinue')}
          </a>
        </Centered>
      );
    }
    const answered = payment.via?.kind === 'YAGOUT_CHECKOUT' || promptAnswered(payment);
    return (
      <Centered>
        {answered ? (
          <Badge tone="sky" icon={<Clock className="h-8 w-8" />} />
        ) : (
          <span className="relative flex h-24 w-24 items-center justify-center" aria-hidden>
            <span className="absolute inset-0 animate-ping rounded-full bg-shop/40" />
            <span className="absolute inset-2 rounded-full bg-shop/30" />
            <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-shop text-stone-900">
              <Smartphone className="h-8 w-8" />
            </span>
          </span>
        )}
        <p className="mt-4 text-lg font-bold text-stone-900">
          {answered ? t('payment.waitingBankTitle') : t('payment.checkPhoneTitle')}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">
          {answered
            ? t('payment.waitingBankText', { amount })
            : t('payment.checkPhoneText', { amount, phone: payment.phone })}
        </p>
        {payment.message ? (
          <p className="mt-2 text-sm text-stone-500">{serverText(payment.message)}</p>
        ) : null}
        <p className="mt-4 text-xs text-stone-500">{t('buyNow.orderSaved', { ref })}</p>
        {payment.canPay ? (
          <button
            type="button"
            onClick={() => {
              const via = payment.via ?? payment.methods[0];
              if (via)
                pay.mutate(
                  { id: order.id, method: via.id },
                  { onError: (e) => toast.error(payErrorMessage(e, t, via.id)) },
                );
            }}
            disabled={pay.isPending}
            className={cn(buttonClass.outline, 'mt-4 h-10 w-full text-xs')}
          >
            {pay.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t('payment.resend')}
          </button>
        ) : (
          <p className="mt-3 text-xs text-stone-500">{t('payment.resendLater')}</p>
        )}
      </Centered>
    );
  }

  // Not paid: the prompt failed or was declined. Try again, or cancel the order.
  return (
    <RetryPayment
      order={order}
      refusal={pay.error ? payErrorMessage(pay.error, t, pay.variables?.method) : null}
      methodId={methodId}
      onChoose={setMethodId}
      paying={pay.isPending}
      cancelling={cancel.isPending}
      onPay={(id) =>
        pay.mutate(
          { id: order.id, method: id },
          {
            onSuccess: (updated) => {
              if (updated.payment.checkoutUrl) window.location.assign(updated.payment.checkoutUrl);
            },
          },
        )
      }
      onCancel={() =>
        cancel.mutate(undefined, {
          onError: (e) => toast.error(storeErrorMessage(e, t)),
        })
      }
      onClose={onClose}
    />
  );
}

function RetryPayment({
  order,
  refusal,
  methodId,
  onChoose,
  paying,
  cancelling,
  onPay,
  onCancel,
  onClose,
}: Readonly<{
  order: StoreOrder;
  /** Why the last request was refused (e.g. a number NIB doesn't know), when it was. */
  refusal: string | null;
  methodId: string | null;
  onChoose: (id: string) => void;
  paying: boolean;
  cancelling: boolean;
  onPay: (methodId: string) => void;
  onCancel: () => void;
  onClose: () => void;
}>) {
  const t = useTranslations('storefront');
  const serverText = useServerText();
  const money = useMoney();
  const { payment } = order;
  const methods = payment.methods ?? [];
  const chosen =
    methods.find((m) => m.id === methodId) ??
    methods.find((m) => m.id === payment.via?.id) ??
    methods[0] ??
    null;
  const canPay = payment.canPay && !!chosen;
  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <div className="rounded-3xl bg-red-50 p-4 ring-1 ring-red-100">
          <p className="flex items-center gap-2 font-bold text-red-800">
            <CircleX className="h-5 w-5" />
            {t('buyNow.failedTitle')}
          </p>
          {refusal || payment.message ? (
            <p className="mt-1 text-sm text-red-800/90">{refusal ?? serverText(payment.message)}</p>
          ) : null}
          <p className="mt-2 text-sm text-red-900/80">
            {t('buyNow.failedText', { ref: orderRef(order.id) })}
          </p>
        </div>
        {canPay ? (
          <MethodChoice methods={methods} chosen={chosen} onChoose={onChoose} disabled={paying} />
        ) : (
          <p className="text-sm text-stone-600">
            {payment.enabled ? t('payment.merchantCantReceive') : t('payment.disabledText')}
          </p>
        )}
      </div>
      <div className="space-y-2 border-t border-stone-200 bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
        {canPay ? (
          <button
            type="button"
            onClick={() => onPay(chosen.id)}
            disabled={paying || cancelling}
            className={cn(buttonClass.primary, 'h-12 w-full text-base')}
          >
            {paying ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {t('buyNow.tryAgain', { amount: money(payment.amount) })}
          </button>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Link
            href={orderHref(order.id)}
            onClick={onClose}
            className={cn(buttonClass.outline, 'h-10 px-3 text-sm')}
          >
            {t('buyNow.payLater')}
          </Link>
          <button
            type="button"
            onClick={onCancel}
            disabled={paying || cancelling}
            className={cn(buttonClass.danger, 'h-10 px-3 text-sm')}
          >
            {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t('order.cancel')}
          </button>
        </div>
      </div>
    </>
  );
}

function Centered({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
      {children}
    </div>
  );
}

const TONES = {
  green: 'bg-emerald-100 text-emerald-600',
  sky: 'bg-sky-100 text-sky-700',
  gold: 'bg-shop text-stone-900',
  stone: 'bg-stone-100 text-stone-500',
} as const;

function Badge({ tone, icon }: Readonly<{ tone: keyof typeof TONES; icon: ReactNode }>) {
  return (
    <span
      className={cn(
        'store-pop flex h-16 w-16 items-center justify-center rounded-full',
        TONES[tone],
      )}
    >
      {icon}
    </span>
  );
}
