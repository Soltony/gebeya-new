import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { appConfig } from '@/infrastructure/config/app.config';
import { BlankLayout } from '@/shared/layouts/layouts';
import { Button } from '@/shared/ui/button';
import { ErrorState } from '@/shared/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('accessDenied') };
}

export default async function ForbiddenPage() {
  const t = await getTranslations();
  return (
    <BlankLayout>
      <ErrorState
        variant="forbidden"
        title={t('errors.forbiddenTitle')}
        description={t('errors.forbiddenDescription')}
        action={
          <Button asChild>
            <Link href={appConfig.app.homePath}>{t('common.goHome')}</Link>
          </Button>
        }
      />
    </BlankLayout>
  );
}
