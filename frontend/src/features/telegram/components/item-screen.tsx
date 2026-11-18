'use client';

/* Moved from gebeya/src/components/telegram/item-screen.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { localizeItem } from '@/shared/i18n/bilingual';
import {
  BellRing,
  Loader2,
  PackageX,
  Share2,
  ShieldCheck,
  Store,
  Tag,
  Truck,
  Wallet,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import { useBackButton, useMainButton } from '@/features/telegram/components/use-telegram-buttons';
import { BackBar } from '@/features/telegram/components/back-bar';
import {
  EmptyState,
  ItemImage,
  Pill,
  Price,
  Section,
  Skeleton,
  Stepper,
  SummaryRow,
  ToneIcon,
  type Tone,
} from '@/features/telegram/components/ui';
import type { ItemDetail, OrderQuote } from '@/features/telegram/components/types';
import {
  basketOf,
  conditionalOffers,
  offerApplied,
  offerText,
} from '@/features/marketplace/lib/offers';
import {
  CheckoutExtras,
  useCheckoutExtras,
} from '@/features/referral-points/components/checkout/checkout-extras';
import { telegramEarnApi } from '@/features/referral-points/lib/earn-api';
import { availableForSelection, stockNotice } from '@/features/marketplace/lib/stock';

const MAX_QUANTITY = 99;
const QUOTE_DEBOUNCE_MS = 250;
// Long descriptions start folded.
const DESCRIPTION_FOLD_CHARS = 240;

export function ItemScreen({ itemId }: { itemId: string }) {
  const t = useTranslations('telegram.itemScreen');
  const tStock = useTranslations('marketplace.stock');
  const tOffers = useTranslations('marketplace.offers');
  const router = useRouter();
  const { api, me, webApp, linkPhone, alert, confirm, haptic, tap } = useTelegram();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [quote, setQuote] = useState<OrderQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  // The option group the customer is pointed to (shaken), with a counter to replay it.
  const [nudge, setNudge] = useState<{ groupId: string; n: number } | null>(null);
  const groupRefs = useRef<Record<string, HTMLElement | null>>({});

  const goBack = useCallback(() => {
    if (window.history.length > 1) router.back();
    else router.replace('/tg');
  }, [router]);
  const nativeBack = useBackButton(goBack);

  // The name and description in the customer's language (the merchant's
  // Amharic ones in Amharic, when entered).
  const locale = useLocale();
  useEffect(() => {
    api<ItemDetail>(`/api/tg/catalog/${encodeURIComponent(itemId)}`)
      .then((result) => setItem(localizeItem(result, locale)))
      .catch((e) => setLoadError(e.message));
  }, [api, itemId, locale]);

  const missingGroup = item?.optionGroups.find((g) => !selected[g.id]) ?? null;
  const optionsComplete = !!item && !missingGroup;
  // Stock of the chosen combination (tracked items only; null otherwise). The
  // quote refuses what stock cannot supply; this caps the quantity before that.
  const available =
    item && optionsComplete ? availableForSelection(item.stock, Object.values(selected)) : null;
  const maxQuantity = available === null ? MAX_QUANTITY : Math.min(MAX_QUANTITY, available);

  const cart = useMemo(
    () => ({
      items: [
        {
          itemId,
          quantity,
          optionSelections: Object.values(selected).map((optionValueId) => ({ optionValueId })),
        },
      ],
    }),
    [itemId, quantity, selected],
  );

  // The server quote is the amount the order will be placed for (quantity discounts included).
  useEffect(() => {
    if (!item || !optionsComplete) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api<{ quote: OrderQuote }>('/api/tg/orders/quote', {
        method: 'POST',
        body: JSON.stringify(cart),
      })
        .then(({ quote }) => {
          if (cancelled) return;
          setQuote(quote);
          setQuoteError(null);
        })
        .catch((e) => {
          if (cancelled) return;
          setQuote(null);
          setQuoteError(e.message);
        });
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, cart, item, optionsComplete]);

  const unitPrice = useMemo(() => {
    if (!item) return 0;
    const deltas = item.optionGroups.reduce(
      (sum, g) => sum + (g.values.find((v) => v.id === selected[g.id])?.priceDelta ?? 0),
      0,
    );
    return item.price + deltas;
  }, [item, selected]);

  const estimatedTotal = unitPrice * quantity;
  // Loyalty points and a referral code (customers with a linked phone).
  const earnApi = useMemo(() => telegramEarnApi(api), [api]);
  const extras = useCheckoutExtras({
    items: cart.items,
    paymentType: 'DIRECT',
    enabled: Boolean(item && me?.phoneLinked && optionsComplete && quote),
    api: earnApi,
  });
  const pointsChosen = extras.usePoints && extras.points > 0;
  const pointsDiscount = pointsChosen ? (extras.quote?.pointsDiscount ?? 0) : 0;
  const total =
    pointsChosen && extras.total !== null ? extras.total : (quote?.totalAmount ?? estimatedTotal);
  const paidByPoints = pointsChosen && extras.ready && total === 0;
  const discount = quote ? quote.lines.reduce((sum, l) => sum + l.discountAmount, 0) : 0;
  const soldOut = Boolean(item && !item.inStock);

  /** Takes the customer to the first option still to choose. */
  const pointToMissing = useCallback(() => {
    if (!missingGroup) return;
    haptic('warning');
    groupRefs.current[missingGroup.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setNudge((prev) => ({ groupId: missingGroup.id, n: (prev?.n ?? 0) + 1 }));
  }, [missingGroup, haptic]);

  const placeOrder = useCallback(async () => {
    if (!item || placing || soldOut) return;
    if (!optionsComplete) {
      pointToMissing();
      return;
    }
    if (!quote) return;
    if (pointsChosen && !extras.ready) return;

    if (!me?.phoneLinked) {
      const linked = await linkPhone();
      if (!linked) return;
    }

    const ok = await confirm(
      t('confirmSummary', { quantity, name: clip(item.name, 70), total: formatEtb(total) }) +
        '\n\n' +
        (paidByPoints
          ? t('confirmPaidByPoints')
          : t('confirmPayOnDelivery', { shop: clip(item.merchant.name, 40) })),
      { title: t('placeThisOrder'), okText: t('placeOrder') },
    );
    if (!ok) return;

    setPlacing(true);
    try {
      const { order } = await api<{ order: { id: string } }>('/api/tg/orders', {
        method: 'POST',
        body: JSON.stringify({ ...cart, ...extras.orderFields() }),
      });
      haptic('success');
      router.replace(`/tg/orders/${order.id}?placed=1`);
    } catch (e: any) {
      haptic('error');
      setPlacing(false);
      await alert(e?.message || t('pleaseTryAgain'), t('couldnTPlaceThe'));
    }
  }, [
    item,
    placing,
    soldOut,
    optionsComplete,
    pointToMissing,
    quote,
    me?.phoneLinked,
    linkPhone,
    confirm,
    quantity,
    api,
    cart,
    total,
    paidByPoints,
    pointsChosen,
    extras,
    haptic,
    router,
    alert,
    t,
  ]);

  const mainButtonText = soldOut
    ? t('soldOut')
    : missingGroup
      ? t('chooseGroup', { group: missingGroup.name })
      : t('orderTotal', { total: formatEtb(total) });
  const canOrder = optionsComplete && Boolean(quote) && !soldOut;
  const nativeButton = useMainButton({
    text: mainButtonText,
    visible: Boolean(item),
    // Choosing options stays tappable: it points to the option still missing.
    enabled: !soldOut && (canOrder || !optionsComplete),
    progress: placing,
    shine: canOrder,
    onClick: placeOrder,
  });

  const share = () => {
    if (!item?.shareLink) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(item.shareLink)}&text=${encodeURIComponent(item.name)}`;
    if (webApp) webApp.openTelegramLink(url);
    else window.open(url, '_blank');
  };

  const backBar = <BackBar onBack={goBack} hidden={nativeBack} title={item?.name} />;

  if (loadError) {
    return (
      <>
        {backBar}
        <EmptyState
          tone="red"
          icon={<PackageX className="h-7 w-7" />}
          title={t('thisProductIsnT')}
          text={loadError}
          action={
            <button
              type="button"
              onClick={() => router.replace('/tg')}
              className="tg-primary-button tg-pressable h-11 w-full rounded-xl text-[15px] font-semibold"
            >
              {t('backToTheShop')}
            </button>
          }
        />
      </>
    );
  }
  if (!item) {
    return (
      <>
        {backBar}
        <Skeleton className="aspect-square w-full rounded-none" />
        <div className="relative -mt-5 space-y-3 px-3">
          <div className="tg-section space-y-3 p-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-7 w-2/5" />
          </div>
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      </>
    );
  }

  const percentOff = item.bestDiscount?.type === 'PERCENTAGE' ? item.bestDiscount.value : null;
  // Discounts that need a quantity or an amount, marked once the quote applies them.
  const offers = conditionalOffers(item.offers);
  const appliedRuleIds = new Set(
    (quote?.lines ?? []).flatMap((line) => (line.discounts ?? []).map((d) => d.ruleId)),
  );
  // A tiered discount's ranges: the one the basket is in is the applied one.
  const basket = basketOf(quote?.lines);
  const notice =
    quoteError ?? (available === 0 ? t('soldOutInThisChoice') : stockNotice(available, tStock));

  return (
    <>
      {backBar}
      <Gallery images={item.images} name={item.name} soldOut={soldOut} />

      <div className="relative -mt-5 space-y-4 px-3 pb-4">
        <div className="tg-section tg-rise p-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="tg-brand-text flex items-center gap-1.5 text-[13px] font-semibold">
                <Store className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{item.merchant.name}</span>
                {item.category ? (
                  <span className="tg-hint truncate font-normal">· {item.category.name}</span>
                ) : null}
              </p>
              <h1 className="mt-1 text-[21px] font-bold leading-snug">{item.name}</h1>
            </div>
            {item.shareLink && (
              <button
                type="button"
                onClick={share}
                className="tg-secondary-button tg-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                aria-label={t('share')}
              >
                <Share2 className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Price amount={unitPrice} className="text-[24px] font-extrabold leading-none" />
            {percentOff ? <Pill tone="red">−{percentOff}%</Pill> : null}
          </div>
          {item.bestDiscount && (
            <p className="tg-tone tg-tone-text mt-1.5 text-[13px] font-medium" data-tone="red">
              {item.bestDiscount.type === 'PERCENTAGE'
                ? t('off', { value: item.bestDiscount.value })
                : `${formatEtb(item.bestDiscount.value)} off`}{' '}
              · {item.bestDiscount.name}
            </p>
          )}
          {offers.length > 0 && (
            <ul className="mt-2 space-y-1 text-[13px] leading-snug">
              {offers.map((offer) => {
                const on = offerApplied(offer, appliedRuleIds, basket);
                return (
                  <li key={offer.id} className="flex items-start gap-1.5">
                    <Tag className="tg-hint mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {offerText(offer, formatEtb, tOffers)}
                      {offer.scope === 'BANK' ? (
                        <span className="tg-hint"> {t('fromNib')}</span>
                      ) : null}
                      {on ? (
                        <span className="tg-tone tg-tone-text font-semibold" data-tone="green">
                          {' '}
                          {t('applied')}
                        </span>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {item.optionGroups.map((group) => {
          const chosen = group.values.find((v) => v.id === selected[group.id]);
          const pointed = nudge?.groupId === group.id && !chosen;
          return (
            <section
              key={group.id}
              ref={(el) => {
                groupRefs.current[group.id] = el;
              }}
              aria-labelledby={`group-${group.id}`}
            >
              <h2 id={`group-${group.id}`} className="tg-section-title flex items-center gap-1.5">
                {group.name}
                {chosen ? (
                  <span className="tg-hint font-normal">· {chosen.label}</span>
                ) : (
                  <span className={cn('font-normal', pointed ? 'tg-destructive' : 'tg-brand-text')}>
                    {t('chooseOne')}
                  </span>
                )}
              </h2>
              <div
                key={pointed ? nudge?.n : undefined}
                className={cn('tg-section p-3', pointed && 'tg-shake')}
                style={
                  pointed ? { boxShadow: 'inset 0 0 0 1.5px var(--tg-destructive)' } : undefined
                }
              >
                <div
                  className="flex flex-wrap gap-2"
                  role="radiogroup"
                  aria-labelledby={`group-${group.id}`}
                >
                  {group.values.map((value) => {
                    const active = selected[group.id] === value.id;
                    return (
                      <button
                        key={value.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-active={active}
                        onClick={() => {
                          tap();
                          setSelected((prev) => ({ ...prev, [group.id]: value.id }));
                        }}
                        className="tg-chip tg-pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-[15px]"
                      >
                        <span className="font-medium">{value.label}</span>
                        {value.priceDelta ? (
                          <span className={cn('text-[12px] tabular-nums', !active && 'tg-hint')}>
                            {value.priceDelta > 0 ? '+' : '−'}
                            {formatEtb(Math.abs(value.priceDelta))}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          );
        })}

        <div className="tg-section flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-[15px] font-medium">{t('quantity')}</p>
            {notice ? (
              <p
                className={cn(
                  'mt-0.5 text-[13px] font-medium',
                  quoteError || available === 0 ? 'tg-destructive' : 'tg-tone tg-tone-text',
                )}
                data-tone="amber"
              >
                {notice}
              </p>
            ) : null}
          </div>
          <Stepper
            value={quantity}
            max={Math.max(1, maxQuantity)}
            onChange={(q) => {
              tap();
              setQuantity(q);
            }}
          />
        </div>

        {item.description && <Description text={item.description} />}

        {me?.phoneLinked && optionsComplete ? (
          <CheckoutExtras extras={extras} paymentType="DIRECT" className="text-stone-900" />
        ) : null}

        <Section title={t('deliveryAndPayment')} bodyClassName="tg-divide">
          <InfoRow
            tone="green"
            icon={<Wallet className="h-[18px] w-[18px]" />}
            title={t('payWhenItArrives')}
            text={t('nothingIsChargedWhen')}
          />
          <InfoRow
            tone="blue"
            icon={<Truck className="h-[18px] w-[18px]" />}
            title={
              item.requiresMerchantConfirmation
                ? t('theShopConfirmsFirst')
                : t('deliveredBy', { name: item.merchant.name })
            }
            text={
              item.requiresMerchantConfirmation
                ? t('confirmsYourItemsAre', { name: item.merchant.name })
                : t('contactsYouToArrange', { name: item.merchant.name })
            }
          />
          <InfoRow
            tone="brand"
            icon={<BellRing className="h-[18px] w-[18px]" />}
            title={t('updatesInThisChat')}
            text={t('weMessageYouHere')}
          />
        </Section>

        <div className="tg-section space-y-2 p-4">
          {discount > 0 && (
            <SummaryRow
              label={t('discount')}
              value={
                <span className="tg-tone tg-tone-text" data-tone="green">
                  −{formatEtb(discount)}
                </span>
              }
            />
          )}
          {pointsDiscount > 0 && (
            <SummaryRow
              label={t('loyaltyPoints')}
              value={
                <span className="tg-tone tg-tone-text" data-tone="green">
                  −{formatEtb(pointsDiscount)}
                </span>
              }
            />
          )}
          <SummaryRow strong label={t('total')} value={formatEtb(total)} />
          <p className="tg-hint flex items-center gap-1.5 pt-0.5 text-[12px]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            {optionsComplete ? t('noPaymentIsTaken') : t('chooseYourOptionsTo')}
          </p>
        </div>

        {!nativeButton && (
          <button
            type="button"
            className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold disabled:opacity-50"
            onClick={placeOrder}
            disabled={soldOut || placing || (optionsComplete && !quote)}
          >
            {placing ? <Loader2 className="h-5 w-5 animate-spin" /> : mainButtonText}
          </button>
        )}
      </div>
    </>
  );
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** The item's photos, full width: swipe between them. */
function Gallery({
  images,
  name,
  soldOut,
}: {
  images: ItemDetail['images'];
  name: string;
  soldOut: boolean;
}) {
  const t = useTranslations('telegram.itemScreen');
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const goTo = (i: number) =>
    track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: 'smooth' });

  return (
    <div className="relative">
      {images.length === 0 ? (
        <ItemImage src={null} alt={name} className="aspect-square w-full" />
      ) : (
        <div
          ref={track}
          className="tg-no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
          onScroll={(e) => {
            const el = e.currentTarget;
            setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
          }}
          aria-roledescription="carousel"
          aria-label={`${name} photos`}
        >
          {images.map((image, i) => (
            <ItemImage
              key={image.large}
              src={image.large}
              alt={
                images.length > 1
                  ? t('photoOf', { name, value: i + 1, length: images.length })
                  : name
              }
              eager={i === 0}
              className="aspect-square w-full shrink-0 snap-center"
            />
          ))}
        </div>
      )}
      {soldOut && (
        <span className="absolute left-3 top-3 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">
          {t('soldOut')}
        </span>
      )}
      {images.length > 1 && (
        <>
          <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
            {index + 1}/{images.length}
          </span>
          <div className="absolute inset-x-0 bottom-8 flex justify-center gap-1.5">
            {images.map((image, i) => (
              <button
                key={image.thumb}
                type="button"
                onClick={() => goTo(i)}
                aria-label={t('photo', { value: i + 1 })}
                aria-current={i === index}
                className={cn(
                  'h-1.5 rounded-full shadow-sm transition-all',
                  i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/60',
                )}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Description({ text }: { text: string }) {
  const t = useTranslations('telegram.itemScreen');
  const long = text.length > DESCRIPTION_FOLD_CHARS;
  const [open, setOpen] = useState(!long);
  return (
    <Section title={t('aboutThisItem')} bodyClassName="p-4">
      <p className={cn('whitespace-pre-line text-[15px] leading-relaxed', !open && 'line-clamp-4')}>
        {text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="tg-link mt-1.5 text-[14px] font-medium"
          aria-expanded={open}
        >
          {open ? t('showLess') : t('showMore')}
        </button>
      )}
    </Section>
  );
}

function InfoRow({
  tone,
  icon,
  title,
  text,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="flex items-start gap-3 p-3.5">
      <ToneIcon tone={tone}>{icon}</ToneIcon>
      <div className="min-w-0 pt-0.5">
        <p className="text-[15px] font-medium leading-tight">{title}</p>
        <p className="tg-hint mt-0.5 text-[13px] leading-snug">{text}</p>
      </div>
    </div>
  );
}
