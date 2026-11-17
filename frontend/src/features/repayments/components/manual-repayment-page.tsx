'use client';

/* Moved from gebeya/src/app/admin/manual-repayment/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { DEFAULT_POLICY } from '@/shared/gebeya/lib/manual-repayment';
import {
  canDecideRepayment,
  canEnterRepayment,
  canRequestReversal,
} from '@/shared/gebeya/lib/manual-repayment-access';
import { PolicyCard } from '@/features/repayments/components/manual-repayment/policy-card';
import { RepaymentEntry } from '@/features/repayments/components/manual-repayment/repayment-entry';
import { RepaymentList } from '@/features/repayments/components/manual-repayment/repayment-list';
import type { Policy } from '@/features/repayments/components/manual-repayment/types';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
/**
 * Manual Repayment module (BRD 3.2). The Maker records repayments here; everyone
 * with read access — makers, checkers, auditors — gets the repayment report and,
 * for a System Admin, the policy.
 */
export default function ManualRepaymentPage() {
  const t = useTranslations('repayments.manualRepaymentPage');
  useRequirePermission(['manual-repayment', 'repayment-approvals']);

  const { currentUser } = useAuth();
  const { toast } = useToast();

  const [policy, setPolicy] = useState<Policy | null>(null);
  const [canEditPolicy, setCanEditPolicy] = useState(false);
  const [isLoadingPolicy, setIsLoadingPolicy] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadPolicy = useCallback(async () => {
    try {
      const res = await bffFetch('/api/manual-repayments/config');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('failedToLoadThe'));
      setPolicy(data.policy);
      setCanEditPolicy(!!data.canEdit);
    } catch (e) {
      // The module still works on defaults if the policy row has not been created.
      setPolicy(DEFAULT_POLICY);
      toast({
        title: t('usingDefaultPolicy'),
        description: String((e as Error)?.message ?? e),
        variant: 'destructive',
      });
    } finally {
      setIsLoadingPolicy(false);
    }
  }, [toast, t]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const canEnter = canEnterRepayment(currentUser);
  const canDecide = canDecideRepayment(currentUser);
  const canReverse = canRequestReversal(currentUser);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('manualRepayment')}</h2>
        <p className="text-muted-foreground">{t('recordARepaymentA')}</p>
      </div>

      <Tabs defaultValue={canEnter ? 'record' : 'report'}>
        <TabsList>
          {canEnter && <TabsTrigger value="record">{t('recordRepayment')}</TabsTrigger>}
          <TabsTrigger value="report">{t('repaymentReport')}</TabsTrigger>
          <TabsTrigger value="policy">{t('policy')}</TabsTrigger>
        </TabsList>

        {canEnter && (
          <TabsContent value="record" className="mt-4">
            {isLoadingPolicy || !policy ? (
              <Loading />
            ) : (
              <RepaymentEntry policy={policy} onSubmitted={() => setRefreshToken((n) => n + 1)} />
            )}
          </TabsContent>
        )}

        <TabsContent value="report" className="mt-4 space-y-4">
          <RepaymentList
            title={t('manualRepayments')}
            description={t('everyManualRepaymentBy')}
            emptyMessage={t('noManualRepaymentsMatch')}
            currentUserId={currentUser?.id}
            canDecide={canDecide}
            canReverse={canReverse}
            refreshToken={refreshToken}
          />
        </TabsContent>

        <TabsContent value="policy" className="mt-4">
          {isLoadingPolicy || !policy ? (
            <Loading />
          ) : (
            <PolicyCard policy={policy} canEdit={canEditPolicy} onSaved={setPolicy} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex items-center justify-center py-16">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}
