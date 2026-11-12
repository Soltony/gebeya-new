'use client';

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Loader2,
  PackageX,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import {
  basketOf,
  conditionalOffers,
  offerApplied,
  type OfferLine,
} from '@/features/marketplace/lib/offers';
import { availableForSelection } from '@/features/marketplace/lib/stock';
import { isApiClientError } from '@/shared/errors/api-client-error';
import { cn } from '@/shared/lib/cn';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/shared/shadcn/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { toast } from '@/shared/ui/toaster';
import { useCatalog, useItem, useQuote } from '../hooks/use-storefront';
import { useBrowseMemory } from '../lib/browse-memory';
import { MAX_LINE_QUANTITY, useCart } from '../lib/cart-store';
import { storeErrorMessage } from '../lib/store-errors';
import { useIsPhone } from '../lib/use-is-phone';
import { BuyNowSheet, canPayNow, type BuyNowLine } from './buy-now-sheet';
import type { CatalogItem, Discount, ItemDetail, OptionGroup } from '../types';
import { ProductCard, Rail, RailItem } from './product-card';
import {
  buttonClass,
  cardClass,
  EmptyState,
  Money,
  QuantityStepper,
  SectionTitle,
  StoreImage,
  useMoney,
} from './ui';

const LONG_DESCRIPTION = 320;
/** Groups with more values than this are picked from a list instead of buttons. */
const MAX_OPTION_BUTTONS = 6;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** The catalogue's single-unit discount (the server quote is what counts). */
function discounted(price: number, discount: Discount | null): number {
  if (!discount) return price;
  const off = discount.type === 'PERCENTAGE' ? (price * discount.value) / 100 : discount.value;
  return Math.max(0, price - off);
}

/** The item as a catalogue card (recently viewed). */
function toCatalogItem(item: ItemDetail): CatalogItem {
  const after = discounted(item.price, item.bestDiscount);
  return {
    id: item.id,
    name: item.name,
    price: item.price,
    currency: item.currency,
    discountedPrice: after < item.price ? after : null,
    bestDiscount: item.bestDiscount,
    // Cards use the 400-pixel rendition.
    image: item.images[0]?.large.replace(/([?&])w=\d+/, '$1w=400') ?? null,
    merchant: item.merchant,
    category: item.category,
    inStock: item.inStock,
    hasOptions: item.optionGroups.length > 0,
    createdAt: '',
  };
}

export function ItemPage({ itemId }: Readonly<{ itemId: string }>) {
  const t = useTranslations('storefront');
  const { data: item, isLoading, error } = useItem(itemId);
  const viewed = useBrowseMemory((s) => s.viewed);

  useEffect(() => {
    if (item) viewed(toCatalogItem(item));
  }, [item, viewed]);

  if (error && !item) {
    const missing = isApiClientError(error) && error.status === 404;
    return (
      <EmptyState
        icon={<PackageX className="h-9 w-9" />}
        title={missing ? t('item.notFoundTitle') : t('errors.loadFailed')}
        text={missing ? t('item.notFoundText') : storeErrorMessage(error, t)}
        action={
          <Link href="/store" className={buttonClass.dark}>
            {t('item.backToShop')}
          </Link>
        }
      />
    );
  }
  if (isLoading || !item) return <ItemSkeleton />;
  return <ItemView key={item.id} item={item} />;
}

