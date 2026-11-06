'use client';

import {
  ArrowLeft,
  Check,
  ChevronRight,
  Loader2,
  Lock,
  ShoppingBag,
  Smartphone,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toaster';
import {
  CheckoutExtras,
  useCheckoutExtras,
} from '@/features/referral-points/components/checkout/checkout-extras';
import { webShopEarnApi } from '@/features/referral-points/lib/earn-api';
import { useCartQuotes } from '../hooks/use-cart-quotes';
import { usePlaceOrder, useShopper } from '../hooks/use-storefront';
import { useCart, useCartHydrated } from '../lib/cart-store';
import { formatPhone, orderRef } from '../lib/format';
import { useJustPlaced } from '../lib/just-placed';
import { isSignedOut, storeErrorMessage } from '../lib/store-errors';
import { CartGroups } from './cart-contents';
import { NibNote } from './payment-panel';
import { PhoneVerification } from './phone-verification';
import { PlacedBanner } from './placed-banner';
import { buttonClass, cardClass, EmptyState, Money } from './ui';

/** Place order before the phone is verified: looks inactive, but still leads to the phone step. */
const LOCKED_BUTTON = 'bg-stone-200 text-stone-600 shadow-none hover:bg-stone-200';

interface PlacedOrder {
  shop: string;
  orderId: string;
  total: number;
}

interface FailedOrder {
  shop: string;
  message: string;
}

const orderHref = (orderId: string) => `/store/orders/${encodeURIComponent(orderId)}`;

/**
 * Checkout on one page: review the order, verify the phone number (the web
 * shop's only sign-in — a one-time code, met here for the first time), and see
 * how paying works. Each shop's items are placed as their own order; once all
 * are placed, the customer lands on the order (or the list, for several).
 */
export function CheckoutPage() {
  const t = useTranslations('storefront');
  const router = useRouter();
  const hydrated = useCartHydrated();
  const cart = useCartQuotes();
  const shopper = useShopper();
  const placeOrder = usePlaceOrder();
  const removeMerchant = useCart((s) => s.removeMerchant);
  const openCart = useCart((s) => s.setDrawerOpen);
  const markPlaced = useJustPlaced((s) => s.mark);
  const [changingPhone, setChangingPhone] = useState(false);
  const [placing, setPlacing] = useState(false);
  // On the way to the order page: the emptied cart must not flash in between.
  const [leaving, setLeaving] = useState(false);
  // When some shops' orders fail, the placed ones stay listed across retries.
  const [placed, setPlaced] = useState<PlacedOrder[]>([]);
  const [failed, setFailed] = useState<FailedOrder[]>([]);
  const phoneStep = useRef<HTMLDivElement>(null);

  const phone = changingPhone ? null : (shopper.data?.phone ?? null);

  // One shop's order (one order): loyalty points and a referral code can go with it.
  const single = cart.groups.length === 1 ? cart.groups[0]! : null;
  const extras = useCheckoutExtras({
    items: single?.request.items ?? [],
    paymentType: 'DIRECT',
    enabled: !!single && !!phone && cart.ready,
    api: webShopEarnApi,
  });
  const pointsChosen = !!single && extras.usePoints && extras.points > 0;
  const pointsDiscount = pointsChosen ? (extras.quote?.pointsDiscount ?? 0) : 0;
  const toPay = pointsChosen && extras.total !== null ? extras.total : cart.total;

  if (!hydrated || leaving) {
    return (
      <div className="mx-auto max-w-6xl animate-pulse space-y-4 px-4 pt-10 sm:px-6" aria-hidden>
        <div className="h-8 w-48 rounded-lg bg-stone-200/70" />
        <div className="h-64 rounded-3xl bg-stone-200/70" />
      </div>
    );
  }
  if (cart.lines.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingBag className="h-9 w-9" />}
        title={t('cart.emptyTitle')}
        text={t('cart.emptyText')}
        action={
          <Link href="/store" className={buttonClass.primary}>
            {t('cart.startShopping')}
          </Link>
        }
      />
    );
  }

  const ordersCount = cart.groups.length;
  const canPlace = !!phone && cart.ready && !placing && !(pointsChosen && !extras.ready);

  const focusPhone = () => {
    phoneStep.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    phoneStep.current?.querySelector('input')?.focus({ preventScroll: true });
  };

  const place = async () => {
    if (!phone) {
      focusPhone();
      return;
    }
    setPlacing(true);
    const done = [...placed];
    const failures: FailedOrder[] = [];
    for (const group of cart.groups) {
      try {
        const withExtras = group === single;
        const order = await placeOrder.mutateAsync(
          withExtras ? { ...group.request, ...extras.orderFields() } : group.request,
        );
        done.push({
          shop: group.merchant.name,
          orderId: order.id,
          total: withExtras ? toPay : group.total,
        });
        removeMerchant(group.merchant.id);
      } catch (error) {
        failures.push({ shop: group.merchant.name, message: storeErrorMessage(error, t) });
        // The session ended: the phone has to be verified again before anything else.
        if (isSignedOut(error)) break;
      }
    }
    if (failures.length === 0 && done.length > 0) {
      markPlaced(done.map((o) => o.orderId));
      setLeaving(true);
      router.replace(done.length === 1 ? orderHref(done[0]!.orderId) : '/store/orders');
      return;
    }
    setPlaced(done);
    setFailed(failures);
    setPlacing(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const placeLabel = placing
    ? t('checkout.placing')
    : t('checkout.placeOrder', { count: ordersCount });

  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8">
      <button
        type="button"
        onClick={() => openCart(true)}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('checkout.backToCart')}
      </button>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
        {t('checkout.title')}
      </h1>

      {placed.length > 0 ? (
        <PlacedBanner count={placed.length} phone={shopper.data?.phone ?? ''} className="mt-5">
          <PlacedList orders={placed} />
        </PlacedBanner>
      ) : null}
      {failed.length > 0 ? <FailedCard failed={failed} /> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <section className={cn(cardClass, 'p-5 sm:p-6')}>
            <h2 className="mb-4 text-lg font-bold text-stone-900">{t('checkout.yourOrder')}</h2>
            <CartGroups groups={cart.groups} editable={false} />
          </section>

          <div ref={phoneStep} className="scroll-mt-28">
            {phone ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-emerald-50 p-4 ring-1 ring-emerald-100 sm:px-6">
                <p className="flex items-center gap-3 text-sm text-stone-700">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Check className="h-5 w-5" strokeWidth={3} />
                  </span>
                  <span>
                    <span className="block text-xs text-stone-500">{t('checkout.orderingAs')}</span>
                    <span className="block text-base font-bold tabular-nums text-stone-900">
                      {formatPhone(phone)}
                    </span>
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setChangingPhone(true)}
                  className="text-sm font-semibold text-secondary hover:underline"
                >
                  {t('checkout.change')}
                </button>
              </div>
            ) : (
              <section className={cn(cardClass, 'space-y-4 p-5 sm:p-6')}>
                <h2 className="text-lg font-bold text-stone-900">{t('checkout.phoneTitle')}</h2>
                <p className="text-sm leading-relaxed text-stone-600">{t('checkout.phoneText')}</p>
                <PhoneVerification
                  onVerified={() => {
                    setChangingPhone(false);
                    toast.success(t('auth.verified'));
                  }}
                />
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

          {phone && single ? (
            <CheckoutExtras extras={extras} paymentType="DIRECT" />
          ) : phone && cart.groups.length > 1 ? (
            <p className="rounded-3xl bg-stone-50 p-4 text-sm text-stone-600 ring-1 ring-stone-100 sm:px-6">
              {t('checkout.pointsOneShop')}
            </p>
          ) : null}

          <section className={cn(cardClass, 'flex items-start gap-3 p-5 sm:p-6')}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-shop-soft text-shop-deep">
              <Smartphone className="h-5 w-5" />
            </span>
            <div className="space-y-2">
              <p className="font-semibold text-stone-900">{t('checkout.paymentMethod')}</p>
              <p className="text-sm leading-relaxed text-stone-600">{t('checkout.paymentText')}</p>
              <NibNote text={t('checkout.nibNote')} />
            </div>
          </section>
        </div>

        <aside className={cn(cardClass, 'hidden h-fit space-y-4 p-5 lg:sticky lg:top-24 lg:block')}>
          <h2 className="text-base font-bold text-stone-900">{t('checkout.summary')}</h2>
          <Summary cart={cart} pointsDiscount={pointsDiscount} toPay={toPay} />
          <button
            type="button"
            onClick={() => void place()}
            disabled={!!phone && !canPlace}
            aria-disabled={!phone}
            className={cn(buttonClass.primary, 'h-12 w-full text-base', !phone && LOCKED_BUTTON)}
          >
            {placing ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {!phone ? <Lock className="h-4 w-4" /> : null}
            {placeLabel}
          </button>
          {!phone ? (
            <p className="text-center text-xs font-medium text-amber-700">
              {t('checkout.verifyFirst')}
            </p>
          ) : null}
          {cart.hasErrors ? (
            <p className="text-center text-xs font-medium text-red-600">
              {t('cart.fixToContinue')}
            </p>
          ) : null}
          <p className="text-center text-xs text-stone-500">{t('cart.noChargeYet')}</p>
        </aside>
      </div>

      {/* Phones: total and the action stay in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-lg lg:hidden">
        {!phone ? (
          <p className="mb-2 text-center text-xs font-medium text-amber-700">
            {t('checkout.verifyFirst')}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-stone-500">{t('checkout.orders', { count: ordersCount })}</p>
            <Money
              amount={toPay}
              className={cn(
                'block truncate text-lg font-extrabold text-stone-900',
                !cart.ready && 'opacity-60',
              )}
            />
          </div>
          <button
            type="button"
            onClick={() => void place()}
            disabled={!!phone && !canPlace}
            aria-disabled={!phone}
            className={cn(buttonClass.primary, 'h-12 px-5', !phone && LOCKED_BUTTON)}
          >
            {placing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {!phone ? <Lock className="h-4 w-4" /> : null}
            {placeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function Summary({
  cart,
  pointsDiscount,
  toPay,
}: Readonly<{ cart: ReturnType<typeof useCartQuotes>; pointsDiscount: number; toPay: number }>) {
  const t = useTranslations('storefront.cart');
  return (
    <div className="space-y-2 text-sm">
      {cart.groups.map((group) => (
        <div key={group.merchant.id} className="flex items-baseline justify-between gap-3">
          <span className="truncate text-stone-600">{group.merchant.name}</span>
          <Money
            amount={group.total}
            className={cn('font-medium text-stone-900', group.pending && 'opacity-50')}
          />
        </div>
      ))}
      {cart.discount > 0 ? (
        <div className="flex items-baseline justify-between text-red-700">
          <span>{t('discount')}</span>
          <span>
            −<Money amount={cart.discount} />
          </span>
        </div>
      ) : null}
      {pointsDiscount > 0 ? (
        <div className="flex items-baseline justify-between text-emerald-700">
          <span>{t('loyaltyPoints')}</span>
          <span>
            −<Money amount={pointsDiscount} />
          </span>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between border-t border-stone-100 pt-3">
        <span className="font-semibold text-stone-800">{t('total')}</span>
        <Money
          amount={toPay}
          className={cn('text-2xl font-extrabold text-stone-900', !cart.ready && 'opacity-60')}
        />
      </div>
    </div>
  );
}

/** The orders that did go through while others failed: each opens its own page. */
function PlacedList({ orders }: Readonly<{ orders: PlacedOrder[] }>) {
  return (
    <ul className="mt-4 space-y-2">
      {orders.map((order) => (
        <li key={order.orderId}>
          <Link
            href={orderHref(order.orderId)}
            className="group flex items-center gap-3 rounded-2xl bg-white px-4 py-3 ring-1 ring-emerald-100 transition hover:ring-emerald-300"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-stone-900">
                {order.shop}
              </span>
              <span className="block text-xs text-stone-500">{orderRef(order.orderId)}</span>
            </span>
            <Money amount={order.total} className="text-sm font-bold text-stone-900" />
            <ChevronRight className="h-4 w-4 text-stone-400 transition group-hover:translate-x-0.5" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function FailedCard({ failed }: Readonly<{ failed: FailedOrder[] }>) {
  const t = useTranslations('storefront.checkout');
  return (
    <div role="alert" className="store-rise mt-5 rounded-3xl bg-amber-50 p-5 ring-1 ring-amber-200">
      <p className="flex items-center gap-2 font-bold text-amber-900">
        <TriangleAlert className="h-5 w-5" />
        {t('failedTitle')}
      </p>
      <ul className="mt-2 space-y-1 text-sm text-amber-900/90">
        {failed.map((f) => (
          <li key={f.shop}>{t('failedGroup', { shop: f.shop, message: f.message })}</li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-amber-900/80">{t('failedKept')}</p>
    </div>
  );
}
