import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { InventoryPage } from '@/features/marketplace/components/inventory-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('inventory') };
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireUser({ permission: 'merchants:read' });
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return (
    <InventoryPage
      itemId={one(params.itemId)}
      tab={one(params.tab) === 'history' ? 'history' : 'stock'}
      lowOnly={one(params.lowOnly) === '1'}
    />
  );
}
