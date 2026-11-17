'use client';

/* Moved from gebeya/src/app/admin/merchants/orders/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { startTransition, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Badge } from '@/shared/shadcn/badge';
import { Input } from '@/shared/shadcn/input';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { ChevronLeft, ChevronRight, Loader2, Search, X } from 'lucide-react';
import { extractErrorMessage } from '@/shared/gebeya/lib/fetch-utils';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { BankPaysNote } from '@/features/marketplace/components/bank-pays-note';
import type { BankPays, OrdersViewer } from '@/features/marketplace/lib/bank-pays';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/shadcn/alert-dialog';
type CancelDialogProps = {
  open: boolean;
  orderId: string;
  /** Paid online already ("Paid online"): cancelling means the customer is refunded. */
  paidAmount?: string | null;
  isSubmitting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
};

const MerchantOrderCancelDialog = dynamic<CancelDialogProps>(() =>
  import('@/features/marketplace/components/cancel-order-dialog').then((module) => module.default),
);

const ALL_FILTER_VALUE = 'ALL';
const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = ['10', '20', '50', '100'] as const;
const STATUS_FILTER_OPTIONS = [
  ALL_FILTER_VALUE,
  'PENDING',
  'PENDING_MERCHANT_CONFIRMATION',
  'CONFIRMED',
  'ON_DELIVERY',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;
const PAYMENT_TYPE_OPTIONS = [ALL_FILTER_VALUE, 'BNPL', 'DIRECT', 'POINTS'] as const;

const statusColor: Record<string, string> = {
  PENDING: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  PENDING_MERCHANT_CONFIRMATION: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  ON_DELIVERY: 'bg-amber-100 text-amber-800 border-amber-300',
  CONFIRMED: 'bg-blue-100 text-blue-800 border-blue-300',
  SHIPPED: 'bg-purple-100 text-purple-800 border-purple-300',
  DELIVERED: 'bg-green-100 text-green-800 border-green-300',
  CANCELLED: 'bg-red-100 text-red-800 border-red-300',
};

type MerchantOrderRow = {
  id: string;
  borrowerId: string;
  totalAmount: number;
  currency: string;
  paymentType: string;
  channel?: string;
  status: string;
  cancelReason: string | null;
  /** Paid when ordered (web shop "Buy now"): the merchant marks it delivered. */
  prepaid?: boolean;
  /** A completed online payment (NIB or YagoutPay), so it is not collected again. */
  paidOnline?: { amount: number; paidAt: string | null; method: string } | null;
  createdAt: string;
  merchant: {
    id: string;
    name: string;
  } | null;
  orderItems: Array<{
    id: string;
    item: {
      name: string;
    } | null;
    optionSelections: Array<{
      id: string;
      optionValue: {
        label: string;
        group: {
          name: string;
        } | null;
      } | null;
    }>;
    /** Where a stock-tracked line's units are held (or came from, once delivered). */
    stockAllocations?: Array<{ locationName: string; quantity: number; status: string }>;
    /**
     * Discounts taken off the line; the bank funds BANK ones, the merchant its
     * own. Type LOYALTY_POINTS is the customer's points, also bank-funded.
     */
    discounts?: Array<{ name: string; scope: 'BANK' | 'MERCHANT'; type?: string; amount: number }>;
  }>;
  /**
   * What the bank pays the merchant for the order (bank discounts and loyalty
   * points) and where it stands in Discount Settlements; null when the bank
   * funds nothing, absent when it couldn't be read.
   */
  bankPays?: BankPays | null;
};

/**
 * The order's discounts per funder, for the line under its total. Loyalty
 * points are bank-funded but shown apart from the bank's discount rules.
 */
function discountsByFunder(order: MerchantOrderRow) {
  const totals = { BANK: 0, MERCHANT: 0, POINTS: 0 };
  for (const line of order.orderItems) {
    for (const discount of line.discounts ?? []) {
      if (discount.type === 'LOYALTY_POINTS') totals.POINTS += discount.amount;
      else totals[discount.scope] += discount.amount;
    }
  }
  return totals;
}

type PaginationState = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

type MerchantOrdersResponse = {
  data: MerchantOrderRow[];
  /** A merchant looking at their own orders, or staff. */
  viewer?: OrdersViewer;
  pagination: PaginationState;
};

const DEFAULT_PAGINATION: PaginationState = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  total: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

function buildOrdersQuery(params: {
  page: number;
  pageSize: number;
  search: string;
  status: string;
  paymentType: string;
}) {
  const searchParams = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
  });

  if (params.search) {
    searchParams.set('search', params.search);
  }

  if (params.status && params.status !== ALL_FILTER_VALUE) {
    searchParams.set('status', params.status);
  }

  if (params.paymentType && params.paymentType !== ALL_FILTER_VALUE) {
    searchParams.set('paymentType', params.paymentType);
  }

  return searchParams.toString();
}

