import type { ReactNode } from 'react';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { GebeyaAdminFrame } from '@/features/gebeya-core/components/gebeya-admin-frame';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';
import type { LoanProvider } from '@/shared/gebeya/lib/types';

/**
 * Gebeya's admin area (gebeya/src/app/admin/layout.tsx) inside the AppCore
 * shell: the signed-in user as the screens know it, and the providers whose
 * colour becomes the accent.
 */
export default async function GebeyaAdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const [user, providers] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageData<LoanProvider[]>('/admin/providers'),
  ]);
  return (
    <GebeyaAdminFrame initialUser={user} providers={providers}>
      {children}
    </GebeyaAdminFrame>
  );
}
