'use client';

/* Moved from gebeya/src/app/admin/merchants-approvals/[id]/client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/shared/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Button } from '@/shared/shadcn/button';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { Badge } from '@/shared/shadcn/badge';
import { useCodeLabel, useDates } from '@/shared/gebeya/hooks/use-labels';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/shared/shadcn/dialog';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';
import { ArrowLeft, Loader2, Check, X, AlertTriangle, Image as ImageIcon } from 'lucide-react';
import type { MerchantPendingChangeWithDetails } from '@/features/change-requests/types/merchant-approval-detail';
import {
  ONBOARDING_ENTITY_LABELS,
  ONBOARDING_ENTITY_TYPES,
  OnboardingChangeView,
} from '@/features/merchant-onboarding/components/admin/onboarding-change-view';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import type { Translate } from '@/shared/i18n/translate';
/** Fields with a name under changeRequests.merchantApprovalDetailClient.field. */
const NAMED_FIELDS = new Set([
  'name',
  'accountNumber',
  'contactPersonName',
  'contactPersonPhone',
  'contactPersonEmail',
  'additionalContactInfo',
  'bnplEnabled',
  'status',
  'iconUrl',
  'merchantId',
  'categoryId',
  'description',
  'nameAm',
  'descriptionAm',
  'price',
  'imageUrl',
  'videoUrl',
  'requiresMerchantAvailabilityConfirmation',
  'trackInventory',
  'sellingOption',
  'currency',
  'stockQuantity',
  'variants',
  'optionGroups',
  'type',
  'value',
  'buyX',
  'getY',
  'itemId',
  'minQuantity',
  'startDate',
  'endDate',
  'address',
  'city',
  'latitude',
  'longitude',
  'merchantIds',
  'categoryIds',
  'itemIds',
  'minAmount',
  'maxDiscountAmount',
  'stackable',
  'tierBasis',
  'tiers',
]);

/** Names of the ids a discount change refers to, stored with it (discount-rules.route.ts). */
type DiscountLabels = {
  owner?: string;
  merchants?: Record<string, string>;
  categories?: Record<string, string>;
  items?: Record<string, string>;
};

const DISCOUNT_TYPES = new Set(['PERCENTAGE', 'FIXED', 'FIXED_ORDER']);

/**
 * A discount field as the checker should read it, or undefined to use the
 * generic display. `from` is the version (created, original, updated) it belongs to.
 */
function discountFieldValue(
  field: string,
  value: any,
  from: Record<string, any> | undefined,
  labels: DiscountLabels | undefined,
  t: Translate,
): React.ReactNode | undefined {
  const names = (ids: string[], byId: Record<string, string> | undefined) => (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <Badge key={id} variant="secondary">
          {byId?.[id] ?? id}
        </Badge>
      ))}
    </div>
  );
  switch (field) {
    case 'merchantId':
      return value ? (labels?.owner ?? value) : t('discount.theBank');
    case 'merchantIds':
      // A merchant's discount reaches its own products only.
      if (from?.merchantId)
        return t('discount.ownerOnly', { owner: labels?.owner ?? t('discount.theMerchant') });
      return Array.isArray(value) ? names(value, labels?.merchants) : t('discount.everyMerchant');
    case 'stackable':
      return from?.merchantId ? t('discount.notApplicable') : undefined;
    case 'categoryIds':
      return Array.isArray(value) ? names(value, labels?.categories) : t('discount.notLimited');
    case 'itemIds':
      return Array.isArray(value) ? names(value, labels?.items) : t('discount.notLimited');
    case 'type':
      return DISCOUNT_TYPES.has(String(value))
        ? t(`discount.type.${String(value)}`)
        : String(value ?? '—');
    case 'value':
      return from?.type === 'PERCENTAGE' ? `${value}%` : formatCurrency(value);
    case 'minQuantity':
      return Number(value) > 1 ? t('discount.items', { count: value }) : t('discount.none');
    case 'minAmount':
    case 'maxDiscountAmount':
      return value == null ? t('discount.none') : formatCurrency(value);
    case 'startDate':
    case 'endDate':
      return value || t('discount.noLimit');
    case 'tierBasis':
      if (value === 'QUANTITY') return t('discount.numberOfItems');
      if (value === 'AMOUNT') return t('discount.amountSpent');
      return t('discount.noTiers');
    case 'tiers': {
      if (!Array.isArray(value) || value.length === 0) return t('discount.noTiers');
      const byAmount = from?.tierBasis === 'AMOUNT';
      const end = (n: number) => (byAmount ? formatCurrency(n) : t('discount.items', { count: n }));
      const off = (n: number) => (from?.type === 'PERCENTAGE' ? `${n}%` : formatCurrency(n));
      return (
        <ul className="space-y-0.5">
          {value.map((tier: { from: number; to: number | null; value: number }, i: number) => (
            <li key={i}>
              {tier.to === null
                ? t('discount.orMore', { from: end(tier.from) })
                : t('discount.fromTo', { from: end(tier.from), to: end(tier.to) })}
              : {off(tier.value)}
            </li>
          ))}
        </ul>
      );
    }
    default:
      return undefined;
  }
}

