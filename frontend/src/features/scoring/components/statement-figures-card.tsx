'use client';

/* Moved from Loan/src/components/admin/statement-figures-card.tsx (Credit_scoring branch); imports adapted to AppCore, texts in the `scoring` messages. */
import React, { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Badge } from '@/shared/shadcn/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Loader2, Search } from 'lucide-react';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';

/** One account's saved figures (backend borrowers/infrastructure/scripts/statement-figures-lookup.script.ts). */
type FiguresLookupResult = {
  accountNumber: string;
  /** Phones whose customer info holds these figures, and whether this is their active account. */
  borrowers: { phone: string; isActiveAccount: boolean }[];
  computedAt: string;
  ageDays: number;
  periodStart: string;
  periodEnd: string;
  transactionCount: number;
  usedForScoring: boolean;
  notUsedBecause: string | null;
  figures: { field: string; label: string; kind: string; about: string; value: number | null }[];
  /** Statement parameters defined in the Scoring Engine; `current` is false when their definition changed since. */
  custom: { field: string; name: string; value: number | null; current: boolean }[];
  months: { month: string; income: number; airtimeCount: number; airtimeValue: number }[];
  excludedFromIncome: { loanDisbursements: number; interest: number; reversals: number } | null;
};

/** The built-in figures the messages describe (scoring.figures.builtIn.*). */
const BUILT_IN = new Set([
  'avgMonthlyDeposit',
  'txCountRelevant',
  'avgUniqueDepositSources',
  'monthsAtEbirr',
  'billPaymentsCount',
  'avgMonthlyAirtimeCount',
  'avgMonthlyAirtimeValue',
  'withdrawalToDepositRatio',
  'avgBalance',
]);

function formatValue(value: number | null, kind: string) {
  if (value == null) return '—';
  return kind === 'count'
    ? value.toLocaleString('en-US', { maximumFractionDigits: 0 })
    : value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const money = (v: number) =>
  v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (ymd: string) => `${ymd.slice(6, 8)}/${ymd.slice(4, 6)}/${ymd.slice(0, 4)}`;

/**
 * Looks up the statement figures saved for an account or phone: the values scoring uses, whether
 * it may use them now, and the monthly totals behind the averages. Reads saved figures only.
 */
export function StatementFiguresCard() {
  const t = useTranslations('scoring.figures');
  const locale = useLocale();
  const { canModule } = usePermissions();
  const canView = canModule('scoring-engine', 'create') || canModule('scoring-engine', 'update');

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    query: string;
    results: FiguresLookupResult[];
    withoutBalances: boolean;
  } | null>(null);

  if (!canView) return null;

  const monthName = (key: string) =>
    new Date(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, 1).toLocaleDateString(locale, {
      month: 'short',
      year: 'numeric',
    });

  /** The backend says why in English ("older than 31 days" / "not the active account …"). */
  const notUsed = (reason: string | null) => {
    const days = /older than (\d+) days/.exec(reason ?? '');
    return days ? t('notUsedOld', { days: Number(days[1]) }) : t('notUsedInactive');
  };

  const lookUp = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await bffFetch(
        `/api/settings/statement-figures?q=${encodeURIComponent(query.trim())}`,
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || t('lookupError'));
      setData(body);
    } catch (e: any) {
      setData(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) lookUp();
          }}
        >
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('placeholder')}
            inputMode="numeric"
            className="sm:max-w-sm"
          />
          <Button type="submit" variant="outline" disabled={loading || !query.trim()}>
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-2 h-4 w-4" />
            )}
            {t('lookUp')}
          </Button>
        </form>

        {error && <p className="text-sm text-destructive">{error}</p>}

        {data && data.results.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('noneSaved', { query: data.query })}</p>
        )}

        {data?.results.map((r) => (
          <div key={r.accountNumber} className="space-y-4 rounded-lg border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{t('account', { account: r.accountNumber })}</p>
                <p className="text-sm text-muted-foreground">
                  {r.borrowers
                    .map((b) => `${b.phone}${b.isActiveAccount ? ` ${t('activeAccount')}` : ''}`)
                    .join(', ')}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t('saved', {
                    date: formatDate(r.computedAt, locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                    ago: r.ageDays < 1 ? t('today') : t('daysAgo', { days: Math.floor(r.ageDays) }),
                    count: r.transactionCount,
                    from: day(r.periodStart),
                    to: day(r.periodEnd),
                  })}
                </p>
              </div>
              {r.usedForScoring ? (
                <Badge>{t('used')}</Badge>
              ) : (
                <Badge variant="destructive">{notUsed(r.notUsedBecause)}</Badge>
              )}
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('figure')}</TableHead>
                  <TableHead>{t('fieldInRules')}</TableHead>
                  <TableHead className="text-right">{t('value')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('whatItIs')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.figures.map((f) => (
                  <TableRow key={f.field}>
                    <TableCell className="font-medium">
                      {BUILT_IN.has(f.field) ? t(`builtIn.${f.field}.label`) : f.label}
                    </TableCell>
                    <TableCell>
                      <code className="text-xs">{f.field}</code>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {f.value == null && f.field === 'avgBalance' && data.withoutBalances
                        ? t('notCalculated')
                        : formatValue(f.value, f.kind)}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                      {BUILT_IN.has(f.field) ? t(`builtIn.${f.field}.about`) : f.about}
                    </TableCell>
                  </TableRow>
                ))}
                {r.custom.map((c) => (
                  <TableRow key={c.field}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>
                      <code className="text-xs">{c.field}</code>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatValue(c.value, 'decimal')}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                      {t('statementParameter')}
                      {c.current ? '' : ` - ${t('notCurrent')}`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {r.months.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('monthByMonth')}</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('month')}</TableHead>
                      <TableHead className="text-right">{t('income')}</TableHead>
                      <TableHead className="text-right">{t('airtimePurchases')}</TableHead>
                      <TableHead className="text-right">{t('airtimeSpend')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.months.map((m) => (
                      <TableRow key={m.month}>
                        <TableCell>{monthName(m.month)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(m.income)}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.airtimeCount}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money(m.airtimeValue)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {r.excludedFromIncome && (
                  <p className="text-xs text-muted-foreground">
                    {t('excluded', {
                      loans: money(r.excludedFromIncome.loanDisbursements),
                      interest: money(r.excludedFromIncome.interest),
                      reversals: money(r.excludedFromIncome.reversals),
                    })}
                  </p>
                )}
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
