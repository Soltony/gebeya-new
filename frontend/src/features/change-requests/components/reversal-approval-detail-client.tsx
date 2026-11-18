'use client';

/* Moved from gebeya/src/app/admin/reversal-approvals/[id]/client.tsx; imports adapted to AppCore. */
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
import { useCodeLabel, useDates, useEntityLabel } from '@/shared/gebeya/hooks/use-labels';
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
import type { PendingChangeWithDetails } from '@/features/change-requests/types/reversal-approval-detail';
import type { User } from '@/shared/gebeya/lib/types';
import { ArrowLeft, Loader2 } from 'lucide-react';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
export default function ReversalApprovalDetailClient({
  change,
  currentUser,
}: {
  change: PendingChangeWithDetails;
  currentUser: User;
}) {
  const t = useTranslations('changeRequests.reversalApprovalDetailClient');
  const codeLabel = useCodeLabel();
  const entityLabel = useEntityLabel();
  const dates = useDates();
  useRequirePermission('reversal-approval');

  const { toast } = useToast();
  const router = useRouter();
  const [processing, setProcessing] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectDialog, setShowRejectDialog] = useState(false);

  const { canModule } = usePermissions();
  const canProcessApprovals =
    canModule('approvals', 'update') || canModule('reversal-approval', 'update');

  const parsedPayload = useMemo(() => {
    try {
      return JSON.parse(change.payload);
    } catch {
      return null;
    }
  }, [change.payload]);

  const isCancel = change.entityType === 'DisbursementCancel' || change.entityType === 'LoanCancel';
  const isPostedLoan = change.entityType === 'LoanReversal' || change.entityType === 'LoanCancel';
  const displayTitle = t(
    `title.${isCancel ? 'cancel' : 'reversal'}${isPostedLoan ? 'PostedLoan' : 'FailedDisbursement'}`,
  );

  const whatRequestIs = useMemo(() => {
    const who = change.createdBy?.fullName || t('someone');
    const subject = isPostedLoan ? 'postedLoan' : 'failedDisbursement';
    return t(isCancel ? 'requestedToMarkSuccessful' : 'requestedToReverse', { who, subject });
  }, [change, isCancel, isPostedLoan, t]);

  const impact = useMemo(() => {
    if (isCancel) return t('impactCancel');
    return t('impactReversal');
  }, [isCancel, t]);

  const details = useMemo(() => {
    if (!parsedPayload?.created) return [];
    const created = parsedPayload.created;
    const items: { label: string; value: any }[] = [];

    if (created.loanId) items.push({ label: t('loanId'), value: created.loanId });
    if (created.borrowerId) items.push({ label: t('borrowerId'), value: created.borrowerId });
    if (created.creditAccount)
      items.push({ label: t('creditAccount'), value: created.creditAccount });
    if (created.transactionId)
      items.push({ label: t('transactionId'), value: created.transactionId });
    if (created.cbsTransactionId)
      items.push({ label: t('cbsTransactionId'), value: created.cbsTransactionId });
    if (created.amount != null)
      items.push({ label: t('amount'), value: Number(created.amount).toLocaleString() });
    if (created.providerId) items.push({ label: t('provider'), value: created.providerId });
    if (created.originalProviderId)
      items.push({ label: t('originalProvider'), value: created.originalProviderId });
    if (created.isPosted != null)
      items.push({ label: t('postedLoan'), value: created.isPosted ? t('yes') : t('no') });
    if (created.createdAt)
      items.push({
        label: t('originalCreatedAt'),
        value: dates.longDateTime(created.createdAt),
      });

    return items;
  }, [parsedPayload, t, dates]);

  const handleApprove = async () => {
    if (!canProcessApprovals) {
      toast({
        title: t('notAuthorized'),
        description: t('youDoNotHave'),
        variant: 'destructive',
      });
      return;
    }
    if (change.createdById === currentUser.id) {
      toast({
        title: t('cannotApproveOwnRequest'),
        description: t('youCannotApproveYour'),
        variant: 'destructive',
      });
      return;
    }

    setProcessing(true);
    try {
      const response = await bffFetch('/api/change-requests/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changeId: change.id, approved: true }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('failedToApprove'));
      }

      toast({
        title: t('approved'),
        description: t('theReversalRequestHas'),
      });
      router.push('/admin/reversal-approvals');
      router.refresh();
    } catch (error: any) {
      toast({ title: t('error'), description: error.message, variant: 'destructive' });
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!canProcessApprovals) {
      toast({
        title: t('notAuthorized'),
        description: t('youDoNotHave2'),
        variant: 'destructive',
      });
      return;
    }
    if (!rejectionReason.trim()) {
      toast({
        title: t('reasonRequired'),
        description: t('pleaseProvideAReason2'),
        variant: 'destructive',
      });
      return;
    }

    setProcessing(true);
    try {
      const response = await bffFetch('/api/change-requests/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changeId: change.id, approved: false, rejectionReason }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('failedToReject'));
      }

      toast({ title: t('rejected'), description: t('theReversalRequestHas2') });
      router.push('/admin/reversal-approvals');
      router.refresh();
    } catch (error: any) {
      toast({ title: t('error'), description: error.message, variant: 'destructive' });
    } finally {
      setProcessing(false);
      setShowRejectDialog(false);
      setRejectionReason('');
    }
  };

  const canApproveOrReject =
    canProcessApprovals && change.createdById !== currentUser.id && change.status === 'PENDING';

  return (
    <>
      <div className="flex-1 space-y-4 p-8 pt-6">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.push('/admin/reversal-approvals')}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h2 className="text-3xl font-bold tracking-tight">{t('reversalApprovalDetail')}</h2>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>{displayTitle}</CardTitle>
                <CardDescription className="mt-1">{whatRequestIs}</CardDescription>
              </div>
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
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Request Info */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h4 className="text-sm font-medium text-muted-foreground">{t('requestedBy')}</h4>
                <p className="text-sm">{change.createdBy?.fullName || t('unknown')}</p>
              </div>
              <div>
                <h4 className="text-sm font-medium text-muted-foreground">{t('requestedAt')}</h4>
                <p className="text-sm">{dates.longDateTime(change.createdAt)}</p>
              </div>
              {change.providerName && (
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground">{t('provider')}</h4>
                  <p className="text-sm">{change.providerName}</p>
                </div>
              )}
              <div>
                <h4 className="text-sm font-medium text-muted-foreground">{t('requestType')}</h4>
                <p className="text-sm">{entityLabel(change.entityType)}</p>
              </div>
            </div>

            {/* Impact Warning */}
            <div className="rounded-md bg-amber-50 dark:bg-amber-950 p-4 border border-amber-200 dark:border-amber-800">
              <h4 className="text-sm font-medium text-amber-800 dark:text-amber-200">
                {t('impact')}
              </h4>
              <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">{impact}</p>
            </div>

            {/* Details Table */}
            {details.length > 0 && (
              <div>
                <h4 className="text-sm font-medium mb-2">{t('requestDetails')}</h4>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-1/3">{t('field')}</TableHead>
                      <TableHead>{t('value')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {details.map((item, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="font-medium">{item.label}</TableCell>
                        <TableCell>{String(item.value)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {/* Action Buttons */}
            {change.status === 'PENDING' && (
              <div className="flex justify-end gap-2 pt-4 border-t">
                {canApproveOrReject ? (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => setShowRejectDialog(true)}
                      disabled={processing}
                      className="text-red-600 border-red-600 hover:bg-red-50 hover:text-red-700"
                    >
                      {t('reject')}
                    </Button>
                    <Button
                      onClick={handleApprove}
                      disabled={processing}
                      className="bg-green-600 hover:bg-green-700 text-white"
                    >
                      {processing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                      {t('approve')}
                    </Button>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {change.createdById === currentUser.id
                      ? t('youCannotApproveOr')
                      : t('youDoNotHave3')}
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Rejection Dialog */}
      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('rejectReversalRequest')}</DialogTitle>
            <DialogDescription>{t('pleaseProvideAReason')}</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Textarea
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder={t('eGTheDisbursement')}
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
              {t('confirmRejection')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
