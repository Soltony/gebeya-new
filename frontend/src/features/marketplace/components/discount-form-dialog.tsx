'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/shared/shadcn/button';
import { Checkbox } from '@/shared/shadcn/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { RadioGroup, RadioGroupItem } from '@/shared/shadcn/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Switch } from '@/shared/shadcn/switch';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { RecordPicker, type PickerOption } from '@/shared/ui/record-picker';
import { useSubmitDiscount } from '../hooks/use-discounts';
import {
  addTier,
  defaultTiers,
  DISCOUNT_TYPES,
  discountFormOf,
  discountRequestOf,
  emptyDiscountForm,
  formatEtb,
  MAX_TIERS,
  setTierTo,
  type DiscountForm,
} from '../lib/discounts';
import type {
  DiscountRule,
  DiscountsData,
  DiscountScope,
  DiscountTierBasis,
  DiscountType,
} from '../types';

interface DiscountFormDialogProps {
  /** The discount to change; null for a new one. */
  rule: DiscountRule | null;
  data: DiscountsData;
  onClose: () => void;
}

/** A new discount's owner: the merchant user's merchant; staff start with the bank if they may. */
function initialForm(data: DiscountsData): DiscountForm {
  const { access, options } = data;
  if (access.merchantId) return emptyDiscountForm('MERCHANT', access.merchantId);
  if (access.canCreateBank) return emptyDiscountForm('BANK');
  return emptyDiscountForm('MERCHANT', options.merchants.find((m) => m.manageable)?.id ?? '');
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  );
}

