import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Toaster } from '@/shared/shadcn/toaster';
import './borrower.css';

export const metadata: Metadata = {
  title: { default: 'Nibtera Gebeya', template: '%s · Nibtera Gebeya' },
  description: 'Shop from verified merchants and pay later, in the NIB super app.',
};

/** Phone-first: the page reaches under the notch and home bar (safe-area insets). */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

/** The super-app mini app (gebeya/src/app/{loan,dashboard,history,apply,bnpl}): no staff shell. */
export default function BorrowerLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="mini-app min-h-dvh">
      {children}
      <Toaster />
    </div>
  );
}
