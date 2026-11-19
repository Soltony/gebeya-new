'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import * as ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { FileSpreadsheet, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  fetchAllReferredOrders,
  useReferredOrders,
  type Period,
} from '../../hooks/use-referral-admin';
import {
  REFERRAL_STATUS_LABELS,
  addisDay,
  errorMessage,
  formatCents,
  formatDateTime,
  formatDay,
  formatPoints,
  orderRef,
  paymentTypeLabel,
  codeLabel,
  type LabelTranslator,
} from '../../lib/format';
import type { ReferralStatus, ReferredOrder } from '../../types';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import {
  CommissionStatusBadge,
  EarningsJobNote,
  FilterChip,
  Loadable,
  Pager,
  PeriodFilter,
  ReferralStatusBadge,
  RunEarningsButton,
  WaitingNote,
} from './shared';

const PAGE_SIZE = 50;
const ANY = 'ANY';

export interface ReportFilters extends Period {
  status?: ReferralStatus;
  affiliateId?: string;
  /** How the chosen affiliate reads in the filter chip. */
  affiliateLabel?: string;
  search?: string;
}

/** Net points of a referred order (null before it earns). */
const netPoints = (row: ReferredOrder) =>
  row.commission ? row.commission.points - row.commission.reversedPoints : null;

