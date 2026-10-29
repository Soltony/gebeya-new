import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OrdersPage } from '@/features/storefront/components/orders-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.orders');
  return { title: t('title'), robots: { index: false } };
}

export default function StoreOrdersPage() {
  return <OrdersPage />;
}
