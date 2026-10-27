import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { ConnectClient } from '@/features/borrower-portal/components/connect-client';
import { miniAppBypass } from '@/features/gebeya-core/api/borrower-proxy';
import { Logo } from '@/shared/gebeya/components/icons';
import { Alert, AlertDescription, AlertTitle } from '@/shared/shadcn/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';

/* Moved from gebeya/src/app/loan/connect/page.tsx. The super app opens this page
   with the borrower's token in the Authorization header. */

const ErrorDisplay = ({ title, message }: { title: string; message: string }) => (
  <div className="flex items-center justify-center min-h-screen bg-muted/40">
    <Card className="w-full max-w-sm">
      <CardHeader className="text-center">
        <div className="flex justify-center mb-4">
          <Logo className="h-10 w-10" />
        </div>
        <CardTitle className="text-2xl">Connection Failed</CardTitle>
        <CardDescription>There was a problem authenticating your session.</CardDescription>
      </CardHeader>
      <CardContent>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  </div>
);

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
