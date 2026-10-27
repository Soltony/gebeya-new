import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import DiscountRulesPage from '@/features/marketplace/components/discount-rules-page';

export const metadata: Metadata = { title: 'Discount Rules' };

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <DiscountRulesPage />;
}