function ItemView({ item }: Readonly<{ item: ItemDetail }>) {
  const t = useTranslations('storefront');
  const money = useMoney();
  const add = useCart((s) => s.add);
  const openCart = useCart((s) => s.setDrawerOpen);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState(1);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [openList, setOpenList] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);

  const groups = item.optionGroups;
  const optionsComplete = groups.every((g) => selected[g.id]);
  const selectedIds = useMemo(
    () => groups.map((g) => selected[g.id]).filter((id): id is string => !!id),
    [groups, selected],
  );
  // Units of the chosen combination when the item is tracked (null otherwise).
  const available = optionsComplete ? availableForSelection(item.stock, selectedIds) : null;
  const soldOut = !item.inStock || available === 0;
  const maxQuantity = Math.max(1, Math.min(MAX_LINE_QUANTITY, available ?? MAX_LINE_QUANTITY));

  useEffect(() => {
    setQuantity((q) => Math.min(q, maxQuantity));
  }, [maxQuantity]);

  const request = useMemo(
    () =>
      optionsComplete && !soldOut
        ? {
            items: [
              {
                itemId: item.id,
                quantity,
                optionSelections: selectedIds.map((optionValueId) => ({ optionValueId })),
              },
            ],
          }
        : null,
    [item.id, optionsComplete, soldOut, quantity, selectedIds],
  );
  const priced = useDebounced(request, 250);
  const quote = useQuote(priced);
  const current = quote.data && priced === request && !quote.isPlaceholderData ? quote.data : null;

  const deltas = groups.reduce(
    (sum, g) => sum + (g.values.find((v) => v.id === selected[g.id])?.priceDelta ?? 0),
    0,
  );
  const unit = item.price + deltas;
  const unitAfter = discounted(unit, item.bestDiscount);
  const total = current?.totalAmount ?? unitAfter * quantity;
  const savings = current
    ? current.lines.reduce((sum, l) => sum + l.discountAmount, 0)
    : (unit - unitAfter) * quantity;

  /** Every option chosen and the choice in stock; otherwise points at what is missing. */
  const ready = (): boolean => {
    const missing = groups.find((g) => !selected[g.id]);
    if (missing) {
      setHighlight(missing.id);
      document
        .getElementById(`group-${missing.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast.error(t('item.selectOptions', { name: missing.name }));
      return false;
    }
    return !soldOut;
  };

  const addToCart = (): boolean => {
    if (!ready()) return false;
    add({
      itemId: item.id,
      name: item.name,
      image: item.images[0]?.thumb ?? null,
      merchant: item.merchant,
      unitPrice: current ? current.totalAmount / quantity : unitAfter,
      options: groups.map((g) => {
        const value = g.values.find((v) => v.id === selected[g.id])!;
        return { groupId: g.id, groupName: g.name, valueId: value.id, label: value.label };
      }),
      quantity,
      maxQuantity: available,
    });
    return true;
  };

  const onAdd = () => {
    if (!addToCart()) return;
    toast.success(t('item.added'), {
      description: item.name,
      action: { label: t('item.viewCart'), onClick: () => openCart(true) },
    });
  };
  // "Buy now": this item alone, paid on the spot (BuyNowSheet), not through the cart.
  const onBuyNow = () => {
    if (ready()) setBuying(true);
  };
  // On phones an unset list opens right away; the customer then presses the action again.
  const onPhoneAction = (action: () => void) => {
    const missing = groups.find((g) => !selected[g.id]);
    if (missing && missing.values.length > MAX_OPTION_BUTTONS) {
      setHighlight(missing.id);
      setOpenList(missing.id);
    } else {
      action();
    }
  };

  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      await navigator.share({ title: item.name, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard?.writeText(url);
    toast.success(t('item.linkCopied'));
  };

  const quoteProblem = quote.error && priced === request ? storeErrorMessage(quote.error, t) : null;
  const buyLine: BuyNowLine | null = request
    ? {
        request,
        quantity,
        maxQuantity,
        options: groups.flatMap((g) => {
          const value = g.values.find((v) => v.id === selected[g.id]);
          return value ? [`${g.name}: ${value.label}`] : [];
        }),
        total,
        regular: unit * quantity,
        priced: !!current,
        problem: quoteProblem,
      }
    : null;
  const payNow = canPayNow(item);
  const stockNote =
    available === 0
      ? t('item.outOfStock')
      : available !== null && available <= 5
        ? t('item.onlyLeft', { count: available })
        : null;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
      <nav
        aria-label={t('nav.breadcrumb')}
        className="mb-4 flex min-w-0 items-center gap-1.5 text-sm text-stone-500"
      >
        <Link href="/store" className="shrink-0 hover:text-stone-900 hover:underline">
          {t('nav.home')}
        </Link>
        {item.category ? (
          <>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            <Link
              href={`/store/search?category=${encodeURIComponent(item.category.id)}`}
              className="shrink-0 hover:text-stone-900 hover:underline"
            >
              {item.category.name}
            </Link>
          </>
        ) : null}
        <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate text-stone-800" aria-current="page">
          {item.name}
        </span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <Gallery images={item.images} name={item.name} soldOut={!item.inStock} />

        <div className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div>
            <Link
              href={`/store/search?shop=${encodeURIComponent(item.merchant.id)}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 ring-1 ring-stone-200 hover:ring-stone-400"
            >
              <Store className="h-3.5 w-3.5 shrink-0 text-shop-deep" />
              <span className="truncate">{item.merchant.name}</span>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            </Link>
            <div className="mt-3 flex items-start justify-between gap-3">
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-stone-900 sm:text-3xl">
                {item.name}
              </h1>
              <button
                type="button"
                onClick={() => void share()}
                aria-label={t('item.share')}
                className="shrink-0 rounded-full p-2.5 text-stone-500 ring-1 ring-stone-200 transition hover:bg-white hover:text-stone-900"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Money amount={unitAfter} className="text-3xl font-extrabold text-stone-900" />
              {unitAfter < unit ? (
                <>
                  <Money amount={unit} className="text-lg text-stone-400 line-through" />
                  <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 ring-1 ring-red-100">
                    {t('item.save', { amount: money(unit - unitAfter) })}
                  </span>
                </>
              ) : null}
            </div>
            {item.bestDiscount ? (
              <p className="mt-1 text-sm font-medium text-red-700">{item.bestDiscount.name}</p>
            ) : null}
            <Offers
              offers={conditionalOffers(item.offers)}
              applied={
                new Set(current?.lines.flatMap((l) => (l.discounts ?? []).map((d) => d.ruleId)))
              }
              basket={basketOf(current?.lines)}
            />
          </div>

          {groups.map((group) => (
            <OptionPicker
              key={group.id}
              group={group}
              value={selected[group.id]}
              highlighted={highlight === group.id}
              listOpen={openList === group.id}
              onListOpenChange={(open) => setOpenList(open ? group.id : null)}
              onChange={(valueId) => {
                setSelected((s) => ({ ...s, [group.id]: valueId }));
                if (highlight === group.id) setHighlight(null);
              }}
            />
          ))}

          <div className={cn(cardClass, 'space-y-4 p-4 sm:p-5')}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-stone-800">{t('item.quantity')}</span>
              <QuantityStepper value={quantity} max={maxQuantity} onChange={setQuantity} />
            </div>
            {stockNote ? (
              <p
                className={cn(
                  'text-sm font-semibold',
                  available === 0 ? 'text-red-600' : 'text-amber-700',
                )}
              >
                {stockNote}
              </p>
            ) : null}
            <div className="space-y-1 border-t border-dashed border-stone-200 pt-4 text-sm">
              {savings > 0 ? (
                <div className="flex justify-between text-red-700">
                  <span>{t('item.discount')}</span>
                  <span>
                    −<Money amount={savings} />
                  </span>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between">
                <span className="font-semibold text-stone-800">{t('item.total')}</span>
                <span className="flex items-center gap-2">
                  {quote.isFetching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-stone-400" />
                  ) : null}
                  <Money amount={total} className="text-xl font-extrabold text-stone-900" />
                </span>
              </div>
              {quoteProblem ? (
                <p className="pt-1 text-sm font-medium text-red-600">{quoteProblem}</p>
              ) : null}
            </div>
            <div className="hidden grid-cols-2 gap-3 sm:grid">
              <button
                type="button"
                className={cn(buttonClass.primary, 'h-12')}
                onClick={onAdd}
                disabled={soldOut}
              >
                <ShoppingBag className="h-4 w-4" />
                {t('item.addToCart')}
              </button>
              <button
                type="button"
                className={cn(buttonClass.brown, 'h-12')}
                onClick={onBuyNow}
                disabled={soldOut}
              >
                <Zap className="h-4 w-4" />
                {t('item.buyNow')}
              </button>
            </div>
          </div>

          {payNow ? (
            <InfoRow icon={<Zap className="h-5 w-5" />} title={t('item.payNowOrLater')}>
              {t('item.payNowOrLaterText')}
            </InfoRow>
          ) : (
            <InfoRow icon={<Truck className="h-5 w-5" />} title={t('item.payOnDelivery')}>
              {t('item.payOnDeliveryText')}
            </InfoRow>
          )}
          {item.requiresMerchantConfirmation ? (
            <InfoRow icon={<ClipboardCheck className="h-5 w-5" />}>
              {t('item.merchantConfirms')}
            </InfoRow>
          ) : null}

          {item.description ? <Description text={item.description} /> : null}
        </div>
      </div>

      <MoreFromShop item={item} />

      <BuyNowSheet item={item} line={buyLine} open={buying} onOpenChange={setBuying} />

      {/* Phones: the price and both actions stay in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-lg sm:hidden">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <p className="text-xs text-stone-500">{t('item.total')}</p>
          <Money amount={total} className="truncate text-base font-extrabold text-stone-900" />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            className={cn(buttonClass.primary, 'h-12 px-3')}
            onClick={() => onPhoneAction(onAdd)}
            disabled={soldOut}
          >
            <ShoppingBag className="h-4 w-4 shrink-0" />
            {t('item.addToCart')}
          </button>
          <button
            type="button"
            className={cn(buttonClass.brown, 'h-12 px-3')}
            onClick={() => onPhoneAction(onBuyNow)}
            disabled={soldOut}
          >
            <Zap className="h-4 w-4 shrink-0" />
            {t('item.buyNow')}
          </button>
        </div>
      </div>
    </div>
  );
}

function OptionPicker({
  group,
  value,
  highlighted,
  listOpen,
  onListOpenChange,
  onChange,
}: Readonly<{
  group: OptionGroup;
  value: string | undefined;
  highlighted: boolean;
  listOpen: boolean;
  onListOpenChange: (open: boolean) => void;
  onChange: (valueId: string) => void;
}>) {
  const t = useTranslations('storefront.item');
  const chosen = group.values.find((v) => v.id === value);
  const asList = group.values.length > MAX_OPTION_BUTTONS;
  return (
    <fieldset id={`group-${group.id}`} className="scroll-mt-32">
      <legend className="mb-2.5 text-sm font-semibold text-stone-900">
        {group.name}
        {/* The list field shows its own prompt and choice. */}
        {!asList && highlighted ? (
          <span className="ml-2 font-medium text-red-700">
            <MissingChoice />
          </span>
        ) : null}
        {!asList && !highlighted ? (
          <span className="ml-2 font-normal text-stone-500">{chosen?.label ?? t('chooseOne')}</span>
        ) : null}
      </legend>
      <div className={cn(highlighted && 'store-shake')}>
        {asList ? (
          <OptionListField
            group={group}
            value={value}
            highlighted={highlighted}
            open={listOpen}
            onOpenChange={onListOpenChange}
            onChange={onChange}
          />
        ) : (
          <div role="radiogroup" aria-label={group.name} className="flex flex-wrap gap-2">
            {group.values.map((option) => {
              const active = option.id === value;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange(option.id)}
                  className={cn(
                    'min-h-11 rounded-xl px-4 py-2 text-sm font-medium ring-1 transition active:scale-[.98]',
                    active
                      ? 'bg-stone-900 text-white ring-stone-900'
                      : cn(
                          'bg-white text-stone-800 hover:ring-stone-400',
                          highlighted ? 'ring-red-300' : 'ring-stone-200',
                        ),
                  )}
                >
                  {option.label}
                  <PriceDelta
                    amount={option.priceDelta}
                    className={cn('ml-1.5', active ? 'text-white/70' : 'text-stone-500')}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </fieldset>
  );
}

/** A dropdown-style field: a bottom sheet on phones, an anchored list on larger screens. */
function OptionListField({
  group,
  value,
  highlighted,
  open,
  onOpenChange,
  onChange,
}: Readonly<{
  group: OptionGroup;
  value: string | undefined;
  highlighted: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (valueId: string) => void;
}>) {
  const t = useTranslations('storefront.item');
  const isPhone = useIsPhone();
  const chosen = group.values.find((v) => v.id === value);

  const pick = (valueId: string) => {
    onChange(valueId);
    onOpenChange(false);
  };
  // Long lists open at the current choice, not at the top.
  const focusChosen = (event: Event | SyntheticEvent) => {
    const el = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
      '[aria-checked="true"]',
    );
    if (!el) return;
    event.preventDefault();
    el.focus();
  };

  const field = (
    <button
      type="button"
      className={cn(
        'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-white px-4 py-2 text-left text-sm ring-1 transition hover:ring-stone-400',
        highlighted ? 'ring-red-300' : 'ring-stone-200',
      )}
    >
      {chosen ? (
        <span className="min-w-0 truncate font-medium text-stone-900">
          {chosen.label}
          <PriceDelta amount={chosen.priceDelta} className="ml-1.5 text-stone-500" />
        </span>
      ) : (
        <span className={highlighted ? 'font-medium text-red-700' : 'text-stone-500'}>
          {highlighted ? <MissingChoice /> : t('chooseOne')}
        </span>
      )}
      <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" />
    </button>
  );
  const list = <OptionList group={group} value={value} onPick={pick} />;

  if (isPhone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetTrigger asChild>{field}</SheetTrigger>
        <SheetContent
          side="bottom"
          onOpenAutoFocus={focusChosen}
          className="flex max-h-[80dvh] flex-col gap-0 rounded-t-3xl bg-white p-0"
        >
          <SheetHeader className="border-b border-stone-200 px-5 py-4 text-left">
            <SheetTitle className="text-base font-bold text-stone-900">{group.name}</SheetTitle>
            <SheetDescription className="sr-only">{t('chooseOne')}</SheetDescription>
          </SheetHeader>
          <div className="overflow-y-auto p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
            {list}
          </div>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{field}</PopoverTrigger>
      <PopoverContent
        onOpenAutoFocus={focusChosen}
        className="max-h-80 w-[var(--radix-popover-trigger-width)] overflow-y-auto rounded-2xl border-stone-200 bg-white p-1.5"
      >
        {list}
      </PopoverContent>
    </Popover>
  );
}

function OptionList({
  group,
  value,
  onPick,
}: Readonly<{
  group: OptionGroup;
  value: string | undefined;
  onPick: (valueId: string) => void;
}>) {
  return (
    <div role="radiogroup" aria-label={group.name}>
      {group.values.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onPick(option.id)}
            className={cn(
              'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm text-stone-800 transition',
              active ? 'bg-shop-soft/70 font-semibold text-stone-900' : 'hover:bg-stone-100',
            )}
          >
            <span className="min-w-0">{option.label}</span>
            <span className="flex shrink-0 items-center gap-2">
              <PriceDelta amount={option.priceDelta} className="text-stone-500" />
              <Check className={cn('h-4 w-4 text-shop-deeper', !active && 'invisible')} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function MissingChoice() {
  const t = useTranslations('storefront.item');
  return (
    <>
      <CircleAlert className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
      {t('chooseOne')}
    </>
  );
}

/**
 * Discounts with a condition to meet (a quantity, an amount, or a tier's
 * range), ticked once the quote applies them (a tier: the range the basket is in).
 */
function Offers({
  offers,
  applied,
  basket,
}: Readonly<{
  offers: OfferLine[];
  applied: ReadonlySet<string>;
  basket: { units: number; amount: number };
}>) {
  const t = useTranslations('storefront.item');
  const money = useMoney();
  if (offers.length === 0) return null;
  const what = (o: OfferLine) => {
    const cap = o.maxDiscountAmount ? money(o.maxDiscountAmount) : null;
    if (o.type === 'PERCENTAGE') {
      return cap
        ? t('offerPercentUpTo', { value: o.value, cap })
        : t('offerPercent', { value: o.value });
    }
    if (o.type === 'FIXED') {
      return cap
        ? t('offerEachUpTo', { amount: money(o.value), cap })
        : t('offerEach', { amount: money(o.value) });
    }
    return t('offerOrder', { amount: money(o.value) });
  };
  const when = (o: OfferLine) =>
    [
      o.maxQuantity !== null
        ? t('offerBuyRange', { from: o.minQuantity, to: o.maxQuantity })
        : o.minQuantity > 1
          ? t('offerBuy', { count: o.minQuantity })
          : null,
      o.minAmount !== null
        ? o.maxAmount !== null
          ? t('offerSpendRange', { from: money(o.minAmount), to: money(o.maxAmount) })
          : t('offerSpend', { amount: money(o.minAmount) })
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <ul className="mt-3 space-y-1.5" aria-label={t('offers')}>
      {offers.map((o) => {
        const on = offerApplied(o, applied, basket);
        return (
          <li key={o.id} className="flex items-start gap-2 text-sm text-stone-700">
            <Tag
              className={cn('mt-0.5 h-4 w-4 shrink-0', on ? 'text-emerald-600' : 'text-red-700')}
            />
            <span>
              {t('offerWhen', { when: when(o), what: what(o) })}
              {o.scope === 'BANK' ? (
                <span className="text-stone-500"> · {t('offerFromBank')}</span>
              ) : null}
              {on ? (
                <span className="font-semibold text-emerald-700"> · {t('offerApplied')}</span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PriceDelta({ amount, className }: Readonly<{ amount: number; className?: string }>) {
  const money = useMoney();
  if (!amount) return null;
  return (
    <span className={cn('text-xs font-normal', className)}>
      {amount > 0 ? '+' : '−'}
      {money(Math.abs(amount))}
    </span>
  );
}

function InfoRow({
  icon,
  title,
  children,
}: Readonly<{ icon: ReactNode; title?: string; children: ReactNode }>) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-shop-soft/60 p-4 text-sm text-stone-700">
      <span className="mt-0.5 text-shop-deeper">{icon}</span>
      <div>
        {title ? <p className="font-semibold text-stone-900">{title}</p> : null}
        <p className={cn(title && 'mt-0.5', 'leading-relaxed')}>{children}</p>
      </div>
    </div>
  );
}

function Description({ text }: Readonly<{ text: string }>) {
  const t = useTranslations('storefront.item');
  const long = text.length > LONG_DESCRIPTION;
  const [open, setOpen] = useState(!long);
  return (
    <section className={cn(cardClass, 'p-5')}>
      <h2 className="text-base font-bold text-stone-900">{t('description')}</h2>
      <p
        className={cn(
          'mt-2 whitespace-pre-line text-sm leading-relaxed text-stone-700',
          !open && 'line-clamp-5',
        )}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="mt-2 text-sm font-semibold text-secondary hover:underline"
        >
          {open ? t('readLess') : t('readMore')}
        </button>
      ) : null}
    </section>
  );
}

function Gallery({
  images,
  name,
  soldOut,
}: Readonly<{ images: ItemDetail['images']; name: string; soldOut: boolean }>) {
  const t = useTranslations('storefront');
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  const goTo = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };

  if (images.length === 0) {
    return <StoreImage src={null} alt="" className={cn(cardClass, 'aspect-square')} />;
  }

  return (
    <div>
      <div className={cn(cardClass, 'group/gallery relative overflow-hidden')}>
        <div
          ref={track}
          onScroll={(e) =>
            setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))
          }
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
        >
          {images.map((image, i) => (
            <div key={image.large} className="w-full shrink-0 snap-center">
              <StoreImage
                src={image.large}
                alt={i === 0 ? name : t('item.photo', { index: i + 1, total: images.length })}
                eager={i === 0}
                className={cn('aspect-square', soldOut && 'grayscale')}
              />
            </div>
          ))}
        </div>
        {images.length > 1 ? (
          <>
            <button
              type="button"
              onClick={() => goTo(Math.max(0, index - 1))}
              aria-label={t('item.previousPhoto')}
              className="absolute left-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-stone-800 opacity-0 shadow-md transition group-hover/gallery:opacity-100 focus-visible:opacity-100 disabled:hidden md:flex"
              disabled={index === 0}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => goTo(Math.min(images.length - 1, index + 1))}
              aria-label={t('item.nextPhoto')}
              className="absolute right-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-stone-800 opacity-0 shadow-md transition group-hover/gallery:opacity-100 focus-visible:opacity-100 disabled:hidden md:flex"
              disabled={index === images.length - 1}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <div
              className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5 md:hidden"
              aria-hidden
            >
              {images.map((image, i) => (
                <span
                  key={image.thumb}
                  className={cn(
                    'h-1.5 rounded-full bg-white shadow transition-all',
                    i === index ? 'w-5' : 'w-1.5 opacity-60',
                  )}
                />
              ))}
            </div>
            <span className="absolute right-3 top-3 rounded-full bg-stone-900/70 px-2.5 py-1 text-xs font-semibold tabular-nums text-white">
              {index + 1}/{images.length}
            </span>
          </>
        ) : null}
      </div>
      {images.length > 1 ? (
        <div className="mt-3 hidden gap-2 md:flex">
          {images.map((image, i) => (
            <button
              key={image.thumb}
              type="button"
              onClick={() => goTo(i)}
              aria-label={t('item.photo', { index: i + 1, total: images.length })}
              aria-current={i === index}
              className={cn(
                'overflow-hidden rounded-xl ring-2 ring-offset-2 ring-offset-[#fbfaf7] transition',
                i === index ? 'ring-shop' : 'ring-transparent opacity-70 hover:opacity-100',
              )}
            >
              <StoreImage src={image.thumb} alt="" className="h-16 w-16" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MoreFromShop({ item }: Readonly<{ item: ItemDetail }>) {
  const t = useTranslations('storefront.item');
  const { data } = useCatalog({ merchantId: item.merchant.id });
  const others = (data?.items ?? []).filter((i) => i.id !== item.id).slice(0, 12);
  if (others.length === 0) return null;
  return (
    <section className="mt-16">
      <SectionTitle
        title={t('moreFromShop', { shop: item.merchant.name })}
        action={
          <Link
            href={`/store/search?shop=${encodeURIComponent(item.merchant.id)}`}
            className="shrink-0 text-sm font-semibold text-secondary hover:underline"
          >
            {t('visitShop')}
          </Link>
        }
      />
      <Rail label={t('moreFromShop', { shop: item.merchant.name })}>
        {others.map((other) => (
          <RailItem key={other.id}>
            <ProductCard item={other} />
          </RailItem>
        ))}
      </Rail>
    </section>
  );
}

function ItemSkeleton() {
  return (
    <div
      className="mx-auto grid max-w-7xl animate-pulse gap-8 px-4 pt-14 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:gap-12"
      aria-hidden
    >
      <div className="aspect-square rounded-3xl bg-stone-200/70" />
      <div className="space-y-4">
        <div className="h-6 w-32 rounded-full bg-stone-200/70" />
        <div className="h-9 w-4/5 rounded-lg bg-stone-200/70" />
        <div className="h-9 w-40 rounded-lg bg-stone-200/70" />
        <div className="h-40 rounded-3xl bg-stone-200/70" />
        <div className="h-20 rounded-2xl bg-stone-200/70" />
      </div>
    </div>
  );
}
