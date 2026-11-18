'use client';

/* Moved from gebeya/src/app/admin/merchant-dashboard/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/shared/shadcn/card';
import { Badge } from '@/shared/shadcn/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import Link from 'next/link';
import {
  ShoppingBag,
  DollarSign,
  Package,
  Clock,
  TrendingUp,
  Truck,
  Ban,
  BarChart3,
} from 'lucide-react';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    amount,
  ) + ' ETB';

const statusColors: Record<string, string> = {
  PENDING_MERCHANT_CONFIRMATION: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  ON_DELIVERY: 'bg-blue-100 text-blue-800 border-blue-300',
  CONFIRMED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  DELIVERED: 'bg-green-100 text-green-800 border-green-300',
  CANCELLED: 'bg-red-100 text-red-800 border-red-300',
};

/** Order statuses with a name under marketplace.merchantDashboardPage.status. */
const NAMED_STATUSES = new Set([
  'PENDING_MERCHANT_CONFIRMATION',
  'ON_DELIVERY',
  'CONFIRMED',
  'DELIVERED',
  'CANCELLED',
]);

interface DashboardData {
  totalOrders: number;
  totalRevenue: number;
  todaysOrders: number;
  todaysRevenue: number;
  pendingOrders: number;
  deliveredOrders: number;
  totalItems: number;
  activeItems: number;
  revenueByDay: { date: string; revenue: number; orders: number }[];
  topItems: { name: string; quantity: number; revenue: number }[];
  recentOrders: {
    id: string;
    status: string;
    totalAmount: number;
    paymentType: string;
    itemCount: number;
    createdAt: string;
  }[];
  ordersByStatus: { pending: number; confirmed: number; delivered: number; cancelled: number };
  paymentTypeBreakdown: { bnpl: number; direct: number; points?: number };
  /**
   * Delivered orders: the customers' loyalty points the bank pays the shop for
   * (through discount settlements), and the order value before them. Revenue
   * is net of points, as it is of bank discounts.
   */
  loyaltyPoints?: { totalDiscount: number; todaysDiscount: number; orderValueBeforePoints: number };
  /**
   * What the bank pays the shop (bank discounts and loyalty points) through
   * Discount Settlements: owed on delivered orders and not paid yet, paid, and
   * owed once the orders on their way are delivered. Null if unavailable.
   */
  bankPays?: { toCome: number; paid: number; afterDelivery: number } | null;
  /** Tracked items at or below their low-stock alert, emptiest first. */
  lowStock?: {
    itemId: string;
    itemName: string;
    label: string;
    locationName: string;
    available: number;
    lowStockThreshold: number | null;
  }[];
}

/**
 * Under the revenue: what the bank still owes the shop and what it has paid,
 * for its discounts and the customers' loyalty points.
 */
function BankPaysSummary({ pays }: Readonly<{ pays: DashboardData['bankPays'] }>) {
  const t = useTranslations('marketplace.merchantDashboardPage');
  if (!pays || pays.toCome + pays.paid + pays.afterDelivery === 0) return null;
  return (
    <div
      className="mt-2 rounded-md border bg-muted/40 px-2 py-1.5 text-xs"
      title={t('theBankPaysYou')}
    >
      <p className="font-medium">{t('fromTheBank')}</p>
      <p className="text-muted-foreground">
        <span className="font-medium text-amber-700">
          {t('stillToCome', { toCome: formatCurrency(pays.toCome) })}
        </span>
        {' · '}
        <span className="font-medium text-emerald-700">
          {t('paid', { paid: formatCurrency(pays.paid) })}
        </span>
      </p>
      {pays.afterDelivery > 0 ? (
        <p className="text-muted-foreground">
          {t('onceOrdersOnTheir', { afterDelivery: formatCurrency(pays.afterDelivery) })}
        </p>
      ) : null}
    </div>
  );
}

