'use client';

/* Moved from gebeya/src/app/admin/applications/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import React, { useState, useEffect } from 'react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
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
import { Loader2, MoreHorizontal, FileText, CheckCircle, XCircle } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import type { LoanApplication, UploadedDocument } from '@/shared/gebeya/lib/types';
import { format } from 'date-fns';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/shared/shadcn/dropdown-menu';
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/shared/shadcn/dialog';
import { Label } from '@/shared/shadcn/label';
import { Textarea } from '@/shared/shadcn/textarea';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined) return 'N/A';
  return (
    new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      amount,
    ) + ' ETB'
  );
};

const DocumentViewerDialog = ({
  application,
  isOpen,
  onClose,
}: {
  application: LoanApplication | null;
  isOpen: boolean;
  onClose: () => void;
}) => {
  const t = useTranslations('loans.applicationsPage');
  if (!application) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t('documentsFor', { borrowerName: application.borrowerName ?? '' })}
          </DialogTitle>
          <DialogDescription>{t('applicationId', { id: application.id })}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 max-h-[60vh] overflow-y-auto space-y-3 p-1">
          {application.uploadedDocuments.map((doc: UploadedDocument) => (
            <a
              key={doc.id}
              href={doc.fileContent}
              target="_blank"
              rel="noopener noreferrer"
              className="block p-3 border rounded-md hover:bg-muted transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium">{doc.requiredDocument?.name}</p>
                    <p className="text-sm text-muted-foreground">{doc.fileName}</p>
                  </div>
                </div>
                <Badge variant="secondary">{doc.fileType}</Badge>
              </div>
            </a>
          ))}
          {application.uploadedDocuments.length === 0 && (
            <p className="text-center text-muted-foreground py-8">{t('noDocumentsWereUploaded')}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const RejectionDialog = ({
  isOpen,
  onClose,
  onConfirm,
  isUpdating,
  readOnly,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  isUpdating: boolean;
  readOnly?: boolean;
}) => {
  const t = useTranslations('loans.applicationsPage');
  const [reason, setReason] = useState('');

  const handleConfirm = () => {
    if (readOnly) return;
    if (reason.trim()) {
      onConfirm(reason);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('requestRevision')}</DialogTitle>
          <DialogDescription>{t('pleaseProvideAReason')}</DialogDescription>
        </DialogHeader>
        <div className="py-4">
          <Label htmlFor="rejectionReason" className="sr-only">
            {t('reasonForRevision')}
          </Label>
          <Textarea
            id="rejectionReason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('eGTheUploaded')}
            disabled={!!readOnly}
          />
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t('cancel')}</Button>
          </DialogClose>
          <Button
            onClick={handleConfirm}
            disabled={!!readOnly || !reason.trim() || isUpdating}
            variant="destructive"
          >
            {isUpdating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('requestRevision')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default function ApplicationsPage() {
  const t = useTranslations('loans.applicationsPage');
  useRequirePermission('approvals');
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const { toast } = useToast();
  const { canModule } = usePermissions();
  const canUpdateApplications = canModule('applications', 'update');

  type ActionType = 'approve' | 'reject' | 'view';
  const [actionState, setActionState] = useState<{
    type: ActionType;
    application: LoanApplication | null;
  }>({ type: 'view', application: null });

  const fetchApplications = async () => {
    setIsLoading(true);
    try {
      const response = await bffFetch('/api/admin/applications');
      if (!response.ok) {
        throw new Error(t('failedToFetchApplications'));
      }
      const data = await response.json();
      setApplications(data);
    } catch (error: any) {
      toast({
        title: t('error'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, []);

  const handleStatusUpdate = async (revisionReason?: string) => {
    if (!actionState.application) return;
    if (!canUpdateApplications) {
      toast({
        title: t('notAuthorized'),
        description: t('youAreNotAuthorized'),
        variant: 'destructive',
      });
      return;
    }

    setIsUpdating(true);
    const { id, borrowerName } = actionState.application;
    const newStatus = actionState.type === 'approve' ? 'APPROVED' : 'NEEDS_REVISION';
    const successMessage =
      newStatus === 'APPROVED'
        ? t('applicationApproved', { name: borrowerName ?? '' })
        : t('applicationSentBack', { name: borrowerName ?? '' });

    const body = {
      applicationId: id,
      status: newStatus,
      ...(revisionReason && { rejectionReason: revisionReason }),
    };

    try {
      const response = await bffFetch('/api/admin/applications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('failedToUpdateStatus'));
      }

      toast({
        title: t('success'),
        description: successMessage,
      });

      // Refresh list
      fetchApplications();
    } catch (error: any) {
      toast({
        title: t('error'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsUpdating(false);
      setActionState({ type: 'view', application: null }); // Close all dialogs
    }
  };

  return (
    <>
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('loanApplications')}</h2>
        <p className="text-muted-foreground">{t('reviewAndProcessSme')}</p>

        <Card>
          <CardHeader>
            <CardTitle>{t('pendingReview')}</CardTitle>
            <CardDescription>{t('theFollowingApplicationsHave')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('dateSubmitted')}</TableHead>
                  <TableHead>{t('borrower')}</TableHead>
                  <TableHead>{t('product')}</TableHead>
                  <TableHead>{t('provider')}</TableHead>
                  <TableHead className="text-right">{t('amount')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                    </TableCell>
                  </TableRow>
                ) : applications.length > 0 ? (
                  applications.map((app) => (
                    <TableRow key={app.id}>
                      <TableCell>{format(new Date(app.updatedAt), 'yyyy-MM-dd')}</TableCell>
                      <TableCell>{app.borrowerName}</TableCell>
                      <TableCell>{app.product.name}</TableCell>
                      <TableCell>{app.product.provider!.name}</TableCell>
                      <TableCell className="text-right font-mono">
                        {formatCurrency(app.loanAmount)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{app.status.replace('_', ' ')}</Badge>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" className="h-8 w-8 p-0">
                              <span className="sr-only">{t('openMenu')}</span>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>{t('actions')}</DropdownMenuLabel>
                            <DropdownMenuItem
                              onClick={() => setActionState({ type: 'view', application: app })}
                            >
                              <FileText className="mr-2 h-4 w-4" />
                              {t('viewDocuments')}
                            </DropdownMenuItem>
                            {canUpdateApplications && (
                              <>
                                <DropdownMenuItem
                                  onClick={() =>
                                    setActionState({ type: 'approve', application: app })
                                  }
                                >
                                  <CheckCircle className="mr-2 h-4 w-4 text-green-600" />
                                  {t('approve')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-red-600"
                                  onClick={() =>
                                    setActionState({ type: 'reject', application: app })
                                  }
                                >
                                  <XCircle className="mr-2 h-4 w-4" />
                                  {t('requestRevision')}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      {t('noApplicationsAreCurrently')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <DocumentViewerDialog
        isOpen={actionState.type === 'view'}
        onClose={() => setActionState({ type: 'view', application: null })}
        application={actionState.application}
      />

      <AlertDialog
        open={actionState.type === 'approve'}
        onOpenChange={(open) => !open && setActionState({ type: 'view', application: null })}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('areYouSure')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('youAreAboutTo')}{' '}
              <span className="font-bold">{actionState.application?.borrowerName}</span>
              {t('thisActionCannotBe')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handleStatusUpdate()}
              disabled={isUpdating || !canUpdateApplications}
            >
              {isUpdating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('confirmApproval')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RejectionDialog
        isOpen={actionState.type === 'reject'}
        onClose={() => setActionState({ type: 'view', application: null })}
        onConfirm={handleStatusUpdate}
        isUpdating={isUpdating}
        readOnly={!canUpdateApplications}
      />
    </>
  );
}