const SKIP_FIELDS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'merchant',
  'category',
  'discountRules',
  'orderItems',
  'inventoryLevels',
  'combinationInventoryLevels',
]);

function getLabel(field: string, t: Translate): string {
  return NAMED_FIELDS.has(field)
    ? t(`field.${field}`)
    : field.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
}

function isImageValue(v: any): boolean {
  if (typeof v !== 'string') return false;
  return (
    /^data:image\//i.test(v.trim()) ||
    (/^https?:\/\//i.test(v.trim()) && /\.(png|jpe?g|gif|webp|svg)(\?|#|$)/i.test(v.trim()))
  );
}

function parseImages(v: any): string[] {
  if (!v) return [];
  if (typeof v === 'string') {
    const trimmed = v.trim();
    // Try JSON array
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) return arr.filter((s: any) => typeof s === 'string');
      } catch {
        /* ignore */
      }
    }
    if (trimmed) return [trimmed];
  }
  if (Array.isArray(v)) return v.filter((s: any) => typeof s === 'string');
  return [];
}

function formatSellingOption(v: string, t: Translate): string {
  return ['BNPL_ONLY', 'DIRECT_ONLY', 'BOTH'].includes(v) ? t(`sellingOption.${v}`) : v;
}

function formatCurrency(n: number | string | undefined | null): string {
  const num = typeof n === 'string' ? parseFloat(n) : (n as number | undefined | null);
  if (num === null || num === undefined || Number.isNaN(Number(num))) return String(n ?? '—');
  return (
    new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      Number(num),
    ) + ' ETB'
  );
}

function getEntityLabel(entityType: string, t: Translate): string {
  switch (entityType) {
    case 'Merchant':
    case 'MerchantItem':
    case 'MerchantDiscountRule':
    case 'MerchantLocation':
    case 'MerchantApplication':
    case 'MerchantRegistrationPolicy':
      return t(`entity.${entityType}`);
    default:
      return ONBOARDING_ENTITY_LABELS[entityType] ?? entityType;
  }
}

function getChangeTypeColor(ct: string): string {
  switch (ct) {
    case 'CREATE':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'UPDATE':
      return 'bg-blue-100 text-blue-800 border-blue-300';
    case 'DELETE':
      return 'bg-red-100 text-red-800 border-red-300';
    default:
      return '';
  }
}

