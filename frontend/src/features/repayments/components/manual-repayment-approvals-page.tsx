'use client';

/* Moved from gebeya/src/app/admin/manual-repayment-approvals/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import {
  canDecideRepayment,
  canRequestReversal,
} from '@/shared/gebeya/lib/manual-repayment-access';
import { RepaymentList } from '@/features/repayments/components/manual-repayment/repayment-list';

/**
 * The Checker's queue (BRD 3.6). Approving posts the repayment; rejecting needs a
 * reason. A checker can never decide on an entry they recorded themselves — the
 * server refuses it and the dialog hides the buttons.
 */
export default function ManualRepaymentApprovalsPage() {
  const t = useTranslations('repayments.manualRepaymentApprovalsPage');
  useRequirePermission(['repayment-approvals']);

  const { currentUser } = useAuth();
  const [refreshToken, setRefreshToken] = useState(0);

  const canDecide = canDecideRepayment(currentUser);
  const canReverse = canRequestReversal(currentUser);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('repaymentApprovals')}</h2>
        <p className="text-muted-foreground">{t('reviewManualRepaymentsRecorded')}</p>
      </div>

      <Tabs defaultValue="queue">
        <TabsList>
          <TabsTrigger value="queue">{t('awaitingDecision')}</TabsTrigger>
          <TabsTrigger value="decided">{t('decided')}</TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="mt-4 space-y-4">
          <RepaymentList
            title={t('pendingApproval')}
            description={t('repaymentsWaitingOnA')}
            fixedStatuses={['PENDING_APPROVAL', 'PENDING_REVERSAL']}
            emptyMessage={t('nothingIsWaitingFor')}
            currentUserId={currentUser?.id}
            canDecide={canDecide}
            canReverse={canReverse}
            refreshToken={refreshToken}
            onChanged={() => setRefreshToken((n) => n + 1)}
          />
        </TabsContent>

        <TabsContent value="decided" className="mt-4 space-y-4">
          <RepaymentList
            title={t('postedRejectedAndReversed')}
            description={t('everythingAlreadyDecidedFor')}
            fixedStatuses={['APPROVED', 'REJECTED', 'REVERSED']}
            emptyMessage={t('noDecidedRepaymentsMatch')}
            currentUserId={currentUser?.id}
            canDecide={canDecide}
            canReverse={canReverse}
            refreshToken={refreshToken}
            onChanged={() => setRefreshToken((n) => n + 1)}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
