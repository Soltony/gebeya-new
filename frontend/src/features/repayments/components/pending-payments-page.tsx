'use client';

/* Moved from gebeya/src/app/admin/pending-payments/page.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/shared/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Button } from '@/shared/shadcn/button';
import { Badge } from '@/shared/shadcn/badge';
import { Input } from '@/shared/shadcn/input';
import { Loader2, ChevronLeft, ChevronRight, Search, Calendar as CalendarIcon } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Label } from '@/shared/shadcn/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { cn } from '@/shared/gebeya/lib/utils';
import {
  LISTABLE_PENDING_PAYMENT_STATUSES,
  PENDING_PAYMENT_STATUS,
  isResolvablePendingPaymentStatus,
} from '@/shared/gebeya/lib/pending-payment-status';
import { Tabs, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { DirectPaymentsPanel } from '@/features/repayments/components/direct-payments-panel';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';
type PendingPaymentRow = {
  id: string;
  transactionId: string;
  loanId: string;
  borrowerId: string;
  amount: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  loan: {
    id: string;
    loanAmount: number;
    repaidAmount: number | null;
    repaymentStatus: string;
    dueDate: string | null;
    disbursedDate: string | null;
    productName: string | null;
    providerName: string | null;
    providerId: string | null;
  } | null;
  phoneNumber: string;
  accountNumber: string | null;
  pendingApproval: {
    changeId: string;
    requestedAt: string;
  } | null;
};

const ITEMS_PER_PAGE = 20;

/** Intent statuses named under status.<STATUS>, with an explanation under statusHint.<STATUS>. */
const NAMED_STATUSES = new Set(['PENDING', 'EXPIRED', 'FAILED', 'COMPLETED']);