export default function MerchantApprovalDetailClient({
  change,
}: {
  change: MerchantPendingChangeWithDetails;
}) {
  const t = useTranslations('changeRequests.merchantApprovalDetailClient');
  const codeLabel = useCodeLabel();
  const dates = useDates();
  useRequirePermission('merchants-approvals');
  const { canModule } = usePermissions();
  const canProcess = canModule('merchants-approvals', 'update') || canModule('approvals', 'update');

  const { toast } = useToast();
  const router = useRouter();
  const [processing, setProcessing] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectDialog, setShowRejectDialog] = useState(false);

  const parsedPayload = useMemo(() => {
    try {
      return JSON.parse(change.payload);
    } catch {
      return null;
    }
  }, [change.payload]);

  const data = useMemo(() => {
    if (!parsedPayload) return null;
    return parsedPayload.created || parsedPayload.updated || parsedPayload.original || null;
  }, [parsedPayload]);

  const original = useMemo(() => {
    if (!parsedPayload) return null;
    return parsedPayload.original || null;
  }, [parsedPayload]);

  const isDiscount = change.entityType === 'MerchantDiscountRule';
  const onboarding = (ONBOARDING_ENTITY_TYPES as readonly string[]).includes(change.entityType);
  const discountLabels: DiscountLabels | undefined = isDiscount ? parsedPayload?.labels : undefined;

  const requestDescription = useMemo(() => {
    const who = change.createdBy?.fullName || change.createdBy?.email || t('someone');
    const entity = getEntityLabel(change.entityType, t);
    const owner = discountLabels?.owner;
    const named = change.entityName !== '—';
    const name =
      named && owner
        ? t('nameOfferedBy', { name: change.entityName, owner })
        : named
          ? t('quotedName', { name: change.entityName })
          : owner
            ? t('offeredBy', { owner })
            : '';
    if (change.changeType === 'CREATE') return t('requestCreate', { who, entity, name });
    if (change.changeType === 'UPDATE') return t('requestUpdate', { who, entity, name });
    if (change.changeType === 'DELETE') return t('requestDelete', { who, entity, name });
    return `${who} — ${codeLabel(change.changeType)} · ${entity}`;
  }, [change, discountLabels, t, codeLabel]);

  const handleApprove = async () => {
    setProcessing(true);
    try {
      const res = await bffFetch('/api/change-requests/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changeId: change.id, approved: true }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failed'));
      }
      toast({ title: t('approvedSuccessfully') });
      router.push('/admin/merchants-approvals');
      router.refresh();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      toast({
        title: t('error'),
        description: t('pleaseEnterAReason'),
        variant: 'destructive',
      });
      return;
    }
    setProcessing(true);
    try {
      const res = await bffFetch('/api/change-requests/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          changeId: change.id,
          approved: false,
          rejectionReason: rejectionReason.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failed'));
      }
      toast({ title: t('rejected') });
      setShowRejectDialog(false);
      router.push('/admin/merchants-approvals');
      router.refresh();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setProcessing(false);
    }
  };

  // A discount names its owner: the bank or the merchant offering it.
  const fieldLabel = (field: string) =>
    isDiscount && field === 'merchantId' ? t('offeredByLabel') : getLabel(field, t);

  const renderFieldValue = (
    field: string,
    value: any,
    from?: Record<string, any>,
  ): React.ReactNode => {
    if (isDiscount) {
      const shown = discountFieldValue(field, value, from, discountLabels, t);
      if (shown !== undefined) return shown;
    }
    if (value === null || value === undefined)
      return <span className="text-muted-foreground">—</span>;

    // Images
    if (field === 'imageUrl' || field === 'iconUrl') {
      const images = parseImages(value);
      if (images.length === 0) return <span className="text-muted-foreground">—</span>;
      return (
        <div className="flex flex-wrap gap-3">
          {images.map((img, i) => (
            <div key={i} className="relative">
              <img
                src={img}
                alt={t('image', { value: i + 1 })}
                className="h-20 w-20 rounded-lg border bg-white object-cover"
              />
              {i === 0 && images.length > 1 && (
                <span className="absolute -top-1 -right-1 bg-orange-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-medium">
                  {t('main')}
                </span>
              )}
            </div>
          ))}
        </div>
      );
    }

    // Boolean
    if (typeof value === 'boolean')
      return <Badge variant="outline">{value ? t('yes') : t('no')}</Badge>;

    // Price
    if (field === 'price' || field === 'value' || field === 'priceDelta')
      return formatCurrency(value);

    // Selling option
    if (field === 'sellingOption')
      return <Badge variant="outline">{formatSellingOption(String(value), t)}</Badge>;

    // Status
    if (field === 'status') return <Badge variant="outline">{String(value)}</Badge>;

    // Variants array
    if (field === 'variants' && Array.isArray(value)) {
      if (value.length === 0) return <span className="text-muted-foreground">{t('none')}</span>;
      return (
        <div className="border rounded-md overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('name')}</TableHead>
                <TableHead>{t('size')}</TableHead>
                <TableHead>{t('color')}</TableHead>
                <TableHead>{t('material')}</TableHead>
                <TableHead>{t('price')}</TableHead>
                <TableHead>{t('status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {value.map((v: any, i: number) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{v.name || '—'}</TableCell>
                  <TableCell>{v.size || '—'}</TableCell>
                  <TableCell>{v.color || '—'}</TableCell>
                  <TableCell>{v.material || '—'}</TableCell>
                  <TableCell>{formatCurrency(v.price)}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{v.status || 'ACTIVE'}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      );
    }

    // Option groups array
    if (field === 'optionGroups' && Array.isArray(value)) {
      if (value.length === 0) return <span className="text-muted-foreground">{t('none')}</span>;
      return (
        <div className="space-y-3">
          {value.map((g: any, gi: number) => (
            <div key={gi} className="border rounded-md p-3">
              <div className="font-medium mb-2">{g.name}</div>
              <div className="flex flex-wrap gap-2">
                {(g.values || []).map((v: any, vi: number) => (
                  <Badge key={vi} variant="secondary">
                    {v.label}
                    {v.priceDelta && Number(v.priceDelta) !== 0
                      ? ` (+${formatCurrency(v.priceDelta)})`
                      : ''}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }

    // Date strings
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
      try {
        return dates.dateTime(value);
      } catch {
        return String(value);
      }
    }

    // Objects/arrays - render as formatted JSON fallback
    if (typeof value === 'object') {
      return (
        <pre className="text-xs bg-muted p-2 rounded overflow-auto max-h-40">
          {JSON.stringify(value, null, 2)}
        </pre>
      );
    }

    return String(value);
  };

  // Compute the list of changed fields for UPDATE
  const changedFields = useMemo(() => {
    if (change.changeType !== 'UPDATE' || !parsedPayload?.original || !parsedPayload?.updated)
      return null;
    const orig = parsedPayload.original;
    const upd = parsedPayload.updated;
    const keys = new Set([...Object.keys(orig || {}), ...Object.keys(upd || {})]);
    const result: { field: string; before: any; after: any }[] = [];
    keys.forEach((k) => {
      if (SKIP_FIELDS.has(k)) return;
      if (JSON.stringify(orig[k]) !== JSON.stringify(upd[k])) {
        result.push({ field: k, before: orig[k], after: upd[k] });
      }
    });
    return result;
  }, [change.changeType, parsedPayload]);

  return (
    <div className="flex-1 space-y-6 p-8 pt-6 max-w-5xl mx-auto">
      {/* Back button */}
      <Button
        variant="ghost"
        onClick={() => router.push('/admin/merchants-approvals')}
        className="gap-2 mb-2"
      >
        <ArrowLeft className="h-4 w-4" /> {t('backToApprovals')}
      </Button>

      {/* Header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-bold tracking-tight">
            {getEntityLabel(change.entityType, t)} —{' '}
            {change.changeType === 'CREATE'
              ? t('new')
              : change.changeType === 'DELETE'
                ? t('delete2')
                : t('update')}{' '}
            {t('request')}
          </h2>
          <Badge className={getChangeTypeColor(change.changeType)}>
            {codeLabel(change.changeType)}
          </Badge>
          <Badge
            variant={
              change.status === 'PENDING'
                ? 'default'
                : change.status === 'APPROVED'
                  ? 'secondary'
                  : 'destructive'
            }
          >
            {codeLabel(change.status)}
          </Badge>
        </div>
        <p className="text-muted-foreground">{requestDescription}</p>
        <p className="text-sm text-muted-foreground">
          {t('submittedOn')} {dates.longDateTime(change.createdAt)}
        </p>
      </div>

      {/* Rejection reason banner */}
      {change.status === 'REJECTED' && change.rejectionReason && (
        <Card className="border-destructive bg-red-50">
          <CardContent className="pt-4 pb-4 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-destructive mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-destructive">{t('rejectionReason')}</div>
              <p className="text-sm mt-1">{change.rejectionReason}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Merchant self-registration: its own views (application approval, new criteria) */}
      {onboarding && (
        <OnboardingChangeView entityType={change.entityType} payload={change.payload} />
      )}

      {/* CREATE detail */}
      {!onboarding && change.changeType === 'CREATE' && data && (
        <Card>
          <CardHeader>
            <CardTitle>
              {t('newDetails', { entityType: getEntityLabel(change.entityType, t) })}
            </CardTitle>
            <CardDescription>
              {t('theFollowingWillBe', {
                entityType: getEntityLabel(change.entityType, t).toLowerCase(),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {Object.entries(data)
                .filter(([k]) => !SKIP_FIELDS.has(k))
                .map(([field, value]) => (
                  <div key={field} className="grid grid-cols-3 gap-4 py-2 border-b last:border-b-0">
                    <div className="text-sm font-medium text-muted-foreground">
                      {fieldLabel(field)}
                    </div>
                    <div className="col-span-2">{renderFieldValue(field, value, data)}</div>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* UPDATE detail - show changes side by side */}
      {!onboarding && change.changeType === 'UPDATE' && changedFields && (
        <Card>
          <CardHeader>
            <CardTitle>
              {t('changesTo', { entityType: getEntityLabel(change.entityType, t) })}
            </CardTitle>
            <CardDescription>{t('reviewTheDifferencesBetween')}</CardDescription>
          </CardHeader>
          <CardContent>
            {changedFields.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('noChangesDetected')}</p>
            ) : (
              <div className="space-y-4">
                {changedFields.map(({ field, before, after }) => (
                  <div key={field} className="border rounded-md p-4">
                    <div className="text-sm font-semibold mb-3">{fieldLabel(field)}</div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <div className="text-xs text-muted-foreground mb-1 font-medium">
                          {t('before')}
                        </div>
                        <div className="bg-red-50 p-2 rounded text-sm">
                          {renderFieldValue(field, before, parsedPayload?.original)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground mb-1 font-medium">
                          {t('after')}
                        </div>
                        <div className="bg-green-50 p-2 rounded text-sm">
                          {renderFieldValue(field, after, parsedPayload?.updated)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* DELETE detail */}
      {change.changeType === 'DELETE' && original && (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="text-destructive">
              {t('delete', { entityType: getEntityLabel(change.entityType, t) })}
            </CardTitle>
            <CardDescription>
              {t('theFollowingWillBe2', {
                entityType: getEntityLabel(change.entityType, t).toLowerCase(),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {Object.entries(original)
                .filter(([k]) => !SKIP_FIELDS.has(k))
                .map(([field, value]) => (
                  <div key={field} className="grid grid-cols-3 gap-4 py-2 border-b last:border-b-0">
                    <div className="text-sm font-medium text-muted-foreground">
                      {fieldLabel(field)}
                    </div>
                    <div className="col-span-2">{renderFieldValue(field, value, original)}</div>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Action buttons */}
      {change.status === 'PENDING' && canProcess && (
        <div className="flex gap-3 justify-end pt-4 border-t">
          <Button
            variant="destructive"
            onClick={() => setShowRejectDialog(true)}
            disabled={processing}
            className="gap-2"
          >
            <X className="h-4 w-4" /> {t('reject')}
          </Button>
          <Button
            onClick={handleApprove}
            disabled={processing}
            className="gap-2 bg-emerald-600 hover:bg-emerald-700"
          >
            {processing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            {t('approve')}
          </Button>
        </div>
      )}

      {/* Rejection reason dialog */}
      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('rejectChange')}</DialogTitle>
            <DialogDescription>{t('pleaseProvideAReason')}</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Textarea
              placeholder={t('enterRejectionReason')}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowRejectDialog(false)}
              disabled={processing}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleReject}
              disabled={processing || !rejectionReason.trim()}
            >
              {processing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {t('reject')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
