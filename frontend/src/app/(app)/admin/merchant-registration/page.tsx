import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { RegistrationPage } from '@/features/merchant-onboarding/components/admin/registration-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('registrationCriteria') };
}

export default async function Page() {
  await requireUser({ permission: 'merchant-registration:read' });
  return <RegistrationPage />;
}
