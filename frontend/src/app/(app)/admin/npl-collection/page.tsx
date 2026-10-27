import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import NplCollectionPage from '@/features/cbs-npl/components/npl-collection-page';

export const metadata: Metadata = { title: 'NPL Collection' };

export default async function Page() {
  await requireUser({ anyOf: ['npl-collection:read', 'npl:read'] });
  return <NplCollectionPage />;
}
