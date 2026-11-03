import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { RegistrationPage } from '@/features/merchant-onboarding/components/admin/registration-page';

export const metadata: Metadata = { title: 'Registration Criteria' };

export default async function Page() {
  await requireUser({ permission: 'merchant-registration:read' });
  return <RegistrationPage />;
}
