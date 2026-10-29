import type { Metadata } from 'next';
import { OrderPage } from '@/features/storefront/components/order-page';

export const metadata: Metadata = { robots: { index: false } };

export default async function StoreOrderPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <OrderPage orderId={id} />;
}
