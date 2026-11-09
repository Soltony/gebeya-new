/**
 * OWASP-aligned security headers. Static headers are set in next.config.ts;
 * the Content-Security-Policy (with a per-request nonce) is set in proxy.ts.
 */

/**
 * External image hosts Gebeya's catalogue and provider icons use (the
 * original application's CSP and next/image allowlist).
 */
const IMAGE_HOSTS = ['https://placehold.co', 'https://play-lh.googleusercontent.com'];
const FONT_STYLESHEETS = 'https://fonts.googleapis.com';

export interface CspOptions {
  /** Origins allowed to frame the page (none by default). */
  framedBy?: string[];
  /** Other origins the page may post forms to (none by default). */
  formActions?: string[];
}

export function buildCsp(nonce: string, isDev: boolean, options: CspOptions = {}): string {
  const framedBy = options.framedBy ?? [];
  const formActions = options.formActions ?? [];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    // <style> elements need the request's nonce: Next.js adds it to its own,
    // the root layout to ours and to those libraries create at run time. The
    // dev server hot-reloads styles without one, so development allows inline.
    'style-src': isDev
      ? ["'self'", "'unsafe-inline'", FONT_STYLESHEETS]
      : ["'self'", `'nonce-${nonce}'`, FONT_STYLESHEETS],
    // style="" attributes cannot carry a nonce, and React renders them on the
    // server (next/image, Radix positioning, charts). They set presentation
    // only and cannot run code; scripts stay nonce-only above.
    ...(isDev ? {} : { 'style-src-attr': ["'unsafe-inline'"] }),
    'img-src': ["'self'", 'data:', 'blob:', ...IMAGE_HOSTS],
    'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
    'connect-src': ["'self'", ...(isDev ? ['ws:', 'wss:'] : [])],
    'frame-ancestors': framedBy.length ? ["'self'", ...framedBy] : ["'none'"],
    'form-action': ["'self'", ...formActions],
    'base-uri': ["'self'"],
    'object-src': ["'none'"],
    ...(isDev ? {} : { 'upgrade-insecure-requests': [] }),
  };
  return Object.entries(directives)
    .map(([k, v]) => (v.length ? `${k} ${v.join(' ')}` : k))
    .join('; ');
}

/**
 * `frameable`: pages another site may frame (the Telegram Mini App); their
 * framing is limited by the CSP frame-ancestors instead of X-Frame-Options.
 */
export function staticSecurityHeaders(
  isProduction: boolean,
  { frameable = false }: { frameable?: boolean } = {},
): Array<{ key: string; value: string }> {
  return [
    ...(frameable ? [] : [{ key: 'X-Frame-Options', value: 'DENY' }]),
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    // Cross-origin isolation; `credentialless` rather than `require-corp` because
    // the catalogue shows images from the hosts above, which send no CORP header.
    { key: 'Cross-Origin-Embedder-Policy', value: 'credentialless' },
    ...(frameable ? [] : [{ key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }]),
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
    // Lets the server render "system" colour mode correctly on the first paint (Chromium).
    { key: 'Accept-CH', value: 'Sec-CH-Prefers-Color-Scheme' },
    { key: 'Vary', value: 'Sec-CH-Prefers-Color-Scheme' },
    { key: 'Critical-CH', value: 'Sec-CH-Prefers-Color-Scheme' },
    ...(isProduction
      ? [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ]
      : []),
  ];
}
