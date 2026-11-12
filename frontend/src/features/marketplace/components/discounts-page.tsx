'use client';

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
  STATE_LABELS,
  STATE_STYLES,
} from '../lib/discounts';
import type { DiscountChange, DiscountRule, DiscountScope, DiscountState } from '../types';
import { DiscountFormDialog } from './discount-form-dialog';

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

const CHANGE_LABELS: Record<DiscountChange['changeType'], string> = {
  CREATE: 'New discount',
  UPDATE: 'Change',
  DELETE: 'Removal',
};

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
  return (
    <Collapsible>
      <Card>
        <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-left text-sm font-medium">
          <Info className="h-4 w-4 text-muted-foreground" />
          How discounts are applied
          <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="list-disc space-y-1.5 px-9 pb-4 text-sm text-muted-foreground">
            <li>
              Discounts apply by themselves, in the super app, Telegram and the web shop, to every
              order that meets their conditions on its dates.
            </li>
            <li>
              A merchant&apos;s discount covers its own products. A bank discount covers every
              merchant&apos;s products, or those of the merchants it lists.
            </li>
            <li>
              A minimum number of items or amount counts the order&apos;s items the discount covers,
              at their regular prices.
            </li>
            <li>
              Shop discounts come first: an item gets at most one, the one that saves the customer
              the most.
            </li>
            <li>
              Bank discounts come next, on the price left after the shop discount: again at most one
              per item. A bank discount that does not combine skips items with a shop discount.
            </li>
            <li>
              Nothing goes below zero. Each order records every discount it got and who offered it:
              the bank funds its discounts, a merchant its own.
            </li>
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
        <h2 className="text-3xl font-bold tracking-tight">Discounts</h2>
        <p className="text-destructive">The discounts could not be loaded.</p>
        <Button variant="outline" onClick={() => discounts.refetch()}>
          Try again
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
                ? 'Pause submitted for approval'
                : 'Resume submitted for approval',
            description: `${rule.name} changes once a checker approves it.`,
          }),
        onError: (e) =>
          toast({
            title: 'Could not submit the change',
            description: e instanceof Error ? e.message : 'Please try again.',
            variant: 'destructive',
          }),
      },
    );

  const confirmDelete = (rule: DiscountRule) =>
    remove.mutate(rule.id, {
      onSuccess: () =>
        toast({
          title: 'Removal submitted for approval',
          description: `${rule.name} is removed once a checker approves it. Past orders keep it.`,
        }),
      onError: (e) =>
        toast({
          title: 'Could not submit the removal',
          description: e instanceof Error ? e.message : 'Please try again.',
          variant: 'destructive',
        }),
      onSettled: () => setDeleting(null),
    });

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Discounts</h2>
          <p className="text-muted-foreground">
            {isMerchantUser
              ? "Your shop's discounts, and the bank's discounts on your products."
              : 'Bank discounts across merchants, and the discounts merchants offer.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('discount-settlements:read') && (
            <Button variant="outline" asChild>
              <Link href="/admin/discount-settlements">
                <Wallet className="mr-2 h-4 w-4" />
                Settlements
              </Link>
            </Button>
          )}
          {canCreate && (
            <Button onClick={() => setEditing({ rule: null })}>
              <PlusCircle className="mr-2 h-4 w-4" />
              New discount
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Active now"
          value={rules.filter((r) => r.state === 'ACTIVE').length.toLocaleString()}
          note={`${rules.length} in all`}
        />
        <Stat
          label="Scheduled"
          value={rules.filter((r) => r.state === 'SCHEDULED').length.toLocaleString()}
          note="Start on a later date"
        />
        <Stat
          label="Discounted orders"
          value={data.usage.orders.toLocaleString()}
          note={
            isMerchantUser ? "Your shop's orders, cancelled left out" : 'Cancelled orders left out'
          }
        />
        <Stat
          label="Discounts given"
          value={formatEtb(data.usage.amount)}
          note="Bank and shop discounts together"
        />
      </div>

      {requests.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Your requests</CardTitle>
            <CardDescription>
              New discounts waiting for approval, and requests a checker turned down.
            </CardDescription>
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
                    {CHANGE_LABELS[change.changeType]} · sent{' '}
                    {new Date(change.createdAt).toLocaleDateString()}
                  </p>
                  {change.rejectionReason && (
                    <p className="mt-1 text-sm text-destructive">
                      Reason: {change.rejectionReason}
                    </p>
                  )}
                </div>
                {change.status === 'REJECTED' ? (
                  <Badge variant="destructive" className="gap-1">
                    <AlertTriangle className="h-3 w-3" /> Turned down
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="gap-1 border-amber-300 bg-amber-100 text-amber-800"
                  >
                    <Clock className="h-3 w-3" /> Waiting for approval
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
            <TabsTrigger value={ALL}>All ({rules.length})</TabsTrigger>
            <TabsTrigger value="MERCHANT">
              {isMerchantUser ? 'Yours' : 'Merchants'} ({count('MERCHANT')})
            </TabsTrigger>
            <TabsTrigger value="BANK">
              {isMerchantUser ? 'From the bank' : 'Bank'} ({count('BANK')})
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={isMerchantUser ? 'Search name' : 'Search name or merchant'}
          className="h-9 w-64"
        />
        <Select value={state} onValueChange={(v) => setState(v as DiscountState | typeof ALL)}>
          <SelectTrigger className="h-9 w-44" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any status</SelectItem>
            {(Object.keys(STATE_LABELS) as DiscountState[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STATE_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Discount</TableHead>
              <TableHead>Offered by</TableHead>
              <TableHead>Applies to</TableHead>
              <TableHead>Minimum</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Used</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {rules.length === 0 ? 'No discounts yet.' : 'No discounts match the filters.'}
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
                    {describeValue(rule)}
                  </div>
                </TableCell>
                <TableCell className="py-2">
                  {rule.scope === 'BANK' ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-indigo-300 bg-indigo-50 text-indigo-700"
                    >
                      <Landmark className="h-3 w-3" /> Bank
                    </Badge>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm">
                      <Store className="h-3.5 w-3.5 text-muted-foreground" />
                      {rule.merchant?.name ?? 'Merchant'}
                    </span>
                  )}
                </TableCell>
                <TableCell className="max-w-64 py-2 text-sm">
                  {rule.scope === 'BANK' && <div>{describeMerchants(rule, options)}</div>}
                  <div className={rule.scope === 'BANK' ? 'text-xs text-muted-foreground' : ''}>
                    {describeProducts(rule, options)}
                  </div>
                  {rule.scope === 'BANK' && !rule.stackable && (
                    <div className="text-xs text-muted-foreground">Not with shop discounts</div>
                  )}
                </TableCell>
                <TableCell className="py-2 text-sm">
                  <div>{describeCondition(rule)}</div>
                  {describeTiers(rule)?.map((line) => (
                    <div key={line} className="whitespace-nowrap text-xs text-muted-foreground">
                      {line}
                    </div>
                  ))}
                </TableCell>
                <TableCell className="whitespace-nowrap py-2 text-sm">
                  {describeSchedule(rule)}
                </TableCell>
                <TableCell className="space-y-1 py-2">
                  <Badge variant="outline" className={STATE_STYLES[rule.state]}>
                    {STATE_LABELS[rule.state]}
                  </Badge>
                  {rule.pendingChange && (
                    <div>
                      <Badge
                        variant="outline"
                        className="border-amber-300 bg-amber-100 text-amber-800"
                      >
                        {rule.pendingChange === 'DELETE' ? 'Removal pending' : 'Change pending'}
                      </Badge>
                    </div>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap py-2 text-right text-sm tabular-nums">
                  <div>
                    {rule.usage.orders} order{rule.usage.orders === 1 ? '' : 's'}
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
                          aria-label={`Actions for ${rule.name}`}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {rule.canEdit && (
                          <DropdownMenuItem onSelect={() => setEditing({ rule })}>
                            Change
                          </DropdownMenuItem>
                        )}
                        {rule.canEdit && rule.supported && (
                          <DropdownMenuItem
                            onSelect={() =>
                              setStatus(rule, rule.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE')
                            }
                          >
                            {rule.status === 'INACTIVE' ? 'Resume' : 'Pause'}
                          </DropdownMenuItem>
                        )}
                        {rule.canDelete && (
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={() => setDeleting(rule)}
                          >
                            Remove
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
            <AlertDialogTitle>Remove {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              New orders stop getting it once a checker approves the removal. Orders that already
              have it keep it. To stop it for a while instead, pause it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleting) confirmDelete(deleting);
              }}
              disabled={remove.isPending}
            >
              {remove.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Submit removal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
