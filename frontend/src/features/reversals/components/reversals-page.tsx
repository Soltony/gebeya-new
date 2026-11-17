'use client';

/* Moved from gebeya/src/app/admin/reversals/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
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
import { Loader2, ChevronLeft, ChevronRight, Search } from 'lucide-react';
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

import { bffFetch } from '@/infrastructure/api/bff-fetch';
type ReversalRow = {
  id: string;
  transactionId: string | null;
  providerId: string;
  originalProviderId: string | null;
  creditAccount: string | null;
  customerAccount: string | null;
  amount: number | null;
  statusCode: number | null;
  createdAt: string;
  borrowerId: string | null;
  loanId: string | null;
  reversed: { reversedAt: string; reversedBy: string } | null;
  cancelled: { cancelledAt: string; cancelledBy: string } | null;
  pendingApproval: {
    changeId: string;
    requestedAt: string;
    requestedBy: string;
    type: string;
  } | null;
  isFailure: boolean;
  isPosted?: boolean;
  disbursementStatus?: string;
};

type FilterMode = 'failed' | 'all' | 'posted';

const ITEMS_PER_PAGE = 20;

export default function ReversalsPage() {
  const t = useTranslations('reversals.reversalsPage');
  // Check for reversals permission
  useRequirePermission('reversals');

  const { toast } = useToast();
  const [rows, setRows] = useState<ReversalRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('failed');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancellingRow, setCancellingRow] = useState<ReversalRow | null>(null);
  const [cancelTransactionId, setCancelTransactionId] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(1); // Reset to first page on search
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    p.set('page', String(page));
    p.set('limit', String(ITEMS_PER_PAGE));
    p.set('filter', filterMode);
    if (fromDate) p.set('from', fromDate);
    if (toDate) p.set('to', toDate);
    if (debouncedSearch) p.set('search', debouncedSearch);
    return p.toString();
  }, [page, fromDate, toDate, filterMode, debouncedSearch]);

  useEffect(() => {
    const fetchRows = async () => {
      setIsLoading(true);
      try {
        const res = await bffFetch(`/api/reversals?${query}`);
        if (!res.ok) throw new Error(t('failedToFetchReversal'));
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

  const reverseTx = async (row: ReversalRow) => {
    setReversingId(row.id);
    try {
      const isPosted = row.isPosted || row.disbursementStatus === 'POSTED';
      const res = await bffFetch('/api/reversals/reverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isPosted ? { loanId: row.loanId, isPosted: true } : { id: row.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('reversalFailed'));

      toast({
        title: t('submitted'),
        description: t('reversalRequestSubmittedFor'),
      });

      // Refresh page
      const refresh = await bffFetch(`/api/reversals?${query}`);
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
      setReversingId(null);
    }
  };

  const openCancelDialog = (row: ReversalRow) => {
    setCancellingRow(row);
    setCancelTransactionId('');
    setCancelDialogOpen(true);
  };

  const cancelTx = async () => {
    if (!cancellingRow || !cancelTransactionId.trim()) {
      toast({
        title: t('error'),
        description: t('pleaseEnterAValid'),
        variant: 'destructive',
      });
      return;
    }

    setIsCancelling(true);
    try {
      const isPosted = cancellingRow.isPosted || cancellingRow.disbursementStatus === 'POSTED';
      const res = await bffFetch('/api/reversals/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isPosted
            ? {
                loanId: cancellingRow.loanId,
                isPosted: true,
                transactionId: cancelTransactionId.trim(),
              }
            : {
                id: cancellingRow.id,
                transactionId: cancelTransactionId.trim(),
              },
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('cancelFailed'));

      toast({
        title: t('submitted'),
        description: t('cancelRequestSubmittedFor'),
      });
      setCancelDialogOpen(false);
      setCancellingRow(null);
      setCancelTransactionId('');

      // Refresh page
      const refresh = await bffFetch(`/api/reversals?${query}`);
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
      setIsCancelling(false);
    }
  };

  const statusBadge = (row: ReversalRow) => {
    if (row.reversed) return <Badge className="bg-green-600 text-white">{t('reversed')}</Badge>;
    if (row.cancelled) return <Badge className="bg-blue-600 text-white">{t('cancelled')}</Badge>;
    if (row.pendingApproval) {
      const cancel = row.pendingApproval.type === 'DisbursementCancel';
      return <Badge variant="outline">{cancel ? t('pendingCancel') : t('pendingReversal')}</Badge>;
    }
    // Show "Posted" for loans without disbursement transaction
    if (row.isPosted || row.disbursementStatus === 'POSTED')
      return <Badge className="bg-yellow-600 text-white">{t('posted')}</Badge>;
    if (row.disbursementStatus === 'SUCCESS')
      return <Badge className="bg-green-600 text-white">{t('success')}</Badge>;
    if (row.statusCode == null)
      return <Badge className="bg-red-600 text-white">{t('failed')}</Badge>;
    if (row.statusCode >= 200 && row.statusCode < 300)
      return <Badge className="bg-green-600 text-white">{t('ok')}</Badge>;
    return <Badge className="bg-red-600 text-white">{t('failed')}</Badge>;
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('reversals')}</h2>
          <p className="text-muted-foreground">
            {filterMode === 'posted'
              ? t('loansPostedInternallyWithout')
              : filterMode === 'all'
                ? t('allDisbursementTransactions')
                : t('failedExternalDisbursementsThat')}
          </p>
        </div>
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t('filter')}</span>
            <Select
              value={filterMode}
              onValueChange={(v) => {
                setFilterMode(v as FilterMode);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder={t('filter')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="failed">{t('failedOnly')}</SelectItem>
                <SelectItem value="posted">{t('postedOnly')}</SelectItem>
                <SelectItem value="all">{t('allTransactions')}</SelectItem>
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
            placeholder={t('searchByAccountNumber')}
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
            {filterMode === 'posted'
              ? t('postedLoansNoDisbursement')
              : filterMode === 'all'
                ? t('allDisbursements')
                : t('failedDisbursements')}
          </CardTitle>
          <CardDescription>
            {filterMode === 'posted'
              ? t('theseLoansWerePosted')
              : filterMode === 'all'
                ? t('viewAllDisbursementTransactions')
                : t('submitAReversalRequest')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('date')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead>{t('provider')}</TableHead>
                <TableHead>{t('creditAccount')}</TableHead>
                <TableHead>{t('customerAccount')}</TableHead>
                <TableHead>{t('amount')}</TableHead>
                <TableHead>{t('txnId')}</TableHead>
                <TableHead>{t('loan')}</TableHead>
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
                rows.map((r) => {
                  const internalProviderId = r.originalProviderId || r.providerId;
                  const isPostedOnly = r.isPosted || r.disbursementStatus === 'POSTED';
                  // For posted loans, allow reverse/cancel if not already processed
                  const canActOnPosted =
                    isPostedOnly && !r.reversed && !r.cancelled && !r.pendingApproval;
                  // For failed disbursements, same as before
                  const canReverse =
                    !r.reversed &&
                    !r.cancelled &&
                    !r.pendingApproval &&
                    (r.isFailure || isPostedOnly);
                  return (
                    <TableRow key={r.id}>
                      <TableCell>{format(new Date(r.createdAt), 'yyyy-MM-dd HH:mm:ss')}</TableCell>
                      <TableCell>{statusBadge(r)}</TableCell>
                      <TableCell className="font-mono">{internalProviderId}</TableCell>
                      <TableCell className="font-mono">{r.creditAccount || '—'}</TableCell>
                      <TableCell className="font-mono">{r.customerAccount || '—'}</TableCell>
                      <TableCell>{r.amount ?? '—'}</TableCell>
                      <TableCell className="font-mono">{r.transactionId ?? '—'}</TableCell>
                      <TableCell className="font-mono">{r.loanId ?? '—'}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            disabled={!canReverse || reversingId === r.id}
                            onClick={() => void reverseTx(r)}
                          >
                            {reversingId === r.id ? (
                              <span className="inline-flex items-center gap-2">
                                <Loader2 className="h-4 w-4 animate-spin" /> {t('submitting')}
                              </span>
                            ) : (
                              t('reverse')
                            )}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={!canReverse}
                            onClick={() => openCancelDialog(r)}
                          >
                            {t('cancel')}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={9} className="h-24 text-center">
                    {filterMode === 'posted'
                      ? t('noPostedLoansWithout')
                      : filterMode === 'all'
                        ? t('noDisbursementTransactionsFound')
                        : t('noFailedDisbursementsFound')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
        <CardFooter className="flex items-center justify-between">
          <div className="text-sm text-muted-foreground">{t('pageOf', { page, totalPages })}</div>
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

      {/* Cancel Dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('cancelFailedDisbursement')}</DialogTitle>
            <DialogDescription>{t('enterTheCbsTransaction')}</DialogDescription>
          </DialogHeader>
          {cancellingRow && (
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="text-muted-foreground">{t('creditAccount2')}</div>
                <div className="font-mono">{cancellingRow.creditAccount}</div>
                <div className="text-muted-foreground">{t('customerAccount2')}</div>
                <div className="font-mono">{cancellingRow.customerAccount || '—'}</div>
                <div className="text-muted-foreground">{t('amount2')}</div>
                <div>{cancellingRow.amount ?? '—'}</div>
                <div className="text-muted-foreground">{t('loanId')}</div>
                <div className="font-mono">{cancellingRow.loanId ?? '—'}</div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="transactionId">{t('cbsTransactionId')}</Label>
                <Input
                  id="transactionId"
                  placeholder={t('enterTheTransactionId')}
                  value={cancelTransactionId}
                  onChange={(e) => setCancelTransactionId(e.target.value)}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCancelDialogOpen(false)}
              disabled={isCancelling}
            >
              {t('close')}
            </Button>
            <Button onClick={cancelTx} disabled={isCancelling || !cancelTransactionId.trim()}>
              {isCancelling ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> {t('saving')}
                </span>
              ) : (
                t('markAsSuccessful')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
