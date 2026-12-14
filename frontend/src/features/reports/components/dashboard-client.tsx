'use client';

/* Moved from gebeya/src/components/admin/dashboard-client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import React, { useMemo, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import type { LoanProvider, DashboardData } from '@/shared/gebeya/lib/types';
import {
  FileCheck2,
  Wallet,
  TrendingUp,
  DollarSign,
  Receipt,
  Banknote,
  AlertCircle,
  TrendingDown,
  Users,
  Landmark,
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/shared/shadcn/tabs';
// ...existing code...

interface LedgerData {
  principal: number;
  interest: number;
  serviceFee: number;
  penalty: number;
  tax: number;
}

interface IncomeData {
  interest: number;
  serviceFee: number;
  penalty: number;
}

interface DashboardClientProps {
  dashboardData: {
    providers: LoanProvider[];
    overallData: DashboardData;
    providerSpecificData: Record<string, DashboardData>;
  };
}

const formatCurrency = (amount: number) => {
  return (
    new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      amount,
    ) + ' ETB'
  );
};

const LedgerDetailRow = ({ title, value }: { title: string; value: number }) => (
  <div className="flex justify-between items-baseline text-sm py-2 border-b last:border-none">
    <span className="text-muted-foreground">{title}</span>
    <span className="font-mono font-medium">{formatCurrency(value)}</span>
  </div>
);

const DashboardView = ({ data, color }: { data: DashboardData; color: string }) => {
  const t = useTranslations('reports.dashboardClient');
  const {
    totalLoans,
    totalDisbursed,
    dailyDisbursement,
    dailyRepayments,
    repaymentRate,
    atRiskLoans,
    totalUsers,
    loanDisbursementData,
    loanStatusData: rawLoanStatusData,
    recentActivity,
    productOverview,
    initialFund,
    providerFund,
    receivables,
    collections,
    income,
  } = data;

  const totalIncome = Object.values(income).reduce((sum, val) => sum + val, 0);

  const loanStatusData = useMemo(
    () => [
      {
        name: t('chartPaid'),
        value: rawLoanStatusData.find((d) => d.name === 'Paid')?.value || 0,
        color: color,
      },
      {
        name: t('chartActiveUnpaid'),
        value: rawLoanStatusData.find((d) => d.name === 'Active (Unpaid)')?.value || 0,
        color: `${color}B3`,
      }, // 70% opacity
      {
        name: t('chartOverdue'),
        value: rawLoanStatusData.find((d) => d.name === 'Overdue')?.value || 0,
        color: `${color}66`,
      }, // 40% opacity
    ],
    [rawLoanStatusData, color, t],
  );

  const productTotals = useMemo(() => {
    const active = productOverview.reduce((sum, p) => sum + p.active, 0);
    const defaulted = productOverview.reduce((sum, p) => sum + p.defaulted, 0);
    return { active, defaulted, defaultRate: active > 0 ? (defaulted / active) * 100 : 0 };
  }, [productOverview]);

  const RADIAN = Math.PI / 180;
  const renderCustomizedLabel = ({
    cx,
    cy,
    midAngle,
    innerRadius,
    outerRadius,
    percent,
    index,
    name,
    value,
  }: any) => {
    if (value === 0) return null;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);

    return (
      <text
        x={x}
        y={y}
        fill="white"
        textAnchor="middle"
        dominantBaseline="central"
        className="text-xs font-bold"
      >
        {`${(percent * 100).toFixed(0)}%`}
      </text>
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('initialFund')}</CardTitle>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(initialFund)}</div>
            <p className="text-xs text-muted-foreground">{t('totalStartingCapital')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('providerFundLive')}</CardTitle>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(providerFund)}</div>
            <p className="text-xs text-muted-foreground">{t('capitalRemainingForDisbursement')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('totalDisbursed')}</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(totalDisbursed)}</div>
            <p className="text-xs text-muted-foreground">{t('allTimeTotalCapital')}</p>
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('dailyDisbursement')}</CardTitle>
            <ArrowUpNarrowWide className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(dailyDisbursement)}</div>
            <p className="text-xs text-muted-foreground">{t('totalDisbursedToday')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('dailyRepayments')}</CardTitle>
            <ArrowDownWideNarrow className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(dailyRepayments)}</div>
            <p className="text-xs text-muted-foreground">{t('totalRepaidToday')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('totalLoans')}</CardTitle>
            <Landmark className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalLoans}</div>
            <p className="text-xs text-muted-foreground">{t('allTimeTotalLoans')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('totalBorrowers')}</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalUsers}</div>
            <p className="text-xs text-muted-foreground">{t('uniqueCustomersWithLoans')}</p>
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>{t('loanDisbursementOverTime')}</CardTitle>
            <CardDescription>{t('last7Days')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={loanDisbursementData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                <YAxis
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => `ETB${value}`}
                />
                <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '0.5rem' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line
                  type="monotone"
                  dataKey="amount"
                  stroke={color}
                  strokeWidth={2}
                  activeDot={{ r: 8 }}
                  name={t('amount')}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>{t('loanStatusDistribution')}</CardTitle>
            <CardDescription>{t('aBreakdownOfAll')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={loanStatusData}
                  cx="50%"
                  cy="50%"
                  labelLine={false}
                  label={renderCustomizedLabel}
                  outerRadius={80}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {loanStatusData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Legend iconType="circle" wrapperStyle={{ fontSize: '12px' }} />
                <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '0.5rem' }} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t('receivables')}</CardTitle>
            <CardDescription>{t('amountsCurrentlyReceivableUncollected')}</CardDescription>
          </CardHeader>
          <CardContent>
            <LedgerDetailRow title={t('principalReceivable')} value={receivables.principal} />
            <LedgerDetailRow title={t('interestReceivable')} value={receivables.interest} />
            <LedgerDetailRow title={t('serviceFeeReceivable')} value={receivables.serviceFee} />
            <LedgerDetailRow title={t('penaltyReceivable')} value={receivables.penalty} />
            <LedgerDetailRow title={t('taxReceivable')} value={receivables.tax} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('collections')}</CardTitle>
            <CardDescription>{t('amountsAlreadyCollected')}</CardDescription>
          </CardHeader>
          <CardContent>
            <LedgerDetailRow title={t('principalReceived')} value={collections.principal} />
            <LedgerDetailRow title={t('interestReceived')} value={collections.interest} />
            <LedgerDetailRow title={t('serviceFeeReceived')} value={collections.serviceFee} />
            <LedgerDetailRow title={t('penaltyReceived')} value={collections.penalty} />
            <LedgerDetailRow title={t('taxReceived')} value={collections.tax} />
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 mt-4">
        <Card className="col-span-full">
          <CardHeader>
            <CardTitle>{t('loanProductsOverview')}</CardTitle>
            <CardDescription>{t('activeLoansAreUnpaid')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('product')}</TableHead>
                  <TableHead>{t('provider')}</TableHead>
                  <TableHead className="text-right">{t('activeLoans')}</TableHead>
                  <TableHead className="text-right">{t('loansInDefault')}</TableHead>
                  <TableHead className="text-right">{t('defaultRate')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {productOverview.map((product) => (
                  <TableRow key={`${product.provider}-${product.name}`}>
                    <TableCell>{product.name}</TableCell>
                    <TableCell>{product.provider}</TableCell>
                    <TableCell className="text-right">{product.active}</TableCell>
                    <TableCell
                      className={`text-right ${product.defaulted > 0 ? 'text-destructive font-medium' : ''}`}
                    >
                      {product.defaulted}
                    </TableCell>
                    <TableCell
                      className={`text-right ${product.defaulted > 0 ? 'text-destructive font-medium' : ''}`}
                    >
                      {product.defaultRate.toFixed(1)}%
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="font-semibold">
                    {t('total')}
                  </TableCell>
                  <TableCell className="text-right font-semibold">{productTotals.active}</TableCell>
                  <TableCell className="text-right font-semibold">
                    {productTotals.defaulted}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {productTotals.defaultRate.toFixed(1)}%
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export function DashboardClient({ dashboardData: initialDashboardData }: DashboardClientProps) {
  const t = useTranslations('reports.dashboardClient');
  const { currentUser } = useAuth();
  const [dashboardData, setDashboardData] = useState(initialDashboardData);
  // SignalR logic removed; dashboard updates will not be received in real-time

  const { providers, overallData, providerSpecificData } = dashboardData;

  const isSuperAdmin = currentUser?.role === 'Super Admin' || currentUser?.role === 'Admin';

  const themeColor = React.useMemo(() => {
    if (isSuperAdmin) {
      return providers.find((p) => p.name === 'NIb Bank')?.colorHex || '#fdb913';
    }
    return providers.find((p) => p.name === currentUser?.providerName)?.colorHex || '#fdb913';
  }, [currentUser, providers, isSuperAdmin]);

  if (!overallData) {
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('dashboard')}</h2>
        <p>{t('loadingDashboardData')}</p>
      </div>
    );
  }

  if (!isSuperAdmin) {
    const providerData = overallData;
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('dashboard')}</h2>
        <DashboardView data={providerData} color={themeColor} />
      </div>
    );
  }

  // Super admin view with tabs
  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <h2 className="text-3xl font-bold tracking-tight">{t('dashboard')}</h2>
      <Tabs defaultValue="overall">
        <TabsList>
          <TabsTrigger value="overall">{t('overall')}</TabsTrigger>
          {providers.map((provider) => (
            <TabsTrigger key={provider.id} value={provider.id}>
              {provider.name}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overall" className="mt-4">
          <DashboardView data={overallData} color={themeColor} />
        </TabsContent>

        {providers.map((provider) => {
          const data = providerSpecificData[provider.id];
          return (
            <TabsContent key={provider.id} value={provider.id} className="mt-4">
              {data ? (
                <DashboardView data={data} color={provider.colorHex || themeColor} />
              ) : (
                <p>{t('loadingDataFor', { name: provider.name })}</p>
              )}
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}
