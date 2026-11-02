'use client';

import {
  ArrowLeft,
  Check,
  ChevronRight,
  ClipboardCheck,
  Loader2,
  Lock,
  ShoppingBag,
  Smartphone,
  Truck,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRef, useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toaster';
import { useCartQuotes } from '../hooks/use-cart-quotes';
import { usePlaceOrder, useShopper } from '../hooks/use-storefront';
import { useCart, useCartHydrated } from '../lib/cart-store';
import { formatPhone, orderRef } from '../lib/format';
import { isSignedOut, storeErrorMessage } from '../lib/store-errors';
import { CartGroups } from './cart-contents';
import { NibNote } from './payment-panel';
import { PhoneVerification } from './phone-verification';
import { buttonClass, cardClass, EmptyState, Money } from './ui';

/** Place order before the phone is verified: looks inactive, but still leads to the phone step. */
const LOCKED_BUTTON = 'bg-stone-200 text-stone-600 shadow-none hover:bg-stone-200';

type Placed =
  | { ok: true; shop: string; orderId: string; total: number }
  | { ok: false; shop: string; message: string };

/**
 * Checkout on one page: review the order, verify the phone number (the web
 * shop's only sign-in — a one-time code, met here for the first time), and see
 * how paying works. Each shop's items are placed as their own order.
 */
export function CheckoutPage() {
  const t = useTranslations('storefront');
  const hydrated = useCartHydrated();
  const cart = useCartQuotes();
  const shopper = useShopper();
  const placeOrder = usePlaceOrder();
  const removeMerchant = useCart((s) => s.removeMerchant);
  const [changingPhone, setChangingPhone] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [results, setResults] = useState<Placed[] | null>(null);
  const phoneStep = useRef<HTMLDivElement>(null);

  const phone = changingPhone ? null : (shopper.data?.phone ?? null);
  const placed = results?.filter((r): r is Extract<Placed, { ok: true }> => r.ok) ?? [];
  const failed = results?.filter((r): r is Extract<Placed, { ok: false }> => !r.ok) ?? [];

  if (placed.length > 0) {
    return <PlacedView placed={placed} failed={failed} phone={shopper.data?.phone ?? ''} />;
  }
  if (!hydrated) {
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
  const canPlace = !!phone && cart.ready && !placing;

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
    const outcome: Placed[] = [];
    for (const group of cart.groups) {
      try {
        const order = await placeOrder.mutateAsync(group.request);
        outcome.push({
          ok: true,
          shop: group.merchant.name,
          orderId: order.id,
          total: group.total,
        });
        removeMerchant(group.merchant.id);
      } catch (error) {
        outcome.push({
          ok: false,
          shop: group.merchant.name,
          message: storeErrorMessage(error, t),
        });
        // The session ended: the phone has to be verified again before anything else.
        if (isSignedOut(error)) break;
      }
    }
    setResults(outcome);
    setPlacing(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const placeLabel = placing
    ? t('checkout.placing')
    : t('checkout.placeOrder', { count: ordersCount });

  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8">
      <Link
        href="/store/cart"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('checkout.backToCart')}
      </Link>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
        {t('checkout.title')}
      </h1>

      {failed.length > 0 ? <FailedCard failed={failed} /> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <Step number={1} title={t('checkout.yourOrder')} done>
            <CartGroups groups={cart.groups} editable={false} />
            <Link
              href="/store/cart"
              className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-secondary hover:underline"
            >
              {t('cart.viewCart')}
              <ChevronRight className="h-4 w-4" />
            </Link>
          </Step>

          <div ref={phoneStep} className="scroll-mt-28">
            <Step number={2} title={t('checkout.phoneTitle')} done={!!phone}>
              {phone ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-100">
                  <p className="flex items-center gap-3 text-sm text-stone-700">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white">
                      <Check className="h-5 w-5" strokeWidth={3} />
                    </span>
                    <span>
                      <span className="block text-xs text-stone-500">
                        {t('checkout.orderingAs')}
                      </span>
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
                <div className="space-y-4">
                  <p className="text-sm leading-relaxed text-stone-600">
                    {t('checkout.phoneText')}
                  </p>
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
                </div>
              )}
            </Step>
          </div>

          <Step number={3} title={t('checkout.paymentTitle')} done={!!phone}>
            <div className="flex items-start gap-3 rounded-2xl border-2 border-shop bg-shop-soft/50 p-4">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-stone-900">
                <span className="h-2.5 w-2.5 rounded-full bg-stone-900" />
              </span>
              <div>
                <p className="font-semibold text-stone-900">{t('checkout.paymentMethod')}</p>
                <p className="mt-1 text-sm leading-relaxed text-stone-700">
                  {t('checkout.paymentText')}
                </p>
              </div>
            </div>
            <HowItWorks className="mt-4" />
            <div className="mt-4">
              <NibNote text={t('checkout.nibNote')} />
            </div>
          </Step>
        </div>

        <aside className={cn(cardClass, 'hidden h-fit space-y-4 p-5 lg:sticky lg:top-24 lg:block')}>
          <h2 className="text-base font-bold text-stone-900">{t('checkout.summary')}</h2>
          <Summary cart={cart} />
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
              amount={cart.total}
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

function Step({
  number,
  title,
  done,
  children,
}: Readonly<{ number: number; title: string; done?: boolean; children: ReactNode }>) {
  return (
    <section className={cn(cardClass, 'p-5 sm:p-6')}>
      <h2 className="mb-4 flex items-center gap-3 text-lg font-bold text-stone-900">
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors',
            done ? 'bg-emerald-500 text-white' : 'bg-stone-900 text-white',
          )}
        >
          {done ? <Check className="h-4 w-4" strokeWidth={3} /> : number}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Summary({ cart }: Readonly<{ cart: ReturnType<typeof useCartQuotes> }>) {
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
      <div className="flex items-baseline justify-between border-t border-stone-100 pt-3">
        <span className="font-semibold text-stone-800">{t('total')}</span>
        <Money
          amount={cart.total}
          className={cn('text-2xl font-extrabold text-stone-900', !cart.ready && 'opacity-60')}
        />
      </div>
    </div>
  );
}

function HowItWorks({ className }: Readonly<{ className?: string }>) {
  const t = useTranslations('storefront.checkout');
  const steps = [
    { icon: ClipboardCheck, text: t('stepConfirm') },
    { icon: Truck, text: t('stepDeliver') },
    { icon: Smartphone, text: t('stepPay') },
  ];
  return (
    <ol className={cn('grid gap-3 sm:grid-cols-3', className)}>
      {steps.map(({ icon: Icon, text }, i) => (
        <li
          key={text}
          className="flex items-center gap-3 rounded-2xl bg-stone-50 p-3 text-sm text-stone-700 sm:flex-col sm:text-center"
        >
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-shop-deeper shadow-sm ring-1 ring-stone-200">
            <Icon className="h-5 w-5" />
            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-stone-900 text-[10px] font-bold text-white">
              {i + 1}
            </span>
          </span>
          {text}
        </li>
      ))}
    </ol>
  );
}

function FailedCard({ failed }: Readonly<{ failed: Array<{ shop: string; message: string }> }>) {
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

const CONFETTI_COLORS = ['#fdb913', '#8b4e20', '#10b981', '#f97316', '#0ea5e9', '#e11d48'];

/** A small burst of confetti: placing an order deserves a moment. */
function Confetti() {
  return (
    <div
      className="store-confetti pointer-events-none absolute inset-x-0 top-10 mx-auto h-0 w-0"
      aria-hidden
    >
      {Array.from({ length: 22 }, (_, i) => {
        const angle = (i / 22) * Math.PI * 2;
        const distance = 90 + (i % 5) * 28;
        return (
          <span
            key={i}
            style={{
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              ['--x' as string]: `${Math.cos(angle) * distance}px`,
              ['--y' as string]: `${Math.sin(angle) * distance - 40}px`,
              ['--r' as string]: `${(i * 47) % 360}deg`,
              animationDelay: `${(i % 4) * 40}ms`,
            }}
          />
        );
      })}
    </div>
  );
}

function PlacedView({
  placed,
  failed,
  phone,
}: Readonly<{
  placed: Array<{ shop: string; orderId: string; total: number }>;
  failed: Array<{ shop: string; message: string }>;
  phone: string;
}>) {
  const t = useTranslations('storefront');
  return (
    <div className="relative mx-auto max-w-2xl px-4 pb-6 pt-10 text-center sm:pt-14">
      <Confetti />
      <svg viewBox="0 0 52 52" className="store-pop store-check mx-auto h-24 w-24" aria-hidden>
        <circle cx="26" cy="26" r="25" fill="#10b981" />
        <path
          d="M15 27l7 7 15-16"
          fill="none"
          stroke="#fff"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
        {t('checkout.successTitle', { count: placed.length })}
      </h1>
      <p className="mx-auto mt-3 max-w-md text-base text-stone-600">
        {t('checkout.successText', { phone: formatPhone(phone) })}
      </p>

      <ul className="mt-8 space-y-3 text-left">
        {placed.map((order) => (
          <li key={order.orderId}>
            <Link
              href={`/store/orders/${encodeURIComponent(order.orderId)}`}
              className={cn(
                cardClass,
                'group flex items-center gap-4 p-4 transition hover:-translate-y-0.5 hover:shadow-md',
              )}
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                <Check className="h-5 w-5" strokeWidth={3} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-stone-900">{order.shop}</span>
                <span className="block text-xs text-stone-500">{orderRef(order.orderId)}</span>
              </span>
              <Money amount={order.total} className="text-sm font-bold text-stone-900" />
              <ChevronRight className="h-4 w-4 text-stone-400 transition group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>

      {failed.length > 0 ? (
        <div className="text-left">
          <FailedCard failed={failed} />
        </div>
      ) : null}

      <section className={cn(cardClass, 'mt-6 p-5 text-left')}>
        <h2 className="mb-4 text-base font-bold text-stone-900">{t('checkout.whatsNext')}</h2>
        <HowItWorks />
      </section>

      {/* Phones: a bottom bar, like the item page. Larger screens: in the page. */}
      <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2.5 border-t border-stone-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-lg sm:static sm:mx-auto sm:mt-8 sm:max-w-md sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <Link href="/store" className={cn(buttonClass.primary, 'h-12 px-3')}>
          {t('checkout.continueShopping')}
        </Link>
        {placed.length === 1 ? (
          <Link
            href={`/store/orders/${encodeURIComponent(placed[0]!.orderId)}`}
            className={cn(buttonClass.brown, 'h-12 px-3')}
          >
            {t('checkout.trackOrder')}
          </Link>
        ) : (
          <Link href="/store/orders" className={cn(buttonClass.brown, 'h-12 px-3')}>
            {t('checkout.viewOrders')}
          </Link>
        )}
      </div>
    </div>
  );
}
