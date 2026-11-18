'use client';

import { useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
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
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';

function StatusBadge({ status }: { status: string }) {
  const codeLabel = useCodeLabel();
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
      {codeLabel(status)}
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

const branchColumns = (t: Translate): ReportColumn<BranchSubscriptionRow>[] => [
  { id: 'name', header: t('col.branchName'), cell: (r) => r.branchName },
  {
    id: 'code',
    header: t('col.branchCode'),
    cell: (r) => r.branchCode?.slice(-8),
    className: 'font-mono text-xs',
  },
  { id: 'district', header: t('col.district'), cell: (r) => r.districtName },
  { id: 'date', header: t('col.subscriptionDate'), cell: (r) => formatDay(r.subscriptionDate) },
  {
    id: 'merchants',
    header: t('col.numberOfMerchants'),
    align: 'right',
    cell: (r) => <span className="tabular-nums">{r.merchantCount}</span>,
  },
  { id: 'status', header: t('col.status'), cell: (r) => <StatusBadge status={r.status} /> },
];

const merchantColumns = (t: Translate): ReportColumn<BranchMerchantRow>[] => [
  { id: 'name', header: t('col.merchantName'), cell: (r) => r.merchantName },
  {
    id: 'id',
    header: t('col.merchantId'),
    cell: (r) => r.merchantId?.slice(-8),
    className: 'font-mono text-xs',
  },
  { id: 'date', header: t('col.registrationDate'), cell: (r) => formatDay(r.registrationDate) },
  { id: 'status', header: t('col.status'), cell: (r) => <StatusBadge status={r.status} /> },
];

function BranchSubscriptions() {
  const t = useTranslations('reports.subscriptionTab');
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
      caption={t('branchSubscriptionReport')}
      columns={branchColumns(t)}
      rows={result.data?.data}
      rowKey={(r) => r.branchId}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      paging={paging(result.data)}
      emptyMessage={t('noBranchesFound')}
      toolbar={
        <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t('searchBranchNameOr')}
              aria-label={t('searchBranches')}
              className="w-[240px] pl-9"
              value={searchText}
              onChange={(e) => filter(setSearchText)(e.target.value)}
            />
          </div>
          <Select value={district} onValueChange={filter(setDistrict)}>
            <SelectTrigger className="w-[160px]" aria-label={t('district')}>
              <SelectValue placeholder={t('district')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('allDistricts')}</SelectItem>
              {(districts.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={filter(setStatus)}>
            <SelectTrigger className="w-[140px]" aria-label={t('status')}>
              <SelectValue placeholder={t('status')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('all')}</SelectItem>
              <SelectItem value="active">{t('active')}</SelectItem>
              <SelectItem value="inactive">{t('inactive')}</SelectItem>
            </SelectContent>
          </Select>
          <Input
            type="date"
            aria-label={t('subscriptionDate')}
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
              {t('clearFilters')}
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function BranchMerchants() {
  const t = useTranslations('reports.subscriptionTab');
  const [branchId, setBranchId] = useState('');
  const { page, pageSize, setPage, paging } = usePaging();
  const branches = useBranches();
  const result = useBranchMerchants(
    { type: 'merchants', branchId, page: String(page), pageSize: String(pageSize) },
    Boolean(branchId),
  );

  return (
    <ReportTable
      caption={t('merchantDetailsPerBranch')}
      columns={merchantColumns(t)}
      rows={branchId ? result.data?.data : []}
      rowKey={(r) => r.merchantId}
      isLoading={Boolean(branchId) && result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      paging={branchId ? paging(result.data) : undefined}
      emptyMessage={branchId ? t('noMerchantsFoundFor') : t('selectABranchTo')}
      toolbar={
        <Select
          value={branchId}
          onValueChange={(id) => {
            setBranchId(id);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[280px]" aria-label={t('branch')}>
            <SelectValue placeholder={t('selectBranch')} />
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
  const t = useTranslations('reports.subscriptionTab');
  return (
    <Tabs defaultValue="branchSubscription" className="space-y-4">
      <TabsList>
        <TabsTrigger value="branchSubscription">{t('branchSubscriptionReport2')}</TabsTrigger>
        <TabsTrigger value="merchantDetails">{t('merchantDetailsPerBranch2')}</TabsTrigger>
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
