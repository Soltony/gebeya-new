import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import BnplOrdersPage from '@/features/borrower-portal/components/bnpl-orders-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('myOrders') };
}

export default function Page() {
  return <BnplOrdersPage />;
}
