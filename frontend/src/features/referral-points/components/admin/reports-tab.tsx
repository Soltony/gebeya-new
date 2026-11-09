'use client';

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
  COMMISSION_STATUS_LABELS,
  REFERRAL_STATUS_LABELS,
  addisDay,
  errorMessage,
  formatCents,
  formatDateTime,
  formatDay,
  formatPoints,
  orderRef,
  paymentTypeLabel,
} from '../../lib/format';
import type { ReferralStatus, ReferredOrder } from '../../types';
import {
  CommissionStatusBadge,
  FilterChip,
  Loadable,
  Pager,
  PeriodFilter,
  ReferralStatusBadge,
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

async function exportToExcel(rows: ReferredOrder[], filters: ReportFilters) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Referred orders');
  ws.columns = [
    { header: 'Placed', key: 'placed', width: 20 },
    { header: 'Order', key: 'order', width: 12 },
    { header: 'Order id', key: 'orderId', width: 28 },
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Affiliate', key: 'affiliate', width: 26 },
    { header: 'Buyer', key: 'buyer', width: 16 },
    { header: 'Payment', key: 'payment', width: 16 },
    { header: 'Order status', key: 'orderStatus', width: 22 },
    { header: 'Referral', key: 'referral', width: 22 },
    { header: 'Reason', key: 'reason', width: 36 },
    { header: 'Eligible amount (ETB)', key: 'eligible', width: 20 },
    { header: 'Points', key: 'points', width: 10 },
    { header: 'Points status', key: 'pointsStatus', width: 22 },
    { header: 'Available on', key: 'availableOn', width: 16 },
    { header: 'Rules version', key: 'ruleVersion', width: 12 },
  ];
  for (const row of rows) {
    ws.addRow({
      placed: formatDateTime(row.placedAt),
      order: orderRef(row.orderId),
      orderId: row.orderId,
      code: row.codeUsed,
      affiliate: row.affiliate.name,
      buyer: row.customerId,
      payment: paymentTypeLabel(row.paymentType),
      orderStatus: row.order?.status ?? 'Removed',
      referral: REFERRAL_STATUS_LABELS[row.status],
      reason: row.commission?.reason ?? row.statusReason ?? '',
      eligible: row.commission ? row.commission.eligibleCents / 100 : null,
      points: netPoints(row),
      pointsStatus: row.commission ? COMMISSION_STATUS_LABELS[row.commission.status] : '',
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
  const { toast } = useToast();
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
      await exportToExcel(rows, filters);
      if (rows.length < total)
        toast({
          title: 'Export limited',
          description: `The first ${rows.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} orders were exported. Narrow the period for the rest.`,
        });
    } catch (e) {
      toast({ title: 'Couldn’t export', description: errorMessage(e), variant: 'destructive' });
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
            placeholder="Order id, code or buyer phone"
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
            <SelectItem value={ANY}>Every referral status</SelectItem>
            {(Object.keys(REFERRAL_STATUS_LABELS) as ReferralStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {REFERRAL_STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filters.affiliateId ? (
          <FilterChip
            label={affiliateLabel ?? 'One affiliate'}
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
        <Button
          variant="outline"
          className="ml-auto"
          onClick={() => void runExport()}
          disabled={exporting || !orders.data?.total}
        >
          {exporting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="mr-1 h-4 w-4" />
          )}
          Export to Excel
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <Loadable query={orders}>
            {orders.data && orders.data.rows.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">No referred orders match.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Placed</TableHead>
                    <TableHead>Order</TableHead>
                    <TableHead>Affiliate</TableHead>
                    <TableHead>Buyer</TableHead>
                    <TableHead>Paid or financed</TableHead>
                    <TableHead>Referral</TableHead>
                    <TableHead className="text-right">Points</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.data?.rows.map((row) => (
                    <TableRow key={row.referralId}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDateTime(row.placedAt)}
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-sm">{orderRef(row.orderId)}</div>
                        <div className="text-xs text-muted-foreground">
                          {paymentTypeLabel(row.order?.paymentType ?? row.paymentType)} ·{' '}
                          {row.order?.status ?? 'Removed'}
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
                              {formatPoints(netPoints(row) ?? 0)}
                            </div>
                            <CommissionStatusBadge status={row.commission.status} />
                            {row.commission.status === 'PENDING' ? (
                              <div className="text-xs text-muted-foreground">
                                Available {formatDay(row.commission.holdUntil)}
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
