import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ConnectClient } from '@/features/borrower-portal/components/connect-client';
import { miniAppBypass } from '@/features/gebeya-core/api/borrower-proxy';

/* Moved from gebeya/src/app/loan/connect/page.tsx. The super app opens this page
   with the borrower's token in the Authorization header. */

/* The headline is translated; the support details stay as the server wrote them. */
const ErrorDisplay = ({ title, message }: { title: string; message: string }) => {
  const t = useTranslations('borrowerPortal.connectPage');
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center px-6 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-inset ring-red-600/15">
        <ShieldAlert className="h-7 w-7" />
      </span>
      <h1 className="mt-5 text-xl font-bold text-stone-900">{t('couldNotOpen')}</h1>
      <p className="mt-2 text-sm leading-relaxed text-stone-600">{t('openFromSuperApp')}</p>
      <details className="mt-6 w-full text-left text-xs text-stone-500">
        <summary className="cursor-pointer text-center">{t('detailsForSupport')}</summary>
        <p className="mt-2 break-words rounded-xl bg-stone-100 p-3">
          <span className="font-semibold">{title}:</span> {message}
        </p>
      </details>
    </div>
  );
};

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ bypass?: string }>;
}) {
  const authHeader = (await headers()).get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    // ALLOW_MINIAPP_BYPASS: the proxy opens /loan as the backend's DEV_BORROWER_ID.
    const refused = (await searchParams).bypass === 'refused';
    if (miniAppBypass() && !refused) redirect('/loan');
    return (
      <ErrorDisplay
        title="Authentication Error"
        message={
          refused
            ? 'ALLOW_MINIAPP_BYPASS is on, but the backend refused the bypass session (it needs ALLOW_MINIAPP_BYPASS=true and DEV_BORROWER_ID in backend/.env, and does not allow it in production).'
            : 'Authorization header is missing or malformed.'
        }
      />
    );
  }
  return <ConnectClient superAppToken={authHeader} />;
}
