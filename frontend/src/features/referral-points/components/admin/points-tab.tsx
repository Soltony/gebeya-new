'use client';

import {
  CheckCircle2,
  Loader2,
  Pencil,
  PlusCircle,
  Scale,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Switch } from '@/shared/shadcn/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  useConfigHistory,
  useLedger,
  usePointsOverview,
  useReconcile,
  useSubmitAdjustment,
  useSubmitPointsConfig,
  useWallets,
} from '../../hooks/use-referral-admin';
import {
  ENTRY_TYPE_LABELS,
  errorMessage,
  errorProblems,
  formatCents,
  formatCount,
  formatDateTime,
  formatPoints,
  rateText,
} from '../../lib/format';
import type { EntryType, PointsSettings, ReconciliationReport } from '../../types';
import { Bullets, FilterChip, Figure, Loadable, Pager, PendingApproval, Pill } from './shared';

const PAGE_SIZE = 50;
const ANY = 'ANY';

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

/** The exchange rate and redemption policy, sent to Approvals as a whole. */
function SettingsDialog({
  initial,
  open,
  onOpenChange,
}: Readonly<{ initial: PointsSettings; open: boolean; onOpenChange: (open: boolean) => void }>) {
  const { toast } = useToast();
  const submit = useSubmitPointsConfig();
  const [settings, setSettings] = useState<PointsSettings>(initial);
  const [birr, setBirr] = useState(String(initial.rateBirrCents / 100));
  const [note, setNote] = useState('');
  const problems = errorProblems(submit.error);
  const set = <K extends keyof PointsSettings>(key: K, value: PointsSettings[K]) =>
    setSettings((s) => ({ ...s, [key]: value }));
  const rateBirrCents = Math.round(Number(birr) * 100);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submit.isPending) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change the points settings</DialogTitle>
          <DialogDescription>
            Applies from its approval on. Every redemption keeps the rate it used, so past orders
            never change.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate(
              { config: { ...settings, rateBirrCents }, note: note.trim() || undefined },
              {
                onSuccess: () => {
                  toast({
                    title: 'Sent for approval',
                    description: 'The new settings apply once another person approves them.',
                  });
                  onOpenChange(false);
                },
              },
            );
          }}
        >
          <Field
            label="Exchange rate"
            hint={
              rateBirrCents > 0 && settings.ratePoints > 0
                ? rateText(settings.ratePoints, rateBirrCents)
                : undefined
            }
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                step="1"
                aria-label="Points"
                className="w-32"
                value={settings.ratePoints}
                onChange={(e) => set('ratePoints', Number(e.target.value))}
              />
              <span className="text-sm text-muted-foreground">points =</span>
              <Input
                type="number"
                min={0.01}
                step="0.01"
                aria-label="ETB"
                className="w-32"
                value={birr}
                onChange={(e) => setBirr(e.target.value)}
              />
              <span className="text-sm text-muted-foreground">ETB</span>
            </div>
          </Field>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Customers can pay with points at checkout</p>
              <p className="text-xs text-muted-foreground">Direct payment and pay later alike.</p>
            </div>
            <Switch
              checked={settings.redemptionEnabled}
              onCheckedChange={(v) => set('redemptionEnabled', v)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fewest points per order">
              <Input
                type="number"
                min={1}
                step="1"
                value={settings.minRedemptionPoints}
                onChange={(e) => set('minRedemptionPoints', Number(e.target.value))}
              />
            </Field>
            <Field
              label="Most of an order (%)"
              hint="Pay later always keeps at least 1 ETB and the product’s minimum loan to finance."
            >
              <Input
                type="number"
                min={1}
                max={100}
                step="0.01"
                value={settings.maxRedemptionPercent}
                onChange={(e) => set('maxRedemptionPercent', Number(e.target.value))}
              />
            </Field>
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
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submit.isPending}>
              {submit.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Send for approval
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A manual adjustment: adds or removes points, with a reason, after approval. */
function AdjustmentDialog({
  open,
  onOpenChange,
  phone: initialPhone,
}: Readonly<{ open: boolean; onOpenChange: (open: boolean) => void; phone?: string }>) {
  const { toast } = useToast();
  const submit = useSubmitAdjustment();
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [direction, setDirection] = useState<'ADD' | 'REMOVE'>('ADD');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const n = Number(points);
  const valid =
    phone.trim().length >= 9 && Number.isInteger(n) && n > 0 && reason.trim().length >= 5;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submit.isPending) onOpenChange(next);
        if (!next) submit.reset();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust a customer’s points</DialogTitle>
          <DialogDescription>
            For corrections and goodwill. It waits in Approvals and is posted to the ledger, with
            your reason, once another person approves it.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate(
              { phone: phone.trim(), points: direction === 'ADD' ? n : -n, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast({ title: 'Sent for approval' });
                  setPoints('');
                  setReason('');
                  onOpenChange(false);
                },
              },
            );
          }}
        >
          <Field label="Customer phone number">
            <Input
              inputMode="tel"
              placeholder="0911 000 000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <Select value={direction} onValueChange={(v) => setDirection(v as 'ADD' | 'REMOVE')}>
              <SelectTrigger aria-label="Add or remove">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ADD">Add</SelectItem>
                <SelectItem value="REMOVE">Remove</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="number"
              min={1}
              step="1"
              aria-label="Points"
              placeholder="Points"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
            />
          </div>
          <Field label="Reason" hint="At least 5 characters; the customer doesn’t see it.">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          {submit.error ? (
            <p className="text-sm text-destructive">{errorMessage(submit.error)}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || submit.isPending}>
              {submit.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Send for approval
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReconciliationResult({ report }: Readonly<{ report: ReconciliationReport }>) {
  if (report.ok) {
    return (
      <p className="flex items-center gap-2 text-sm text-emerald-700">
        <CheckCircle2 className="h-4 w-4" /> Everything agrees ({formatDateTime(report.ranAt)}):
        wallets match the ledger, reserved points match open orders, and every redemption matches
        its order’s points discount.
      </p>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      <p className="flex items-center gap-2 font-medium text-destructive">
        <TriangleAlert className="h-4 w-4" /> Differences found ({formatDateTime(report.ranAt)})
      </p>
      <ul className="list-disc space-y-1 pl-5">
        {report.wallets.map((w) => (
          <li key={`w-${w.customerId}`}>
            Wallet {w.customerId}: {w.fields.join(', ')} differ from the ledger
          </li>
        ))}
        {report.reserved.map((r) => (
          <li key={`r-${r.customerId}`}>
            Wallet {r.customerId}: {formatPoints(r.walletReserved)} reserved, open orders hold{' '}
            {formatPoints(r.openRedemptions)}
          </li>
        ))}
        {report.redemptions.map((r) => (
          <li key={`o-${r.orderId}`}>
            Order {r.orderId} ({r.status.toLowerCase()}
            {r.orderStatus ? `, order ${r.orderStatus.toLowerCase()}` : ''}):{' '}
            {r.status === 'RELEASED'
              ? 'points were returned but the order was delivered'
              : `redemption ${formatCents(r.redemptionCents)}, order discount ${formatCents(r.orderDiscountCents)}`}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">Recorded in the audit trail.</p>
    </div>
  );
}

function WalletsList({ onLedger }: Readonly<{ onLedger: (customerId: string) => void }>) {
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [search, setSearch] = useState<string | undefined>();
  const wallets = useWallets({ search, page, pageSize: PAGE_SIZE });

  return (
    <div className="space-y-3">
      <form
        className="relative w-fit"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setSearch(text.trim() || undefined);
        }}
      >
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          className="h-9 w-[240px] pl-8"
          placeholder="Phone number"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      <Card>
        <CardContent className="p-0">
          <Loadable query={wallets}>
            {wallets.data?.rows.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead className="text-right">Available</TableHead>
                    <TableHead className="text-right">Pending</TableHead>
                    <TableHead className="text-right">Reserved</TableHead>
                    <TableHead className="text-right">Earned</TableHead>
                    <TableHead className="text-right">Spent</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {wallets.data.rows.map((w) => (
                    <TableRow key={w.id}>
                      <TableCell className="tabular-nums">{w.customerId}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(w.availablePoints)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(w.pendingPoints)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(w.reservedPoints)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(w.totalEarned)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(w.totalRedeemed)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="link" size="sm" onClick={() => onLedger(w.customerId)}>
                          Ledger
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="p-6 text-sm text-muted-foreground">
                {search
                  ? 'No wallet matches.'
                  : 'No wallets yet: one opens with a customer’s first points.'}
              </p>
            )}
          </Loadable>
        </CardContent>
      </Card>
      {wallets.data ? (
        <Pager page={page} pageSize={PAGE_SIZE} total={wallets.data.total} onPage={setPage} />
      ) : null}
    </div>
  );
}

function LedgerList({
  customerId,
  onCustomer,
}: Readonly<{ customerId?: string; onCustomer: (customerId?: string) => void }>) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState<EntryType | undefined>();
  const [text, setText] = useState('');
  const [search, setSearch] = useState<string | undefined>();
  const ledger = useLedger({ customerId, type, search, page, pageSize: PAGE_SIZE });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(text.trim() || undefined);
          }}
        >
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="h-9 w-[260px] pl-8"
            placeholder="Reference, order or note"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </form>
        <Select
          value={type ?? ANY}
          onValueChange={(v) => {
            setPage(1);
            setType(v === ANY ? undefined : (v as EntryType));
          }}
        >
          <SelectTrigger className="h-9 w-[220px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Every entry type</SelectItem>
            {(Object.keys(ENTRY_TYPE_LABELS) as EntryType[]).map((t) => (
              <SelectItem key={t} value={t}>
                {ENTRY_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {customerId ? (
          <FilterChip
            label={`Wallet ${customerId}`}
            onClear={() => {
              setPage(1);
              onCustomer(undefined);
            }}
          />
        ) : null}
      </div>
      <Card>
        <CardContent className="p-0">
          <Loadable query={ledger}>
            {ledger.data?.rows.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Entry</TableHead>
                    <TableHead className="text-right">Points</TableHead>
                    <TableHead className="text-right">Available after</TableHead>
                    <TableHead>Source</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledger.data.rows.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDateTime(t.createdAt)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{t.reference}</TableCell>
                      <TableCell>
                        <div className="text-sm">{ENTRY_TYPE_LABELS[t.type]}</div>
                        {t.note ? (
                          <div className="max-w-[260px] text-xs text-muted-foreground">
                            {t.note}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(t.points)}
                        {t.birrCents != null ? (
                          <div className="text-xs text-muted-foreground">
                            {formatCents(t.birrCents)}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(t.availableAfter)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {t.sourceType === 'ORDER'
                          ? `Order ${t.sourceId}`
                          : t.sourceType === 'REFERRAL_COMMISSION'
                            ? 'Referral reward'
                            : 'Adjustment'}
                        {t.approvedById ? ` · approved by ${t.approvedById}` : ''}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="p-6 text-sm text-muted-foreground">No ledger entries match.</p>
            )}
          </Loadable>
        </CardContent>
      </Card>
      {ledger.data ? (
        <Pager page={page} pageSize={PAGE_SIZE} total={ledger.data.total} onPage={setPage} />
      ) : null}
    </div>
  );
}

/** Points & Rewards: the rate and policy, what customers hold, the ledger, adjustments, checks. */
export function PointsTab() {
  const { can } = usePermissions();
  const overview = usePointsOverview();
  const history = useConfigHistory();
  const reconcile = useReconcile();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [section, setSection] = useState<'wallets' | 'ledger' | 'history'>('wallets');
  const [ledgerCustomer, setLedgerCustomer] = useState<string | undefined>();
  const data = overview.data;

  return (
    <Loadable query={overview}>
      {data ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  {rateText(data.config.settings.ratePoints, data.config.settings.rateBirrCents)}
                </CardTitle>
                <Pill
                  className={
                    data.config.settings.redemptionEnabled
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-stone-300 bg-stone-50 text-stone-600'
                  }
                >
                  {data.config.settings.redemptionEnabled ? 'Redemption on' : 'Redemption off'}
                </Pill>
                {data.config.pendingChange ? <PendingApproval what="A settings change" /> : null}
                {can('points:update') ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={data.config.pendingChange}
                    title={
                      data.config.pendingChange
                        ? 'Approve or reject the waiting change first'
                        : undefined
                    }
                    onClick={() => setEditing(true)}
                  >
                    <Pencil className="mr-1 h-4 w-4" /> Change settings
                  </Button>
                ) : null}
              </div>
              <CardDescription>
                {data.config.version
                  ? `Version ${data.config.version}, approved ${formatDateTime(data.config.approvedAt)}. The one rate for the whole bank, for every loyalty activity.`
                  : 'Built-in default: redemption is off until settings are approved.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Bullets lines={data.config.description} />
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Figure
              label="Available to spend"
              tone="primary"
              value={formatPoints(data.totals.availablePoints)}
              note={`${formatCents(data.liability.availableCents)} at today’s rate`}
            />
            <Figure
              label="Pending"
              tone="warning"
              value={formatPoints(data.totals.pendingPoints)}
              note={`${formatCents(data.liability.pendingCents)} once released`}
            />
            <Figure
              label="Reserved for open orders"
              value={formatPoints(data.totals.reservedPoints)}
              note={formatCents(data.liability.reservedCents)}
            />
            <Figure
              label="Spent at checkout"
              tone="success"
              value={formatPoints(data.totals.totalRedeemed)}
              note={`${formatCount(data.totals.wallets)} wallets · ${formatPoints(data.totals.totalEarned)} earned in all`}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {can('points:update') ? (
              <Button variant="outline" onClick={() => setAdjusting(true)}>
                <PlusCircle className="mr-1 h-4 w-4" /> Adjust points
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => reconcile.mutate()}
              disabled={reconcile.isPending}
            >
              {reconcile.isPending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Scale className="mr-1 h-4 w-4" />
              )}
              Run reconciliation
            </Button>
          </div>
          {reconcile.data ? (
            <Card>
              <CardContent className="p-4">
                <ReconciliationResult report={reconcile.data} />
              </CardContent>
            </Card>
          ) : null}
          {reconcile.error ? (
            <p className="text-sm text-destructive">{errorMessage(reconcile.error)}</p>
          ) : null}

          <Tabs value={section} onValueChange={(v) => setSection(v as typeof section)}>
            <TabsList>
              <TabsTrigger value="wallets">Wallets</TabsTrigger>
              <TabsTrigger value="ledger">Ledger</TabsTrigger>
              <TabsTrigger value="history">Settings history</TabsTrigger>
            </TabsList>
            <TabsContent value="wallets" className="mt-3">
              <WalletsList
                onLedger={(customerId) => {
                  setLedgerCustomer(customerId);
                  setSection('ledger');
                }}
              />
            </TabsContent>
            <TabsContent value="ledger" className="mt-3">
              <LedgerList
                key={ledgerCustomer ?? 'all'}
                customerId={ledgerCustomer}
                onCustomer={setLedgerCustomer}
              />
            </TabsContent>
            <TabsContent value="history" className="mt-3">
              <Card>
                <CardContent className="p-0">
                  <Loadable query={history}>
                    {history.data?.length ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Version</TableHead>
                            <TableHead>Rate</TableHead>
                            <TableHead>Redemption</TableHead>
                            <TableHead>Approved</TableHead>
                            <TableHead>Made / approved by</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {history.data.map((v) => (
                            <TableRow key={v.version}>
                              <TableCell>{v.version}</TableCell>
                              <TableCell>
                                {rateText(v.config.ratePoints, v.config.rateBirrCents)}
                              </TableCell>
                              <TableCell className="text-sm">
                                {v.config.redemptionEnabled
                                  ? `On · ${formatPoints(v.config.minRedemptionPoints)} min · up to ${v.config.maxRedemptionPercent}%`
                                  : 'Off'}
                              </TableCell>
                              <TableCell>{formatDateTime(v.createdAt)}</TableCell>
                              <TableCell className="text-sm">
                                {v.createdById ?? '—'} / {v.approvedById ?? '—'}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="p-6 text-sm text-muted-foreground">No settings approved yet.</p>
                    )}
                  </Loadable>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          {editing ? (
            <SettingsDialog
              initial={data.config.settings}
              open={editing}
              onOpenChange={setEditing}
            />
          ) : null}
          {adjusting ? <AdjustmentDialog open={adjusting} onOpenChange={setAdjusting} /> : null}
        </div>
      ) : null}
    </Loadable>
  );
}
