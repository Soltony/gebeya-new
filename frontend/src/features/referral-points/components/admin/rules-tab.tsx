'use client';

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
import { errorMessage, errorProblems, formatDateTime } from '../../lib/format';
import type { ReferralRules } from '../../types';
import { Bullets, Loadable, PendingApproval } from './shared';

/** An optional whole number: empty means no limit. */
function LimitInput({
  id,
  value,
  onChange,
  placeholder = 'No limit',
  step,
}: Readonly<{
  id: string;
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  step?: string;
}>) {
  return (
    <Input
      id={id}
      type="number"
      min={0}
      step={step ?? '1'}
      inputMode="numeric"
      placeholder={placeholder}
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
            title: 'Sent for approval',
            description: `${result.summary.length} change${result.summary.length === 1 ? '' : 's'}; they apply once another person approves them.`,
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
          <p className="text-sm font-medium">Accept referral codes at checkout</p>
          <p className="text-xs text-muted-foreground">
            Orders already placed keep their rules if this is turned off.
          </p>
        </div>
        <Switch checked={rules.enabled} onCheckedChange={(v) => set('enabled', v)} />
      </div>

      <Field label="Purchases that can earn">
        <div className="flex flex-wrap gap-4">
          {(
            [
              ['direct', 'Direct payment'],
              ['bnpl', 'Buy now, pay later'],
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

      <Field
        label="Reward per qualifying order"
        hint="Worked out on what the buyer paid or financed after every discount (merchant, bank and points)."
      >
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
            <RadioGroupItem value="FIXED" /> The same points every order
          </label>
          <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
            <RadioGroupItem value="PER_AMOUNT" /> Points for every 100 ETB
          </label>
        </RadioGroup>
        {rules.reward.type === 'FIXED' ? (
          <Input
            type="number"
            min={1}
            step="1"
            aria-label="Points per order"
            value={rules.reward.points}
            onChange={(e) => set('reward', { type: 'FIXED', points: Number(e.target.value) })}
          />
        ) : (
          <Input
            type="number"
            min={0.01}
            step="0.01"
            aria-label="Points for every 100 ETB"
            value={rules.reward.pointsPer100Etb}
            onChange={(e) =>
              set('reward', { type: 'PER_AMOUNT', pointsPer100Etb: Number(e.target.value) })
            }
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="At least, per order (points)">
          <LimitInput
            id="min-points"
            value={rules.minPointsPerOrder}
            onChange={(v) => set('minPointsPerOrder', v)}
          />
        </Field>
        <Field label="At most, per order (points)">
          <LimitInput
            id="max-points"
            value={rules.maxPointsPerOrder}
            onChange={(v) => set('maxPointsPerOrder', v)}
          />
        </Field>
        <Field label="Minimum amount paid or financed (ETB)" hint="Smaller orders earn nothing.">
          <Input
            type="number"
            min={0}
            step="0.01"
            value={rules.minEligibleAmount}
            onChange={(e) => set('minEligibleAmount', Number(e.target.value))}
          />
        </Field>
        <Field
          label="Return window (days)"
          hint="Points stay pending this long after the order qualifies."
        >
          <Input
            type="number"
            min={0}
            step="1"
            value={rules.holdDays}
            onChange={(e) => set('holdDays', Number(e.target.value))}
          />
        </Field>
        <Field label="Monthly cap per affiliate (points)">
          <LimitInput
            id="monthly-cap"
            value={rules.monthlyCapPoints}
            onChange={(v) => set('monthlyCapPoints', v)}
          />
        </Field>
        <Field
          label="Program budget (points)"
          hint="Points given in all; cancelled ones don’t count."
        >
          <LimitInput
            id="budget"
            value={rules.budgetPoints}
            onChange={(v) => set('budgetPoints', v)}
          />
        </Field>
        <Field label="Orders per code per day">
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
            <p className="text-sm font-medium">Customers get their own code on the Earn page</p>
            <p className="text-xs text-muted-foreground">
              No approval each; these conditions apply.
            </p>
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
            <Field label="Fully repaid loans needed">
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
              Not while a payment is overdue
            </label>
          </div>
        ) : null}
      </div>

      <Field label="Note for the approver (optional)">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </Field>

      {submit.error ? (
        <div className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <p>{errorMessage(submit.error)}</p>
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
          Cancel
        </Button>
        <Button type="submit" disabled={submit.isPending}>
          {submit.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
          Send for approval
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The earning rules in force, their history, and changing them through Approvals. */
export function RulesTab() {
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
                  {data.version ? `Earning rules, version ${data.version}` : 'Earning rules'}
                </CardTitle>
                {data.pendingChange ? <PendingApproval what="A change" /> : null}
                {can('affiliates:update') ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={data.pendingChange}
                    title={
                      data.pendingChange ? 'Approve or reject the waiting change first' : undefined
                    }
                    onClick={() => setEditing(true)}
                  >
                    <Pencil className="mr-1 h-4 w-4" /> Change rules
                  </Button>
                ) : null}
              </div>
              <CardDescription>
                {data.version
                  ? `Approved ${formatDateTime(data.approvedAt)}. Each order keeps the rules it was placed under; caps and the budget follow the rules in force.`
                  : 'Not approved yet: the built-in default is switched off, so codes are not accepted.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Bullets lines={data.description} />
            </CardContent>
          </Card>

          {data.history.length ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">History</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Version</TableHead>
                      <TableHead>Approved</TableHead>
                      <TableHead>Made by</TableHead>
                      <TableHead>Approved by</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.history.map((v) => (
                      <TableRow key={v.version}>
                        <TableCell>{v.version}</TableCell>
                        <TableCell>{formatDateTime(v.createdAt)}</TableCell>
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
                <DialogTitle>Change the earning rules</DialogTitle>
                <DialogDescription>
                  Your change waits in Approvals; it applies to orders placed after another person
                  approves it.
                </DialogDescription>
              </DialogHeader>
              {editing ? <RulesForm initial={data.rules} onDone={() => setEditing(false)} /> : null}
            </DialogContent>
          </Dialog>
        </div>
      ) : null}
    </Loadable>
  );
}
