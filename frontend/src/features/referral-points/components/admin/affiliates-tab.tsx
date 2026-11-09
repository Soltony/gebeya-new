'use client';

import { Loader2, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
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
import {
  useAddAffiliate,
  useAffiliates,
  useReferredOrders,
  useSetAffiliateStatus,
  useWallets,
} from '../../hooks/use-referral-admin';
import {
  AFFILIATE_SOURCE_LABELS,
  AFFILIATE_STATUS_LABELS,
  errorMessage,
  formatDateTime,
  formatDay,
  formatPoints,
  orderRef,
} from '../../lib/format';
import type { Affiliate, AffiliateSource, AffiliateStatus } from '../../types';
import type { ReportFilters } from './reports-tab';
import {
  AffiliateStatusBadge,
  CommissionStatusBadge,
  Figure,
  Loadable,
  Pager,
  ReferralStatusBadge,
} from './shared';

const PAGE_SIZE = 50;
const ANY = 'ANY';

/** Staff add an agent: a customer account (with a linked bank account) gets a code. */
function AddAgentDialog({
  open,
  onOpenChange,
}: Readonly<{ open: boolean; onOpenChange: (open: boolean) => void }>) {
  const { toast } = useToast();
  const add = useAddAffiliate();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  const submit = () =>
    add.mutate(
      {
        phone: phone.trim(),
        name: name.trim() || undefined,
        code: code.trim() || undefined,
      },
      {
        onSuccess: (affiliate) => {
          toast({
            title: 'Affiliate added',
            description: `${affiliate.name} can now share the code ${affiliate.code}.`,
          });
          setPhone('');
          setName('');
          setCode('');
          onOpenChange(false);
        },
      },
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!add.isPending) onOpenChange(next);
        if (!next) add.reset();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add an agent</DialogTitle>
          <DialogDescription>
            The agent needs a customer account in the app with a linked bank account: their points
            go to that account’s wallet. They follow the same earning rules as every affiliate.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="agent-phone">Phone number of the customer account</Label>
            <Input
              id="agent-phone"
              inputMode="tel"
              placeholder="0911 000 000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-name">Name (optional)</Label>
            <Input
              id="agent-name"
              placeholder="The name on the bank account is used when empty"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-code">Code (optional)</Label>
            <Input
              id="agent-code"
              className="font-mono uppercase"
              placeholder="4–16 letters or digits; generated when empty"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={16}
            />
          </div>
          {add.error ? <p className="text-sm text-destructive">{errorMessage(add.error)}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending || phone.trim().length < 9}>
              {add.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Add agent
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Activate or deactivate an affiliate (immediate and audited; a reason is needed to deactivate). */
function StatusDialog({
  affiliate,
  onOpenChange,
}: Readonly<{ affiliate: Affiliate | null; onOpenChange: (open: boolean) => void }>) {
  const { toast } = useToast();
  const setStatus = useSetAffiliateStatus();
  const [reason, setReason] = useState('');
  if (!affiliate) return null;
  const next: AffiliateStatus = affiliate.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          setReason('');
          setStatus.reset();
        }
        onOpenChange(open);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {next === 'INACTIVE' ? 'Deactivate' : 'Activate'} {affiliate.name}?
          </DialogTitle>
          <DialogDescription>
            {next === 'INACTIVE'
              ? `The code ${affiliate.code} is refused at checkout from now on, and orders already placed with it stop earning. Points already in the wallet stay there.`
              : `The code ${affiliate.code} is accepted at checkout again.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="status-reason">Reason{next === 'ACTIVE' ? ' (optional)' : ''}</Label>
          <Textarea
            id="status-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </div>
        {setStatus.error ? (
          <p className="text-sm text-destructive">{errorMessage(setStatus.error)}</p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={next === 'INACTIVE' ? 'destructive' : 'default'}
            disabled={setStatus.isPending || (next === 'INACTIVE' && reason.trim().length < 3)}
            onClick={() =>
              setStatus.mutate(
                { id: affiliate.id, status: next, reason: reason.trim() || undefined },
                {
                  onSuccess: () => {
                    toast({
                      title: next === 'INACTIVE' ? 'Affiliate deactivated' : 'Affiliate activated',
                    });
                    setReason('');
                    onOpenChange(false);
                  },
                },
              )
            }
          >
            {setStatus.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {next === 'INACTIVE' ? 'Deactivate' : 'Activate'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One affiliate: who, their code and wallet, and their latest referred orders. */
function AffiliateSheet({
  affiliate,
  showPoints,
  onClose,
  onChangeStatus,
  onOpenReport,
}: Readonly<{
  affiliate: Affiliate | null;
  showPoints: boolean;
  onClose: () => void;
  onChangeStatus: (affiliate: Affiliate) => void;
  onOpenReport: (filters: ReportFilters) => void;
}>) {
  const { can } = usePermissions();
  const orders = useReferredOrders(
    { affiliateId: affiliate?.id, page: 1, pageSize: 10 },
    !!affiliate,
  );
  const wallet = useWallets(
    { search: affiliate?.customerId, page: 1, pageSize: 1 },
    !!affiliate && showPoints,
  );
  const balance = wallet.data?.rows.find((w) => w.customerId === affiliate?.customerId);

  return (
    <Sheet open={!!affiliate} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        {affiliate ? (
          <div className="space-y-5">
            <SheetHeader>
              <SheetTitle className="flex flex-wrap items-center gap-2">
                {affiliate.name}
                <AffiliateStatusBadge status={affiliate.status} />
              </SheetTitle>
              <SheetDescription>
                {AFFILIATE_SOURCE_LABELS[affiliate.source]} · joined{' '}
                {formatDay(affiliate.createdAt)}
              </SheetDescription>
            </SheetHeader>

            <div className="grid gap-3 sm:grid-cols-2">
              <Figure label="Code" value={<span className="font-mono">{affiliate.code}</span>} />
              <Figure label="Customer account" value={affiliate.customerId} />
              {showPoints ? (
                <>
                  <Figure
                    label="Points available"
                    tone="success"
                    value={formatPoints(balance?.availablePoints ?? 0)}
                  />
                  <Figure
                    label="Points pending"
                    tone="warning"
                    value={formatPoints(balance?.pendingPoints ?? 0)}
                    note={`${formatPoints(balance?.totalEarned ?? 0)} earned in all`}
                  />
                </>
              ) : null}
            </div>

            {affiliate.statusReason ? (
              <p className="text-sm text-muted-foreground">
                {affiliate.status === 'INACTIVE' ? 'Deactivated' : 'Status changed'}
                {affiliate.statusChangedAt
                  ? ` ${formatDateTime(affiliate.statusChangedAt)}`
                  : ''}: {affiliate.statusReason}
              </p>
            ) : null}

            {can('affiliates:update') ? (
              <Button
                variant={affiliate.status === 'ACTIVE' ? 'outline' : 'default'}
                onClick={() => onChangeStatus(affiliate)}
              >
                {affiliate.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              </Button>
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Latest referred orders</h3>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() =>
                    onOpenReport({
                      affiliateId: affiliate.id,
                      affiliateLabel: `${affiliate.name} (${affiliate.code})`,
                    })
                  }
                >
                  All in Reports
                </Button>
              </div>
              <Loadable query={orders}>
                {orders.data?.rows.length ? (
                  <Table>
                    <TableBody>
                      {orders.data.rows.map((row) => (
                        <TableRow key={row.referralId}>
                          <TableCell className="text-sm">
                            <div className="font-mono">{orderRef(row.orderId)}</div>
                            <div className="text-xs text-muted-foreground">
                              {formatDateTime(row.placedAt)}
                            </div>
                          </TableCell>
                          <TableCell>
                            <ReferralStatusBadge status={row.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            {row.commission ? (
                              <div className="space-y-1">
                                <div className="text-sm font-semibold tabular-nums">
                                  {formatPoints(
                                    row.commission.points - row.commission.reversedPoints,
                                  )}
                                </div>
                                <CommissionStatusBadge status={row.commission.status} />
                              </div>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-sm text-muted-foreground">No orders with this code yet.</p>
                )}
              </Loadable>
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** Customers who registered and agents staff added, with their codes. */
export function AffiliatesTab({
  showPoints,
  onOpenReport,
}: Readonly<{ showPoints: boolean; onOpenReport: (filters: ReportFilters) => void }>) {
  const { can } = usePermissions();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AffiliateStatus | undefined>();
  const [source, setSource] = useState<AffiliateSource | undefined>();
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [changing, setChanging] = useState<Affiliate | null>(null);
  const list = useAffiliates({ status, source, search, page, pageSize: PAGE_SIZE });
  const open = list.data?.rows.find((a) => a.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(searchText.trim() || undefined);
          }}
        >
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="h-9 w-[260px] pl-8"
            placeholder="Name, code or phone"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </form>
        <Select
          value={status ?? ANY}
          onValueChange={(v) => {
            setPage(1);
            setStatus(v === ANY ? undefined : (v as AffiliateStatus));
          }}
        >
          <SelectTrigger className="h-9 w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Any status</SelectItem>
            {(Object.keys(AFFILIATE_STATUS_LABELS) as AffiliateStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {AFFILIATE_STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={source ?? ANY}
          onValueChange={(v) => {
            setPage(1);
            setSource(v === ANY ? undefined : (v as AffiliateSource));
          }}
        >
          <SelectTrigger className="h-9 w-[200px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Customers and agents</SelectItem>
            {(Object.keys(AFFILIATE_SOURCE_LABELS) as AffiliateSource[]).map((s) => (
              <SelectItem key={s} value={s}>
                {AFFILIATE_SOURCE_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {can('affiliates:create') ? (
          <Button className="ml-auto" onClick={() => setAdding(true)}>
            <UserPlus className="mr-1 h-4 w-4" /> Add agent
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="p-0">
          <Loadable query={list}>
            {list.data && list.data.rows.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">
                {search || status || source
                  ? 'No affiliates match.'
                  : 'No affiliates yet. Customers get a code on the Earn page once earning rules are approved; agents are added here.'}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Affiliate</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Account</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Referred orders</TableHead>
                    <TableHead>Joined</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data?.rows.map((a) => (
                    <TableRow key={a.id} className="cursor-pointer" onClick={() => setOpenId(a.id)}>
                      <TableCell>
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {AFFILIATE_SOURCE_LABELS[a.source]}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono">{a.code}</TableCell>
                      <TableCell className="tabular-nums">{a.customerId}</TableCell>
                      <TableCell>
                        <AffiliateStatusBadge status={a.status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {(a.referredOrders ?? 0).toLocaleString('en-US')}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDay(a.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Loadable>
        </CardContent>
      </Card>
      {list.data ? (
        <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
      ) : null}

      <AddAgentDialog open={adding} onOpenChange={setAdding} />
      <AffiliateSheet
        affiliate={open}
        showPoints={showPoints}
        onClose={() => setOpenId(null)}
        onChangeStatus={setChanging}
        onOpenReport={(filters) => {
          setOpenId(null);
          onOpenReport(filters);
        }}
      />
      <StatusDialog affiliate={changing} onOpenChange={(o) => !o && setChanging(null)} />
    </div>
  );
}
