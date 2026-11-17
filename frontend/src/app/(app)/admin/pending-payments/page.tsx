import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import PendingPaymentsPage from '@/features/repayments/components/pending-payments-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('pendingPayments') };
}

export default async function Page() {
  await requireUser({ anyOf: ['pending-payments:read', 'reversals:read'] });
  return <PendingPaymentsPage />;
}
