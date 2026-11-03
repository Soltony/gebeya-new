import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { SettlementsPage } from '@/features/discount-settlements/components/settlements-page';

export const metadata: Metadata = { title: 'Discount Settlements' };

export default async function Page() {
  await requireUser({ permission: 'discount-settlements:read' });
  return <SettlementsPage />;
}