export default function MerchantDashboardPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('marketplace.merchantDashboardPage');
  useRequirePermission('merchants');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await bffFetch('/api/merchants/dashboard');
      if (res.ok) {
        setData(await res.json());
      } else {
        console.error('Dashboard API error:', res.status, await res.text());
      }
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">{t('loadingDashboard')}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('merchantDashboard')}</h2>
        <p className="text-muted-foreground">{t('unableToLoadDashboard')}</p>
      </div>
    );
  }

  const maxRevenue = Math.max(...data.revenueByDay.map((d) => d.revenue), 1);

  return (
    <div className="flex-1 space-y-6 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('merchantDashboard')}</h2>
        <p className="text-muted-foreground">{t('overviewOfYourStore')}</p>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('totalRevenue')}</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(data.totalRevenue)}</div>
            <p className="text-xs text-muted-foreground">
              {t('fromDeliveredOrders', { deliveredOrders: data.deliveredOrders })}
            </p>
            {data.loyaltyPoints && data.loyaltyPoints.totalDiscount > 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t('orderValueLoyaltyPoints', {
                  orderValueBeforePoints: formatCurrency(data.loyaltyPoints.orderValueBeforePoints),
                  totalDiscount: formatCurrency(data.loyaltyPoints.totalDiscount),
                })}
              </p>
            ) : null}
            <BankPaysSummary pays={data.bankPays} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('totalOrders')}</CardTitle>
            <ShoppingBag className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totalOrders}</div>
            <p className="text-xs text-muted-foreground">
              {t('today', { todaysOrders: data.todaysOrders })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('pendingOrders')}</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.pendingOrders}</div>
            <p className="text-xs text-muted-foreground">{t('awaitingConfirmation')}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('activeItems')}</CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.activeItems}</div>
            <p className="text-xs text-muted-foreground">
              {t('totalItems', { totalItems: data.totalItems })}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Today's Snapshot + Payment Type */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('todaySRevenue')}</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(data.todaysRevenue)}</div>
            {data.loyaltyPoints && data.loyaltyPoints.todaysDiscount > 0 ? (
              <p className="text-xs text-muted-foreground">
                {t('inLoyaltyPointsFrom', {
                  todaysDiscount: formatCurrency(data.loyaltyPoints.todaysDiscount),
                })}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('orderStatus')}</CardTitle>
            <Truck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-300">
                {t('pending', { pending: data.ordersByStatus.pending })}
              </Badge>
              <Badge variant="outline" className="bg-green-50 text-green-700 border-green-300">
                {t('delivered', { delivered: data.ordersByStatus.delivered })}
              </Badge>
              <Badge variant="outline" className="bg-red-50 text-red-700 border-red-300">
                {t('cancelled', { cancelled: data.ordersByStatus.cancelled })}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('paymentTypes')}</CardTitle>
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300">
                {t('bnpl', { bnpl: data.paymentTypeBreakdown.bnpl })}
              </Badge>
              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-300">
                {t('direct', { direct: data.paymentTypeBreakdown.direct })}
              </Badge>
              {data.paymentTypeBreakdown.points ? (
                <Badge variant="outline" className="bg-violet-50 text-violet-700 border-violet-300">
                  {t('points', { points: data.paymentTypeBreakdown.points })}
                </Badge>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Low stock */}
      {(data.lowStock?.length ?? 0) > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('lowStock')}</CardTitle>
            <CardDescription>
              {t('atOrBelowThe')}{' '}
              <Link href="/admin/merchants/inventory?lowOnly=1" className="underline">
                {t('seeAllStock')}
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('item')}</TableHead>
                  <TableHead>{t('location')}</TableHead>
                  <TableHead className="text-right">{t('available')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.lowStock!.map((row, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/admin/merchants/items/${row.itemId}#stock`}
                        className="hover:underline"
                      >
                        {row.itemName}
                      </Link>
                      {row.label && (
                        <span className="text-muted-foreground font-normal"> · {row.label}</span>
                      )}
                    </TableCell>
                    <TableCell>{row.locationName}</TableCell>
                    <TableCell
                      className={`text-right font-medium ${row.available === 0 ? 'text-red-600' : 'text-amber-600'}`}
                    >
                      {row.available}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Revenue Chart (simple bar) */}
      <Card>
        <CardHeader>
          <CardTitle>{t('revenueLast30Days')}</CardTitle>
          <CardDescription>{t('dailyRevenueFromDelivered')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-end gap-[2px] h-40">
            {data.revenueByDay.map((day, i) => (
              <div key={i} className="flex-1 group relative">
                <div
                  className="bg-amber-500 hover:bg-amber-600 rounded-t-sm transition-colors w-full"
                  style={{ height: `${Math.max((day.revenue / maxRevenue) * 100, 2)}%` }}
                />
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 hidden group-hover:block bg-popover border rounded px-2 py-1 text-xs shadow-md whitespace-nowrap z-10">
                  <div className="font-medium">{day.date}</div>
                  <div>{formatCurrency(day.revenue)}</div>
                  <div>{t('orders', { orders: day.orders })}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-xs text-muted-foreground mt-1">
            <span>{data.revenueByDay[0]?.date}</span>
            <span>{data.revenueByDay[data.revenueByDay.length - 1]?.date}</span>
          </div>
        </CardContent>
      </Card>

      {/* Top Items + Recent Orders */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Top Selling Items */}
        <Card>
          <CardHeader>
            <CardTitle>{t('topSellingItems')}</CardTitle>
            <CardDescription>{t('byRevenueFromDelivered')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('item')}</TableHead>
                  <TableHead className="text-right">{t('qtySold')}</TableHead>
                  <TableHead className="text-right">{t('revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.topItems.map((item, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    <TableCell className="text-right">{formatCurrency(item.revenue)}</TableCell>
                  </TableRow>
                ))}
                {data.topItems.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground py-4">
                      {t('noSalesDataYet')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Recent Orders */}
        <Card>
          <CardHeader>
            <CardTitle>{t('recentOrders')}</CardTitle>
            <CardDescription>{t('last10OrdersReceived')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('order')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('type')}</TableHead>
                  <TableHead className="text-right">{t('amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentOrders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="font-medium text-xs">{order.id.slice(0, 8)}...</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={statusColors[order.status] || ''}>
                        {NAMED_STATUSES.has(order.status)
                          ? t(`statusName.${order.status}`)
                          : order.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          order.paymentType === 'BNPL'
                            ? 'bg-amber-50 text-amber-700 border-amber-300'
                            : 'bg-blue-50 text-blue-700 border-blue-300'
                        }
                      >
                        {codeLabel(order.paymentType)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCurrency(order.totalAmount)}
                    </TableCell>
                  </TableRow>
                ))}
                {data.recentOrders.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground py-4">
                      {t('noOrdersYet')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
