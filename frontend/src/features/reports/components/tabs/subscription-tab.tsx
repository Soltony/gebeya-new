'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { cn } from '@/shared/gebeya/lib/utils';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import {
  useBranches,
  useBranchMerchants,
  useBranchSubscriptions,
  useDistricts,
} from '../../hooks/use-reports';
import { formatDay } from '../../lib/format';
import type { BranchMerchantRow, BranchSubscriptionRow } from '../../types';
import { ReportTable, type ReportColumn, type ReportPaging } from '../report-table';

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant={
        status === 'ACTIVE'
          ? 'default'
          : status === 'PENDING_APPROVAL'
            ? 'secondary'
            : 'destructive'
      }
      className={cn(status === 'ACTIVE' && 'bg-green-600 text-white')}
    >
      {status}
    </Badge>
  );
}

function usePaging() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const paging = (
    data: { total: number; totalPages: number } | undefined,
  ): ReportPaging | undefined =>
    data && {
      page,
      pageSize,
      total: data.total,
      totalPages: data.totalPages,
      onPageChange: setPage,
      onPageSizeChange: (size) => {
        setPageSize(size);
        setPage(1);
      },
    };
  return { page, pageSize, setPage, paging };
}

const BRANCH_COLUMNS: ReportColumn<BranchSubscriptionRow>[] = [
  { id: 'name', header: 'Branch Name', cell: (r) => r.branchName },
  {
    id: 'code',
    header: 'Branch Code',
    cell: (r) => r.branchCode?.slice(-8),
    className: 'font-mono text-xs',
  },
  { id: 'district', header: 'District', cell: (r) => r.districtName },
  { id: 'date', header: 'Subscription Date', cell: (r) => formatDay(r.subscriptionDate) },
  {
    id: 'merchants',
    header: 'Number of Merchants',
    align: 'right',
    cell: (r) => <span className="tabular-nums">{r.merchantCount}</span>,
  },
  { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
];

const MERCHANT_COLUMNS: ReportColumn<BranchMerchantRow>[] = [
  { id: 'name', header: 'Merchant Name', cell: (r) => r.merchantName },
  {
    id: 'id',
    header: 'Merchant ID',
    cell: (r) => r.merchantId?.slice(-8),
    className: 'font-mono text-xs',
  },
  { id: 'date', header: 'Registration Date', cell: (r) => formatDay(r.registrationDate) },
  { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
];

function BranchSubscriptions() {
  const [searchText, setSearchText] = useState('');
  const search = useDebouncedValue(searchText.trim(), 300);
  const [district, setDistrict] = useState('all');
  const [status, setStatus] = useState('all');
  const [date, setDate] = useState('');
  const { page, pageSize, setPage, paging } = usePaging();
  const districts = useDistricts();
  const result = useBranchSubscriptions({
    type: 'branches',
    page: String(page),
    pageSize: String(pageSize),
    ...(search && { search }),
    ...(district !== 'all' && { districtId: district }),
    ...(status !== 'all' && { status }),
    ...(date && { date }),
  });
  // Any filter change starts again from the first page.
  const filter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };
  const filtered = Boolean(searchText || district !== 'all' || status !== 'all' || date);

  return (
    <ReportTable
      caption="Branch subscription report"
      columns={BRANCH_COLUMNS}
      rows={result.data?.data}
      rowKey={(r) => r.branchId}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      paging={paging(result.data)}
      emptyMessage="No branches found."
      toolbar={
        <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search Branch Name or Code"
              aria-label="Search branches"
              className="w-[240px] pl-9"
              value={searchText}
              onChange={(e) => filter(setSearchText)(e.target.value)}
            />
          </div>
          <Select value={district} onValueChange={filter(setDistrict)}>
            <SelectTrigger className="w-[160px]" aria-label="District">
              <SelectValue placeholder="District" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Districts</SelectItem>
              {(districts.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={filter(setStatus)}>
            <SelectTrigger className="w-[140px]" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <Input
            type="date"
            aria-label="Subscription date"
            className="w-[160px]"
            value={date}
            onChange={(e) => filter(setDate)(e.target.value)}
          />
          {filtered ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchText('');
                setDistrict('all');
                setStatus('all');
                setDate('');
                setPage(1);
              }}
            >
              Clear Filters
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function BranchMerchants() {
  const [branchId, setBranchId] = useState('');
  const { page, pageSize, setPage, paging } = usePaging();
  const branches = useBranches();
  const result = useBranchMerchants(
    { type: 'merchants', branchId, page: String(page), pageSize: String(pageSize) },
    Boolean(branchId),
  );

  return (
    <ReportTable
      caption="Merchant details per branch"
      columns={MERCHANT_COLUMNS}
      rows={branchId ? result.data?.data : []}
      rowKey={(r) => r.merchantId}
      isLoading={Boolean(branchId) && result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      paging={branchId ? paging(result.data) : undefined}
      emptyMessage={
        branchId ? 'No merchants found for this branch.' : 'Select a branch to view merchants.'
      }
      toolbar={
        <Select
          value={branchId}
          onValueChange={(id) => {
            setBranchId(id);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[280px]" aria-label="Branch">
            <SelectValue placeholder="Select Branch" />
          </SelectTrigger>
          <SelectContent>
            {(branches.data ?? []).map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name} ({b.district?.name})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
}

/** Branches subscribed to the marketplace, and the merchants of a branch. */
export function SubscriptionTab() {
  return (
    <Tabs defaultValue="branchSubscription" className="space-y-4">
      <TabsList>
        <TabsTrigger value="branchSubscription">Branch Subscription Report</TabsTrigger>
        <TabsTrigger value="merchantDetails">Merchant Details per Branch</TabsTrigger>
      </TabsList>
      <TabsContent value="branchSubscription">
        <BranchSubscriptions />
      </TabsContent>
      <TabsContent value="merchantDetails">
        <BranchMerchants />
      </TabsContent>
    </Tabs>
  );
}
