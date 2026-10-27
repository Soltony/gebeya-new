import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Toaster } from '@/shared/shadcn/toaster';

export const metadata: Metadata = {
  title: { default: 'Nibtera Gebeya', template: '%s · Nibtera Gebeya' },
  description: 'A mini-app for handling loan applications and processing.',
};

/** The super-app mini app (gebeya/src/app/{loan,dashboard,history,apply,bnpl}): no staff shell. */
export default function BorrowerLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="min-h-dvh bg-background">
      {children}
      <Toaster />
    </div>
  );
}
