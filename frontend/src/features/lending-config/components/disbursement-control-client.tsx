'use client';

/* Moved from gebeya/src/app/admin/disbursement-control/client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import * as React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Switch } from '@/shared/shadcn/switch';
import { Label } from '@/shared/shadcn/label';
import { useToast } from '@/shared/gebeya/hooks/use-toast';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
export function DisbursementControlClient({ initialEnabled }: { initialEnabled: boolean }) {
  const t = useTranslations('lendingConfig.disbursementControlClient');
  const { toast } = useToast();
  const [enabled, setEnabled] = React.useState(initialEnabled);
  const [saving, setSaving] = React.useState(false);

  const onToggle = async (next: boolean) => {
    setEnabled(next);
    setSaving(true);

    try {
      const res = await bffFetch('/api/settings/disbursement-control', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEnabled(!next);
        toast({
          title: t('updateFailed'),
          description: data?.error ? String(data.error) : t('failedToUpdateDisbursement'),
          variant: 'destructive',
        });
        return;
      }

      toast({
        title: next ? t('disbursementsEnabled2') : t('disbursementsDisabled'),
        description: next ? t('allDisbursementEndpointsAre') : t('allDisbursementEndpointsAre2'),
      });
    } catch (e: any) {
      setEnabled(!next);
      toast({
        title: t('networkError'),
        description: String(e?.message ?? e),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('disbursementControl')}</CardTitle>
          <CardDescription>{t('toggleToStopAll')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-6">
            <div className="space-y-1">
              <Label htmlFor="disbursements-enabled">{t('disbursementsEnabled')}</Label>
              <div className="text-sm text-muted-foreground">
                {enabled ? t('enabled') : t('disabled')}
                {saving ? ' (saving...)' : ''}
              </div>
            </div>
            <Switch
              id="disbursements-enabled"
              checked={enabled}
              onCheckedChange={onToggle}
              disabled={saving}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
