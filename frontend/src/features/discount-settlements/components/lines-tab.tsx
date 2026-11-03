'use client';

import { AlertTriangle, Download, Loader2, Search } from 'lucide-react';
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
import { downloadLines, useLines, type LinesQuery } from '../hooks/use-settlements';
import {
  errorMessage,
  formatDateTime,
  formatDay,
  formatEtb,
  orderChannelLabel,
  paymentTypeLabel,
} from '../lib/format';
import type { LineView, Overview } from '../types';
import { FilterChip, Pager, PeriodFilter, StateBadge } from './shared';

const PAGE_SIZE = 50;
const ANY = 'ANY';

export const VIEW_LABELS: Record<LineView, string> = {
  FUNDED: 'All funded by the bank',
  OUTSTANDING: 'Outstanding (owed, not paid)',
  DUE: 'Due, not in a settlement',
  PENDING_APPROVAL: 'In settlements awaiting approval',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
  PENDING_DELIVERY: 'Not delivered yet',
  CANCELLED: 'Order cancelled (not owed)',
  ATTENTION: 'Needs attention',
  ALL: 'Everything, cancelled included',
};

export type LineFilters = Omit<LinesQuery, 'page' | 'pageSize'>;

/** Every bank discount on an order line, with where it stands. */
export function LinesTab({
  filters,
  onFilters,
  overview,
  onOpenSettlement,
}: Readonly<{
  filters: LineFilters;
  onFilters: (filters: LineFilters) => void;
  /** For the merchant and discount choices. */
  overview: Overview;
  onOpenSettlement: (id: string) => void;
}>) {
  const { toast } = useToast();
  const [page, setPage] = useState(1);
  const [text, setText] = useState(filters.search ?? '');
  const [exporting, setExporting] = useState(false);
  const lines = useLines({ ...filters, page, pageSize: PAGE_SIZE });
  const change = (next: Partial<LineFilters>) => {
    setPage(1);
    onFilters({ ...filters, ...next });
  };
  const merchantName = overview.merchants.find(
    (m) => m.merchantId === filters.merchantId,
  )?.merchantName;
  const discountName = overview.discounts.find(
    (d) => d.discountRuleId === filters.discountRuleId,
  )?.name;

  const exportWorkbook = async () => {
    setExporting(true);
    try {
      await downloadLines(filters);
    } catch (error) {
      toast({ title: 'No export', description: errorMessage(error), variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter
          period={filters}
          today={overview.today}
          onChange={(period) => change({ from: period.from, to: period.to })}
        />
        <Button variant="outline" size="sm" onClick={exportWorkbook} disabled={exporting}>
          {exporting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-1 h-4 w-4" />
          )}
          Export to Excel
        </Button>
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={filters.view}
              onValueChange={(view) => change({ view: view as LineView })}
            >
              <SelectTrigger className="w-[260px]" aria-label="Show">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(VIEW_LABELS) as LineView[]).map((view) => (
                  <SelectItem key={view} value={view}>
                    {VIEW_LABELS[view]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {overview.access.merchantUser ? null : (
              <Select
                value={filters.merchantId ?? ANY}
                onValueChange={(id) => change({ merchantId: id === ANY ? undefined : id })}
              >
                <SelectTrigger className="w-[220px]" aria-label="Merchant">
                  <SelectValue placeholder="Every merchant" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Every merchant</SelectItem>
                  {overview.merchants.map((m) => (
                    <SelectItem key={m.merchantId} value={m.merchantId}>
                      {m.merchantName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select
              value={filters.discountRuleId ?? ANY}
              onValueChange={(id) => change({ discountRuleId: id === ANY ? undefined : id })}
            >
              <SelectTrigger className="w-[220px]" aria-label="Discount">
                <SelectValue placeholder="Every discount" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Every discount</SelectItem>
                {overview.discounts.map((d) => (
                  <SelectItem key={d.discountRuleId} value={d.discountRuleId}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <form
              className="relative min-w-[220px] flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                change({ search: text.trim() || undefined });
              }}
            >
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Order, phone, item or reference"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </form>
          </div>
          {merchantName || discountName || filters.search ? (
            <div className="flex flex-wrap gap-2">
              {merchantName ? (
                <FilterChip
                  label={merchantName}
                  onClear={() => change({ merchantId: undefined })}
                />
              ) : null}
              {discountName ? (
                <FilterChip
                  label={discountName}
                  onClear={() => change({ discountRuleId: undefined })}
                />
              ) : null}
              {filters.search ? (
                <FilterChip
                  label={`“${filters.search}”`}
                  onClear={() => {
                    setText('');
                    change({ search: undefined });
                  }}
                />
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center gap-2 text-sm">
            {lines.isFetching ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : null}
            {lines.data ? (
              <span>
                <span className="font-semibold tabular-nums">{lines.data.total}</span> discount
                {lines.data.total === 1 ? '' : 's'} ·{' '}
                <span className="font-semibold tabular-nums">{formatEtb(lines.data.amount)}</span>
              </span>
            ) : null}
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order date</TableHead>
                  <TableHead>Order</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Discount</TableHead>
                  <TableHead className="text-right">Bank discount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Settlement</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ) : lines.isError ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center text-destructive">
                      {errorMessage(lines.error)}
                    </TableCell>
                  </TableRow>
                ) : !lines.data?.items.length ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                      No bank discounts match these filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  lines.data.items.map((line) => (
                    <TableRow key={line.orderItemDiscountId}>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(line.orderDate)}
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs">{line.orderRef}</div>
                        <div className="text-xs text-muted-foreground">{line.merchantName}</div>
                      </TableCell>
                      <TableCell>
                        <div className="tabular-nums">{line.customer}</div>
                        <div className="text-xs text-muted-foreground">
                          {orderChannelLabel(line.channel)} · {paymentTypeLabel(line.paymentType)}
                        </div>
                      </TableCell>
                      <TableCell>
                        {line.itemName}
                        <span className="whitespace-nowrap text-muted-foreground">
                          {' '}
                          × {line.quantity}
                        </span>
                      </TableCell>
                      <TableCell>{line.discountName}</TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                        {formatEtb(line.amount)}
                      </TableCell>
                      <TableCell>
                        <StateBadge state={line.state} />
                        {line.attention ? (
                          <div className="mt-1 flex items-center gap-1 text-xs text-red-700">
                            <AlertTriangle className="h-3 w-3" />
                            {line.state === 'PAID'
                              ? 'Order no longer delivered: recover'
                              : 'Order no longer delivered'}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {line.settlement ? (
                          <button
                            type="button"
                            className="text-left hover:underline"
                            onClick={() => onOpenSettlement(line.settlement!.id)}
                          >
                            <div className="whitespace-nowrap font-mono text-xs">
                              {line.settlement.reference}
                            </div>
                            {line.settlement.paidOn ? (
                              <div className="text-xs text-muted-foreground">
                                {formatDay(line.settlement.paidOn)} ·{' '}
                                {line.settlement.paymentReference}
                              </div>
                            ) : null}
                          </button>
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
          {lines.data ? (
            <Pager page={page} pageSize={PAGE_SIZE} total={lines.data.total} onPage={setPage} />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
