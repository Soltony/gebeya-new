import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { DiscountsPage } from '@/features/marketplace/components/discounts-page';

export const metadata: Metadata = { title: 'Discounts' };

export default async function Page() {
  await requireUser({ anyOf: ['merchants:read', 'discounts:read'] });
  return <DiscountsPage />;
}
