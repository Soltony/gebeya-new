'use client';

import { useLocale, useTranslations } from 'next-intl';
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
  settlementStatusLabel,
  errorMessage,
  formatDateTime,
  formatDay,
  formatEtb,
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
  const locale = useLocale();
  const t = useTranslations('discountSettlements.settlementsTab');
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
              title: t('approvedSettlement', {
                length: result.approved.length,
              }),
              description: t('theyAreOnThe'),
            });
          if (result.refused.length)
            toast({
              title: t('notApproved', { length: result.refused.length }),
              description: result.refused
                .map((r) => `${r.reference ?? r.id}: ${r.reason}`)
                .join(' '),
              variant: 'destructive',
            });
        },
        onError: (error) =>
          toast({
            title: t('notApproved2'),
            description: errorMessage(error, t('pleaseTryAgain')),
            variant: 'destructive',
          }),
      },
    );

  const exportWorkbook = async () => {
    setExporting(true);
    try {
      await downloadSettlements({ status: status === 'ALL' ? undefined : status, search });
    } catch (error) {
      toast({
        title: t('noExport'),
        description: errorMessage(error, t('pleaseTryAgain')),
        variant: 'destructive',
      });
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
                {tab === 'ALL' ? t('all') : settlementStatusLabel(tab, t)}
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
          {status === 'APPROVED' ? t('downloadTheListTo') : t('exportToExcel')}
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
                placeholder={t('settlementMerchantTransferReference')}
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
                {t('approve', {
                  value: chosen.length
                    ? `${chosen.length} (${formatEtb(chosenAmount)})`
                    : t('selectedWord'),
                })}
              </Button>
            ) : null}
          </div>
          {status === 'PENDING_APPROVAL' && access?.approve ? (
            <p className="text-xs text-muted-foreground">{t('checkEachSettlementOpen')}</p>
          ) : null}
          {status === 'APPROVED' && access?.recordPayment ? (
            <p className="text-xs text-muted-foreground">{t('payEachOneFrom')}</p>
          ) : null}

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {status === 'PENDING_APPROVAL' && access?.approve ? (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label={t('selectAll')}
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
                  <TableHead>{t('settlement')}</TableHead>
                  <TableHead>{t('merchant')}</TableHead>
                  <TableHead>{t('ordersUpTo')}</TableHead>
                  <TableHead className="text-right">{t('orders')}</TableHead>
                  <TableHead className="text-right">{t('amount')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('prepared')}</TableHead>
                  <TableHead>{t('paid')}</TableHead>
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
                      {errorMessage(list.error, t('pleaseTryAgain'))}
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                      {status === 'PENDING_APPROVAL'
                        ? t('nothingIsWaitingFor')
                        : status === 'APPROVED'
                          ? t('nothingIsWaitingTo')
                          : t('noSettlements')}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((s) => (
                    <TableRow key={s.id} className="cursor-pointer" onClick={() => onOpen(s.id)}>
                      {status === 'PENDING_APPROVAL' && access?.approve ? (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            aria-label={t('select', { reference: s.reference })}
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
                          {s.accountNumber ?? t('noAccountNumber')}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDay(s.cutoffDate, locale)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {s.orderCount}
                        <div className="text-xs text-muted-foreground">
                          {t('nDiscounts', { count: s.lineCount })}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                        {formatEtb(s.amount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="whitespace-nowrap">
                          {formatDateTime(s.createdAt, locale)}
                        </div>
                        <div className="text-muted-foreground">
                          {s.preparedById === me ? t('you') : (s.preparedByName ?? '—')}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {s.paidOn ? (
                          <>
                            <div className="whitespace-nowrap">{formatDay(s.paidOn, locale)}</div>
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
                {t('settlement2', { total: data.total })}{' '}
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
