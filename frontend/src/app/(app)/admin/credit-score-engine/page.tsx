import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { CreditScoreEngineClient } from '@/features/scoring/components/credit-score-engine-client';

export const metadata: Metadata = { title: 'Scoring Engine' };

type EngineData = {
  providers: Parameters<typeof CreditScoreEngineClient>[0]['initialProviders'];
  scoringParameters: Parameters<typeof CreditScoreEngineClient>[0]['initialScoringParameters'];
};

/** gebeya/src/app/admin/credit-score-engine/page.tsx (providers scoped as before). */
export default async function CreditScoreEnginePage() {
  await requireUser({ permission: 'scoring-engine:read' });
  const { providers, scoringParameters } = await staffPageData<EngineData>('/scoring/engine');
  return (
    <CreditScoreEngineClient
      initialProviders={providers}
      initialScoringParameters={scoringParameters}
    />
  );
}
