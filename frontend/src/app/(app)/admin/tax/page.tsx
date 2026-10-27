import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import TaxSettingsPage from '@/features/lending-config/components/tax-page';

export const metadata: Metadata = { title: 'Tax' };

export default async function Page() {
  await requireUser({ permission: 'tax:read' });
  return <TaxSettingsPage />;
}
