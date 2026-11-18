'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight, Loader2, Search, Settings2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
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
import { Tabs, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useApplications } from '../../hooks/use-onboarding-admin';
import type { ApplicationStatus } from '../../types';
import { OUTCOME_LABELS, OutcomeBadge, StatusBadge, formatDateTime } from './shared';

const PAGE_SIZE = 20;
const TABS: Array<ApplicationStatus | 'ALL'> = [
  'IN_REVIEW',
  'INFO_REQUESTED',
  'APPROVAL_PENDING',
  'APPROVED',
  'DECLINED',
  'WITHDRAWN',
  'DRAFT',
  'ALL',
];
type OutcomeFilter = 'ALL' | keyof typeof OUTCOME_LABELS;

const localPhone = (phone: string) => (phone.startsWith('251') ? `0${phone.slice(3)}` : phone);

/** Marketplace › Merchant applications: the review queue. */
export function ApplicationsPage() {
  const locale = useLocale();
  const tLabels = useTranslations('merchantOnboarding.labels');
  const t = useTranslations('merchantOnboarding.applicationsPage');
  const router = useRouter();
  const { can } = usePermissions();
  const [status, setStatus] = useState<ApplicationStatus | 'ALL'>('IN_REVIEW');
  const [outcome, setOutcome] = useState<OutcomeFilter>('ALL');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useApplications({
    status: status === 'ALL' ? undefined : status,
    outcome: outcome === 'ALL' ? undefined : outcome,
    search,
    page,
    pageSize: PAGE_SIZE,
  });
  const counts = list.data?.counts ?? {};
  const totalPages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));
  const all = Object.entries(counts)
    .filter(([s]) => s !== 'DRAFT')
    .reduce((sum, [, n]) => sum + (n ?? 0), 0);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('merchantApplications')}</h2>
          <p className="max-w-3xl text-muted-foreground">{t('businessesApplyingOnSell')}</p>
        </div>
        {can('merchant-registration:read') ? (
          <Button variant="outline" asChild>
            <Link href="/admin/merchant-registration">
              <Settings2 className="mr-1 h-4 w-4" /> {t('formAndCriteria')}
            </Link>
          </Button>
        ) : null}
      </div>

      <Tabs
        value={status}
        onValueChange={(value) => {
          setStatus(value as ApplicationStatus | 'ALL');
          setPage(1);
        }}
      >
        <TabsList className="h-auto flex-wrap">
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab} className="gap-1.5">
              {tab === 'ALL' ? t('all') : tLabels(`status.${tab}`)}
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                {tab === 'ALL' ? all : (counts[tab] ?? 0)}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card>
        <CardContent className="space-y-4 p-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(text.trim());
              setPage(1);
            }}
          >
            <div className="relative min-w-[240px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder={t('referenceBusinessContactE')}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <Select
              value={outcome}
              onValueChange={(value) => {
                setOutcome(value as OutcomeFilter);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-[220px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('anyEvaluation')}</SelectItem>
                {(Object.keys(OUTCOME_LABELS) as Array<keyof typeof OUTCOME_LABELS>).map((key) => (
                  <SelectItem key={key} value={key}>
                    {tLabels(`outcome.${key}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit" variant="secondary">
              {t('search')}
            </Button>
          </form>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('reference')}</TableHead>
                  <TableHead>{t('business')}</TableHead>
                  <TableHead>{t('contact')}</TableHead>
                  <TableHead>{t('branch')}</TableHead>
                  <TableHead>{t('evaluation')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('submitted')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ) : list.data?.items.length ? (
                  list.data.items.map((item) => (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => router.push(`/admin/merchant-applications/${item.id}`)}
                    >
                      <TableCell className="font-mono text-xs">
                        <Link
                          href={`/admin/merchant-applications/${item.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline"
                        >
                          {item.reference}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium">{item.businessName ?? '—'}</TableCell>
                      <TableCell>
                        <span className="block">{item.contactName ?? '—'}</span>
                        <span className="text-xs text-muted-foreground">
                          {localPhone(item.phone)}
                        </span>
                      </TableCell>
                      <TableCell>{item.branchName ?? '—'}</TableCell>
                      <TableCell>
                        <OutcomeBadge outcome={item.outcome} score={item.score} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {formatDateTime(item.submittedAt, locale)}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                      {list.isError ? t('theApplicationsCouldNot') : t('noApplicationsHere')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {t('application', {
                total: list.data?.total ?? 0,
              })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="tabular-nums">{t('pageOf', { page, totalPages })}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
