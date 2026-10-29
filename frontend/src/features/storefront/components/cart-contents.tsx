'use client';

import { Store, Trash2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toaster';
import type { PricedGroup } from '../hooks/use-cart-quotes';
import { useCart, type CartLine } from '../lib/cart-store';
import { storeErrorMessage } from '../lib/store-errors';
import { itemHref } from './product-card';
import { Money, QuantityStepper, StoreImage } from './ui';

/** The cart, one card per shop (each shop's items become one order). */
export function CartGroups({
  groups,
  editable = true,
  onNavigate,
}: Readonly<{ groups: PricedGroup[]; editable?: boolean; onNavigate?: () => void }>) {
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <CartGroupCard
          key={group.merchant.id}
          group={group}
          editable={editable}
          onNavigate={onNavigate}
        />
      ))}
    </div>
  );
}

function CartGroupCard({
  group,
  editable,
  onNavigate,
}: Readonly<{ group: PricedGroup; editable: boolean; onNavigate?: () => void }>) {
  const t = useTranslations('storefront');
  const problem = group.error ? storeErrorMessage(group.error, t) : null;
  return (
    <section
      className={cn(
        'overflow-hidden rounded-2xl ring-1 transition-colors',
        problem ? 'bg-red-50/60 ring-red-200' : 'bg-white ring-stone-200/80',
      )}
    >
      <header className="flex items-center gap-2 px-4 pb-1 pt-3.5 text-sm">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-shop-soft text-shop-deep">
          <Store className="h-3.5 w-3.5" />
        </span>
        <Link
          href={`/store/search?shop=${encodeURIComponent(group.merchant.id)}`}
          onClick={onNavigate}
          className="truncate font-semibold text-stone-900 hover:underline"
        >
          {t('cart.soldBy', { shop: group.merchant.name })}
        </Link>
      </header>
      <ul className="divide-y divide-stone-100 px-4">
        {group.lines.map((line, index) => (
          <CartLineRow
            key={line.key}
            line={line}
            priced={group.quote?.lines[index]}
            editable={editable}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
      <footer className="flex items-center justify-between gap-3 border-t border-stone-100 px-4 py-3 text-sm">
        {problem ? (
          <p role="alert" className="flex items-start gap-2 font-medium text-red-700">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {problem}
          </p>
        ) : (
          <>
            <span className="text-stone-600">{t('cart.subtotal')}</span>
            <Money
              amount={group.total}
              className={cn(
                'font-semibold text-stone-900 transition-opacity',
                group.pending && 'opacity-50',
              )}
            />
          </>
        )}
      </footer>
    </section>
  );
}

function CartLineRow({
  line,
  priced,
  editable,
  onNavigate,
}: Readonly<{
  line: CartLine;
  priced?: { lineTotal: number; discountAmount: number; quantity: number };
  editable: boolean;
  onNavigate?: () => void;
}>) {
  const t = useTranslations('storefront.cart');
  const setQuantity = useCart((s) => s.setQuantity);
  const remove = useCart((s) => s.remove);
  const restore = useCart((s) => s.restore);
  // The quote belongs to the line only while it prices the same quantity.
  const current = priced?.quantity === line.quantity ? priced : undefined;
  const lineTotal = current?.lineTotal ?? line.unitPrice * line.quantity;

  const onRemove = () => {
    const removed = remove(line.key);
    if (!removed) return;
    toast(t('removed', { name: line.name }), {
      action: { label: t('undo'), onClick: () => restore(removed) },
    });
  };

  return (
    <li className="flex gap-3 py-3">
      <Link href={itemHref(line.itemId)} onClick={onNavigate} className="shrink-0">
        <StoreImage src={line.image} alt="" className="h-20 w-20 rounded-xl" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2">
          <Link
            href={itemHref(line.itemId)}
            onClick={onNavigate}
            className="line-clamp-2 flex-1 text-sm font-medium leading-snug text-stone-900 hover:underline"
          >
            {line.name}
          </Link>
          {editable ? (
            <button
              type="button"
              onClick={onRemove}
              aria-label={t('remove', { name: line.name })}
              className="-mr-1.5 -mt-1 rounded-full p-1.5 text-stone-400 transition hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        {line.options.length > 0 ? (
          <p className="mt-0.5 truncate text-xs text-stone-500">
            {line.options.map((o) => `${o.groupName}: ${o.label}`).join(' · ')}
          </p>
        ) : null}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          {editable ? (
            <QuantityStepper
              size="sm"
              value={line.quantity}
              max={line.maxQuantity ?? 99}
              onChange={(q) => setQuantity(line.key, q)}
            />
          ) : (
            <span className="text-sm text-stone-500">× {line.quantity}</span>
          )}
          <div className="text-right leading-tight">
            <Money amount={lineTotal} className="text-sm font-semibold text-stone-900" />
            {current && current.discountAmount > 0 ? (
              <span className="block text-xs font-medium text-red-600">
                −<Money amount={current.discountAmount} />
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}
