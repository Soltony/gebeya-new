'use client';

import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { AuthProvider, type AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';
import type { LoanProvider } from '@/shared/gebeya/lib/types';
import { Toaster } from '@/shared/shadcn/toaster';

/** "#rrggbb" → "h s% l%" (the HSL components the screens' accent tokens take). */
function hexToHsl(input: string): string {
  const hex = input.replace(/^#/, '');
  const r = parseInt(hex.substring(0, 2), 16) / 255;
  const g = parseInt(hex.substring(2, 4), 16) / 255;
  const b = parseInt(hex.substring(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return `${(h * 360).toFixed(0)} ${(s * 100).toFixed(0)}% ${(l * 100).toFixed(0)}%`;
}

/**
 * Gebeya's admin area inside the AppCore shell (which replaces the original
 * sidebar and header): the screens' auth context (the Gebeya user with its
 * module permission map), the accent colour of the user's loan provider (NIB's
 * for admins), and the toaster the screens' `useToast` renders into.
 */
export function GebeyaAdminFrame({
  initialUser,
  providers,
  children,
}: Readonly<{
  initialUser: AuthenticatedUser | null;
  providers: LoanProvider[];
  children: ReactNode;
}>) {
  const accent = useMemo(() => {
    const admin = initialUser?.role === 'Admin' || initialUser?.role === 'Super Admin';
    const colorHex =
      (admin
        ? providers.find((p) => p.name === 'NIb Bank')?.colorHex
        : providers.find((p) => p.name === initialUser?.providerName)?.colorHex) || '#fdb913';
    const hsl = hexToHsl(colorHex);
    const lightness = parseFloat(hsl.split(' ')[2] ?? '50');
    return { hsl, foreground: lightness > 50 ? '0 0% 0%' : '0 0% 100%' };
  }, [initialUser, providers]);

  return (
    <AuthProvider initialUser={initialUser}>
      <div
        className="gebeya-admin min-w-0"
        style={
          {
            '--sidebar-accent': accent.hsl,
            '--sidebar-accent-foreground': accent.foreground,
          } as CSSProperties
        }
      >
        {children}
      </div>
      <Toaster />
    </AuthProvider>
  );
}
