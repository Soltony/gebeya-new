'use client';

/* Moved from gebeya/src/components/admin/manual-repayment/policy-card.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Info, Loader2 } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Switch } from '@/shared/shadcn/switch';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { ALLOCATION_BUCKETS, BUCKET_LABELS } from '@/shared/gebeya/lib/manual-repayment';
import type { Policy } from '@/features/repayments/components/manual-repayment/types';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
/**
 * Bank-policy settings for the module. Read-only unless the signed-in user is a
 * System Admin.
 *
 * The allocation order and the overpayment rule are not settings: both belong to
 * the shared posting engine every repayment channel uses, so they are shown here
 * as facts rather than offered as choices.
 */
export function PolicyCard({
  policy,
  canEdit,
  onSaved,
}: {
  policy: Policy;
  canEdit: boolean;
  onSaved: (policy: Policy) => void;
}) {
  const t = useTranslations('repayments.policyCard');
  const tg = useTranslations('gebeya.labels');
  const { toast } = useToast();
  const [draft, setDraft] = useState<Policy>(policy);
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    setIsSaving(true);
    try {
      const res = await bffFetch('/api/manual-repayments/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          makerApprovalLimit: draft.makerApprovalLimit,
          requireAttachment: draft.requireAttachment,
          notifyCustomer: draft.notifyCustomer,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('thePolicyCouldNot'));
      toast({ title: t('saved'), description: t('theManualRepaymentPolicy') });
      onSaved(data.policy as Policy);
    } catch (e) {
      toast({
        title: t('error'),
        description: String((e as Error)?.message ?? e),
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('repaymentPolicy')}</CardTitle>
        <CardDescription>
          {t('howManualRepaymentsAre')} {canEdit ? t('onlyASystemAdmin') : t('shownReadOnlyAsk')}
        </CardDescription>
      </CardHeader>

      <CardContent className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="limit">{t('makerApprovalLimitEtb')}</Label>
            <Input
              id="limit"
              type="number"
              min="0"
              step="0.01"
              disabled={!canEdit}
              value={draft.makerApprovalLimit ?? ''}
              placeholder={t('noLimit')}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  makerApprovalLimit: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
            <p className="text-xs text-muted-foreground">{t('repaymentsAboveThisAmount')}</p>
          </div>

          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <Label htmlFor="attachment-required">{t('requireAReceipt')}</Label>
              <p className="text-xs text-muted-foreground">{t('everyEntryMustCarry')}</p>
            </div>
            <Switch
              id="attachment-required"
              checked={draft.requireAttachment}
              disabled={!canEdit}
              onCheckedChange={(v) => setDraft({ ...draft, requireAttachment: v })}
            />
          </div>

          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <Label htmlFor="notify">{t('notifyTheCustomer')}</Label>
              <p className="text-xs text-muted-foreground">{t('smsTheCustomerOnce')}</p>
            </div>
            <Switch
              id="notify"
              checked={draft.notifyCustomer}
              disabled={!canEdit}
              onCheckedChange={(v) => setDraft({ ...draft, notifyCustomer: v })}
            />
          </div>
        </div>

        <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Info className="h-4 w-4" />
            {t('fixedByThePosting')}
          </p>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('allocationOrder')}
            </p>
            <p className="mt-1 text-sm">
              {ALLOCATION_BUCKETS.map((b) => tg(`allocationBucket.${b}`)).join(' → ')}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('overpayment')}
            </p>
            <p className="mt-1 text-sm">{t('refusedAnAmountAbove')}</p>
          </div>
          <p className="text-xs text-muted-foreground">{t('manualRepaymentsShareThe')}</p>
        </div>
      </CardContent>

      {canEdit && (
        <CardFooter className="justify-end gap-2">
          <Button variant="ghost" onClick={() => setDraft(policy)} disabled={isSaving}>
            {t('reset')}
          </Button>
          <Button onClick={save} disabled={isSaving}>
            {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('savePolicy')}
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
