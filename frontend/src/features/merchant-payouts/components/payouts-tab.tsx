'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CheckCheck, Search } from 'lucide-react';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Pager, StatusBadge } from '@/features/discount-settlements/components/shared';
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
import { downloadPayouts, useApprove, usePayouts } from '../hooks/use-payouts';
import { formatDateTime, formatDay, formatEtb, sumOf } from '../lib/format';
import type { Payout, PayoutStatus } from '../types';
import { ButtonIcon, DownloadButton, Rows, useFailure } from './shared';

const PAGE_SIZE = 20;

/** The payouts in one status, or all of them. */
export type PayoutsView = PayoutStatus | 'ALL';
const VIEWS: PayoutsView[] = ['PENDING_APPROVAL', 'APPROVED', 'PAID', 'VOID', 'ALL'];

/** The payouts: approve them, transfer the money, look back. */
export function PayoutsTab({
  view,
  onView,
  sandbox,
  onOpen,
}: Readonly<{
  view: PayoutsView;
  onView: (view: PayoutsView) => void;
  sandbox: boolean;
  onOpen: (id: string) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  const { toast } = useToast();
  const failure = useFailure();
  const me = usePermissions().user?.id;
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const approve = useApprove();
  const filters = { status: view === 'ALL' ? undefined : view, search };
  const list = usePayouts({ ...filters, page, pageSize: PAGE_SIZE });
  const { data } = list;
  const access = data?.access;
  const counts = data?.counts ?? {};
  const countOf = (of: PayoutsView) =>
    of === 'ALL'
      ? Object.values(counts).reduce((sum, c) => sum + c.count, 0)
      : (counts[of]?.count ?? 0);

  const approving = view === 'PENDING_APPROVAL' && !!access?.approve;
  // A checker never approves what they prepared (the server refuses it too).
  const selectable = (p: Payout) => p.status === 'PENDING_APPROVAL' && p.preparedById !== me;
  const rows = data?.items ?? [];
  const candidates = rows.filter(selectable);
  const chosen = candidates.filter((p) => selected.has(p.id));

  const toggle = (id: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const approveChosen = () =>
    approve.mutate(
      chosen.map((p) => p.id),
      {
        onSuccess: ({ approved, refused }) => {
          setSelected(new Set());
          if (approved.length)
            toast({
              title: t('payouts.approvedN', { count: approved.length }),
              description: t('payouts.onTheList'),
            });
          if (refused.length)
            toast({
              title: t('payouts.notApprovedN', { count: refused.length }),
              description: refused.map((r) => `${r.reference ?? r.id}: ${r.reason}`).join(' '),
              variant: 'destructive',
            });
        },
        onError: (error) => failure(t('payouts.notApproved'), error),
      },
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={view}
          onValueChange={(value) => {
            onView(value as PayoutsView);
            setPage(1);
            setSelected(new Set());
          }}
        >
          <TabsList className="h-auto flex-wrap">
            {VIEWS.map((tab) => (
              <TabsTrigger key={tab} value={tab} className="gap-1.5">
                {t(`payouts.view.${tab}`)}
                <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                  {countOf(tab)}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <DownloadButton
          size="sm"
          label={t(view === 'APPROVED' ? 'payouts.downloadToPay' : 'common.exportToExcel')}
          download={() => downloadPayouts(filters)}
        />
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
                aria-label={t('payouts.search')}
                placeholder={t('payouts.search')}
                maxLength={100}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </form>
            {approving ? (
              <Button disabled={!chosen.length || approve.isPending} onClick={approveChosen}>
                <ButtonIcon icon={CheckCheck} busy={approve.isPending} />
                {chosen.length
                  ? t('payouts.approveN', {
                      count: chosen.length,
                      amount: formatEtb(sumOf(chosen)),
                    })
                  : t('payouts.approveSelected')}
              </Button>
            ) : null}
          </div>
          {approving ? (
            <p className="text-xs text-muted-foreground">{t('payouts.checkFirst')}</p>
          ) : null}
          {view === 'APPROVED' && access?.recordTransfer ? (
            <p className="text-xs text-muted-foreground">
              {t(sandbox ? 'payouts.transferTest' : 'payouts.transferFirst')}
            </p>
          ) : null}

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {approving ? (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label={t('payouts.selectAll')}
                        disabled={!candidates.length}
                        checked={candidates.length > 0 && chosen.length === candidates.length}
                        onCheckedChange={(on) =>
                          setSelected(new Set(on === true ? candidates.map((p) => p.id) : []))
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>{t('common.payout')}</TableHead>
                  <TableHead>{t('common.merchant')}</TableHead>
                  <TableHead>{t('payouts.paymentsUpTo')}</TableHead>
                  <TableHead className="text-right">{t('common.payments')}</TableHead>
                  <TableHead className="text-right">{t('common.amount')}</TableHead>
                  <TableHead>{t('common.status')}</TableHead>
                  <TableHead>{t('payouts.prepared')}</TableHead>
                  <TableHead>{t('common.paid')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <Rows
                  query={list}
                  columns={approving ? 9 : 8}
                  none={t(search ? 'payouts.noMatch' : `payouts.none.${view}`)}
                >
                  {rows.map((p) => (
                    <TableRow key={p.id} className="cursor-pointer" onClick={() => onOpen(p.id)}>
                      {approving ? (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            aria-label={t('payouts.select', { reference: p.reference })}
                            disabled={!selectable(p)}
                            checked={selected.has(p.id)}
                            onCheckedChange={(on) => toggle(p.id, on === true)}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell>
                        {/* The click goes on to the row; the button is for the keyboard. */}
                        <button
                          type="button"
                          className="whitespace-nowrap font-mono text-xs hover:underline"
                        >
                          {p.reference}
                        </button>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{p.merchantName}</div>
                        <div className="text-xs text-muted-foreground">
                          {p.accountNumber ?? t('common.noAccountNumber')}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDay(p.cutoffDate, locale)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{p.paymentCount}</TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                        {formatEtb(p.amount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={p.status} />
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="whitespace-nowrap">
                          {formatDateTime(p.createdAt, locale)}
                        </div>
                        <div className="text-muted-foreground">
                          {p.preparedById === me ? t('payouts.you') : (p.preparedByName ?? '—')}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {p.paidOn ? (
                          <>
                            <div className="whitespace-nowrap">{formatDay(p.paidOn, locale)}</div>
                            <div className="font-mono text-muted-foreground">
                              {p.transferReference}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </Rows>
              </TableBody>
            </Table>
          </div>
          {data ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">
                {t('common.nPayouts', { count: data.total })} ·{' '}
                <span className="font-medium text-foreground">{formatEtb(data.amount)}</span>
                {view === 'ALL' && countOf('VOID') > 0 ? ` (${t('payouts.voidNotCounted')})` : null}
              </span>
              <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
