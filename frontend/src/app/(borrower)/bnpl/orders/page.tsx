import type { Metadata } from 'next';
import BnplOrdersPage from '@/features/borrower-portal/components/bnpl-orders-page';

export const metadata: Metadata = { title: 'My Orders' };

export default function Page() {
  return <BnplOrdersPage />;
}
