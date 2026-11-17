'use client';

/* Moved from gebeya/src/app/admin/reversal-approvals/client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Loader2, Check, X, Eye } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { formatDistanceToNow } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/shared/shadcn/dialog';
import { Textarea } from '@/shared/shadcn/textarea';
import type { PendingReversalApproval } from '@/features/change-requests/types/reversal-approvals';
import type { User } from '@/shared/gebeya/lib/types';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
export function ReversalApprovalsClient({
  pendingChanges: initialChanges,
  currentUser,
}: {
  pendingChanges: PendingReversalApproval[];
  currentUser: User;
}) {
  const t = useTranslations('changeRequests.reversalApprovalsClient');
  useRequirePermission('reversal-approval');
  const [changes, setChanges] = useState(initialChanges);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [changeToReject, setChangeToReject] = useState<PendingReversalApproval | null>(null);
  const { toast } = useToast();
  const router = useRouter();
  const { canModule } = usePermissions();
  const canProcessApprovals =
    canModule('approvals', 'update') || canModule('reversal-approval', 'update');

  const handleProcessChange = async (changeId: string, approved: boolean, reason?: string) => {
    if (!canProcessApprovals) {
      toast({
        title: t('notAuthorized'),
        description: t('youAreNotAuthorized'),
        variant: 'destructive',
      });
      return;
    }

    setProcessingId(changeId);
    try {
      const response = await bffFetch('/api/change-requests/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changeId, approved, rejectionReason: reason }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(
          errorData.error || t('failedToRequest', { action: approved ? 'approve' : 'reject' }),
        );
      }

      setChanges((prev) => prev.filter((c) => c.id !== changeId));
      toast({
        title: t('success'),
        description: t('reversalRequestHasBeen', { outcome: approved ? 'approved' : 'rejected' }),
      });

      if (approved) {
        router.refresh();
      }
    } catch (error: any) {
      toast({
        title: t('error'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setProcessingId(null);
      setChangeToReject(null);
      setRejectionReason('');
    }
  };

  return (
    <>
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('reversalApprovals')}</h2>
        <Card>
          <CardHeader>
            <CardTitle>{t('reversalCancelRequests')}</CardTitle>
            <CardDescription>{t('reviewAndApproveOr')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('request')}</TableHead>
                  <TableHead>{t('type')}</TableHead>
                  <TableHead>{t('requestedBy')}</TableHead>
                  <TableHead>{t('requestedAt')}</TableHead>
                  <TableHead className="text-right">{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {changes.length > 0 ? (
                  changes.map((change) => {
                    const isCancel =
                      change.entityType === 'DisbursementCancel' ||
                      change.entityType === 'LoanCancel';
                    const isPostedLoan =
                      change.entityType === 'LoanReversal' || change.entityType === 'LoanCancel';
                    const displayTitle = t(
                      `title.${isCancel ? 'cancel' : 'reversal'}${isPostedLoan ? 'PostedLoan' : ''}`,
                    );
                    return (
                      <TableRow key={change.id}>
                        <TableCell className="font-medium">
                          <div>{displayTitle}</div>
                          <div className="text-sm text-muted-foreground">{change.entityName}</div>
                          {change.providerName && (
                            <div className="text-xs text-muted-foreground">
                              ({change.providerName})
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={isCancel ? 'default' : 'secondary'}>
                            {isCancel ? t('markSuccess') : change.changeType}
                          </Badge>
                        </TableCell>
                        <TableCell>{change.createdBy?.fullName || t('unknownUser')}</TableCell>
                        <TableCell>
                          {formatDistanceToNow(new Date(change.createdAt), {
                            addSuffix: true,
                          })}
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => router.push(`/admin/reversal-approvals/${change.id}`)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          {canProcessApprovals && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleProcessChange(change.id, true)}
                                disabled={
                                  processingId === change.id ||
                                  change.createdById === currentUser.id
                                }
                                className="text-green-600 border-green-600 hover:bg-green-50 hover:text-green-700"
                              >
                                {processingId === change.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Check className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setChangeToReject(change)}
                                disabled={
                                  processingId === change.id ||
                                  change.createdById === currentUser.id
                                }
                                className="text-red-600 border-red-600 hover:bg-red-50 hover:text-red-700"
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center">
                      {t('noPendingReversalApprovals')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!changeToReject} onOpenChange={() => setChangeToReject(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('rejectReversal')}</DialogTitle>
            <DialogDescription>{t('pleaseProvideAReason')}</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Textarea
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder={t('eGNotA')}
              disabled={!canProcessApprovals}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChangeToReject(null)}>
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => handleProcessChange(changeToReject!.id, false, rejectionReason)}
              disabled={!canProcessApprovals || !rejectionReason.trim()}
            >
              {t('confirmRejection')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
