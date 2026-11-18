'use client';

/* Moved from gebeya/src/app/admin/npl/page.tsx; imports adapted to AppCore. */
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
import { Loader2, RefreshCw } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { updateNplStatus } from '@/features/borrowers/lib/npl-client';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
interface NplBorrower {
  id: string;
  status: string;
  loans: {
    loanAmount: number;
    dueDate: string;
    repaymentStatus: string;
  }[];
}

async function getNplBorrowers(): Promise<NplBorrower[]> {
  const response = await bffFetch('/api/npl-borrowers');
  if (!response.ok) {
    throw new Error('Failed to fetch NPL borrowers');
  }
  return response.json();
}

export default function NplManagementPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('borrowers.nplPage');
  useRequirePermission('npl');
  const { canModule } = usePermissions();
  const canRunNplUpdate = canModule('npl', 'update');
  const [borrowers, setBorrowers] = useState<NplBorrower[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const { toast } = useToast();

  const fetchBorrowers = async () => {
    setIsLoading(true);
    try {
      const data = await getNplBorrowers();
      setBorrowers(data);
    } catch (error) {
      toast({
        title: t('error'),
        description: t('couldNotLoadNpl'),
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchBorrowers();
  }, []);

  const handleRunNplUpdate = async () => {
    if (!canRunNplUpdate) {
      toast({
        title: t('notAuthorized'),
        description: t('youAreNotAuthorized'),
        variant: 'destructive',
      });
      return;
    }
    setIsUpdating(true);
    try {
      const result = await updateNplStatus();
      if (result.success) {
        toast({
          title: t('nplStatusUpdated'),
          description: t('borrowerSHaveBeen', { updatedCount: result.updatedCount }),
        });
        await fetchBorrowers(); // Refresh the list
      } else {
        throw new Error(result.message || t('failedToUpdateNpl'));
      }
    } catch (error: any) {
      toast({
        title: t('errorRunningNplUpdate'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  // Manual revert action removed: borrowers should not be reverted from NPL via UI

  return (
    <>
      <div className="flex-1 space-y-4 p-8 pt-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">{t('npl')}</h2>
            <p className="text-muted-foreground">{t('viewAndManageBorrowers')}</p>
          </div>
          {canRunNplUpdate && (
            <Button onClick={handleRunNplUpdate} disabled={isUpdating}>
              {isUpdating ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              {t('runNplStatusUpdate')}
            </Button>
          )}
        </div>
        <Card>
          <CardHeader>
            <CardTitle>{t('nplBorrowers')}</CardTitle>
            <CardDescription>{t('thisListContainsAll')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('borrowerId')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('overdueLoanCount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={3} className="h-24 text-center">
                      <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                    </TableCell>
                  </TableRow>
                ) : borrowers.length > 0 ? (
                  borrowers.map((borrower) => (
                    <TableRow key={borrower.id}>
                      <TableCell className="font-mono">{borrower.id}</TableCell>
                      <TableCell>
                        <Badge variant="destructive">{codeLabel(borrower.status)}</Badge>
                      </TableCell>
                      <TableCell>{borrower.loans.length}</TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={3} className="h-24 text-center">
                      {t('noNplBorrowersFound')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
      {/* Manual revert dialog removed to prevent removing borrowers from NPL via the UI. */}
    </>
  );
}
