import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { SettingsClient } from '@/features/lending-config/components/settings-client';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('settings') };
}

type SettingsData = {
  providers: Parameters<typeof SettingsClient>[0]['initialProviders'];
  taxConfig: Parameters<typeof SettingsClient>[0]['initialTaxConfig'];
};

/** gebeya/src/app/admin/settings/page.tsx (providers scoped to the user as before). */
export default async function AdminSettingsPage() {
  await requireUser({ permission: 'settings:read' });
  const { providers, taxConfig } = await staffPageData<SettingsData>('/lending/settings');
  return <SettingsClient initialProviders={providers} initialTaxConfig={taxConfig} />;
}
