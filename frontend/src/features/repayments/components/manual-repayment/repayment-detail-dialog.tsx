'use client';

/* Moved from gebeya/src/components/admin/manual-repayment/repayment-detail-dialog.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, ShieldCheck, Undo2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Button } from '@/shared/shadcn/button';
import { Label } from '@/shared/shadcn/label';
import { Textarea } from '@/shared/shadcn/textarea';
import { Separator } from '@/shared/shadcn/separator';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { BUCKET_LABELS, type AllocationBucket } from '@/shared/gebeya/lib/manual-repayment';
import {
  BalanceBreakdown,
  StatusBadge,
  dateOnly,
  dateTime,
  money,
  sourceLabel,
} from '@/features/repayments/components/manual-repayment/shared';
import type {
  AuditTrailEntry,
  ManualRepaymentRow,
} from '@/features/repayments/components/manual-repayment/types';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
type PendingAction =
  'approve' | 'reject' | 'request-reversal' | 'approve-reversal' | 'decline-reversal';

/** Actions that must carry a reason before they can be sent (BRD 3.6, 3.7). */
const NEEDS_REASON: PendingAction[] = [
  'reject',
  'request-reversal',
  'approve-reversal',
  'decline-reversal',
];

export function RepaymentDetailDialog({
  repaymentId,
  open,
  onOpenChange,
  onChanged,
  currentUserId,
  canDecide,
  canReverse,
}: {
  repaymentId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
  currentUserId: string | undefined;
  canDecide: boolean;
  canReverse: boolean;
}) {
  const t = useTranslations('repayments.repaymentDetailDialog');
  const tg = useTranslations('gebeya.labels');
  const { toast } = useToast();
  const [repayment, setRepayment] = useState<ManualRepaymentRow | null>(null);
  const [trail, setTrail] = useState<AuditTrailEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [action, setAction] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!repaymentId) return;
    setIsLoading(true);
    try {
      const res = await bffFetch(`/api/manual-repayments/${repaymentId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('failedToLoadThe'));
      setRepayment(data.repayment);
      setTrail(data.auditTrail ?? []);
    } catch (e) {
      toast({
        title: t('error'),
        description: String((e as Error)?.message ?? e),
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  }, [repaymentId, toast, t]);

  useEffect(() => {
    if (open && repaymentId) {
      setAction(null);
      setReason('');
      void load();
    }
  }, [open, repaymentId, load]);

  const submit = async () => {
    if (!repayment || !action) return;
    if (NEEDS_REASON.includes(action) && reason.trim().length < 5) {
      toast({
        title: t('aReasonIsRequired'),
        description: t('enterAtLeast5'),
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const isDecision = action === 'approve' || action === 'reject';
      const url = isDecision
        ? `/api/manual-repayments/${repayment.id}/decision`
        : `/api/manual-repayments/${repayment.id}/reversal`;
      const body = isDecision
        ? {
            approved: action === 'approve',
            ...(action === 'reject' ? { rejectionReason: reason.trim() } : {}),
          }
        : {
            action:
              action === 'request-reversal'
                ? 'request'
                : action === 'approve-reversal'
                  ? 'approve'
                  : 'reject',
            reason: reason.trim(),
          };

      const res = await bffFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('theRequestCouldNot'));

      toast({ title: t('done'), description: successMessage(action, data, t) });
      setAction(null);
      setReason('');
      onChanged();
      await load();
    } catch (e) {
      toast({
        title: t('error'),
        description: String((e as Error)?.message ?? e),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const downloadAttachment = async () => {
    if (!repayment) return;
    try {
      const res = await bffFetch(`/api/manual-repayments/${repayment.id}?attachment=1`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('attachmentNotAvailable'));
      const link = document.createElement('a');
      link.href = `data:${data.type};base64,${data.data}`;
      link.download = data.name || 'receipt';
      link.click();
    } catch (e) {
      toast({
        title: t('error'),
        description: String((e as Error)?.message ?? e),
        variant: 'destructive',
      });
    }
  };

  const isOwnEntry = !!repayment?.maker && repayment.maker.id === currentUserId;
  const isOwnReversalRequest = repayment?.reversalRequestedById === currentUserId;
  const canApproveThis = canDecide && repayment?.status === 'PENDING_APPROVAL' && !isOwnEntry;
  const canRequestReversalOnThis = canReverse && repayment?.status === 'APPROVED';
  const canDecideReversal =
    canDecide && repayment?.status === 'PENDING_REVERSAL' && !isOwnReversalRequest;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            {t('manualRepayment')}
            {repayment && <StatusBadge status={repayment.status} />}
          </DialogTitle>
          <DialogDescription>
            {repayment
              ? t('etbRef', {
                  amount: money(repayment.amount),
                  paymentSource: sourceLabel(repayment.paymentSource, tg),
                  referenceNumber: repayment.referenceNumber,
                })
              : t('loading')}
          </DialogDescription>
        </DialogHeader>

        {isLoading && !repayment ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : repayment ? (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Field label={t('loanId')} value={repayment.loanId} mono />
              <Field label={t('customerTelephone')} value={repayment.borrowerId} />
              <Field label={t('product')} value={repayment.loan?.productName ?? '—'} />
              <Field label={t('paymentDate')} value={dateOnly(repayment.paymentDate)} />
              <Field label={t('paymentSource')} value={sourceLabel(repayment.paymentSource, tg)} />
              <Field label={t('reference')} value={repayment.referenceNumber} mono />
            </dl>

            {repayment.remarks && (
              <div className="rounded-md border bg-muted/30 p-3 text-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('remarks')}
                </p>
                <p className="mt-1 whitespace-pre-wrap">{repayment.remarks}</p>
              </div>
            )}

            {repayment.attachment?.name && (
              <Button variant="outline" size="sm" onClick={downloadAttachment}>
                <Download className="mr-2 h-4 w-4" />
                {repayment.attachment.name}
              </Button>
            )}

            <BalanceBreakdown balance={repayment.balanceBefore} title={t('balanceBeforePosting')} />

            {repayment.allocation && (
              <div className="rounded-lg border p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('howTheRepaymentWas')}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
                  {(Object.keys(BUCKET_LABELS) as AllocationBucket[]).map((bucket) => (
                    <div key={bucket} className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">
                        {tg(`allocationBucket.${bucket}`)}
                      </dt>
                      <dd className="tabular-nums">{money(repayment.allocation?.[bucket])}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-sm">
                  {t('balanceAfterPosting')}{' '}
                  <span className="font-semibold tabular-nums">
                    {t('etb', { balanceAfter: money(repayment.balanceAfter) })}
                  </span>
                </p>
              </div>
            )}

            {repayment.rejectionReason && (
              <Callout tone="danger" title={t('rejected')}>
                {repayment.rejectionReason}
              </Callout>
            )}
            {repayment.reversalReason && (
              <Callout
                tone="warning"
                title={repayment.reversedAt ? t('reversed') : t('reversalRequested')}
              >
                {repayment.reversalReason}
              </Callout>
            )}

            <Separator />

            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('auditTrail')}
              </p>
              <ol className="mt-2 space-y-2 text-sm">
                {trail.length === 0 && (
                  <li className="text-muted-foreground">{t('noEntriesRecorded')}</li>
                )}
                {trail.map((entry) => (
                  <li key={entry.id} className="rounded-md border p-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{actionName(entry.action, t)}</span>
                      <span className="text-xs text-muted-foreground">
                        {dateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('ip', { actorName: entry.actorName, ipAddress: entry.ipAddress || 'N/A' })}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            {action && (
              <div className="space-y-2 rounded-lg border border-dashed p-4">
                <Label htmlFor="decision-reason">
                  {action === 'reject'
                    ? t('reasonForRejectionRequired')
                    : action === 'request-reversal'
                      ? t('reasonForReversalRequired')
                      : action === 'approve-reversal'
                        ? t('confirmTheReversalRequired')
                        : action === 'decline-reversal'
                          ? t('whyTheReversalIs')
                          : t('note')}
                </Label>
                {action === 'approve' ? (
                  <p className="text-sm text-muted-foreground">
                    {t('approvingPostsEtbAgainst', {
                      amount: money(repayment.amount),
                      loanId: repayment.loanId,
                    })}
                  </p>
                ) : (
                  <Textarea
                    id="decision-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={t('explainTheDecisionFor')}
                    rows={3}
                  />
                )}
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {canApproveThis && !action && (
              <>
                <Button onClick={() => setAction('approve')}>
                  <ShieldCheck className="mr-2 h-4 w-4" />
                  {t('approvePost')}
                </Button>
                <Button variant="destructive" onClick={() => setAction('reject')}>
                  {t('reject')}
                </Button>
              </>
            )}
            {canDecide && repayment?.status === 'PENDING_APPROVAL' && isOwnEntry && (
              <p className="text-sm text-muted-foreground">{t('youRecordedThisRepayment')}</p>
            )}
            {canRequestReversalOnThis && !action && (
              <Button variant="outline" onClick={() => setAction('request-reversal')}>
                <Undo2 className="mr-2 h-4 w-4" />
                {t('requestReversal')}
              </Button>
            )}
            {canDecideReversal && !action && (
              <>
                <Button variant="destructive" onClick={() => setAction('approve-reversal')}>
                  <Undo2 className="mr-2 h-4 w-4" />
                  {t('approveReversal')}
                </Button>
                <Button variant="outline" onClick={() => setAction('decline-reversal')}>
                  {t('declineReversal')}
                </Button>
              </>
            )}
          </div>

          <div className="flex gap-2">
            {action && (
              <>
                <Button variant="ghost" onClick={() => setAction(null)} disabled={isSubmitting}>
                  {t('cancel')}
                </Button>
                <Button onClick={submit} disabled={isSubmitting}>
                  {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('confirm')}
                </Button>
              </>
            )}
            {!action && (
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t('close')}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={mono ? 'truncate font-mono text-xs' : 'truncate'}>{value}</dd>
    </div>
  );
}

function Callout({
  tone,
  title,
  children,
}: {
  tone: 'danger' | 'warning';
  title: string;
  children: React.ReactNode;
}) {
  const classes =
    tone === 'danger'
      ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300'
      : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300';
  return (
    <div className={`rounded-md border p-3 text-sm ${classes}`}>
      <p className="text-xs font-semibold uppercase tracking-wide">{title}</p>
      <p className="mt-1 whitespace-pre-wrap">{children}</p>
    </div>
  );
}

/** An audit action's name: a known one translated, any other made readable. */
function actionName(action: string, t: Translate) {
  return KNOWN_ACTIONS.has(action) ? t(`action.${action}`) : humanize(action);
}

const KNOWN_ACTIONS = new Set([
  'MANUAL_REPAYMENT_SUBMITTED',
  'MANUAL_REPAYMENT_POSTED',
  'MANUAL_REPAYMENT_REJECTED',
  'MANUAL_REPAYMENT_REVERSAL_REQUESTED',
  'MANUAL_REPAYMENT_REVERSED',
  'MANUAL_REPAYMENT_REVERSAL_DECLINED',
  'MANUAL_REPAYMENT_POLICY_UPDATED',
]);

function humanize(action: string) {
  return action
    .replace(/^MANUAL_REPAYMENT_/, '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}

function successMessage(action: PendingAction, data: { balanceAfter?: number }, t: Translate) {
  switch (action) {
    case 'approve':
      return t('success.posted', { balance: money(data?.balanceAfter) });
    case 'reject':
      return t('success.rejected');
    case 'request-reversal':
      return t('success.reversalRequested');
    case 'approve-reversal':
      return t('success.reversed', { balance: money(data?.balanceAfter) });
    default:
      return t('success.reversalDeclined');
  }
}
