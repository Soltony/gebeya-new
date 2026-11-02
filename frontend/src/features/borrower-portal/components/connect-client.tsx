'use client';

/* Moved from gebeya/src/app/loan/connect/client.tsx; imports adapted to AppCore. */
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { btn } from '@/features/borrower-portal/components/mini/ui';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
export function ConnectClient({ superAppToken }: { superAppToken: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const createSession = async () => {
      try {
        const response = await bffFetch('/api/auth/connect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ superAppToken }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          console.error('[loan/connect] /api/auth/connect failed', {
            status: response.status,
            errorData,
          });

          const parts: string[] = [];
          parts.push(String(errorData?.error || 'Session creation failed.'));
          if (errorData?.upstreamWwwAuthenticate) {
            parts.push(`WWW-Authenticate: ${String(errorData.upstreamWwwAuthenticate)}`);
          }
          if (errorData?.upstreamBodySnippet) {
            parts.push(`Upstream: ${String(errorData.upstreamBodySnippet)}`);
          }

          throw new Error(parts.join(' '));
        }

        const { borrowerId } = await response.json();

        if (!borrowerId) {
          throw new Error('Borrower ID not returned from session creation.');
        }

        // Replace, so the phone's back button does not return to this screen.
        router.replace(`/loan?borrowerId=${borrowerId}`);
      } catch (err: any) {
        setError(err.message);
      }
    };

    createSession();
  }, [superAppToken, router]);

  if (error) {
    return (
      <div className="mini-rise mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center px-6 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-inset ring-red-600/15">
          <ShieldAlert className="h-7 w-7" />
        </span>
        <h1 className="mt-5 text-xl font-bold text-stone-900">We couldn&apos;t sign you in</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-600">
          Please close Gebeya and open it again from the NIB app. If it keeps happening, contact NIB
          support.
        </p>
        <button
          type="button"
          className={cn(btn.primary, 'mt-6 w-full')}
          onClick={() => window.location.reload()}
        >
          <RefreshCw className="h-4 w-4" />
          Try again
        </button>
        <details className="mt-6 w-full text-left text-xs text-stone-500">
          <summary className="cursor-pointer text-center">Details for support</summary>
          <p className="mt-2 break-words rounded-xl bg-stone-100 p-3 font-mono">{error}</p>
        </details>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <Image
        src="/brand/nib-logo.png"
        alt=""
        width={64}
        height={64}
        priority
        className="h-16 w-16"
      />
      <div>
        <p className="text-lg font-extrabold tracking-tight text-stone-900">Gebeya</p>
        <p className="mt-1 flex items-center justify-center gap-2 text-sm text-stone-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Opening securely…
        </p>
      </div>
    </div>
  );
}
