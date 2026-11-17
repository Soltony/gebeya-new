import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { staticSecurityHeaders } from './src/infrastructure/security/security-headers';

const withNextIntl = createNextIntlPlugin('./src/infrastructure/i18n/request.ts');
const isProduction = process.env.NODE_ENV === 'production';

const nextConfig: NextConfig = {
  // Emit .next/standalone — a self-contained server bundle with only the
  // node_modules actually reachable at runtime. Keeps the runtime image small.
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // The floating dev badge overlaps the sidebar user card.
  devIndicators: false,
  // pino uses worker threads / dynamic requires — keep it out of the bundle.
  // exceljs (browsers get its prebuilt bundle) pulls in unzipper, whose S3
  // helper requires an optional @aws-sdk/client-s3 that nothing here calls:
  // Node loads it at run time instead of the bundler resolving it at build time.
  serverExternalPackages: ['pino', 'pino-pretty', 'exceljs'],
  experimental: {
    // Have coding agents flag Next.js releases that fix a security advisory.
    agentUpgrade: 'security',
    // Gebeya uploads (application documents, data provisioning sheets) are up
    // to 10 MB; requests pass the proxy, whose default limit is 10 MB in total.
    proxyClientMaxBodySize: '12mb',
  },
  async headers() {
    return [
      // Every page except the Telegram Mini App, which Telegram Web frames (its
      // framing is limited by the CSP frame-ancestors set in proxy.ts).
      { source: '/:path((?!tg$|tg/).*)', headers: staticSecurityHeaders(isProduction) },
      { source: '/tg', headers: staticSecurityHeaders(isProduction, { frameable: true }) },
      { source: '/tg/:path*', headers: staticSecurityHeaders(isProduction, { frameable: true }) },
      // The BFF relays live, per-user backend data and most routes set no cache
      // lifetime of their own, which leaves a shared proxy cache free to assume
      // one and hand one caller JSON meant for another. Say no-store instead
      // (catalogue images and shop logos, public and versioned, set their own lifetime).
      {
        source: '/api/:path((?!marketplace/items/|marketplace/merchants/).*)',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      // Self-hosted Telegram Mini App SDK; it changes rarely.
      {
        source: '/telegram-web-app.js',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
      },
    ];
  },
  async redirects() {
    // Gebeya's sign-in and account URLs now live in the AppCore shell.
    return [
      { source: '/admin/login', destination: '/login', permanent: false },
      { source: '/admin/forbidden', destination: '/forbidden', permanent: false },
      { source: '/admin/change-password', destination: '/profile', permanent: false },
      // Access Control was merged into Administration › Users and Roles & permissions.
      {
        source: '/admin/access-control',
        has: [{ type: 'query', key: 'tab', value: 'roles' }],
        destination: '/roles',
        permanent: false,
      },
      { source: '/admin/access-control', destination: '/users', permanent: false },
      // Audit Logs was merged into Governance › Audit (with the original history).
      { source: '/admin/audit-logs/:path*', destination: '/audit', permanent: false },
      // Discount Rules (merchants only) became Marketplace › Discounts (bank and merchants).
      {
        source: '/admin/merchants/discount-rules',
        destination: '/admin/discounts',
        permanent: false,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
