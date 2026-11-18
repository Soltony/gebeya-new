'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  useAddAffiliate,
  useAffiliates,
  useReferredOrders,
  useSetAffiliateStatus,
  useWallets,
} from '../../hooks/use-referral-admin';
import {
  codeLabel,
  AFFILIATE_SOURCE_LABELS,
  AFFILIATE_STATUS_LABELS,
  errorMessage,
  formatDateTime,
  formatDay,
  formatPoints,
  orderRef,
} from '../../lib/format';
import type { Affiliate, AffiliateSource, AffiliateStatus } from '../../types';
import type { ReportFilters } from './reports-tab';
import {
  AffiliateStatusBadge,
  CommissionStatusBadge,
  Figure,
  Loadable,
  Pager,
  ReferralStatusBadge,
} from './shared';

const PAGE_SIZE = 50;
const ANY = 'ANY';

/** Staff add an agent: a customer account (with a linked bank account) gets a code. */
function AddAgentDialog({
  open,
  onOpenChange,
}: Readonly<{ open: boolean; onOpenChange: (open: boolean) => void }>) {
  const te = useTranslations('errors');
  const t = useTranslations('referralPoints.affiliatesTab');
  const { toast } = useToast();
  const add = useAddAffiliate();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  const submit = () =>
    add.mutate(
      {
        phone: phone.trim(),
        name: name.trim() || undefined,
        code: code.trim() || undefined,
      },
      {
        onSuccess: (affiliate) => {
          toast({
            title: t('affiliateAdded'),
            description: t('canNowShareThe', { name: affiliate.name, code: affiliate.code }),
          });
          setPhone('');
          setName('');
          setCode('');
          onOpenChange(false);
        },
      },
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!add.isPending) onOpenChange(next);
        if (!next) add.reset();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('addAnAgent')}</DialogTitle>
          <DialogDescription>{t('theAgentNeedsA')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="agent-phone">{t('phoneNumberOfThe')}</Label>
            <Input
              id="agent-phone"
              inputMode="tel"
              placeholder="0911 000 000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-name">{t('nameOptional')}</Label>
            <Input
              id="agent-name"
              placeholder={t('theNameOnThe')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-code">{t('codeOptional')}</Label>
            <Input
              id="agent-code"
              className="font-mono uppercase"
              placeholder={t('n416LettersOr')}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={16}
            />
          </div>
          {add.error ? (
            <p className="text-sm text-destructive">{errorMessage(add.error, te('generic'))}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={add.isPending || phone.trim().length < 9}>
              {add.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              {t('addAgent')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Activate or deactivate an affiliate (immediate and audited; a reason is needed to deactivate). */
function StatusDialog({
  affiliate,
  onOpenChange,
}: Readonly<{ affiliate: Affiliate | null; onOpenChange: (open: boolean) => void }>) {
  const te = useTranslations('errors');
  const t = useTranslations('referralPoints.affiliatesTab');
  const { toast } = useToast();
  const setStatus = useSetAffiliateStatus();
  const [reason, setReason] = useState('');
  if (!affiliate) return null;
  const next: AffiliateStatus = affiliate.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          setReason('');
          setStatus.reset();
        }
        onOpenChange(open);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {next === 'INACTIVE' ? t('deactivate') : t('activate')} {affiliate.name}?
          </DialogTitle>
          <DialogDescription>
            {next === 'INACTIVE'
              ? t('theCodeIsRefused', { code: affiliate.code })
              : t('theCodeIsAccepted', { code: affiliate.code })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="status-reason">
            {next === 'ACTIVE' ? t('reasonOptional') : t('reasonLabel')}
          </Label>
          <Textarea
            id="status-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </div>
        {setStatus.error ? (
          <p className="text-sm text-destructive">{errorMessage(setStatus.error, te('generic'))}</p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            variant={next === 'INACTIVE' ? 'destructive' : 'default'}
            disabled={setStatus.isPending || (next === 'INACTIVE' && reason.trim().length < 3)}
            onClick={() =>
              setStatus.mutate(
                { id: affiliate.id, status: next, reason: reason.trim() || undefined },
                {
                  onSuccess: () => {
                    toast({
                      title:
                        next === 'INACTIVE' ? t('affiliateDeactivated') : t('affiliateActivated'),
                    });
                    setReason('');
                    onOpenChange(false);
                  },
                },
              )
            }
          >
            {setStatus.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {next === 'INACTIVE' ? t('deactivate') : t('activate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One affiliate: who, their code and wallet, and their latest referred orders. */
function AffiliateSheet({
  affiliate,
  showPoints,
  onClose,
  onChangeStatus,
  onOpenReport,
}: Readonly<{
  affiliate: Affiliate | null;
  showPoints: boolean;
  onClose: () => void;
  onChangeStatus: (affiliate: Affiliate) => void;
  onOpenReport: (filters: ReportFilters) => void;
}>) {
  const locale = useLocale();
  const tLabels = useTranslations('referralPoints.labels');
  const t = useTranslations('referralPoints.affiliatesTab');
  const { can } = usePermissions();
  const orders = useReferredOrders(
    { affiliateId: affiliate?.id, page: 1, pageSize: 10 },
    !!affiliate,
  );
  const wallet = useWallets(
    { search: affiliate?.customerId, page: 1, pageSize: 1 },
    !!affiliate && showPoints,
  );
  const balance = wallet.data?.rows.find((w) => w.customerId === affiliate?.customerId);

  return (
    <Sheet open={!!affiliate} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        {affiliate ? (
          <div className="space-y-5">
            <SheetHeader>
              <SheetTitle className="flex flex-wrap items-center gap-2">
                {affiliate.name}
                <AffiliateStatusBadge status={affiliate.status} />
              </SheetTitle>
              <SheetDescription>
                {t('joined', {
                  source: codeLabel(tLabels, 'affiliateSource', affiliate.source),
                  createdAt: formatDay(affiliate.createdAt, locale),
                })}
              </SheetDescription>
            </SheetHeader>

            <div className="grid gap-3 sm:grid-cols-2">
              <Figure
                label={t('code')}
                value={<span className="font-mono">{affiliate.code}</span>}
              />
              <Figure label={t('customerAccount')} value={affiliate.customerId} />
              {showPoints ? (
                <>
                  <Figure
                    label={t('pointsAvailable')}
                    tone="success"
                    value={formatPoints(balance?.availablePoints ?? 0, tLabels)}
                  />
                  <Figure
                    label={t('pointsPending')}
                    tone="warning"
                    value={formatPoints(balance?.pendingPoints ?? 0, tLabels)}
                    note={t('earnedInAll', {
                      totalEarned: formatPoints(balance?.totalEarned ?? 0, tLabels),
                    })}
                  />
                </>
              ) : null}
            </div>

            {affiliate.statusReason ? (
              <p className="text-sm text-muted-foreground">
                {affiliate.status === 'INACTIVE' ? t('deactivated') : t('statusChanged')}
                {affiliate.statusChangedAt
                  ? ` ${formatDateTime(affiliate.statusChangedAt, locale)}`
                  : ''}
                : {affiliate.statusReason}
              </p>
            ) : null}

            {can('affiliates:update') ? (
              <Button
                variant={affiliate.status === 'ACTIVE' ? 'outline' : 'default'}
                onClick={() => onChangeStatus(affiliate)}
              >
                {affiliate.status === 'ACTIVE' ? t('deactivate') : t('activate')}
              </Button>
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t('latestReferredOrders')}</h3>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() =>
                    onOpenReport({
                      affiliateId: affiliate.id,
                      affiliateLabel: `${affiliate.name} (${affiliate.code})`,
                    })
                  }
                >
                  {t('allInReports')}
                </Button>
              </div>
              <Loadable query={orders}>
                {orders.data?.rows.length ? (
                  <Table>
                    <TableBody>
                      {orders.data.rows.map((row) => (
                        <TableRow key={row.referralId}>
                          <TableCell className="text-sm">
                            <div className="font-mono">{orderRef(row.orderId)}</div>
                            <div className="text-xs text-muted-foreground">
                              {formatDateTime(row.placedAt, locale)}
                            </div>
                          </TableCell>
                          <TableCell>
                            <ReferralStatusBadge status={row.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            {row.commission ? (
                              <div className="space-y-1">
                                <div className="text-sm font-semibold tabular-nums">
                                  {formatPoints(
                                    row.commission.points - row.commission.reversedPoints,
                                    tLabels,
                                  )}
                                </div>
                                <CommissionStatusBadge status={row.commission.status} />
                              </div>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('noOrdersWithThis')}</p>
                )}
              </Loadable>
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** Customers who registered and agents staff added, with their codes. */
export function AffiliatesTab({
  showPoints,
  onOpenReport,
}: Readonly<{ showPoints: boolean; onOpenReport: (filters: ReportFilters) => void }>) {
  const locale = useLocale();
  const tLabels = useTranslations('referralPoints.labels');
  const t = useTranslations('referralPoints.affiliatesTab');
  const { can } = usePermissions();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AffiliateStatus | undefined>();
  const [source, setSource] = useState<AffiliateSource | undefined>();
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [changing, setChanging] = useState<Affiliate | null>(null);
  const list = useAffiliates({ status, source, search, page, pageSize: PAGE_SIZE });
  const open = list.data?.rows.find((a) => a.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(searchText.trim() || undefined);
          }}
        >
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="h-9 w-[260px] pl-8"
            placeholder={t('nameCodeOrPhone')}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </form>
        <Select
          value={status ?? ANY}
          onValueChange={(v) => {
            setPage(1);
            setStatus(v === ANY ? undefined : (v as AffiliateStatus));
          }}
        >
          <SelectTrigger className="h-9 w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('anyStatus')}</SelectItem>
            {(Object.keys(AFFILIATE_STATUS_LABELS) as AffiliateStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {codeLabel(tLabels, 'affiliateStatus', s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={source ?? ANY}
          onValueChange={(v) => {
            setPage(1);
            setSource(v === ANY ? undefined : (v as AffiliateSource));
          }}
        >
          <SelectTrigger className="h-9 w-[200px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('customersAndAgents')}</SelectItem>
            {(Object.keys(AFFILIATE_SOURCE_LABELS) as AffiliateSource[]).map((s) => (
              <SelectItem key={s} value={s}>
                {codeLabel(tLabels, 'affiliateSource', s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {can('affiliates:create') ? (
          <Button className="ml-auto" onClick={() => setAdding(true)}>
            <UserPlus className="mr-1 h-4 w-4" /> {t('addAgent')}
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="p-0">
          <Loadable query={list}>
            {list.data && list.data.rows.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">
                {search || status || source
                  ? t('noAffiliatesMatch')
                  : t('noAffiliatesYetCustomers')}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('affiliate')}</TableHead>
                    <TableHead>{t('code')}</TableHead>
                    <TableHead>{t('account')}</TableHead>
                    <TableHead>{t('status')}</TableHead>
                    <TableHead className="text-right">{t('referredOrders')}</TableHead>
                    <TableHead>{t('joined2')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data?.rows.map((a) => (
                    <TableRow key={a.id} className="cursor-pointer" onClick={() => setOpenId(a.id)}>
                      <TableCell>
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {codeLabel(tLabels, 'affiliateSource', a.source)}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono">{a.code}</TableCell>
                      <TableCell className="tabular-nums">{a.customerId}</TableCell>
                      <TableCell>
                        <AffiliateStatusBadge status={a.status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {(a.referredOrders ?? 0).toLocaleString('en-US')}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDay(a.createdAt, locale)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Loadable>
        </CardContent>
      </Card>
      {list.data ? (
        <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
      ) : null}

      <AddAgentDialog open={adding} onOpenChange={setAdding} />
      <AffiliateSheet
        affiliate={open}
        showPoints={showPoints}
        onClose={() => setOpenId(null)}
        onChangeStatus={setChanging}
        onOpenReport={(filters) => {
          setOpenId(null);
          onOpenReport(filters);
        }}
      />
      <StatusDialog affiliate={changing} onOpenChange={(o) => !o && setChanging(null)} />
    </div>
  );
}
