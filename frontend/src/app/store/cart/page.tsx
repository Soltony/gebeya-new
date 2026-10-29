import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CartPage } from '@/features/storefront/components/cart-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.cart');
  return { title: t('title'), robots: { index: false } };
}

export default function StoreCartPage() {
  return <CartPage />;
}
