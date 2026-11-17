import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listQuery, pageListParams, Prefetch } from '@/features/auth/api/prefetch';
import { requireUser } from '@/features/auth/api/session';
import { RolesPage } from '@/features/roles/components/roles-page';
import { rolesResource } from '@/features/roles/resource';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('rolesAndPermissions') };
}

export default async function Page({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  await requireUser({ permission: 'roles:read' });
  const params = pageListParams(await searchParams, rolesResource);
  return (
    <Prefetch queries={[listQuery(rolesResource, params)]}>
      <RolesPage />
    </Prefetch>
  );
}
