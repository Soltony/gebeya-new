'use client';

/* Moved from gebeya/src/components/shop/shop-item-detail.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CreditCard, Loader2, PackageX, PlayCircle, Store, Tag, Truck } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { conditionalOffers, offerApplied, offerText } from '@/features/marketplace/lib/offers';
import { availableForSelection, stockNotice } from '@/features/marketplace/lib/stock';
import {
  CheckoutExtras,
  useCheckoutExtras,
} from '@/features/referral-points/components/checkout/checkout-extras';
import {
  ActionBar,
  MiniHeader,
  miniHref,
  tabHref,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  ItemPhoto,
  MiniSheet,
  Money,
  parseImages,
  Pill,
  QuantityStepper,
  Row,
  Skeleton,
  ToneIcon,
} from '@/features/borrower-portal/components/mini/ui';

// Long descriptions start folded.
const DESCRIPTION_FOLD_CHARS = 220;

/** POST /api/bnpl/quote: the basket as the order will charge it. */
interface MiniQuote {
  lines: Array<{
    discounts: Array<{ ruleId: string; name: string; scope: 'BANK' | 'MERCHANT'; amount: number }>;
  }>;
  subtotal: number;
  totalAmount: number;
}

export function ShopItemDetail() {
  const t = useTranslations('borrowerPortal.shopItemDetail');
  const tStock = useTranslations('marketplace.stock');
  const tOffers = useTranslations('marketplace.offers');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const borrowerId = searchParams?.get('borrowerId') || '';
  const itemId = searchParams?.get('itemId') || '';
  const qtyParam = parseInt(searchParams?.get('qty') || '1', 10) || 1;
  const optionValueIdsParam = searchParams?.get('optionValueIds') || '';

  const [item, setItem] = useState<any>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [quantity, setQuantity] = useState(qtyParam);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [placingOrder, setPlacingOrder] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // The option group the customer is pointed to (shaken), with a counter to replay it.
  const [nudge, setNudge] = useState<{ groupId: string; n: number } | null>(null);
  const groupRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!itemId) return;
    bffFetch(`/api/shop/${itemId}`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((data) => {
        setItem(data);
        if (optionValueIdsParam && data.optionGroups) {
          const valueIds = optionValueIdsParam.split(',');
          const opts: Record<string, string> = {};
          for (const group of data.optionGroups || []) {
            for (const val of group.values || []) {
              if (valueIds.includes(val.id)) {
                opts[group.id] = val.id;
              }
            }
          }
          setSelectedOptions(opts);
        }
      })
      .catch(() => setLoadFailed(true));
  }, [itemId, optionValueIdsParam]);

  // An estimate from the catalogue's one-unit discount, shown until the server's price arrives.
  const estimate = useMemo(() => {
    if (!item) return { before: 0, after: 0 };
    let unit = Number(item.price);
    for (const groupId of Object.keys(selectedOptions)) {
      const group = item.optionGroups?.find((g: any) => g.id === groupId);
      const val = group?.values?.find((v: any) => v.id === selectedOptions[groupId]);
      if (val?.priceDelta) unit += Number(val.priceDelta);
    }
    unit = Math.max(0, unit);
    const d = item.bestDiscount;
    const off = !d ? 0 : d.type === 'PERCENTAGE' ? (unit * d.value) / 100 : d.value;
    return { before: unit * quantity, after: Math.max(0, unit - off) * quantity };
  }, [item, selectedOptions, quantity]);

  // The server prices the choice exactly as the order will be charged: bank and
  // merchant discounts, including those that need a quantity or an amount.
  const optionKey = Object.values(selectedOptions).filter(Boolean).sort().join(',');
  const quoteKey = `${quantity}|${optionKey}`;
  const [quote, setQuote] = useState<{ key: string; data: MiniQuote | null } | null>(null);
  useEffect(() => {
    if (!itemId || !item) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const optionSelections = optionKey
        ? optionKey.split(',').map((optionValueId) => ({ optionValueId }))
        : [];
      bffFetch('/api/bnpl/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ itemId, quantity, optionSelections }] }),
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: MiniQuote | null) => setQuote({ key: `${quantity}|${optionKey}`, data }))
        .catch(() => {
          if (!controller.signal.aborted) setQuote({ key: `${quantity}|${optionKey}`, data: null });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [itemId, item, quantity, optionKey]);

  const priced = quote?.key === quoteKey;
  const current = priced ? quote.data : null;
  const originalPrice = current ? current.subtotal : estimate.before;
  const totalPrice = current ? current.totalAmount : estimate.after;
  const savedAmount = Math.max(0, originalPrice - totalPrice);
  const applied = current?.lines[0]?.discounts ?? [];
  const appliedName =
    applied.map((d) => d.name).join(' + ') || (!current && item?.bestDiscount?.name) || null;
  const percentOff =
    savedAmount > 0 && originalPrice > 0 ? Math.round((savedAmount / originalPrice) * 100) : 0;
  const offers = conditionalOffers(item?.offers);
  const appliedRuleIds = new Set(applied.map((d) => d.ruleId));
  // A tiered discount's ranges count the units and their regular price.
  const basket = { units: quantity, amount: current ? current.subtotal : estimate.before };
  const shopHref = tabHref.shop(borrowerId);

  const handleChooseLoanProduct = () => {
    const optIds = Object.values(selectedOptions).filter(Boolean);
    router.push(
      miniHref('/loan', borrowerId, {
        itemId,
        qty: String(quantity),
        amount: String(totalPrice),
        optionValueIds: optIds.length > 0 ? optIds.join(',') : null,
        step: 'products',
      }),
    );
  };

  // A referral code and loyalty points, chosen in the order sheet.
  const checkoutLines = [
    {
      itemId,
      quantity,
      optionSelections: optionKey
        ? optionKey.split(',').map((optionValueId) => ({ optionValueId }))
        : [],
    },
  ];
  const extras = useCheckoutExtras({
    items: checkoutLines,
    paymentType: 'DIRECT',
    enabled: confirmOpen && !!item,
  });
  const pointsChosen = extras.usePoints && extras.points > 0;
  const toPay = pointsChosen && extras.total !== null ? extras.total : totalPrice;
  const pointsDiscount = pointsChosen ? (extras.quote?.pointsDiscount ?? 0) : 0;
  const paidByPoints = pointsChosen && extras.ready && toPay === 0;

  const handlePlaceDirectOrder = async () => {
    if (placingOrder) return;
    setPlacingOrder(true);
    try {
      const optionSelections = Object.values(selectedOptions)
        .filter(Boolean)
        .map((vid) => ({ optionValueId: vid }));

      const res = await bffFetch('/api/bnpl/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          borrowerId,
          merchantId: item.merchantId || item.merchant?.id,
          items: [{ itemId, quantity, optionSelections }],
          paymentType: 'DIRECT',
          ...extras.orderFields(),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || t('failedToPlaceOrder'));
      }
      const placed = await res.json().catch(() => null);

      setConfirmOpen(false);
      toast(
        placed?.paymentType === 'POINTS'
          ? {
              title: t('orderPlacedWithYour'),
              description: t('placedPointsDescription', {
                shop: item.merchant?.name ?? t('theShop'),
              }),
            }
          : {
              title: t('orderPlaced'),
              description: t('placedDescription', { shop: item.merchant?.name ?? t('theShop') }),
            },
      );
      router.push(tabHref.orders(borrowerId));
    } catch (e: any) {
      toast({
        title: t('couldnTPlaceThe'),
        description: e.message || t('pleaseTryAgain'),
        variant: 'destructive',
      });
    } finally {
      setPlacingOrder(false);
    }
  };

  if (loadFailed) {
    return (
      <div className="flex min-h-dvh flex-col">
        <MiniHeader back={shopHref} title={t('product')} />
        <EmptyState
          tone="red"
          icon={<PackageX className="h-8 w-8" />}
          title={t('thisProductIsnT')}
          text={t('itMayHaveBeen')}
          action={
            <button
              type="button"
              className={cn(btn.primary, 'w-full')}
              onClick={() => router.push(shopHref)}
            >
              {t('backToTheShop')}
            </button>
          }
        />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="flex min-h-dvh flex-col">
        <MiniHeader back={shopHref} title={t('product')} />
        <Skeleton className="aspect-square w-full rounded-none" />
        <div className="space-y-3 px-4 pt-4">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-8 w-2/5" />
          <Skeleton className="h-24 w-full rounded-3xl" />
        </div>
      </div>
    );
  }

  const groups: any[] = item.optionGroups || [];
  const missingGroup = groups.find((g: any) => !selectedOptions[g.id]) ?? null;
  // Stock of the chosen combination (tracked items only; null otherwise).
  const optionsChosen = !missingGroup;
  const available = optionsChosen
    ? availableForSelection(item.stock, Object.values(selectedOptions).filter(Boolean))
    : null;
  const notEnoughStock = available !== null && quantity > available;
  const notice =
    notEnoughStock && available
      ? t('onlyLeftLowerQuantity', { available })
      : stockNotice(available, tStock);
  const soldOut = item.inStock === false || available === 0;
  const sellingOption = item.sellingOption || 'BNPL_ONLY';
  const canPayLater = sellingOption !== 'DIRECT_ONLY';
  const canPayOnDelivery = sellingOption === 'BOTH' || sellingOption === 'DIRECT_ONLY';
  // Wait for the server's price: pay later borrows exactly that amount.
  const blocked = soldOut || notEnoughStock || !priced;
  const unitPrice = quantity > 0 ? totalPrice / quantity : totalPrice;
  const unitBefore = quantity > 0 ? originalPrice / quantity : originalPrice;

  /** Before either way to pay: every option chosen, or point to the one missing. */
  const ready = () => {
    if (!missingGroup) return true;
    groupRefs.current[missingGroup.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setNudge((prev) => ({ groupId: missingGroup.id, n: (prev?.n ?? 0) + 1 }));
    return false;
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader back={shopHref} title={item.name} subtitle={item.merchant?.name} />

      <main className="mx-auto w-full max-w-2xl flex-1">
        <Gallery
          images={parseImages(item.imageUrl)}
          name={item.name}
          videoUrl={item.videoUrl}
          soldOut={soldOut}
        />

        <div className="space-y-6 px-4 pt-4">
          <div className="mini-rise">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-shop-deeper">
              <Store className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.merchant?.name}</span>
              {item.category ? (
                <span className="truncate font-normal text-stone-500">· {item.category.name}</span>
              ) : null}
            </p>
            <h1 className="mt-1.5 text-[24px] font-extrabold leading-tight tracking-tight text-stone-900">
              {item.name}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Money
                amount={unitPrice}
                className={cn(
                  'text-[26px] font-extrabold leading-none',
                  savedAmount > 0 ? 'text-red-700' : 'text-stone-900',
                )}
              />
              {savedAmount > 0 ? (
                <s className="text-sm tabular-nums text-stone-400">{formatEtb(unitBefore)}</s>
              ) : null}
              {percentOff > 0 ? <Pill tone="red">−{percentOff}%</Pill> : null}
            </div>
            {appliedName && savedAmount > 0 && (
              <p className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-red-700">
                <Tag className="h-3.5 w-3.5" />
                {t('applied', { appliedName })}
              </p>
            )}
            {offers.length > 0 && (
              <ul className="mt-2 space-y-1">
                {offers.map((offer) => {
                  const on = offerApplied(offer, appliedRuleIds, basket);
                  return (
                    <li
                      key={offer.id}
                      className="flex items-start gap-1.5 text-[13px] leading-snug text-stone-700"
                    >
                      <Tag
                        className={cn(
                          'mt-0.5 h-3.5 w-3.5 shrink-0',
                          on ? 'text-emerald-600' : 'text-stone-400',
                        )}
                      />
                      <span>
                        {offerText(offer, formatEtb, tOffers)}
                        {offer.scope === 'BANK' ? (
                          <span className="text-stone-500"> {t('fromNib')}</span>
                        ) : null}
                        {on ? (
                          <span className="font-semibold text-emerald-700"> {t('applied2')}</span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {groups.map((group: any) => {
            const chosen = group.values?.find((v: any) => v.id === selectedOptions[group.id]);
            const pointed = nudge?.groupId === group.id && !chosen;
            return (
              <section
                key={group.id}
                ref={(el) => {
                  groupRefs.current[group.id] = el;
                }}
                aria-labelledby={`option-${group.id}`}
              >
                <h2
                  id={`option-${group.id}`}
                  className="mb-2.5 text-[15px] font-semibold text-stone-900"
                >
                  {group.name}{' '}
                  {chosen ? (
                    <span className="font-normal text-stone-500">· {chosen.label}</span>
                  ) : (
                    <span
                      className={cn('font-normal', pointed ? 'text-red-600' : 'text-stone-500')}
                    >
                      {t('chooseOne')}
                    </span>
                  )}
                </h2>
                <div
                  key={pointed ? nudge?.n : undefined}
                  className={cn('flex flex-wrap gap-2', pointed && 'mini-shake')}
                  role="radiogroup"
                  aria-labelledby={`option-${group.id}`}
                >
                  {(group.values || []).map((v: any) => {
                    const active = selectedOptions[group.id] === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setSelectedOptions({ ...selectedOptions, [group.id]: v.id })}
                        className={cn(
                          'mini-pressable inline-flex min-h-11 items-center gap-1.5 rounded-2xl px-4 text-[15px] font-medium',
                          active
                            ? 'bg-stone-900 text-white'
                            : cn(
                                'bg-white text-stone-800 ring-1 ring-inset hover:bg-stone-50',
                                pointed ? 'ring-red-300' : 'ring-stone-200',
                              ),
                        )}
                      >
                        {v.label}
                        {v.priceDelta ? (
                          <span
                            className={cn(
                              'text-xs tabular-nums',
                              active ? 'text-white/70' : 'text-stone-500',
                            )}
                          >
                            +{formatEtb(Number(v.priceDelta))}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div className={cn(card, 'flex items-center justify-between gap-3 p-4')}>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-stone-900">{t('quantity')}</p>
              {notice ? (
                <p
                  className={cn(
                    'mt-0.5 text-[13px] font-medium',
                    available ? 'text-amber-700' : 'text-red-700',
                  )}
                >
                  {notice}
                </p>
              ) : null}
            </div>
            <QuantityStepper
              value={quantity}
              onChange={setQuantity}
              max={available !== null ? Math.max(1, available) : 999}
            />
          </div>

          {item.description && <Description text={item.description} />}

          <section aria-labelledby="ways-to-pay">
            <h2 id="ways-to-pay" className="mb-2.5 text-[15px] font-semibold text-stone-900">
              {t('waysToPay')}
            </h2>
            <div className={cn(card, 'divide-y divide-stone-100')}>
              {canPayLater && (
                <div className="flex items-start gap-3 p-4">
                  <ToneIcon tone="brand">
                    <CreditCard className="h-[18px] w-[18px]" />
                  </ToneIcon>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-stone-900">
                      {t('buyNowPayLater')}
                    </p>
                    <p className="mt-0.5 text-[13px] leading-snug text-stone-600">
                      {t('chooseALoanPlan')}
                    </p>
                  </div>
                </div>
              )}
              {canPayOnDelivery && (
                <div className="flex items-start gap-3 p-4">
                  <ToneIcon tone="green">
                    <Truck className="h-[18px] w-[18px]" />
                  </ToneIcon>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-stone-900">{t('payOnDelivery')}</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-stone-600">
                      {t('nothingIsChargedNow')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      <ActionBar spacer={sellingOption === 'BOTH' ? 'h-40' : 'h-28'}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-stone-500">
              {t('total')}
              {quantity > 1 ? t('items', { quantity }) : ''}
            </p>
            <Money amount={totalPrice} className="text-xl font-extrabold text-stone-900" />
            {savedAmount > 0 && (
              <p className="text-[11px] font-semibold text-emerald-700">
                {t('youSave', { savedAmount: formatEtb(savedAmount) })}
              </p>
            )}
          </div>
          {sellingOption !== 'BOTH' && (
            <button
              type="button"
              className={cn(btn.primary, 'shrink-0')}
              disabled={blocked}
              onClick={() => {
                if (!ready()) return;
                if (canPayLater) handleChooseLoanProduct();
                else setConfirmOpen(true);
              }}
            >
              {soldOut ? (
                t('soldOut')
              ) : canPayLater ? (
                <>
                  <CreditCard className="h-4 w-4" />
                  {t('payLater')}
                </>
              ) : (
                <>
                  <Truck className="h-4 w-4" />
                  {t('placeOrder')}
                </>
              )}
            </button>
          )}
        </div>
        {sellingOption === 'BOTH' && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              className={cn(btn.primary, 'px-3')}
              disabled={blocked}
              onClick={() => ready() && handleChooseLoanProduct()}
            >
              <CreditCard className="h-4 w-4" />
              {soldOut ? t('soldOut') : t('payLater')}
            </button>
            <button
              type="button"
              className={cn(btn.dark, 'px-3')}
              disabled={blocked}
              onClick={() => ready() && setConfirmOpen(true)}
            >
              <Truck className="h-4 w-4" />
              {t('payOnDelivery')}
            </button>
          </div>
        )}
      </ActionBar>

      <MiniSheet
        open={confirmOpen}
        onOpenChange={(open) => !placingOrder && setConfirmOpen(open)}
        title={t('placeThisOrder')}
        description={paidByPoints ? t('yourPointsPayFor') : t('nothingIsChargedNow2')}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={btn.outline}
              onClick={() => setConfirmOpen(false)}
              disabled={placingOrder}
            >
              {t('notNow')}
            </button>
            <button
              type="button"
              className={btn.primary}
              onClick={handlePlaceDirectOrder}
              disabled={placingOrder || (pointsChosen && !extras.ready)}
            >
              {placingOrder ? <Loader2 className="h-5 w-5 animate-spin" /> : t('placeOrder')}
            </button>
          </div>
        }
      >
        <div className="flex items-center gap-3">
          <ItemPhoto
            src={parseImages(item.imageUrl)[0]}
            alt=""
            className="h-16 w-16 shrink-0 rounded-2xl bg-white ring-1 ring-stone-200"
          />
          <div className="min-w-0">
            <p className="line-clamp-2 text-[15px] font-semibold text-stone-900">{item.name}</p>
            <p className="mt-0.5 text-[13px] text-stone-500">
              {[
                t('qty', { quantity }),
                ...groups
                  .map((g: any) => {
                    const label = g.values?.find((v: any) => v.id === selectedOptions[g.id])?.label;
                    return label ? `${g.name}: ${label}` : null;
                  })
                  .filter(Boolean),
              ].join(' · ')}
            </p>
          </div>
        </div>
        <CheckoutExtras extras={extras} paymentType="DIRECT" className="mt-4" />
        <div className="mt-4 space-y-2 rounded-2xl bg-stone-50 p-4">
          {savedAmount > 0 && <Row label={t('discount')} value={`−${formatEtb(savedAmount)}`} />}
          {pointsDiscount > 0 && (
            <Row label={t('loyaltyPoints')} value={`−${formatEtb(pointsDiscount)}`} />
          )}
          <Row strong label={paidByPoints ? t('toPay') : t('total')} value={formatEtb(toPay)} />
        </div>
        <p className="mt-3 text-[13px] leading-snug text-stone-600">
          {paidByPoints
            ? t('afterOrderPoints', { shop: item.merchant?.name ?? t('theShop') })
            : t('afterOrder', { shop: item.merchant?.name ?? t('theShop') })}
        </p>
      </MiniSheet>
    </div>
  );
}

/** The item's photos: swipe between them. */
function Gallery({
  images,
  name,
  videoUrl,
  soldOut,
}: {
  images: string[];
  name: string;
  videoUrl?: string | null;
  soldOut: boolean;
}) {
  const t = useTranslations('borrowerPortal.shopItemDetail');
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const goTo = (i: number) =>
    track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: 'smooth' });

  return (
    <div className="relative bg-white">
      {images.length === 0 ? (
        <ItemPhoto src={null} alt={name} className="aspect-square w-full" />
      ) : (
        <div
          ref={track}
          className="mini-no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
          onScroll={(e) => {
            const el = e.currentTarget;
            setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
          }}
          aria-roledescription="carousel"
          aria-label={`${name} photos`}
        >
          {images.map((src, i) => (
            <ItemPhoto
              key={`${i}-${src.slice(-24)}`}
              src={src}
              alt={
                images.length > 1
                  ? t('photoOf', { name, value: i + 1, length: images.length })
                  : name
              }
              eager={i === 0}
              fit="contain"
              className="aspect-square w-full shrink-0 snap-center bg-white"
            />
          ))}
        </div>
      )}
      {soldOut && (
        <span className="absolute left-3 top-3 rounded-full bg-stone-900/80 px-2.5 py-1 text-xs font-semibold text-white">
          {t('soldOut')}
        </span>
      )}
      {videoUrl && (
        <a
          href={videoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-white/95 py-1.5 pl-2 pr-3 text-xs font-semibold text-stone-800 shadow-sm ring-1 ring-stone-200 backdrop-blur-sm"
        >
          <PlayCircle className="h-4 w-4" />
          {t('watchVideo')}
        </a>
      )}
      {images.length > 1 && (
        <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
          {images.map((src, i) => (
            <button
              key={`${i}-dot`}
              type="button"
              onClick={() => goTo(i)}
              aria-label={t('photo', { value: i + 1 })}
              aria-current={i === index}
              className={cn(
                'h-1.5 rounded-full transition-all',
                i === index ? 'w-5 bg-stone-900' : 'w-1.5 bg-stone-300',
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Description({ text }: { text: string }) {
  const t = useTranslations('borrowerPortal.shopItemDetail');
  const long = text.length > DESCRIPTION_FOLD_CHARS;
  const [open, setOpen] = useState(!long);
  return (
    <section aria-labelledby="about-item">
      <h2 id="about-item" className="mb-2 text-[15px] font-semibold text-stone-900">
        {t('aboutThisItem')}
      </h2>
      <p
        className={cn(
          'whitespace-pre-line text-[15px] leading-relaxed text-stone-700',
          !open && 'line-clamp-4',
        )}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-1.5 text-sm font-semibold text-shop-deeper"
          aria-expanded={open}
        >
          {open ? t('showLess') : t('showMore')}
        </button>
      )}
    </section>
  );
}
