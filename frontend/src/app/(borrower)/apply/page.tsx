import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApplyClient } from '@/features/borrower-portal/components/apply-client';
import { first, type SearchParams } from '@/features/gebeya-core/api/borrower-pages';
import { borrowerPageData, reviveDates } from '@/features/gebeya-core/api/page-data';
import { Logo } from '@/shared/gebeya/components/icons';
import { Button } from '@/shared/shadcn/button';

type ApplyProps = Parameters<typeof ApplyClient>[0];

/** gebeya/src/app/apply/page.tsx */
export default async function ApplyPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const providerId = first((await searchParams).providerId);
  if (!providerId) notFound();

  const { provider, taxConfigs } = reviveDates(
    await borrowerPageData<{
      provider: ApplyProps['provider'] | null;
      taxConfigs: ApplyProps['taxConfigs'];
    }>('/borrower/apply', { providerId }),
  );

  if (!provider) {
    const t = await getTranslations('borrowerPortal.pages');
    return (
      <div className="flex flex-col min-h-screen bg-background items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-center">
          <Logo className="h-12 w-12 text-destructive" />
          <h2 className="text-xl font-semibold">{t('providerNotFound')}</h2>
          <p className="text-muted-foreground max-w-sm">{t('providerNotFoundText')}</p>
          <Button asChild>
            <a href="/loan">{t('backToDashboard')}</a>
          </Button>
        </div>
      </div>
    );
  }

  return <ApplyClient provider={provider} taxConfigs={taxConfigs} />;
}
