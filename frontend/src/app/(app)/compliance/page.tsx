import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { requireUser } from '@/features/auth/api/session';
import { CompliancePage } from '@/features/compliance/components/compliance-page';
import { PageSkeleton } from '@/shared/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('securityAndCompliance') };
}

export default async function Page() {
  await requireUser({ permission: 'compliance:read' });
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CompliancePage />
    </Suspense>
  );
}