function Choice({
  group,
  value,
  label,
  hint,
  disabled,
}: {
  group: string;
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  const id = `discount-${group}-${value}`;
  return (
    <div className="flex items-start gap-2">
      <RadioGroupItem value={value} id={id} disabled={disabled} className="mt-0.5" />
      <Label htmlFor={id} className={disabled ? 'opacity-50' : 'cursor-pointer'}>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
      </Label>
    </div>
  );
}

const TIER_BASIS_UNITS: Record<DiscountTierBasis, string> = { QUANTITY: 'items', AMOUNT: 'ETB' };

/**
 * Tiers: ranges of the number of items or of the amount spent (both ends
 * included), each with its own discount. Typing a range's end starts the next
 * range just above it, as the loan amount tiers do.
 */
function TierEditor({
  form,
  set,
  valueSuffix,
}: {
  form: DiscountForm;
  set: (patch: Partial<DiscountForm>) => void;
  valueSuffix: string;
}) {
  const t = useTranslations('marketplace.discountFormDialog');
  const basis = form.tierBasis;
  const unit = TIER_BASIS_UNITS[basis];
  const step = basis === 'QUANTITY' ? 1 : 0.01;
  const update = (index: number, patch: Partial<DiscountForm['tiers'][number]>) =>
    set({ tiers: form.tiers.map((row, i) => (i === index ? { ...row, ...patch } : row)) });
  const numberInput = 'h-8 px-2 text-sm';

  return (
    <div className="space-y-3 rounded-md bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-xs font-medium text-muted-foreground">{t('count')}</span>
        <RadioGroup
          value={basis}
          onValueChange={(next) => {
            const nextBasis = next as DiscountTierBasis;
            // The ranges mean something else now; the discounts typed in stay.
            set({
              tierBasis: nextBasis,
              tiers: defaultTiers(nextBasis).map((row, i) => ({
                ...row,
                value: form.tiers[i]?.value ?? '',
              })),
            });
          }}
          className="flex flex-wrap gap-4"
        >
          <Choice group="tier-basis" value="QUANTITY" label={t('numberOfItems')} />
          <Choice group="tier-basis" value="AMOUNT" label={t('amountSpent')} />
        </RadioGroup>
      </div>

      <div className="grid grid-cols-[1.5rem_1fr_1fr_1fr_2rem] items-center gap-2 text-xs font-medium text-muted-foreground">
        <span aria-hidden>#</span>
        <span>{t('from', { unit })}</span>
        <span>{t('to', { unit })}</span>
        <span>{t('discount', { valueSuffix })}</span>
        {/* Holds the remove column's cell: an sr-only label is absolutely positioned, so it takes none. */}
        <span aria-hidden />
        {form.tiers.map((row, index) => {
          const last = index === form.tiers.length - 1;
          return (
            <div key={index} className="contents">
              <span className="text-sm tabular-nums text-muted-foreground">{index + 1}</span>
              <Input
                type="number"
                inputMode={basis === 'QUANTITY' ? 'numeric' : 'decimal'}
                min={step}
                step={step}
                value={row.from}
                onChange={(e) => update(index, { from: e.target.value })}
                aria-label={t('tierFrom', { value: index + 1 })}
                className={numberInput}
              />
              <Input
                type="number"
                inputMode={basis === 'QUANTITY' ? 'numeric' : 'decimal'}
                min={step}
                step={step}
                value={row.to}
                onChange={(e) =>
                  set({ tiers: setTierTo(form.tiers, index, e.target.value, basis) })
                }
                placeholder={last ? t('noLimit') : ''}
                aria-label={t('tierTo', { value: index + 1 })}
                className={numberInput}
              />
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                value={row.value}
                onChange={(e) => update(index, { value: e.target.value })}
                aria-label={t('tierDiscount', { value: index + 1 })}
                className={numberInput}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                onClick={() => set({ tiers: form.tiers.filter((_, i) => i !== index) })}
                disabled={form.tiers.length === 1}
                aria-label={t('removeTier', { value: index + 1 })}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => set({ tiers: addTier(form.tiers, basis) })}
          disabled={form.tiers.length >= MAX_TIERS}
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('addTier')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('bothEndsAreIncluded')}</p>
      </div>
      <p className="text-xs text-muted-foreground">{t('countedOverTheOrder')}</p>
    </div>
  );
}

/**
 * Create or change a bank or merchant discount. Nothing changes until a
 * checker approves the request (Merchants approvals).
 */
export function DiscountFormDialog({ rule, data, onClose }: DiscountFormDialogProps) {
  const t = useTranslations('marketplace.discountFormDialog');
  const td = useTranslations('marketplace.discounts');
  const { toast } = useToast();
  const submit = useSubmitDiscount();
  const { access, options } = data;
  const [form, setForm] = useState<DiscountForm>(() =>
    rule ? discountFormOf(rule) : initialForm(data),
  );
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<DiscountForm>) => setForm((f) => ({ ...f, ...patch }));

  const isBank = form.scope === 'BANK';
  const merchantNames = useMemo(
    () => new Map(options.merchants.map((m) => [m.id, m.name])),
    [options.merchants],
  );
  const owner = rule
    ? rule.scope === 'BANK'
      ? t('theBank')
      : (rule.merchant?.name ?? t('merchant'))
    : access.merchantId
      ? (merchantNames.get(access.merchantId) ?? t('yourShop'))
      : null;

  const merchantOptions: PickerOption[] = useMemo(
    () =>
      options.merchants.map((m) => ({
        value: m.id,
        label: m.name,
        hint: m.status === 'ACTIVE' ? null : m.status,
      })),
    [options.merchants],
  );
  const categoryOptions: PickerOption[] = useMemo(
    () => options.categories.map((c) => ({ value: c.id, label: c.name })),
    [options.categories],
  );
  // Items the discount can reach: the owner's, or those of the merchants a bank
  // discount lists ('' while it lists none: every merchant's).
  const reachKey = isBank
    ? form.merchantMode === 'SELECTED'
      ? form.merchantIds.join('|')
      : ''
    : form.merchantId;
  const itemOptions: PickerOption[] = useMemo(() => {
    const reach = isBank ? (reachKey ? reachKey.split('|') : null) : [reachKey];
    return options.items
      .filter((item) => !reach || reach.includes(item.merchantId))
      .map((item) => ({
        value: item.id,
        label: item.name,
        hint: formatEtb(item.price),
        group: isBank ? (merchantNames.get(item.merchantId) ?? null) : null,
      }));
  }, [options.items, merchantNames, reachKey, isBank]);

  const onSave = () => {
    const reachable = new Set(itemOptions.map((o) => o.value));
    const result = discountRequestOf(
      {
        ...form,
        itemIds: form.itemIds.filter((id) => reachable.has(id)),
      },
      td,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    submit.mutate(rule ? { ...result.request, id: rule.id } : result.request, {
      onSuccess: () => {
        toast({
          title: rule ? t('changeSubmittedForApproval') : t('discountSubmittedForApproval'),
          description: t('itTakesEffectOnce'),
        });
        onClose();
      },
      onError: (e) => setError(e instanceof Error ? e.message : t('pleaseTryAgain')),
    });
  };

  const valueSuffix = form.type === 'PERCENTAGE' ? '%' : 'ETB';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule ? t('changeDiscount') : t('newDiscount')}</DialogTitle>
          <DialogDescription>{t('appliedAutomaticallyToOrders')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Section title={t('offeredBy')} hint={t('whoeverOffersADiscount')}>
            {owner ? (
              <p className="text-sm font-medium">{owner}</p>
            ) : (
              <>
                <RadioGroup
                  value={form.scope}
                  onValueChange={(scope) => set({ scope: scope as DiscountScope })}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <Choice
                    group="owner"
                    value="BANK"
                    label={t('theBank')}
                    hint={t('forEveryMerchantOr')}
                    disabled={!access.canCreateBank}
                  />
                  <Choice
                    group="owner"
                    value="MERCHANT"
                    label={t('aMerchant')}
                    hint={t('onThatMerchantS')}
                    disabled={!access.canCreateMerchant}
                  />
                </RadioGroup>
                {!isBank && (
                  <Select
                    value={form.merchantId}
                    onValueChange={(merchantId) => set({ merchantId, itemIds: [] })}
                  >
                    <SelectTrigger className="w-full sm:w-72" aria-label={t('merchant')}>
                      <SelectValue placeholder={t('chooseTheMerchant')} />
                    </SelectTrigger>
                    <SelectContent>
                      {options.merchants
                        .filter((m) => m.manageable)
                        .map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </>
            )}
          </Section>

          <div className="space-y-1.5">
            <Label htmlFor="discount-name">{t('name')}</Label>
            <Input
              id="discount-name"
              value={form.name}
              maxLength={100}
              onChange={(e) => set({ name: e.target.value })}
              placeholder={t('eGHolidaySale')}
            />
            <p className="text-xs text-muted-foreground">{t('customersSeeThisNext')}</p>
          </div>

          <Section title={t('discount2')}>
            <div
              className={
                form.pricing === 'SINGLE' ? 'grid gap-3 sm:grid-cols-[1fr_10rem]' : 'grid gap-3'
              }
            >
              <Select
                value={form.type}
                onValueChange={(type) => set({ type: type as DiscountType })}
              >
                <SelectTrigger aria-label={t('type')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DISCOUNT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {td(`type.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.pricing === 'SINGLE' && (
                <div className="relative">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={form.value}
                    onChange={(e) => set({ value: e.target.value })}
                    aria-label={t('value')}
                    className="pr-12"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                    {valueSuffix}
                  </span>
                </div>
              )}
            </div>
            <RadioGroup
              value={form.pricing}
              onValueChange={(pricing) => set({ pricing: pricing as DiscountForm['pricing'] })}
              className="grid gap-3 pt-1 sm:grid-cols-2"
            >
              <Choice
                group="pricing"
                value="SINGLE"
                label={t('oneRate')}
                hint={t('theSameDiscountOn')}
              />
              <Choice
                group="pricing"
                value="TIERED"
                label={t('tiers')}
                hint={t('aDifferentDiscountFor')}
              />
            </RadioGroup>
            {form.pricing === 'TIERED' && (
              <TierEditor form={form} set={set} valueSuffix={valueSuffix} />
            )}
            {form.type === 'FIXED_ORDER' ? (
              <p className="text-xs text-muted-foreground">{t('takenOnceOffThe')}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Label htmlFor="discount-cap" className="font-normal text-muted-foreground">
                  {t('atMostPerOrder')}
                </Label>
                <Input
                  id="discount-cap"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={form.maxDiscountAmount}
                  onChange={(e) => set({ maxDiscountAmount: e.target.value })}
                  className="h-8 w-32"
                  placeholder={t('noLimit')}
                />
                <span className="text-muted-foreground">{t('etb')}</span>
              </div>
            )}
          </Section>

          <Section title={t('appliesTo')}>
            {isBank && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t('merchants')}</p>
                <RadioGroup
                  value={form.merchantMode}
                  onValueChange={(mode) =>
                    set({ merchantMode: mode as DiscountForm['merchantMode'] })
                  }
                  className="flex flex-wrap gap-4"
                >
                  <Choice group="merchants" value="ALL" label={t('everyMerchant')} />
                  <Choice group="merchants" value="SELECTED" label={t('selectedMerchants')} />
                </RadioGroup>
                {form.merchantMode === 'SELECTED' && (
                  <RecordPicker
                    multiple
                    source={merchantOptions}
                    value={form.merchantIds}
                    onChange={(merchantIds) => set({ merchantIds })}
                    placeholder={t('chooseMerchants')}
                    aria-label={t('merchants')}
                  />
                )}
              </div>
            )}
            <div className="space-y-2">
              {isBank && (
                <p className="text-xs font-medium text-muted-foreground">{t('products')}</p>
              )}
              <RadioGroup
                value={form.productMode}
                onValueChange={(mode) => set({ productMode: mode as DiscountForm['productMode'] })}
                className="flex flex-wrap gap-4"
              >
                <Choice
                  group="products"
                  value="ALL"
                  label={isBank ? t('allProducts') : t('allItsProducts')}
                />
                <Choice group="products" value="CATEGORIES" label={t('categories')} />
                <Choice group="products" value="ITEMS" label={t('specificItems')} />
              </RadioGroup>
              {form.productMode === 'CATEGORIES' && (
                <RecordPicker
                  multiple
                  source={categoryOptions}
                  value={form.categoryIds}
                  onChange={(categoryIds) => set({ categoryIds })}
                  placeholder={t('chooseCategories')}
                  aria-label={t('categories')}
                />
              )}
              {form.productMode === 'ITEMS' && (
                <RecordPicker
                  multiple
                  source={itemOptions}
                  value={form.itemIds.filter((id) => itemOptions.some((o) => o.value === id))}
                  onChange={(itemIds) => set({ itemIds })}
                  placeholder={
                    !isBank && !form.merchantId ? t('chooseTheMerchantFirst') : t('chooseItems')
                  }
                  disabled={!isBank && !form.merchantId}
                  aria-label={t('items')}
                />
              )}
            </div>
          </Section>

          {form.pricing === 'SINGLE' && (
            <Section title={t('minimumPurchase')} hint={t('countedOverTheOrder2')}>
              <RadioGroup
                value={form.condition}
                onValueChange={(condition) =>
                  set({ condition: condition as DiscountForm['condition'] })
                }
                className="grid gap-3"
              >
                <Choice group="minimum" value="NONE" label={t('noMinimum')} />
                <div className="flex flex-wrap items-center gap-3">
                  <Choice group="minimum" value="QUANTITY" label={t('numberOfItems')} />
                  {form.condition === 'QUANTITY' && (
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={form.minQuantity}
                      onChange={(e) => set({ minQuantity: e.target.value })}
                      aria-label={t('minimumNumberOfItems')}
                      className="h-8 w-24"
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Choice group="minimum" value="AMOUNT" label={t('amountSpent')} />
                  {form.condition === 'AMOUNT' && (
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        value={form.minAmount}
                        onChange={(e) => set({ minAmount: e.target.value })}
                        aria-label={t('minimumAmountSpent')}
                        className="h-8 w-32"
                      />
                      <span className="text-sm text-muted-foreground">{t('etb')}</span>
                    </div>
                  )}
                </div>
              </RadioGroup>
            </Section>
          )}

          <Section title={t('dates')} hint={t('wholeDaysBothIncluded')}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="discount-start">{t('starts')}</Label>
                <Input
                  id="discount-start"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => set({ startDate: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="discount-end">{t('ends')}</Label>
                <Input
                  id="discount-end"
                  type="date"
                  value={form.endDate}
                  min={form.startDate || undefined}
                  onChange={(e) => set({ endDate: e.target.value })}
                />
              </div>
            </div>
          </Section>

          {isBank && (
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4">
              <Checkbox
                checked={form.stackable}
                onCheckedChange={(checked) => set({ stackable: checked === true })}
                className="mt-0.5"
              />
              <span className="text-sm">
                <span className="font-medium">{t('combineWithShopDiscounts')}</span>
                <span className="block text-xs text-muted-foreground">{t('onAlsoAppliesTo')}</span>
              </span>
            </label>
          )}

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4">
            <span className="text-sm">
              <span className="font-medium">{t('active')}</span>
              <span className="block text-xs text-muted-foreground">{t('switchOffToPause')}</span>
            </span>
            <Switch checked={form.active} onCheckedChange={(active) => set({ active })} />
          </label>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-red-50 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submit.isPending}>
            {t('cancel')}
          </Button>
          <Button onClick={onSave} disabled={submit.isPending}>
            {submit.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('submitForApproval')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