export default function PendingPaymentsPage() {
  const locale = useLocale();
  const t = useTranslations('repayments.pendingPaymentsPage');
  useRequirePermission(['pending-payments', 'reversals']);

  const { toast } = useToast();
  const [rows, setRows] = useState<PendingPaymentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [status, setStatus] = useState<string>(PENDING_PAYMENT_STATUS.Pending);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [resolveDialogOpen, setResolveDialogOpen] = useState(false);
  const [resolvingRow, setResolvingRow] = useState<PendingPaymentRow | null>(null);
  const [ftReference, setFtReference] = useState('');
  const [paymentDate, setPaymentDate] = useState<Date | undefined>(new Date());
  const [isResolving, setIsResolving] = useState(false);
  const [kind, setKind] = useState<'loans' | 'orders'>('loans');

  // ?type=orders opens the order payments view (linked from the Direct Payment report).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('type') === 'orders') setKind('orders');
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    p.set('page', String(page));
    p.set('limit', String(ITEMS_PER_PAGE));
    p.set('status', status);
    if (fromDate) p.set('from', fromDate);
    if (toDate) p.set('to', toDate);
    if (debouncedSearch) p.set('search', debouncedSearch);
    return p.toString();
  }, [page, status, fromDate, toDate, debouncedSearch]);

  useEffect(() => {
    const fetchRows = async () => {
      setIsLoading(true);
      try {
        const res = await bffFetch(`/api/pending-payments?${query}`);
        if (!res.ok) throw new Error(t('failedToFetchPending'));
        const data = await res.json();
        setRows(data.rows || []);
        setTotalPages(data.totalPages || 1);
      } catch (e: any) {
        toast({
          title: t('error'),
          description: String(e?.message ?? e),
          variant: 'destructive',
        });
      } finally {
        setIsLoading(false);
      }
    };

    void fetchRows();
  }, [query, toast, t]);

  const openResolveDialog = (row: PendingPaymentRow) => {
    setResolvingRow(row);
    setFtReference('');
    setPaymentDate(new Date(row.createdAt));
    setResolveDialogOpen(true);
  };

  const submitResolve = async () => {
    if (!resolvingRow || !ftReference.trim()) {
      toast({
        title: t('error'),
        description: t('pleaseEnterAValid'),
        variant: 'destructive',
      });
      return;
    }

    setIsResolving(true);
    try {
      const res = await bffFetch('/api/pending-payments/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pendingPaymentId: resolvingRow.id,
          ftReference: ftReference.trim(),
          paymentDate: paymentDate?.toISOString(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('resolveRequestFailed'));

      toast({
        title: t('submitted'),
        description: t('resolveRequestSubmittedFor'),
      });
      setResolveDialogOpen(false);
      setResolvingRow(null);
      setFtReference('');

      // Refresh page
      const refresh = await bffFetch(`/api/pending-payments?${query}`);
      const refreshed = await refresh.json();
      setRows(refreshed.rows || []);
      setTotalPages(refreshed.totalPages || 1);
    } catch (e: any) {
      toast({
        title: t('error'),
        description: String(e?.message ?? e),
        variant: 'destructive',
      });
    } finally {
      setIsResolving(false);
    }
  };

  const statusBadge = (row: PendingPaymentRow) => {
    if (row.pendingApproval) {
      return <Badge variant="outline">{t('pendingApproval')}</Badge>;
    }
    const normalized = (row.status || '').toUpperCase();
    const label = NAMED_STATUSES.has(normalized) ? t(`statusName.${normalized}`) : row.status;
    if (normalized === PENDING_PAYMENT_STATUS.Completed) {
      return <Badge className="bg-green-700 text-white">{label}</Badge>;
    }
    if (normalized === PENDING_PAYMENT_STATUS.Pending) {
      return <Badge className="bg-yellow-600 text-white">{label}</Badge>;
    }
    return <Badge variant="secondary">{label}</Badge>;
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('pendingPayments')}</h2>
          <p className="text-muted-foreground">{t('paymentsTheGatewayOr')}</p>
        </div>
      </div>

      <Tabs value={kind} onValueChange={(value) => setKind(value as 'loans' | 'orders')}>
        <TabsList>
          <TabsTrigger value="loans">{t('loanRepayments')}</TabsTrigger>
          <TabsTrigger value="orders">{t('orderPayments')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {kind === 'orders' ? (
        <DirectPaymentsPanel />
      ) : (
        <>
          <div className="flex items-center justify-end">
            <div className="flex items-end gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t('status')}</span>
                <Select
                  value={status}
                  onValueChange={(value) => {
                    setStatus(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LISTABLE_PENDING_PAYMENT_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {NAMED_STATUSES.has(s) ? t(`statusName.${s}`) : s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t('from')}</span>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-[160px]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t('to')}</span>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-[160px]"
                />
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                placeholder={t('searchByTransactionId')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            {searchQuery && (
              <Button variant="ghost" size="sm" onClick={() => setSearchQuery('')}>
                {t('clear')}
              </Button>
            )}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                {t('payments', {
                  status: NAMED_STATUSES.has(status) ? t(`statusName.${status}`) : status,
                })}
              </CardTitle>
              <CardDescription>{t('submitAResolveRequest')}</CardDescription>
              {status !== PENDING_PAYMENT_STATUS.Pending && (
                <p className="text-sm text-amber-600 dark:text-amber-500">
                  {NAMED_STATUSES.has(status) ? t(`statusHint.${status}`) : null}
                </p>
              )}
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('date')}</TableHead>
                    <TableHead>{t('status')}</TableHead>
                    <TableHead>{t('borrower')}</TableHead>
                    <TableHead>{t('account')}</TableHead>
                    <TableHead>{t('loan')}</TableHead>
                    <TableHead>{t('product')}</TableHead>
                    <TableHead>{t('amount')}</TableHead>
                    <TableHead>{t('txnId')}</TableHead>
                    <TableHead className="text-right">{t('action')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <TableRow>
                      <TableCell colSpan={9} className="h-24 text-center">
                        <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                      </TableCell>
                    </TableRow>
                  ) : rows.length ? (
                    rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          {format(new Date(r.createdAt), 'yyyy-MM-dd HH:mm:ss')}
                        </TableCell>
                        <TableCell>{statusBadge(r)}</TableCell>
                        <TableCell className="font-mono">{r.phoneNumber}</TableCell>
                        <TableCell className="font-mono">{r.accountNumber || '—'}</TableCell>
                        <TableCell className="font-mono">{r.loanId}</TableCell>
                        <TableCell>
                          {r.loan?.productName || '—'}
                          {r.loan?.providerName && (
                            <div className="text-xs text-muted-foreground">
                              ({r.loan.providerName})
                            </div>
                          )}
                        </TableCell>
                        <TableCell>{r.amount}</TableCell>
                        <TableCell className="font-mono">{r.transactionId}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={
                              !!r.pendingApproval || !isResolvablePendingPaymentStatus(r.status)
                            }
                            onClick={() => openResolveDialog(r)}
                          >
                            {r.pendingApproval ? t('pendingApproval') : t('markSuccessful')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={9} className="h-24 text-center">
                        {t('noPaymentsFound', {
                          status: (NAMED_STATUSES.has(status)
                            ? t(`statusName.${status}`)
                            : status
                          ).toLowerCase(),
                        })}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
            <CardFooter className="flex items-center justify-between">
              <div className="text-sm text-muted-foreground">
                {t('pageOf', { page, totalPages })}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                  {t('prev')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                >
                  {t('next')}
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </CardFooter>
          </Card>

          {/* Resolve Dialog */}
          <Dialog open={resolveDialogOpen} onOpenChange={setResolveDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('markPaymentAsSuccessful')}</DialogTitle>
                <DialogDescription>{t('enterTheFtReference')}</DialogDescription>
              </DialogHeader>
              {resolvingRow && (
                <div className="space-y-4 py-4">
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className="text-muted-foreground">{t('borrower2')}</div>
                    <div className="font-mono">{resolvingRow.phoneNumber}</div>
                    <div className="text-muted-foreground">{t('loanId')}</div>
                    <div className="font-mono">{resolvingRow.loanId}</div>
                    <div className="text-muted-foreground">{t('amount2')}</div>
                    <div>{t('etb', { amount: resolvingRow.amount })}</div>
                    <div className="text-muted-foreground">{t('product2')}</div>
                    <div>{resolvingRow.loan?.productName || '—'}</div>
                    <div className="text-muted-foreground">{t('originalTransactionId')}</div>
                    <div className="font-mono">{resolvingRow.transactionId}</div>
                  </div>
                  <div className="grid gap-4 py-4">
                    <div className="grid grid-cols-4 items-center gap-4">
                      <Label htmlFor="ftRef" className="text-right">
                        {t('ftReference')}
                      </Label>
                      <Input
                        id="ftRef"
                        value={ftReference}
                        onChange={(e) => setFtReference(e.target.value)}
                        className="col-span-3"
                        placeholder={t('eGFt123456789')}
                      />
                    </div>
                    <div className="grid grid-cols-4 items-center gap-4">
                      <Label className="text-right">{t('paymentDate')}</Label>
                      <div className="col-span-3">
                        <Button
                          variant={'outline'}
                          disabled
                          className={cn(
                            'w-full justify-start text-left font-normal cursor-not-allowed opacity-100',
                            !paymentDate && 'text-muted-foreground',
                          )}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {paymentDate ? (
                            formatDate(paymentDate, locale, { dateStyle: 'long' })
                          ) : (
                            <span>{t('pickADate')}</span>
                          )}
                        </Button>
                        <p className="text-[10px] text-muted-foreground mt-1">
                          {t('lockedToTheDate')}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setResolveDialogOpen(false)}
                  disabled={isResolving}
                >
                  {t('close')}
                </Button>
                <Button onClick={submitResolve} disabled={isResolving || !ftReference.trim()}>
                  {isResolving ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> {t('submitting')}
                    </span>
                  ) : (
                    t('submitForApproval')
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
