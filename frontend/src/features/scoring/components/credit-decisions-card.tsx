'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { ChevronLeft, ChevronRight, Loader2 as Loader, Search } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Badge } from '@/shared/shadcn/badge';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import type { LoanProduct } from '@/shared/gebeya/lib/types';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { ScoreBreakdownTable, type ParameterScore } from './score-simulator';

/** A recorded credit decision (GET /api/scoring-decisions). */
interface Decision {
  id: string;
  createdAt: string;
  borrowerId: string;
  productId: string;
  productName: string | null;
  version: number | null;
  score: number;
  maxScore: number;
  breakdown: ParameterScore[];
  tier: { fromScore: number; toScore: number; loanAmount: number | null } | null;
  maxLoanAmount: number;
  requestedAmount: number | null;
  isEligible: boolean;
  reason: string;
  loanId: string | null;
}

const ALL = 'all';
const amount = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * The credit decisions of loan requests (CreditScoreDecision): the score, limit and outcome, and
 * how each parameter counted. Every lookup is recorded in the audit trail.
 */
export function CreditDecisionsCard({
  providerId,
  products,
}: {
  providerId: string;
  products: LoanProduct[];
}) {
  const t = useTranslations('scoring');
  const [borrower, setBorrower] = useState('');
  const [productId, setProductId] = useState(ALL);
  const [outcome, setOutcome] = useState(ALL);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ borrower: '', productId: ALL, outcome: ALL });
  const [data, setData] = useState<{ items: Decision[]; total: number; totalPages: number } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Decision | null>(null);

  const load = useCallback(async () => {
    if (!providerId) return;
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ providerId, page: String(page), limit: '20' });
      if (filters.borrower.trim()) query.set('borrower', filters.borrower.trim());
      if (filters.productId !== ALL) query.set('productId', filters.productId);
      if (filters.outcome !== ALL) query.set('outcome', filters.outcome);
      const response = await bffFetch(`/api/scoring-decisions?${query.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error || t('decisions.error'));
      setData(body);
    } catch (e: any) {
      setData(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [providerId, page, filters, t]);

  useEffect(() => {
    load();
  }, [load]);

  // Another provider starts on the first page with no filters.
  useEffect(() => {
    setPage(1);
    setFilters({ borrower: '', productId: ALL, outcome: ALL });
    setBorrower('');
    setProductId(ALL);
    setOutcome(ALL);
  }, [providerId]);

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setFilters({ borrower, productId, outcome });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('decisions.title')}</CardTitle>
        <CardDescription>{t('decisions.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="flex flex-col gap-2 md:flex-row" onSubmit={search}>
          <Input
            value={borrower}
            onChange={(e) => setBorrower(e.target.value)}
            placeholder={t('decisions.borrower')}
            inputMode="numeric"
            className="md:max-w-xs"
          />
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger className="md:w-56" aria-label={t('decisions.product')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('decisions.allProducts')}</SelectItem>
              {products.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={outcome} onValueChange={setOutcome}>
            <SelectTrigger className="md:w-44" aria-label={t('decisions.outcome')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('decisions.allOutcomes')}</SelectItem>
              <SelectItem value="approved">{t('decisions.approved')}</SelectItem>
              <SelectItem value="declined">{t('decisions.declined')}</SelectItem>
            </SelectContent>
          </Select>
          <Button type="submit" variant="outline" disabled={loading}>
            {loading ? (
              <Loader className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-2 h-4 w-4" />
            )}
            {t('decisions.search')}
          </Button>
        </form>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="border rounded-md">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('decisions.date')}</TableHead>
                <TableHead>{t('decisions.borrowerCol')}</TableHead>
                <TableHead>{t('decisions.product')}</TableHead>
                <TableHead className="text-right">{t('decisions.score')}</TableHead>
                <TableHead>{t('decisions.outcome')}</TableHead>
                <TableHead className="text-right">{t('decisions.requested')}</TableHead>
                <TableHead className="text-right">{t('decisions.limit')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.items ?? []).map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="whitespace-nowrap">
                    {format(new Date(d.createdAt), 'yyyy-MM-dd HH:mm')}
                  </TableCell>
                  <TableCell>{d.borrowerId}</TableCell>
                  <TableCell>{d.productName ?? d.productId}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {d.maxScore > 0 ? `${d.score} / ${d.maxScore}` : t('decisions.notScored')}
                  </TableCell>
                  <TableCell>
                    {d.isEligible ? (
                      <Badge variant="secondary">{t('decisions.approved')}</Badge>
                    ) : (
                      <Badge variant="destructive">{t('decisions.declined')}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {amount(d.requestedAmount)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {amount(d.maxLoanAmount)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setViewing(d)}>
                      {t('decisions.details')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!loading && (data?.items.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                    {t('decisions.empty')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
            <span>{t('decisions.page', { page, pages: data.totalPages, total: data.total })}</span>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
              aria-label={t('decisions.previous')}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={page >= data.totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              aria-label={t('decisions.next')}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={!!viewing} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {viewing && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {t('decisions.detailTitle', {
                    date: format(new Date(viewing.createdAt), 'yyyy-MM-dd HH:mm'),
                  })}
                </DialogTitle>
                <DialogDescription>
                  {viewing.borrowerId} · {viewing.productName ?? viewing.productId} ·{' '}
                  {viewing.version !== null
                    ? t('decisions.version', { version: viewing.version })
                    : t('decisions.providerRules')}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  {viewing.isEligible ? (
                    <Badge variant="secondary">{t('decisions.approved')}</Badge>
                  ) : (
                    <Badge variant="destructive">{t('decisions.declined')}</Badge>
                  )}
                  <span className="font-semibold">
                    {t('decisions.score')} {viewing.score} / {viewing.maxScore}
                  </span>
                  <span className="text-muted-foreground">
                    {viewing.tier
                      ? t('decisions.tier', {
                          from: viewing.tier.fromScore,
                          to: viewing.tier.toScore,
                          amount: amount(viewing.tier.loanAmount),
                        })
                      : t('decisions.noTier')}
                  </span>
                </div>
                <p>
                  <span className="text-muted-foreground">{t('decisions.reason')}: </span>
                  {viewing.reason}
                </p>
                <p className="text-muted-foreground">
                  {t('decisions.requested')}: {amount(viewing.requestedAmount)} ·{' '}
                  {t('decisions.limit')}: {amount(viewing.maxLoanAmount)} ·{' '}
                  {viewing.loanId
                    ? `${t('decisions.loan')} ${viewing.loanId}`
                    : t('decisions.noLoan')}
                </p>
                {viewing.breakdown.length > 0 && (
                  <ScoreBreakdownTable breakdown={viewing.breakdown} />
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
