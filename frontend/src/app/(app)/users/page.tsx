import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listQuery, pageListParams, Prefetch } from '@/features/auth/api/prefetch';
import { requireUser } from '@/features/auth/api/session';
import { UsersPage } from '@/features/users/components/users-page';
import { usersResource } from '@/features/users/resource';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('users') };
}

export default async function Page({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  await requireUser({ permission: 'users:read' });
  const params = pageListParams(await searchParams, usersResource);
  return (
    <Prefetch queries={[listQuery(usersResource, params)]}>
      <UsersPage />
    </Prefetch>
  );
}