async function exportToExcel(
  rows: ReferredOrder[],
  filters: ReportFilters,
  t: Translate,
  tLabels: LabelTranslator,
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(t('sheetName'));
  ws.columns = [
    { header: t('col.placed'), key: 'placed', width: 20 },
    { header: t('col.order'), key: 'order', width: 12 },
    { header: t('col.orderId'), key: 'orderId', width: 28 },
    { header: t('col.code'), key: 'code', width: 12 },
    { header: t('col.affiliate'), key: 'affiliate', width: 26 },
    { header: t('col.buyer'), key: 'buyer', width: 16 },
    { header: t('col.payment'), key: 'payment', width: 16 },
    { header: t('col.orderStatus'), key: 'orderStatus', width: 22 },
    { header: t('col.referral'), key: 'referral', width: 22 },
    { header: t('col.reason'), key: 'reason', width: 36 },
    { header: t('col.eligible'), key: 'eligible', width: 20 },
    { header: t('col.points'), key: 'points', width: 10 },
    { header: t('col.pointsStatus'), key: 'pointsStatus', width: 22 },
    { header: t('col.availableOn'), key: 'availableOn', width: 16 },
    { header: t('col.ruleVersion'), key: 'ruleVersion', width: 12 },
  ];
  for (const row of rows) {
    ws.addRow({
      placed: formatDateTime(row.placedAt),
      order: orderRef(row.orderId),
      orderId: row.orderId,
      code: row.codeUsed,
      affiliate: row.affiliate.name,
      buyer: row.customerId,
      payment: paymentTypeLabel(row.paymentType, tLabels),
      orderStatus: row.order?.status ?? t('removed'),
      referral: codeLabel(tLabels, 'referralStatus', row.status),
      reason:
        row.commission?.reason ??
        row.statusReason ??
        (row.status === 'ATTRIBUTED' && row.waitingFor
          ? codeLabel(tLabels, 'waitingFor', row.waitingFor)
          : ''),
      eligible: row.commission ? row.commission.eligibleCents / 100 : null,
      points: netPoints(row),
      pointsStatus: row.commission
        ? codeLabel(tLabels, 'commissionStatus', row.commission.status)
        : '',
      availableOn: row.commission?.status === 'PENDING' ? formatDay(row.commission.holdUntil) : '',
      ruleVersion: row.ruleVersion,
    });
  }
  ws.getRow(1).font = { bold: true };
  ws.getColumn('eligible').numFmt = '#,##0.00';
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const period = [filters.from, filters.to].filter(Boolean).join('_to_') || 'all_time';
  saveAs(
    new Blob([await wb.xlsx.writeBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `Referred_orders_${period}.xlsx`,
  );
}

/** Every order that carried a referral code, with where it stands and its points. */
export function ReportsTab({
  filters,
  onFilters,
}: Readonly<{ filters: ReportFilters; onFilters: (filters: ReportFilters) => void }>) {
  const locale = useLocale();
  const te = useTranslations('errors');
  const tLabels = useTranslations('referralPoints.labels');
  const t = useTranslations('referralPoints.reportsTab');
  const { toast } = useToast();
  const { can } = usePermissions();
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState(filters.search ?? '');
  const [exporting, setExporting] = useState(false);
  const { affiliateLabel, ...query } = filters;
  const orders = useReferredOrders({ ...query, page, pageSize: PAGE_SIZE });

  const update = (next: ReportFilters) => {
    setPage(1);
    onFilters(next);
  };

  const runExport = async () => {
    setExporting(true);
    try {
      const { rows, total } = await fetchAllReferredOrders(query);
      await exportToExcel(rows, filters, t, tLabels);
      if (rows.length < total)
        toast({
          title: t('exportLimited'),
          description: t('theFirstOfOrders', {
            length: rows.length.toLocaleString('en-US'),
            total: total.toLocaleString('en-US'),
          }),
        });
    } catch (e) {
      toast({
        title: t('couldnTExport'),
        description: errorMessage(e, te('generic')),
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PeriodFilter
        period={filters}
        today={addisDay()}
        onChange={(p) => update({ ...filters, from: p.from, to: p.to })}
      />
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            update({ ...filters, search: searchText.trim() || undefined });
          }}
        >
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="h-9 w-[280px] pl-8"
            placeholder={t('orderIdCodeOr')}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </form>
        <Select
          value={filters.status ?? ANY}
          onValueChange={(v) =>
            update({ ...filters, status: v === ANY ? undefined : (v as ReferralStatus) })
          }
        >
          <SelectTrigger className="h-9 w-[220px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('everyReferralStatus')}</SelectItem>
            {(Object.keys(REFERRAL_STATUS_LABELS) as ReferralStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {codeLabel(tLabels, 'referralStatus', s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filters.affiliateId ? (
          <FilterChip
            label={affiliateLabel ?? t('oneAffiliate')}
            onClear={() =>
              update({ ...filters, affiliateId: undefined, affiliateLabel: undefined })
            }
          />
        ) : null}
        {filters.search ? (
          <FilterChip
            label={`“${filters.search}”`}
            onClear={() => {
              setSearchText('');
              update({ ...filters, search: undefined });
            }}
          />
        ) : null}
        {can('affiliates:update') ? <RunEarningsButton className="ml-auto" /> : null}
        <Button
          variant="outline"
          className={can('affiliates:update') ? undefined : 'ml-auto'}
          onClick={() => void runExport()}
          disabled={exporting || !orders.data?.total}
        >
          {exporting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="mr-1 h-4 w-4" />
          )}
          {t('exportToExcel')}
        </Button>
      </div>
      {/* Only when it isn't running: then "the next earnings run" won't come here. */}
      {orders.data?.earningsJob && orders.data.earningsJob.state !== 'ON' ? (
        <EarningsJobNote job={orders.data.earningsJob} />
      ) : null}

      <Card>
        <CardContent className="p-0">
          <Loadable query={orders}>
            {orders.data && orders.data.rows.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">{t('noReferredOrdersMatch')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('placed')}</TableHead>
                    <TableHead>{t('order')}</TableHead>
                    <TableHead>{t('affiliate')}</TableHead>
                    <TableHead>{t('buyer')}</TableHead>
                    <TableHead>{t('paidOrFinanced')}</TableHead>
                    <TableHead>{t('referral')}</TableHead>
                    <TableHead className="text-right">{t('points')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.data?.rows.map((row) => (
                    <TableRow key={row.referralId}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDateTime(row.placedAt, locale)}
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-sm">{orderRef(row.orderId)}</div>
                        <div className="text-xs text-muted-foreground">
                          {paymentTypeLabel(row.order?.paymentType ?? row.paymentType, tLabels)} ·{' '}
                          {row.order?.status ?? t('removed')}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{row.affiliate.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {row.codeUsed}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm tabular-nums">{row.customerId}</TableCell>
                      <TableCell className="text-sm tabular-nums">
                        {row.commission
                          ? formatCents(row.commission.eligibleCents)
                          : row.order
                            ? formatCents(row.order.totalCents)
                            : '—'}
                      </TableCell>
                      <TableCell>
                        <ReferralStatusBadge status={row.status} />
                        {row.status === 'ATTRIBUTED' && row.waitingFor ? (
                          <WaitingNote
                            waitingFor={row.waitingFor}
                            jobState={orders.data?.earningsJob?.state}
                          />
                        ) : null}
                        {row.statusReason && row.status !== 'EARNED' ? (
                          <div className="mt-1 max-w-[220px] text-xs text-muted-foreground">
                            {row.statusReason}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.commission ? (
                          <div className="space-y-1">
                            <div className="font-semibold tabular-nums">
                              {formatPoints(netPoints(row) ?? 0, tLabels)}
                            </div>
                            <CommissionStatusBadge status={row.commission.status} />
                            {row.commission.status === 'PENDING' ? (
                              <div className="text-xs text-muted-foreground">
                                {t('available', {
                                  holdUntil: formatDay(row.commission.holdUntil, locale),
                                })}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Loadable>
        </CardContent>
      </Card>
      {orders.data ? (
        <Pager page={page} pageSize={PAGE_SIZE} total={orders.data.total} onPage={setPage} />
      ) : null}
    </div>
  );
}
