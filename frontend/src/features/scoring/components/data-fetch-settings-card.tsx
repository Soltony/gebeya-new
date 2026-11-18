'use client';

/* Moved from Loan/src/components/admin/data-fetch-settings-card.tsx (Credit_scoring branch); imports adapted to AppCore, texts in the `scoring` messages. */
import React, { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Loader2, Save } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';

export type DataFetchSettings = {
  statementMonths: number;
  statementRefreshDays: number;
  statementMaxAgeDays: number;
  customerInfoRefreshDays: number;
  updatedAt?: string | null;
};

/**
 * How customer data is fetched: months of statement, how often it is fetched again, how old figures
 * may be, and how often customer info is refreshed. Saved straight away (no approval).
 */
export function DataFetchSettingsCard({
  onSettings,
}: {
  onSettings?: (settings: DataFetchSettings) => void;
}) {
  const locale = useLocale();
  const t = useTranslations('scoring.dataFetch');
  const { toast } = useToast();
  const { canModule } = usePermissions();
  const canUpdate = canModule('scoring-engine', 'update');

  const [form, setForm] = useState<DataFetchSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await bffFetch('/api/settings/data-fetch');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('loadError'));
      setForm(data.settings);
      onSettings?.(data.settings);
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
    // onSettings is only reported upward; re-running on its identity would reload in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast, t]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (field: keyof DataFetchSettings, value: string) =>
    setForm((f) => (f ? { ...f, [field]: value === '' ? ('' as any) : Number(value) } : f));

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const res = await bffFetch('/api/settings/data-fetch', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('saveError'));
      setForm(data.settings);
      onSettings?.(data.settings);
      toast({ title: t('saved'), description: t('savedBody') });
    } catch (e: any) {
      toast({ title: t('notSaved'), description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {!form ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2">
                <Label>{t('history')}</Label>
                <Select
                  value={String(form.statementMonths)}
                  onValueChange={(v) => set('statementMonths', v)}
                  disabled={!canUpdate}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {t('months', { count: m })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('historyHint')}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="df-refresh">{t('refresh')}</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="df-refresh"
                    type="number"
                    min={1}
                    max={90}
                    value={form.statementRefreshDays}
                    onChange={(e) => set('statementRefreshDays', e.target.value)}
                    disabled={!canUpdate}
                  />
                  <span className="text-sm text-muted-foreground">{t('days')}</span>
                </div>
                <p className="text-xs text-muted-foreground">{t('refreshHint')}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="df-maxage">{t('maxAge')}</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="df-maxage"
                    type="number"
                    min={1}
                    max={365}
                    value={form.statementMaxAgeDays}
                    onChange={(e) => set('statementMaxAgeDays', e.target.value)}
                    disabled={!canUpdate}
                  />
                  <span className="text-sm text-muted-foreground">{t('days')}</span>
                </div>
                <p className="text-xs text-muted-foreground">{t('maxAgeHint')}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="df-customer">{t('customer')}</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="df-customer"
                    type="number"
                    min={0}
                    max={365}
                    value={form.customerInfoRefreshDays}
                    onChange={(e) => set('customerInfoRefreshDays', e.target.value)}
                    disabled={!canUpdate}
                  />
                  <span className="text-sm text-muted-foreground">{t('days')}</span>
                </div>
                <p className="text-xs text-muted-foreground">{t('customerHint')}</p>
              </div>
            </div>

            {canUpdate && (
              <div className="flex items-center gap-3">
                <Button onClick={save} disabled={saving}>
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}{' '}
                  {t('save')}
                </Button>
                {form.updatedAt && (
                  <span className="text-xs text-muted-foreground">
                    {t('lastChanged', {
                      date: formatDate(form.updatedAt, locale, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }),
                    })}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