function formatEnumLabel(value: string) {
  return value
    .toLowerCase()
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
}

function formatOrderAmount(amount: number, currency: string) {
  const formattedAmount = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);

  return `${formattedAmount} ${currency || 'ETB'}`;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return `${date.toLocaleDateString()}, ${date.toLocaleTimeString()}`;
}

function formatOrderItemAttributes(orderItem: MerchantOrderRow['orderItems'][number]) {
  const attributes = orderItem.optionSelections
    .map((selection) => {
      const groupName = selection.optionValue?.group?.name;
      const label = selection.optionValue?.label;

      if (!groupName || !label) {
        return null;
      }

      return `${groupName}: ${label}`;
    })
    .filter(Boolean);

  return attributes.length > 0 ? attributes.join(', ') : '—';
}

export default function MerchantOrdersPage() {
  const t = useTranslations('marketplace.ordersPage');
  useRequirePermission('merchants');
  const { toast } = useToast();
  const [orders, setOrders] = useState<MerchantOrderRow[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const deferredSearchInput = useDeferredValue(searchInput);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(ALL_FILTER_VALUE);
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<string>(ALL_FILTER_VALUE);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [pagination, setPagination] = useState<PaginationState>(DEFAULT_PAGINATION);
  const [viewer, setViewer] = useState<OrdersViewer>('STAFF');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [updatingAction, setUpdatingAction] = useState<'confirm' | 'cancel' | 'deliver' | null>(
    null,
  );
  const [deliverOrderId, setDeliverOrderId] = useState<string | null>(null);
  const cacheRef = useRef(new Map<string, MerchantOrdersResponse>());
  const hasLoadedRef = useRef(false);

  const queryString = useMemo(
    () =>
      buildOrdersQuery({
        page,
        pageSize,
        search: searchQuery,
        status: statusFilter,
        paymentType: paymentTypeFilter,
      }),
    [page, pageSize, paymentTypeFilter, searchQuery, statusFilter],
  );

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
    statusFilter !== ALL_FILTER_VALUE ||
    paymentTypeFilter !== ALL_FILTER_VALUE,
  );

  const visibleRange = useMemo(() => {
    if (pagination.total === 0) {
      return { start: 0, end: 0 };
    }

    return {
      start: (pagination.page - 1) * pagination.pageSize + 1,
      end: Math.min(pagination.page * pagination.pageSize, pagination.total),
    };
  }, [pagination]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSearch = deferredSearchInput.trim();

      startTransition(() => {
        setSearchQuery((currentValue) => (currentValue === nextSearch ? currentValue : nextSearch));
        setPage(1);
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [deferredSearchInput]);

  useEffect(() => {
    const controller = new AbortController();
    const cachedResponse = cacheRef.current.get(queryString);

    const applyResponse = (response: MerchantOrdersResponse) => {
      startTransition(() => {
        setOrders(response.data);
        setViewer(response.viewer ?? 'STAFF');
        setPagination(response.pagination);
        setPage((currentPage) =>
          currentPage === response.pagination.page ? currentPage : response.pagination.page,
        );
        setPageSize((currentPageSize) =>
          currentPageSize === response.pagination.pageSize
            ? currentPageSize
            : response.pagination.pageSize,
        );
      });
    };

    if (cachedResponse) {
      applyResponse(cachedResponse);
      hasLoadedRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);

      return () => controller.abort();
    }

    if (hasLoadedRef.current) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    const fetchOrders = async () => {
      try {
        const response = await bffFetch(`/api/merchants/orders?${queryString}`, {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(await extractErrorMessage(response, t('failedToLoadOrders')));
        }

        const data = (await response.json()) as MerchantOrdersResponse;

        if (controller.signal.aborted) {
          return;
        }

        cacheRef.current.set(queryString, data);
        cacheRef.current.set(
          buildOrdersQuery({
            page: data.pagination.page,
            pageSize: data.pagination.pageSize,
            search: searchQuery,
            status: statusFilter,
            paymentType: paymentTypeFilter,
          }),
          data,
        );

        applyResponse(data);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        toast({
          title: t('error'),
          description: error instanceof Error ? error.message : t('failedToLoadMerchant'),
          variant: 'destructive',
        });
      } finally {
        if (!controller.signal.aborted) {
          hasLoadedRef.current = true;
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    };

    void fetchOrders();

    return () => controller.abort();
  }, [paymentTypeFilter, queryString, refreshToken, searchQuery, statusFilter, toast, t]);

  const invalidateOrderQueries = () => {
    cacheRef.current.clear();
    setRefreshToken((currentValue) => currentValue + 1);
  };

  const updateOrderStatus = async (
    orderId: string,
    nextStatus: 'ON_DELIVERY' | 'CANCELLED' | 'DELIVERED',
    cancelReason?: string,
  ) => {
    const currentAction =
      nextStatus === 'CANCELLED' ? 'cancel' : nextStatus === 'DELIVERED' ? 'deliver' : 'confirm';
    setUpdatingOrderId(orderId);
    setUpdatingAction(currentAction);

    try {
      const response = await bffFetch('/api/merchants/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: orderId,
          status: nextStatus,
          ...(cancelReason ? { cancelReason } : {}),
        }),
      });

      if (!response.ok) {
        throw new Error(
          await extractErrorMessage(
            response,
            nextStatus === 'CANCELLED' ? t('failedToCancelOrder') : t('failedToUpdateOrder'),
          ),
        );
      }

      toast({
        title:
          nextStatus === 'CANCELLED'
            ? t('orderCancelled')
            : nextStatus === 'DELIVERED'
              ? t('orderDelivered')
              : t('orderUpdated'),
        description:
          nextStatus === 'CANCELLED'
            ? t('theBorrowerWillBe')
            : nextStatus === 'DELIVERED'
              ? t('theCustomerWillBe')
              : t('orderMovedToOn'),
      });

      if (nextStatus === 'CANCELLED') {
        setCancelOrderId(null);
      }
      if (nextStatus === 'DELIVERED') {
        setDeliverOrderId(null);
      }

      invalidateOrderQueries();
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? error.message : t('unableToUpdateOrder'),
        variant: 'destructive',
      });
    } finally {
      setUpdatingOrderId(null);
      setUpdatingAction(null);
    }
  };

  const clearFilters = () => {
    startTransition(() => {
      setSearchInput('');
      setSearchQuery('');
      setStatusFilter(ALL_FILTER_VALUE);
      setPaymentTypeFilter(ALL_FILTER_VALUE);
      setPage(1);
    });
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('orders')}</h2>
          <p className="text-muted-foreground">{t('manageMerchantOrdersWith')}</p>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {isRefreshing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t('refreshingResults')}</span>
            </>
          ) : (
            <span>{t('totalOrders', { total: pagination.total })}</span>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end">
            <div className="min-w-[260px] flex-1">
              <label className="mb-1 block text-xs text-muted-foreground">{t('search')}</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={t('searchByOrderId')}
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="pl-9"
                />
              </div>
            </div>

            <div className="w-full sm:w-[220px]">
              <label className="mb-1 block text-xs text-muted-foreground">{t('status')}</label>
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  startTransition(() => {
                    setStatusFilter(value);
                    setPage(1);
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('allStatuses')} />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === ALL_FILTER_VALUE ? t('allStatuses') : formatEnumLabel(option)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-full sm:w-[180px]">
              <label className="mb-1 block text-xs text-muted-foreground">{t('paymentType')}</label>
              <Select
                value={paymentTypeFilter}
                onValueChange={(value) => {
                  startTransition(() => {
                    setPaymentTypeFilter(value);
                    setPage(1);
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('allTypes')} />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === ALL_FILTER_VALUE ? t('allTypes') : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-full sm:w-[140px]">
              <label className="mb-1 block text-xs text-muted-foreground">{t('rowsPerPage')}</label>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  startTransition(() => {
                    setPageSize(Number.parseInt(value, 10));
                    setPage(1);
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                className="h-10 gap-1 self-start xl:self-auto"
              >
                <X className="h-4 w-4" />
                {t('clear')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('orderQueue')}</CardTitle>
          <CardDescription>
            {pagination.total === 0
              ? t('noOrdersMatchThe')
              : t('showingToOfOrders', {
                  start: visibleRange.start,
                  end: visibleRange.end,
                  total: pagination.total,
                })}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('order')}</TableHead>
                  <TableHead>{t('orderDate')}</TableHead>
                  <TableHead>{t('itemS')}</TableHead>
                  <TableHead>{t('attributes')}</TableHead>
                  <TableHead>{t('borrower')}</TableHead>
                  <TableHead>{t('merchant')}</TableHead>
                  <TableHead>{t('total')}</TableHead>
                  <TableHead>{t('type')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={10} className="h-32 text-center">
                      <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ) : orders.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-10 text-center text-muted-foreground">
                      {hasActiveFilters ? t('noOrdersMatchThe') : t('noOrdersYet')}
                    </TableCell>
                  </TableRow>
                ) : (
                  orders.map((order) => {
                    const isConfirming =
                      updatingOrderId === order.id && updatingAction === 'confirm';
                    const actionDisabled = Boolean(updatingOrderId);
                    const canConfirm = !['ON_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(
                      order.status,
                    );
                    const canCancel = !['DELIVERED', 'CANCELLED'].includes(order.status);

                    return (
                      <TableRow key={order.id}>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {order.id}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {formatDateTime(order.createdAt)}
                        </TableCell>
                        <TableCell>
                          {order.orderItems.map((orderItem) => (
                            <div key={orderItem.id} className="text-sm">
                              {orderItem.item?.name || t('unnamedItem')}
                            </div>
                          ))}
                        </TableCell>
                        <TableCell>
                          {order.orderItems.map((orderItem) => (
                            <div key={orderItem.id} className="text-sm text-muted-foreground">
                              {formatOrderItemAttributes(orderItem)}
                              {(orderItem.stockAllocations?.length ?? 0) > 0 && (
                                <div className="text-xs">
                                  {t('from')}{' '}
                                  {orderItem
                                    .stockAllocations!.map(
                                      (a) => `${a.locationName} (${a.quantity})`,
                                    )
                                    .join(', ')}
                                </div>
                              )}
                            </div>
                          ))}
                        </TableCell>
                        <TableCell className="text-sm">{order.borrowerId}</TableCell>
                        <TableCell className="text-sm">{order.merchant?.name || '—'}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm font-medium">
                          {formatOrderAmount(order.totalAmount, order.currency)}
                          {(() => {
                            const funded = discountsByFunder(order);
                            return (
                              <>
                                {funded.MERCHANT > 0 && (
                                  <div className="text-xs font-normal text-muted-foreground">
                                    {t('shopDiscount', {
                                      MERCHANT: formatOrderAmount(funded.MERCHANT, order.currency),
                                    })}
                                  </div>
                                )}
                                {funded.BANK > 0 && (
                                  <div className="text-xs font-normal text-muted-foreground">
                                    {t('bankDiscount', {
                                      BANK: formatOrderAmount(funded.BANK, order.currency),
                                    })}
                                  </div>
                                )}
                                {funded.POINTS > 0 && (
                                  <div className="text-xs font-normal text-muted-foreground">
                                    {t('loyaltyPoints', {
                                      POINTS: formatOrderAmount(funded.POINTS, order.currency),
                                    })}
                                  </div>
                                )}
                                {order.bankPays ? (
                                  <BankPaysNote
                                    pays={order.bankPays}
                                    viewer={viewer}
                                    formatAmount={(amount) =>
                                      formatOrderAmount(amount, order.currency)
                                    }
                                  />
                                ) : order.bankPays === undefined &&
                                  funded.BANK + funded.POINTS > 0 ? (
                                  <div className="text-xs font-normal text-muted-foreground">
                                    {t('fundedByTheBank')}
                                  </div>
                                ) : null}
                              </>
                            );
                          })()}
                        </TableCell>
                        <TableCell>
                          <Badge
                            className={
                              order.paymentType === 'DIRECT'
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : order.paymentType === 'POINTS'
                                  ? 'bg-violet-100 text-violet-800 border-violet-300'
                                  : 'bg-amber-100 text-amber-800 border-amber-300'
                            }
                            variant="outline"
                          >
                            {order.paymentType === 'DIRECT'
                              ? t('direct')
                              : order.paymentType === 'POINTS'
                                ? t('points')
                                : 'BNPL'}
                          </Badge>
                          {order.channel === 'TELEGRAM' && (
                            <Badge
                              className="ml-1 bg-sky-100 text-sky-800 border-sky-300"
                              variant="outline"
                              title={t('placedFromTheTelegram')}
                            >
                              {t('telegram')}
                            </Badge>
                          )}
                          {order.channel === 'WEB' && (
                            <Badge
                              className="ml-1 bg-amber-100 text-amber-900 border-amber-300"
                              variant="outline"
                              title={order.prepaid ? t('placedFromTheWeb') : t('placedFromTheWeb2')}
                            >
                              {t('website')}
                            </Badge>
                          )}
                          {order.paidOnline ? (
                            <Badge
                              className="ml-1 mt-1 bg-emerald-600 text-white border-emerald-600"
                              variant="outline"
                              title={t(
                                order.paidOnline.paidAt ? 'paidOnlineOn' : 'paidOnlineDonT',
                                {
                                  amount: formatOrderAmount(
                                    order.paidOnline.amount,
                                    order.currency,
                                  ),
                                  date: order.paidOnline.paidAt
                                    ? formatDateTime(order.paidOnline.paidAt)
                                    : '',
                                },
                              )}
                            >
                              {t('paidOnline')}
                            </Badge>
                          ) : order.prepaid && order.status === 'ON_DELIVERY' ? (
                            <Badge
                              className="ml-1 mt-1 bg-orange-50 text-orange-800 border-orange-300"
                              variant="outline"
                              title={t('theCustomerChoseTo')}
                            >
                              {t('awaitingPayment')}
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge className={statusColor[order.status] || ''} variant="outline">
                            {formatEnumLabel(order.status)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void updateOrderStatus(order.id, 'ON_DELIVERY')}
                              className="whitespace-nowrap"
                              disabled={actionDisabled || !canConfirm}
                            >
                              {isConfirming ? (
                                <span className="inline-flex items-center gap-2">
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  {t('updating')}
                                </span>
                              ) : (
                                t('confirmAvailability')
                              )}
                            </Button>
                            {order.status === 'ON_DELIVERY' && order.prepaid && order.paidOnline ? (
                              <Button
                                size="sm"
                                onClick={() => setDeliverOrderId(order.id)}
                                className="whitespace-nowrap"
                                disabled={actionDisabled}
                              >
                                {updatingOrderId === order.id && updatingAction === 'deliver' ? (
                                  <span className="inline-flex items-center gap-2">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    {t('updating')}
                                  </span>
                                ) : (
                                  t('markDelivered')
                                )}
                              </Button>
                            ) : null}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setCancelOrderId(order.id)}
                              className="whitespace-nowrap border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                              disabled={actionDisabled || !canCancel}
                            >
                              {t('cancel')}
                            </Button>
                          </div>
                          {order.status === 'CANCELLED' && order.cancelReason && (
                            <p className="mt-1 text-xs text-red-500">
                              {t('reason', { cancelReason: order.cancelReason })}
                            </p>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-muted-foreground">
            {pagination.total === 0
              ? t('noResultsToDisplay')
              : t('showingToOfOrders', {
                  start: visibleRange.start,
                  end: visibleRange.end,
                  total: pagination.total,
                })}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">
              {t('pageOf', { page: pagination.page, totalPages: pagination.totalPages })}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
              disabled={!pagination.hasPreviousPage || isLoading || isRefreshing}
            >
              <ChevronLeft className="h-4 w-4" />
              {t('previous')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setPage((currentPage) => Math.min(pagination.totalPages, currentPage + 1))
              }
              disabled={!pagination.hasNextPage || isLoading || isRefreshing}
            >
              {t('next')}
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </CardFooter>
      </Card>

      {deliverOrderId ? (
        <AlertDialog
          open={Boolean(deliverOrderId)}
          onOpenChange={(open) => {
            if (!open && updatingAction !== 'deliver') setDeliverOrderId(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('markThisOrderDelivered')}</AlertDialogTitle>
              <AlertDialogDescription>{t('doThisOnceThe')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={updatingAction === 'deliver'}>
                {t('notYet')}
              </AlertDialogCancel>
              <Button
                onClick={() => void updateOrderStatus(deliverOrderId, 'DELIVERED')}
                disabled={updatingAction === 'deliver'}
              >
                {updatingAction === 'deliver' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                {t('markDelivered')}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      {cancelOrderId ? (
        <MerchantOrderCancelDialog
          open={Boolean(cancelOrderId)}
          orderId={cancelOrderId}
          paidAmount={(() => {
            const paid = orders.find((o) => o.id === cancelOrderId)?.paidOnline;
            return paid ? formatOrderAmount(paid.amount, 'ETB') : null;
          })()}
          isSubmitting={updatingOrderId === cancelOrderId && updatingAction === 'cancel'}
          onOpenChange={(open: boolean) => {
            if (!open && updatingAction !== 'cancel') {
              setCancelOrderId(null);
            }
          }}
          onConfirm={(reason: string) => void updateOrderStatus(cancelOrderId, 'CANCELLED', reason)}
        />
      ) : null}
    </div>
  );
}
