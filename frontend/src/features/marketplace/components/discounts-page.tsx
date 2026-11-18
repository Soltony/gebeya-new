'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  Info,
  Landmark,
  Loader2,
  MoreHorizontal,
  PlusCircle,
  Store,
  Wallet,
} from 'lucide-react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/shadcn/alert-dialog';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/shadcn/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/shadcn/dropdown-menu';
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
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { cn } from '@/shared/gebeya/lib/utils';
import {
  useDeleteDiscount,
  useDiscountChanges,
  useDiscounts,
  useSubmitDiscount,
} from '../hooks/use-discounts';
import {
  describeCondition,
  describeMerchants,
  describeProducts,
  describeSchedule,
  describeTiers,
  describeValue,
  formatEtb,
  stateLabel,
  STATE_STYLES,
} from '../lib/discounts';
import type { DiscountChange, DiscountRule, DiscountScope, DiscountState } from '../types';
import { DiscountFormDialog } from './discount-form-dialog';
import { formatDate } from '@/shared/lib/format';

const ALL = 'ALL';

/** Rejected requests stay listed this long, so the maker sees the reason. */
const REJECTED_SHOWN_DAYS = 14;

function changeName(change: DiscountChange): string {
  try {
    const payload = JSON.parse(change.payload);
    return payload?.created?.name || payload?.updated?.name || payload?.original?.name || '—';
  } catch {
    return '—';
  }
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

/** How overlapping discounts are settled (marketplace/domain/discount-engine.ts). */
function HowDiscountsWork() {
  const t = useTranslations('marketplace.discountsPage');
  return (
    <Collapsible>
      <Card>
        <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-left text-sm font-medium">
          <Info className="h-4 w-4 text-muted-foreground" />
          {t('howDiscountsAreApplied')}
          <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="list-disc space-y-1.5 px-9 pb-4 text-sm text-muted-foreground">
            <li>{t('discountsApplyByThemselves')}</li>
            <li>{t('aMerchantSDiscount')}</li>
            <li>{t('aMinimumNumberOf')}</li>
            <li>{t('shopDiscountsComeFirst')}</li>
            <li>{t('bankDiscountsComeNext')}</li>
            <li>{t('nothingGoesBelowZero')}</li>
          </ul>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

/**
 * Bank and merchant discounts: list, usage, and requests to create, change,
 * pause or remove them (each approved on Merchants approvals).
 */
export function DiscountsPage() {
  const locale = useLocale();
  const t = useTranslations('marketplace.discountsPage');
  const td = useTranslations('marketplace.discounts');
  const { toast } = useToast();
  const { can } = usePermissions();
  const discounts = useDiscounts();
  const changes = useDiscountChanges();
  const submit = useSubmitDiscount();
  const remove = useDeleteDiscount();

  const [owner, setOwner] = useState<DiscountScope | typeof ALL>(ALL);
  const [state, setState] = useState<DiscountState | typeof ALL>(ALL);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ rule: DiscountRule | null } | null>(null);
  const [deleting, setDeleting] = useState<DiscountRule | null>(null);

  if (discounts.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!discounts.data) {
    return (
      <div className="flex-1 space-y-3 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('discounts')}</h2>
        <p className="text-destructive">{t('theDiscountsCouldNot')}</p>
        <Button variant="outline" onClick={() => discounts.refetch()}>
          {t('tryAgain')}
        </Button>
      </div>
    );
  }

  const data = discounts.data;
  const { rules, options, access } = data;
  const isMerchantUser = !!access.merchantId;
  const canCreate = access.canCreateBank || access.canCreateMerchant;

  const query = search.trim().toLowerCase();
  const shown = rules.filter(
    (r) =>
      (owner === ALL || r.scope === owner) &&
      (state === ALL || r.state === state) &&
      (!query ||
        r.name.toLowerCase().includes(query) ||
        (r.merchant?.name ?? 'bank').toLowerCase().includes(query)),
  );
  const count = (scope: DiscountScope) => rules.filter((r) => r.scope === scope).length;

  const since = Date.now() - REJECTED_SHOWN_DAYS * 24 * 60 * 60 * 1000;
  const requests = (changes.data ?? []).filter(
    (c) =>
      (c.status === 'PENDING' && c.changeType === 'CREATE') ||
      (c.status === 'REJECTED' && new Date(c.createdAt).getTime() > since),
  );

  const setStatus = (rule: DiscountRule, status: 'ACTIVE' | 'INACTIVE') =>
    submit.mutate(
      { id: rule.id, status },
      {
        onSuccess: () =>
          toast({
            title:
              status === 'INACTIVE'
                ? t('pauseSubmittedForApproval')
                : t('resumeSubmittedForApproval'),
            description: t('changesOnceAChecker', { name: rule.name }),
          }),
        onError: (e) =>
          toast({
            title: t('couldNotSubmitThe'),
            description: e instanceof Error ? e.message : t('pleaseTryAgain'),
            variant: 'destructive',
          }),
      },
    );

  const confirmDelete = (rule: DiscountRule) =>
    remove.mutate(rule.id, {
      onSuccess: () =>
        toast({
          title: t('removalSubmittedForApproval'),
          description: t('isRemovedOnceA', { name: rule.name }),
        }),
      onError: (e) =>
        toast({
          title: t('couldNotSubmitThe2'),
          description: e instanceof Error ? e.message : t('pleaseTryAgain'),
          variant: 'destructive',
        }),
      onSettled: () => setDeleting(null),
    });

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('discounts')}</h2>
          <p className="text-muted-foreground">
            {isMerchantUser ? t('yourShopSDiscounts') : t('bankDiscountsAcrossMerchants')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('discount-settlements:read') && (
            <Button variant="outline" asChild>
              <Link href="/admin/discount-settlements">
                <Wallet className="mr-2 h-4 w-4" />
                {t('settlements')}
              </Link>
            </Button>
          )}
          {canCreate && (
            <Button onClick={() => setEditing({ rule: null })}>
              <PlusCircle className="mr-2 h-4 w-4" />
              {t('newDiscount')}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label={t('activeNow')}
          value={rules.filter((r) => r.state === 'ACTIVE').length.toLocaleString()}
          note={t('inAll', { length: rules.length })}
        />
        <Stat
          label={t('scheduled')}
          value={rules.filter((r) => r.state === 'SCHEDULED').length.toLocaleString()}
          note={t('startOnALater')}
        />
        <Stat
          label={t('discountedOrders')}
          value={data.usage.orders.toLocaleString()}
          note={isMerchantUser ? t('yourShopSOrders') : t('cancelledOrdersLeftOut')}
        />
        <Stat
          label={t('discountsGiven')}
          value={formatEtb(data.usage.amount)}
          note={t('bankAndShopDiscounts')}
        />
      </div>

      {requests.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">{t('yourRequests')}</CardTitle>
            <CardDescription>{t('newDiscountsWaitingFor')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {requests.map((change) => (
              <div
                key={change.id}
                className={cn(
                  'flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3',
                  change.status === 'REJECTED'
                    ? 'border-destructive/30 bg-red-50/50'
                    : 'bg-amber-50/40',
                )}
              >
                <div>
                  <p className="font-medium">{changeName(change)}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('sent', {
                      change: t(`changeType.${change.changeType}`),
                      date: formatDate(change.createdAt, locale),
                    })}
                  </p>
                  {change.rejectionReason && (
                    <p className="mt-1 text-sm text-destructive">
                      {t('reason', { rejectionReason: change.rejectionReason })}
                    </p>
                  )}
                </div>
                {change.status === 'REJECTED' ? (
                  <Badge variant="destructive" className="gap-1">
                    <AlertTriangle className="h-3 w-3" /> {t('turnedDown')}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="gap-1 border-amber-300 bg-amber-100 text-amber-800"
                  >
                    <Clock className="h-3 w-3" /> {t('waitingForApproval')}
                  </Badge>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <HowDiscountsWork />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={owner} onValueChange={(v) => setOwner(v as DiscountScope | typeof ALL)}>
          <TabsList>
            <TabsTrigger value={ALL}>{t('all', { length: rules.length })}</TabsTrigger>
            <TabsTrigger value="MERCHANT">
              {isMerchantUser ? t('yours') : t('merchants')} ({count('MERCHANT')})
            </TabsTrigger>
            <TabsTrigger value="BANK">
              {isMerchantUser ? t('fromTheBank') : t('bank')} ({count('BANK')})
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={isMerchantUser ? t('searchName') : t('searchNameOrMerchant')}
          className="h-9 w-64"
        />
        <Select value={state} onValueChange={(v) => setState(v as DiscountState | typeof ALL)}>
          <SelectTrigger className="h-9 w-44" aria-label={t('status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('anyStatus')}</SelectItem>
            {(['ACTIVE', 'SCHEDULED', 'EXPIRED', 'INACTIVE'] as DiscountState[]).map((s) => (
              <SelectItem key={s} value={s}>
                {stateLabel(s, td)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('discount')}</TableHead>
              <TableHead>{t('offeredBy')}</TableHead>
              <TableHead>{t('appliesTo')}</TableHead>
              <TableHead>{t('minimum')}</TableHead>
              <TableHead>{t('dates')}</TableHead>
              <TableHead>{t('status')}</TableHead>
              <TableHead className="text-right">{t('used')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {rules.length === 0 ? t('noDiscountsYet') : t('noDiscountsMatchThe')}
                </TableCell>
              </TableRow>
            )}
            {shown.map((rule) => (
              <TableRow key={rule.id}>
                <TableCell className="py-2">
                  <div className="font-medium">{rule.name}</div>
                  <div
                    className={cn(
                      'text-xs',
                      rule.supported ? 'text-muted-foreground' : 'text-destructive',
                    )}
                  >
                    {describeValue(rule, td)}
                  </div>
                </TableCell>
                <TableCell className="py-2">
                  {rule.scope === 'BANK' ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-indigo-300 bg-indigo-50 text-indigo-700"
                    >
                      <Landmark className="h-3 w-3" /> {t('bank')}
                    </Badge>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm">
                      <Store className="h-3.5 w-3.5 text-muted-foreground" />
                      {rule.merchant?.name ?? t('merchant')}
                    </span>
                  )}
                </TableCell>
                <TableCell className="max-w-64 py-2 text-sm">
                  {rule.scope === 'BANK' && <div>{describeMerchants(rule, options, td)}</div>}
                  <div className={rule.scope === 'BANK' ? 'text-xs text-muted-foreground' : ''}>
                    {describeProducts(rule, options, td)}
                  </div>
                  {rule.scope === 'BANK' && !rule.stackable && (
                    <div className="text-xs text-muted-foreground">{t('notWithShopDiscounts')}</div>
                  )}
                </TableCell>
                <TableCell className="py-2 text-sm">
                  <div>{describeCondition(rule, td)}</div>
                  {describeTiers(rule, td)?.map((line) => (
                    <div key={line} className="whitespace-nowrap text-xs text-muted-foreground">
                      {line}
                    </div>
                  ))}
                </TableCell>
                <TableCell className="whitespace-nowrap py-2 text-sm">
                  {describeSchedule(rule, td)}
                </TableCell>
                <TableCell className="space-y-1 py-2">
                  <Badge variant="outline" className={STATE_STYLES[rule.state]}>
                    {stateLabel(rule.state, td)}
                  </Badge>
                  {rule.pendingChange && (
                    <div>
                      <Badge
                        variant="outline"
                        className="border-amber-300 bg-amber-100 text-amber-800"
                      >
                        {rule.pendingChange === 'DELETE' ? t('removalPending') : t('changePending')}
                      </Badge>
                    </div>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap py-2 text-right text-sm tabular-nums">
                  <div>
                    {t('order', {
                      orders: rule.usage.orders,
                    })}
                  </div>
                  {rule.usage.amount > 0 && (
                    <div className="text-xs text-muted-foreground">
                      −{formatEtb(rule.usage.amount)}
                    </div>
                  )}
                </TableCell>
                <TableCell className="py-2">
                  {(rule.canEdit || rule.canDelete) && !rule.pendingChange && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={t('actionsFor', { name: rule.name })}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {rule.canEdit && (
                          <DropdownMenuItem onSelect={() => setEditing({ rule })}>
                            {t('change')}
                          </DropdownMenuItem>
                        )}
                        {rule.canEdit && rule.supported && (
                          <DropdownMenuItem
                            onSelect={() =>
                              setStatus(rule, rule.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE')
                            }
                          >
                            {rule.status === 'INACTIVE' ? t('resume') : t('pause')}
                          </DropdownMenuItem>
                        )}
                        {rule.canDelete && (
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={() => setDeleting(rule)}
                          >
                            {t('remove')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {editing && (
        <DiscountFormDialog rule={editing.rule} data={data} onClose={() => setEditing(null)} />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('remove2', { name: deleting?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('newOrdersStopGetting')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('keepIt')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleting) confirmDelete(deleting);
              }}
              disabled={remove.isPending}
            >
              {remove.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('submitRemoval')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
