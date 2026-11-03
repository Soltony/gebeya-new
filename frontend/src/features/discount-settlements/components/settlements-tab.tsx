'use client';

import { CheckCheck, Download, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Tabs, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { downloadSettlements, useApprove, useSettlements } from '../hooks/use-settlements';
import {
  SETTLEMENT_STATUS_LABELS,
  errorMessage,
  formatDateTime,
  formatDay,
  formatEtb,
  plural,
} from '../lib/format';
import type { Settlement, SettlementStatus } from '../types';
import { Pager, StatusBadge } from './shared';

const PAGE_SIZE = 20;
const TABS: Array<SettlementStatus | 'ALL'> = [
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
  'VOID',
  'ALL',
];

/** The settlements: approve, pay and look back. */
export function SettlementsTab({
  status,
  onStatus,
  onOpen,
}: Readonly<{
  status: SettlementStatus | 'ALL';
  onStatus: (status: SettlementStatus | 'ALL') => void;
  onOpen: (id: string) => void;
}>) {
  const { toast } = useToast();
  const me = usePermissions().user?.id;
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const approve = useApprove();
  const list = useSettlements({
    status: status === 'ALL' ? undefined : status,
    search,
    page,
    pageSize: PAGE_SIZE,
  });
  const data = list.data;
  const access = data?.access;
  const counts = data?.counts ?? {};
  const all = Object.values(counts).reduce((sum, c) => sum + (c?.count ?? 0), 0);
  // A checker never approves what they prepared (the server refuses it too).
  const selectable = (s: Settlement) =>
    status === 'PENDING_APPROVAL' &&
    !!access?.approve &&
    s.status === 'PENDING_APPROVAL' &&
    s.preparedById !== me;
  const rows = data?.items ?? [];
  const chosen = rows.filter((s) => selected.has(s.id));
  const chosenAmount = chosen.reduce((sum, s) => sum + Math.round(s.amount * 100), 0) / 100;

  const toggle = (id: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const approveChosen = () =>
    approve.mutate(
      chosen.map((s) => s.id),
      {
        onSuccess: (result) => {
          setSelected(new Set());
          if (result.approved.length)
            toast({
              title: `Approved ${result.approved.length} settlement${result.approved.length === 1 ? '' : 's'}`,
              description: 'They are on the list to pay (Approved, to pay).',
            });
          if (result.refused.length)
            toast({
              title: `${result.refused.length} not approved`,
              description: result.refused
                .map((r) => `${r.reference ?? r.id}: ${r.reason}`)
                .join(' '),
              variant: 'destructive',
            });
        },
        onError: (error) =>
          toast({
            title: 'Not approved',
            description: errorMessage(error),
            variant: 'destructive',
          }),
      },
    );

  const exportWorkbook = async () => {
    setExporting(true);
    try {
      await downloadSettlements({ status: status === 'ALL' ? undefined : status, search });
    } catch (error) {
      toast({ title: 'No export', description: errorMessage(error), variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={status}
          onValueChange={(value) => {
            onStatus(value as SettlementStatus | 'ALL');
            setPage(1);
            setSelected(new Set());
          }}
        >
          <TabsList className="h-auto flex-wrap">
            {TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab} className="gap-1.5">
                {tab === 'ALL' ? 'All' : SETTLEMENT_STATUS_LABELS[tab]}
                <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                  {tab === 'ALL' ? all : (counts[tab]?.count ?? 0)}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button variant="outline" size="sm" onClick={exportWorkbook} disabled={exporting}>
          {exporting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-1 h-4 w-4" />
          )}
          {status === 'APPROVED' ? 'Download the list to pay' : 'Export to Excel'}
        </Button>
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <form
              className="relative min-w-[240px] flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                setSearch(text.trim());
                setPage(1);
              }}
            >
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Settlement, merchant, transfer reference or account"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </form>
            {status === 'PENDING_APPROVAL' && access?.approve ? (
              <Button disabled={!chosen.length || approve.isPending} onClick={approveChosen}>
                {approve.isPending ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCheck className="mr-1 h-4 w-4" />
                )}
                Approve{' '}
                {chosen.length ? `${chosen.length} (${formatEtb(chosenAmount)})` : 'selected'}
              </Button>
            ) : null}
          </div>
          {status === 'PENDING_APPROVAL' && access?.approve ? (
            <p className="text-xs text-muted-foreground">
              Check each settlement (open it to see its orders), then approve. You can’t approve the
              ones you prepared.
            </p>
          ) : null}
          {status === 'APPROVED' && access?.recordPayment ? (
            <p className="text-xs text-muted-foreground">
              Pay each one from core banking into the account shown, then open it and record the
              transfer reference.
            </p>
          ) : null}

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {status === 'PENDING_APPROVAL' && access?.approve ? (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Select all"
                        checked={
                          rows.some(selectable) &&
                          rows.filter(selectable).every((s) => selected.has(s.id))
                        }
                        onCheckedChange={(on) =>
                          setSelected(
                            on === true
                              ? new Set(rows.filter(selectable).map((s) => s.id))
                              : new Set(),
                          )
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>Settlement</TableHead>
                  <TableHead>Merchant</TableHead>
                  <TableHead>Orders up to</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Prepared</TableHead>
                  <TableHead>Paid</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ) : list.isError ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-destructive">
                      {errorMessage(list.error)}
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                      {status === 'PENDING_APPROVAL'
                        ? 'Nothing is waiting for approval.'
                        : status === 'APPROVED'
                          ? 'Nothing is waiting to be paid.'
                          : 'No settlements.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((s) => (
                    <TableRow key={s.id} className="cursor-pointer" onClick={() => onOpen(s.id)}>
                      {status === 'PENDING_APPROVAL' && access?.approve ? (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            aria-label={`Select ${s.reference}`}
                            disabled={!selectable(s)}
                            checked={selected.has(s.id)}
                            onCheckedChange={(on) => toggle(s.id, on === true)}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell className="font-mono text-xs">{s.reference}</TableCell>
                      <TableCell>
                        <div className="font-medium">{s.merchantName}</div>
                        <div className="text-xs text-muted-foreground">
                          {s.accountNumber ?? 'No account number'}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDay(s.cutoffDate)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {s.orderCount}
                        <div className="text-xs text-muted-foreground">
                          {plural(s.lineCount, 'discount')}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                        {formatEtb(s.amount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="whitespace-nowrap">{formatDateTime(s.createdAt)}</div>
                        <div className="text-muted-foreground">
                          {s.preparedById === me ? 'You' : (s.preparedByName ?? '—')}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {s.paidOn ? (
                          <>
                            <div className="whitespace-nowrap">{formatDay(s.paidOn)}</div>
                            <div className="font-mono text-muted-foreground">
                              {s.paymentReference}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {data ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">
                {data.total} settlement{data.total === 1 ? '' : 's'} ·{' '}
                <span className="font-medium text-foreground">{formatEtb(data.amount)}</span>
              </span>
              <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
