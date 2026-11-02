'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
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
  DISCOUNT_TYPE_LABELS,
  discountFormOf,
  discountRequestOf,
  emptyDiscountForm,
  formatEtb,
  type DiscountForm,
} from '../lib/discounts';
import type { DiscountRule, DiscountsData, DiscountScope, DiscountType } from '../types';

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

/**
 * Create or change a bank or merchant discount. Nothing changes until a
 * checker approves the request (Merchants approvals).
 */
export function DiscountFormDialog({ rule, data, onClose }: DiscountFormDialogProps) {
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
      ? 'The bank'
      : (rule.merchant?.name ?? 'Merchant')
    : access.merchantId
      ? (merchantNames.get(access.merchantId) ?? 'Your shop')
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
    const result = discountRequestOf({
      ...form,
      itemIds: form.itemIds.filter((id) => reachable.has(id)),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    submit.mutate(rule ? { ...result.request, id: rule.id } : result.request, {
      onSuccess: () => {
        toast({
          title: rule ? 'Change submitted for approval' : 'Discount submitted for approval',
          description: 'It takes effect once a checker approves it.',
        });
        onClose();
      },
      onError: (e) => setError(e instanceof Error ? e.message : 'Please try again.'),
    });
  };

  const valueSuffix = form.type === 'PERCENTAGE' ? '%' : 'ETB';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule ? 'Change discount' : 'New discount'}</DialogTitle>
          <DialogDescription>
            Applied automatically to orders that meet its conditions, once a checker approves it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Section
            title="Offered by"
            hint="Whoever offers a discount funds it; this never changes later."
          >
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
                    label="The bank"
                    hint="For every merchant, or selected ones."
                    disabled={!access.canCreateBank}
                  />
                  <Choice
                    group="owner"
                    value="MERCHANT"
                    label="A merchant"
                    hint="On that merchant's own products."
                    disabled={!access.canCreateMerchant}
                  />
                </RadioGroup>
                {!isBank && (
                  <Select
                    value={form.merchantId}
                    onValueChange={(merchantId) => set({ merchantId, itemIds: [] })}
                  >
                    <SelectTrigger className="w-full sm:w-72" aria-label="Merchant">
                      <SelectValue placeholder="Choose the merchant" />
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
            <Label htmlFor="discount-name">Name</Label>
            <Input
              id="discount-name"
              value={form.name}
              maxLength={100}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. Holiday sale"
            />
            <p className="text-xs text-muted-foreground">Customers see this next to the price.</p>
          </div>

          <Section title="Discount">
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
              <Select
                value={form.type}
                onValueChange={(type) => set({ type: type as DiscountType })}
              >
                <SelectTrigger aria-label="Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(DISCOUNT_TYPE_LABELS) as DiscountType[]).map((type) => (
                    <SelectItem key={type} value={type}>
                      {DISCOUNT_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="relative">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={form.value}
                  onChange={(e) => set({ value: e.target.value })}
                  aria-label="Value"
                  className="pr-12"
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                  {valueSuffix}
                </span>
              </div>
            </div>
            {form.type === 'FIXED_ORDER' ? (
              <p className="text-xs text-muted-foreground">
                Taken once off the items it covers, shared between them.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Label htmlFor="discount-cap" className="font-normal text-muted-foreground">
                  At most, per order (optional)
                </Label>
                <Input
                  id="discount-cap"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={form.maxDiscountAmount}
                  onChange={(e) => set({ maxDiscountAmount: e.target.value })}
                  className="h-8 w-32"
                  placeholder="No limit"
                />
                <span className="text-muted-foreground">ETB</span>
              </div>
            )}
          </Section>

          <Section title="Applies to">
            {isBank && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Merchants</p>
                <RadioGroup
                  value={form.merchantMode}
                  onValueChange={(mode) =>
                    set({ merchantMode: mode as DiscountForm['merchantMode'] })
                  }
                  className="flex flex-wrap gap-4"
                >
                  <Choice group="merchants" value="ALL" label="Every merchant" />
                  <Choice group="merchants" value="SELECTED" label="Selected merchants" />
                </RadioGroup>
                {form.merchantMode === 'SELECTED' && (
                  <RecordPicker
                    multiple
                    source={merchantOptions}
                    value={form.merchantIds}
                    onChange={(merchantIds) => set({ merchantIds })}
                    placeholder="Choose merchants"
                    aria-label="Merchants"
                  />
                )}
              </div>
            )}
            <div className="space-y-2">
              {isBank && <p className="text-xs font-medium text-muted-foreground">Products</p>}
              <RadioGroup
                value={form.productMode}
                onValueChange={(mode) => set({ productMode: mode as DiscountForm['productMode'] })}
                className="flex flex-wrap gap-4"
              >
                <Choice
                  group="products"
                  value="ALL"
                  label={isBank ? 'All products' : 'All its products'}
                />
                <Choice group="products" value="CATEGORIES" label="Categories" />
                <Choice group="products" value="ITEMS" label="Specific items" />
              </RadioGroup>
              {form.productMode === 'CATEGORIES' && (
                <RecordPicker
                  multiple
                  source={categoryOptions}
                  value={form.categoryIds}
                  onChange={(categoryIds) => set({ categoryIds })}
                  placeholder="Choose categories"
                  aria-label="Categories"
                />
              )}
              {form.productMode === 'ITEMS' && (
                <RecordPicker
                  multiple
                  source={itemOptions}
                  value={form.itemIds.filter((id) => itemOptions.some((o) => o.value === id))}
                  onChange={(itemIds) => set({ itemIds })}
                  placeholder={
                    !isBank && !form.merchantId ? 'Choose the merchant first' : 'Choose items'
                  }
                  disabled={!isBank && !form.merchantId}
                  aria-label="Items"
                />
              )}
            </div>
          </Section>

          <Section
            title="Minimum purchase"
            hint="Counted over the order's items this discount covers, at their regular prices."
          >
            <RadioGroup
              value={form.condition}
              onValueChange={(condition) =>
                set({ condition: condition as DiscountForm['condition'] })
              }
              className="grid gap-3"
            >
              <Choice group="minimum" value="NONE" label="No minimum" />
              <div className="flex flex-wrap items-center gap-3">
                <Choice group="minimum" value="QUANTITY" label="Number of items" />
                {form.condition === 'QUANTITY' && (
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    value={form.minQuantity}
                    onChange={(e) => set({ minQuantity: e.target.value })}
                    aria-label="Minimum number of items"
                    className="h-8 w-24"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Choice group="minimum" value="AMOUNT" label="Amount spent" />
                {form.condition === 'AMOUNT' && (
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={form.minAmount}
                      onChange={(e) => set({ minAmount: e.target.value })}
                      aria-label="Minimum amount spent"
                      className="h-8 w-32"
                    />
                    <span className="text-sm text-muted-foreground">ETB</span>
                  </div>
                )}
              </div>
            </RadioGroup>
          </Section>

          <Section title="Dates" hint="Whole days, both included. Leave empty for no limit.">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="discount-start">Starts</Label>
                <Input
                  id="discount-start"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => set({ startDate: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="discount-end">Ends</Label>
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
                <span className="font-medium">Combine with shop discounts</span>
                <span className="block text-xs text-muted-foreground">
                  On: also applies to items a merchant already discounts, on the price after that
                  discount. Off: only to items without a shop discount.
                </span>
              </span>
            </label>
          )}

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4">
            <span className="text-sm">
              <span className="font-medium">Active</span>
              <span className="block text-xs text-muted-foreground">
                Switch off to pause the discount without removing it.
              </span>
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
            Cancel
          </Button>
          <Button onClick={onSave} disabled={submit.isPending}>
            {submit.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Submit for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
