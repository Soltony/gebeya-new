'use client';

import { useTranslations } from 'next-intl';
import { Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';

export interface AttributeDraft {
  name: string;
  /** `id` is set on values loaded from the saved item. */
  values: Array<{ id?: string; label: string; priceDelta: string }>;
}

type ValueDraft = AttributeDraft['values'][number];

/**
 * The item's attributes (Size, Color, ...) and their values, each with a price
 * difference from the base price. Values sit in columns, so an attribute with
 * many values (weights 15 to 39) stays compact.
 */
export function AttributesEditor({
  attributes,
  onChange,
}: {
  attributes: AttributeDraft[];
  onChange: (attributes: AttributeDraft[]) => void;
}) {
  const t = useTranslations('marketplace.attributesEditor');
  const updateAttribute = (ai: number, next: Partial<AttributeDraft>) =>
    onChange(attributes.map((a, i) => (i === ai ? { ...a, ...next } : a)));
  const updateValue = (ai: number, vi: number, next: Partial<ValueDraft>) =>
    updateAttribute(ai, {
      values: attributes[ai]!.values.map((v, i) => (i === vi ? { ...v, ...next } : v)),
    });

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">{t('attributes')}</CardTitle>
          <CardDescription>{t('optionsTheCustomerChooses')}</CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() =>
            onChange([...attributes, { name: '', values: [{ label: '', priceDelta: '0' }] }])
          }
        >
          <Plus className="mr-1.5 h-4 w-4" />
          {t('addAttribute')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {attributes.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('noAttributesTheItem')}</p>
        )}
        {attributes.map((attr, ai) => (
          <div key={ai} className="rounded-lg border">
            <div className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-3 py-2">
              <Input
                aria-label={t('attributeName')}
                placeholder={t('attributeNameEG')}
                className="h-9 max-w-xs bg-background font-medium"
                value={attr.name}
                onChange={(e) => updateAttribute(ai, { name: e.target.value })}
              />
              <span className="text-xs text-muted-foreground">
                {t('priceDifferenceInEtb', { count: attr.values.length })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto text-muted-foreground hover:text-destructive"
                onClick={() => onChange(attributes.filter((_, i) => i !== ai))}
              >
                <Trash2 className="mr-1.5 h-4 w-4" />
                {t('remove')}
              </Button>
            </div>
            <div className="p-3">
              <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
                {attr.values.map((v, vi) => (
                  <div key={vi} className="flex items-center gap-1.5">
                    <Input
                      aria-label={t('valueLabel', { name: attr.name || t('attribute'), n: vi + 1 })}
                      placeholder={t('value')}
                      className="h-9 min-w-0 flex-1"
                      value={v.label}
                      onChange={(e) => updateValue(ai, vi, { label: e.target.value })}
                    />
                    <div className="relative w-32 shrink-0">
                      <Input
                        type="number"
                        aria-label={t('priceDifferenceFor', {
                          label: v.label || `value ${vi + 1}`,
                        })}
                        className="h-9 pr-11 text-right tabular-nums"
                        value={v.priceDelta}
                        onChange={(e) => updateValue(ai, vi, { priceDelta: e.target.value })}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                        {t('etb')}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label={t('remove2', { label: v.label || t('value') })}
                      onClick={() =>
                        updateAttribute(ai, { values: attr.values.filter((_, i) => i !== vi) })
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 -ml-2"
                onClick={() =>
                  updateAttribute(ai, { values: [...attr.values, { label: '', priceDelta: '0' }] })
                }
              >
                <Plus className="mr-1.5 h-4 w-4" />
                {t('addValue')}
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** A labelled on/off setting with an explanation, laid out as a selectable tile. */
export function SettingCheckbox({
  id,
  checked,
  onCheckedChange,
  title,
  description,
}: {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  title: string;
  description: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors hover:bg-muted/40 has-[[data-state=checked]]:border-amber-400 has-[[data-state=checked]]:bg-amber-50/50"
    >
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(!!value)}
      />
      <span className="space-y-1">
        <span className="block text-sm font-medium leading-none">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
    </label>
  );
}
