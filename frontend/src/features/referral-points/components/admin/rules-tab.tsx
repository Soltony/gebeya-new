'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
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
import { Switch } from '@/shared/shadcn/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useRules, useSubmitRules } from '../../hooks/use-referral-admin';
import { describeRules } from '../../lib/describe';
import { errorMessage, errorProblems, formatDateTime } from '../../lib/format';
import type { ReferralRules } from '../../types';
import { Bullets, Loadable, PendingApproval } from './shared';

/** An optional whole number: empty means no limit. */
function LimitInput({
  id,
  value,
  onChange,
  placeholder,
  step,
}: Readonly<{
  id: string;
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  step?: string;
}>) {
  const t = useTranslations('referralPoints.rulesTab');
  return (
    <Input
      id={id}
      type="number"
      min={0}
      step={step ?? '1'}
      inputMode="numeric"
      placeholder={placeholder ?? t('noLimit')}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    />
  );
}

function Field({
  label,
  hint,
  children,
}: Readonly<{ label: string; hint?: string; children: ReactNode }>) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** The earning rules as a form; sent to Approvals as a whole. */
function RulesForm({ initial, onDone }: Readonly<{ initial: ReferralRules; onDone: () => void }>) {
  const te = useTranslations('errors');
  const t = useTranslations('referralPoints.rulesTab');
  const { toast } = useToast();
  const submit = useSubmitRules();
  const [rules, setRules] = useState<ReferralRules>(initial);
  const [note, setNote] = useState('');
  const set = <K extends keyof ReferralRules>(key: K, value: ReferralRules[K]) =>
    setRules((r) => ({ ...r, [key]: value }));
  const problems = errorProblems(submit.error);

  const send = () =>
    submit.mutate(
      { config: rules, note: note.trim() || undefined },
      {
        onSuccess: (result) => {
          toast({
            title: t('sentForApproval'),
            description: t('changeTheyApplyOnce', {
              length: result.summary.length,
            }),
          });
          onDone();
        },
      },
    );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="flex items-center justify-between rounded-lg border p-3">
        <div>
          <p className="text-sm font-medium">{t('acceptReferralCodesAt')}</p>
          <p className="text-xs text-muted-foreground">{t('ordersAlreadyPlacedKeep')}</p>
        </div>
        <Switch checked={rules.enabled} onCheckedChange={(v) => set('enabled', v)} />
      </div>

      <Field label={t('purchasesThatCanEarn')}>
        <div className="flex flex-wrap gap-4">
          {(
            [
              ['direct', t('directPayment')],
              ['bnpl', t('buyNowPayLater')],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={rules.paymentTypes[key]}
                onCheckedChange={(v) =>
                  set('paymentTypes', { ...rules.paymentTypes, [key]: v === true })
                }
              />
              {label}
            </label>
          ))}
        </div>
      </Field>

      <Field label={t('rewardPerQualifyingOrder')} hint={t('workedOutOnWhat')}>
        <RadioGroup
          value={rules.reward.type}
          onValueChange={(type) =>
            set(
              'reward',
              type === 'FIXED'
                ? {
                    type: 'FIXED',
                    points: rules.reward.type === 'FIXED' ? rules.reward.points : 100,
                  }
                : {
                    type: 'PER_AMOUNT',
                    pointsPer100Etb:
                      rules.reward.type === 'PER_AMOUNT' ? rules.reward.pointsPer100Etb : 10,
                  },
            )
          }
          className="grid gap-2 sm:grid-cols-2"
        >
          <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
            <RadioGroupItem value="FIXED" /> {t('theSamePointsEvery')}
          </label>
          <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
            <RadioGroupItem value="PER_AMOUNT" /> {t('pointsForEvery100')}
          </label>
        </RadioGroup>
        {rules.reward.type === 'FIXED' ? (
          <Input
            type="number"
            min={1}
            step="1"
            aria-label={t('pointsPerOrder')}
            value={rules.reward.points}
            onChange={(e) => set('reward', { type: 'FIXED', points: Number(e.target.value) })}
          />
        ) : (
          <Input
            type="number"
            min={0.01}
            step="0.01"
            aria-label={t('pointsForEvery100')}
            value={rules.reward.pointsPer100Etb}
            onChange={(e) =>
              set('reward', { type: 'PER_AMOUNT', pointsPer100Etb: Number(e.target.value) })
            }
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('atLeastPerOrder')}>
          <LimitInput
            id="min-points"
            value={rules.minPointsPerOrder}
            onChange={(v) => set('minPointsPerOrder', v)}
          />
        </Field>
        <Field label={t('atMostPerOrder')}>
          <LimitInput
            id="max-points"
            value={rules.maxPointsPerOrder}
            onChange={(v) => set('maxPointsPerOrder', v)}
          />
        </Field>
        <Field label={t('minimumAmountPaidOr')} hint={t('smallerOrdersEarnNothing')}>
          <Input
            type="number"
            min={0}
            step="0.01"
            value={rules.minEligibleAmount}
            onChange={(e) => set('minEligibleAmount', Number(e.target.value))}
          />
        </Field>
        <Field label={t('returnWindowDays')} hint={t('pointsStayPendingThis')}>
          <Input
            type="number"
            min={0}
            step="1"
            value={rules.holdDays}
            onChange={(e) => set('holdDays', Number(e.target.value))}
          />
        </Field>
        <Field label={t('monthlyCapPerAffiliate')}>
          <LimitInput
            id="monthly-cap"
            value={rules.monthlyCapPoints}
            onChange={(v) => set('monthlyCapPoints', v)}
          />
        </Field>
        <Field label={t('programBudgetPoints')} hint={t('pointsGivenInAll')}>
          <LimitInput
            id="budget"
            value={rules.budgetPoints}
            onChange={(v) => set('budgetPoints', v)}
          />
        </Field>
        <Field label={t('ordersPerCodePer')}>
          <LimitInput
            id="daily-orders"
            value={rules.maxReferredOrdersPerAffiliatePerDay}
            onChange={(v) => set('maxReferredOrdersPerAffiliatePerDay', v)}
          />
        </Field>
      </div>

      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">{t('customersGetTheirOwn')}</p>
            <p className="text-xs text-muted-foreground">{t('noApprovalEachThese')}</p>
          </div>
          <Switch
            checked={rules.selfRegistration.enabled}
            onCheckedChange={(v) =>
              set('selfRegistration', { ...rules.selfRegistration, enabled: v })
            }
          />
        </div>
        {rules.selfRegistration.enabled ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('fullyRepaidLoansNeeded')}>
              <Input
                type="number"
                min={0}
                step="1"
                value={rules.selfRegistration.minRepaidLoans}
                onChange={(e) =>
                  set('selfRegistration', {
                    ...rules.selfRegistration,
                    minRepaidLoans: Number(e.target.value),
                  })
                }
              />
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Checkbox
                checked={rules.selfRegistration.blockIfOverdue}
                onCheckedChange={(v) =>
                  set('selfRegistration', { ...rules.selfRegistration, blockIfOverdue: v === true })
                }
              />
              {t('notWhileAPayment')}
            </label>
          </div>
        ) : null}
      </div>

      <Field label={t('noteForTheApprover')}>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </Field>

      {submit.error ? (
        <div className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <p>{errorMessage(submit.error, te('generic'))}</p>
          {problems.length ? (
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={submit.isPending}>
          {submit.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
          {t('sendForApproval')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The earning rules in force, their history, and changing them through Approvals. */
export function RulesTab() {
  const td = useTranslations('referralPoints.describe');
  const locale = useLocale();
  const t = useTranslations('referralPoints.rulesTab');
  const { can } = usePermissions();
  const rules = useRules();
  const [editing, setEditing] = useState(false);
  const data = rules.data;

  return (
    <Loadable query={rules}>
      {data ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  {data.version
                    ? t('earningRulesVersion', { version: data.version })
                    : t('earningRules')}
                </CardTitle>
                {data.pendingChange ? <PendingApproval what={t('aChange')} /> : null}
                {can('affiliates:update') ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={data.pendingChange}
                    title={data.pendingChange ? t('approveOrRejectThe') : undefined}
                    onClick={() => setEditing(true)}
                  >
                    <Pencil className="mr-1 h-4 w-4" /> {t('changeRules')}
                  </Button>
                ) : null}
              </div>
              <CardDescription>
                {data.version
                  ? t('approvedEachOrderKeeps', {
                      approvedAt: formatDateTime(data.approvedAt, locale),
                    })
                  : t('notApprovedYetThe')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Bullets lines={describeRules(data.rules, td)} />
            </CardContent>
          </Card>

          {data.history.length ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{t('history')}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('version')}</TableHead>
                      <TableHead>{t('approved')}</TableHead>
                      <TableHead>{t('madeBy')}</TableHead>
                      <TableHead>{t('approvedBy')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.history.map((v) => (
                      <TableRow key={v.version}>
                        <TableCell>{v.version}</TableCell>
                        <TableCell>{formatDateTime(v.createdAt, locale)}</TableCell>
                        <TableCell className="text-sm">{v.createdById ?? '—'}</TableCell>
                        <TableCell className="text-sm">{v.approvedById ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}

          <Dialog open={editing} onOpenChange={setEditing}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>{t('changeTheEarningRules')}</DialogTitle>
                <DialogDescription>{t('yourChangeWaitsIn')}</DialogDescription>
              </DialogHeader>
              {editing ? <RulesForm initial={data.rules} onDone={() => setEditing(false)} /> : null}
            </DialogContent>
          </Dialog>
        </div>
      ) : null}
    </Loadable>
  );
}
