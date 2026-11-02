import { z } from 'zod';

/**
 * Environment contract for the AppCore backend.
 *
 * Every variable is validated at startup (principle 8). If anything required is
 * missing or malformed the process exits before it opens a port.
 */

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const csv = z.string().transform((v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

/** Decodes a base64 string and requires a minimum byte length. */
const base64Secret = (minBytes: number) =>
  z
    .string()
    .min(1)
    .refine((v) => Buffer.from(v, 'base64').length >= minBytes, {
      message: `must be base64 encoding of at least ${minBytes} random bytes`,
    });

/** Optional text: empty values count as unset (env templates leave them blank). */
const optionalText = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().optional(),
);
const optionalUrl = optionalText.pipe(z.url().optional());
/** Optional number: empty values count as unset. */
const optionalNumber = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional());

/** `id:secret,id2:secret2` → Map<id, secret> */
const serviceClients = z.string().transform((value, ctx) => {
  const clients = new Map<string, string>();
  for (const pair of value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const idx = pair.indexOf(':');
    const id = pair.slice(0, idx).trim();
    const secret = pair.slice(idx + 1).trim();
    if (idx <= 0 || secret.length < 32) {
      ctx.addIssue({
        code: 'custom',
        message: 'SERVICE_CLIENTS entries must be "<clientId>:<secret>" with a secret of 32+ chars',
      });
      return z.NEVER;
    }
    clients.set(id, secret);
  }
  return clients;
});

/** `kid:base64key,kid2:base64key2` → Map<kid, Buffer(32)> */
const encryptionKeyRing = z.string().transform((value, ctx) => {
  const keys = new Map<string, Buffer>();
  for (const pair of value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const idx = pair.indexOf(':');
    const kid = pair.slice(0, idx).trim();
    const key = Buffer.from(pair.slice(idx + 1).trim(), 'base64');
    if (idx <= 0 || key.length !== 32) {
      ctx.addIssue({
        code: 'custom',
        message: 'PAYLOAD_ENCRYPTION_KEYS entries must be "<kid>:<base64 of exactly 32 bytes>"',
      });
      return z.NEVER;
    }
    keys.set(kid, key);
  }
  return keys;
});

const envFields = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('appcore-backend'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z.string().min(1).default('api'),
  API_DEFAULT_VERSION: z.string().min(1).default('1'),
  TRUST_PROXY: z.string().default('loopback'),
  BODY_LIMIT: z.string().default('1mb'),
  /** Browser-facing URL of the product (links in e-mails). */
  PUBLIC_APP_URL: z.url().default('http://localhost:3000'),
  /** Sender address of every e-mail (the display name comes from the "mail.fromName" setting). */
  MAIL_FROM: z.string().default('NIB AppCore <no-reply@nib.et>'),
  /** `log` writes e-mails to the log (development); `smtp` sends them. */
  MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  /** true = implicit TLS (port 465); false = STARTTLS (port 587). */
  SMTP_SECURE: bool.default(false),
  /** With STARTTLS: refuse to send if the server does not offer encryption. */
  SMTP_REQUIRE_TLS: bool.default(true),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  /** false accepts a certificate from a private CA (internal relays). Never for public hosts. */
  SMTP_TLS_REJECT_UNAUTHORIZED: bool.default(true),
  SMTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: bool.default(false),
  /** Where log lines go. The CLI uses stderr so stdout carries only command output. */
  LOG_STREAM: z.enum(['stdout', 'stderr']).default('stdout'),

  /** Prisma SQL Server connection string: sqlserver://host:port;database=…;user=…;password=…;encrypt=true */
  DATABASE_URL: z
    .string()
    .regex(
      /^sqlserver:\/\/[^;]+;/,
      'must be a sqlserver://host;database=…;user=…;password=… connection string',
    ),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),

  /**
   * Backing store for sessions, cache, idempotency, rate limits and MFA challenges.
   * `memory` is a single-process store for local development without Redis.
   * Production requires `redis`.
   */
  KV_STORE: z.enum(['redis', 'memory']).default('redis'),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  REDIS_KEY_PREFIX: z.string().default('appcore:'),

  JWT_ISSUER: z.string().min(1).default('appcore-backend'),
  JWT_AUDIENCE: z.string().min(1).default('appcore-bff'),
  JWT_ACCESS_SECRET: base64Secret(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).default(28_800),
  REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(120).default(15),
  SESSION_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(60).default(1_800),
  /**
   * Algorithm for NEW password hashes. Both bcrypt (accounts of the original
   * Gebeya application) and argon2 hashes are always verified. bcrypt keeps the
   * original application able to sign users in on the same database.
   */
  PASSWORD_HASH_ALGORITHM: z.enum(['bcrypt', 'argon2']).default('bcrypt'),
  PASSWORD_BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(5),
  AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).default(15),
  /** Self-service "forgot password" by e-mailed link. */
  PASSWORD_RESET_ENABLED: bool.default(true),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  /** Minutes before another reset e-mail is sent for the same account. */
  PASSWORD_RESET_COOLDOWN_MINUTES: z.coerce.number().int().min(0).max(60).default(2),

  MFA_ISSUER: z.string().min(1).default('NIB AppCore'),
  MFA_CHALLENGE_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  MFA_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  MFA_SECRET_ENCRYPTION_KEY: base64Secret(32),

  OIDC_ENABLED: bool.default(false),
  OIDC_PROVIDER_NAME: z.string().min(1).default('oidc'),
  OIDC_ISSUER: z.string().optional(),
  OIDC_AUDIENCE: z.string().optional(),
  OIDC_JWKS_URI: z.string().optional(),
  OIDC_AUTO_PROVISION: bool.default(false),

  CORS_ORIGINS: csv.default([]),

  SERVICE_AUTH_ENABLED: bool.default(true),
  SERVICE_CLIENTS: serviceClients,
  SERVICE_AUTH_MAX_SKEW_SECONDS: z.coerce.number().int().min(5).max(900).default(300),

  PAYLOAD_ENCRYPTION_MODE: z.enum(['disabled', 'optional', 'required']).default('optional'),
  PAYLOAD_ENCRYPTION_KEYS: encryptionKeyRing,
  PAYLOAD_ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1),

  RATE_LIMIT_TTL_SECONDS: z.coerce.number().int().min(1).default(60),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  AUTH_RATE_LIMIT_TTL_SECONDS: z.coerce.number().int().min(1).default(60),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),

  CACHE_DEFAULT_TTL_SECONDS: z.coerce.number().int().min(1).default(300),
  IDEMPOTENCY_TTL_SECONDS: z.coerce.number().int().min(60).default(86_400),

  SWAGGER_ENABLED: bool.default(true),
  SWAGGER_PATH: z.string().min(1).default('docs'),

  CORE_BANKING_ADAPTER: z.enum(['mock', 't24']).default('mock'),
  CORE_BANKING_BASE_URL: z.string().optional(),
  CORE_BANKING_API_KEY: z.string().optional(),
  CORE_BANKING_TIMEOUT_MS: z.coerce.number().int().min(100).default(10_000),

  // ── Account security policy ────────────────────────────────────────────────
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).max(64).default(10),
  PASSWORD_REQUIRE_UPPERCASE: bool.default(true),
  PASSWORD_REQUIRE_LOWERCASE: bool.default(true),
  PASSWORD_REQUIRE_DIGIT: bool.default(true),
  PASSWORD_REQUIRE_SYMBOL: bool.default(true),
  /** Previous passwords that cannot be reused (0 = only the current one). */
  PASSWORD_HISTORY_COUNT: z.coerce.number().int().min(0).max(24).default(5),
  /** Days before a password expires and must be changed at sign-in (0 = never). */
  PASSWORD_MAX_AGE_DAYS: z.coerce.number().int().min(0).max(3650).default(90),
  /** Hours a new password must be kept before it can be changed again (0 = off). */
  PASSWORD_MIN_AGE_HOURS: z.coerce.number().int().min(0).max(720).default(0),
  PASSWORD_EXPIRY_WARNING_DAYS: z.coerce.number().int().min(0).max(90).default(14),
  /** Passwords set by an administrator (new user, reset) are temporary. */
  PASSWORD_CHANGE_ON_FIRST_LOGIN: bool.default(true),
  /** Concurrent sessions per user; the oldest is ended when exceeded (0 = unlimited). */
  SESSION_MAX_CONCURRENT: z.coerce.number().int().min(0).max(50).default(3),
  /** Roles that must use two-step verification (users are reminded until enrolled). */
  MFA_REQUIRED_ROLES: csv.default([]),
  /** Notify users of sign-ins from a device/network not seen in the last 90 days. */
  NEW_DEVICE_ALERTS: bool.default(true),

  // ── Maker–checker approvals ────────────────────────────────────────────────
  APPROVALS_ENABLED: bool.default(true),
  /** Actions that need a second person's approval ("none" disables all). */
  APPROVAL_ACTIONS: csv.default(['roles.create', 'roles.update', 'roles.delete', 'users.delete']),
  APPROVAL_EXPIRY_HOURS: z.coerce.number().int().min(1).max(2160).default(72),

  // ── Tamper-evident audit & data retention ──────────────────────────────────
  /** HMAC key for the audit hash chain (base64, 32+ bytes). Required in production. */
  AUDIT_CHAIN_KEY: z.preprocess((v) => (v === '' ? undefined : v), base64Secret(32).optional()),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(30).default(2555),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(7).default(180),
  APPROVAL_RETENTION_DAYS: z.coerce.number().int().min(30).default(730),
  RETENTION_ENABLED: bool.default(true),
  RETENTION_INTERVAL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  RETENTION_BATCH_SIZE: z.coerce.number().int().min(10).max(10_000).default(500),
  /** Where purged records are archived (JSON Lines, one file per run and dataset). */
  ARCHIVE_DIR: z.string().min(1).default('storage/archive'),

  /** Background jobs (retention, expiry, anchoring). Disable for tests / CLI tools. */
  JOBS_ENABLED: bool.default(true),

  // ── Gebeya: business clock & identity ──────────────────────────────────────
  /** Simulated "today" for loan calculations (YYYY-MM-DD). Unset = the real date. */
  ASOF_DATE: optionalText.pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional()),
  ASOFDATE: optionalText.pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional()),
  COMPANY_NAME: z.string().min(1).default('Nibtera Gebeya'),
  /** Super-app token validation (GET with `Authorization: Bearer <token>` → `{ phone }`). */
  TOKEN_VALIDATION_API_URL: optionalUrl,
  /** Development only: open the mini app without a super-app token, as DEV_BORROWER_ID. */
  ALLOW_MINIAPP_BYPASS: bool.default(false),
  /**
   * Development only (no SMS gateway): no SMS leaves the system. Each message
   * is written to the backend log instead, and one-time codes (web shop
   * sign-in, delivery confirmation, staff SMS MFA) are shown on screen.
   */
  ALLOW_SMS_BYPASS: bool.default(false),
  DEV_BORROWER_ID: z.string().default('251962206017'),
  /** Token of the operator data-fix endpoint (16+ characters; unset = endpoint disabled). */
  DATA_FIX_TOKEN: optionalText.pipe(z.string().min(16).optional()),
  /**
   * Shared secret the USSD gateway sends as `x-ussd-token` (16+ characters).
   * Unset: the USSD endpoints stay open, as in the original application.
   */
  USSD_API_TOKEN: optionalText.pipe(z.string().min(16).optional()),
  /**
   * Background jobs of the original worker to run in this backend, comma separated:
   * interest-accrual, penalty-accrual, npl, provider-distribution, cbs-npl-upload,
   * cbs-npl-retry, nib-push-reconcile, telegram-bot, affiliate-service (empty = none).
   * Needs JOBS_ENABLED.
   */
  GEBEYA_JOBS: csv.default([]),

  // ── Gebeya: NIB payment gateway (super-app payments) ───────────────────────
  NIB_PAYMENT_URL: optionalUrl,
  NIB_PAYMENT_KEY: optionalText,
  /** Public URL of /api/payment-callback given to the gateway. */
  CALLBACK_URL: optionalUrl,

  // ── Gebeya: core banking services (accounts, statements, disbursement) ─────
  EXTERNAL_API_URL: optionalUrl,
  EXTERNAL_API_USERNAME: optionalText,
  EXTERNAL_API_PASSWORD: optionalText,
  EXTERNAL_CUSTOMER_INFO_URL: optionalUrl,
  EXTERNAL_STATEMENT_URL: optionalUrl,
  EXTERNAL_CUSTOMER_STATEMENT_URL: optionalUrl,
  EXTERNAL_DISBURSEMENT_URL: optionalUrl,
  EXTERNAL_DISTRIBUTION_URL: optionalUrl,
  /** Forces every disbursement to this provider id (operations override). */
  FORCE_PROVIDER_ID: optionalText,

  // ── Gebeya: customer data for scoring (Nibtera Data API) ───────────────────
  /**
   * Shared Nibtera Data API (e.g. http://10.0.0.5:8000/nibtera-loan): customer info and
   * statements for scoring. Unset = the bank middleware (EXTERNAL_CUSTOMER_INFO_URL,
   * EXTERNAL_STATEMENT_URL with the EXTERNAL_API_* login).
   */
  CUSTOMER_DATA_API_URL: optionalUrl,
  CUSTOMER_DATA_API_USERNAME: optionalText,
  CUSTOMER_DATA_API_PASSWORD: optionalText,
  /** Fetch statement figures: true / false; unset = only with CUSTOMER_DATA_API_URL. */
  STATEMENT_FIGURES_ENABLED: optionalText.pipe(z.enum(['true', 'false']).optional()),
  /** Ask the data API for balances (slow; only the average balance figure needs them). */
  STATEMENT_OPENING_BALANCE: optionalText.pipe(z.enum(['true', 'false']).optional()),
  /** Statement fetches running at once (default 3); more wait their turn. */
  STATEMENT_FETCH_CONCURRENCY: optionalNumber(z.coerce.number().int().min(1)),
  /** Statement fetches that may wait (default 1000); beyond that one is skipped until the next visit. */
  STATEMENT_FETCH_QUEUE: optionalNumber(z.coerce.number().int().min(1)),

  // ── Gebeya: SMS gateway ────────────────────────────────────────────────────
  /** Form-encoded POST `to`, `text`. Unset = SMS are logged, not sent. */
  SMS_URL: optionalUrl,

  // ── Gebeya: CBS NPL collection ─────────────────────────────────────────────
  CBS_NPL_BASE_URL: optionalUrl,
  CBS_NPL_AUTH_TOKEN: optionalText,
  CBS_NPL_USERNAME: optionalText,
  CBS_NPL_PASSWORD: optionalText,
  /** Shared secret the CBS presents on the inbound credit webhook (unset = unauthenticated). */
  CBS_NPL_INBOUND_TOKEN: optionalText,
  CBS_DEFAULT_PROVIDER_ID: optionalText,
  CBS_NPL_TIMEOUT_MS: optionalNumber(z.coerce.number().int().min(100)),
  CBS_NPL_BULK_MAX_ACCOUNTS: optionalNumber(z.coerce.number().int().min(1)),
  NPL_RETRY_INTERVAL_MINUTES: optionalNumber(z.coerce.number().min(0)),
  NPL_RETRY_MAX_ATTEMPTS: optionalNumber(z.coerce.number().int().min(0)),
  NPL_RETRY_MAX_AGE_HOURS: optionalNumber(z.coerce.number().min(0)),
  NPL_RETRY_BATCH_SIZE: optionalNumber(z.coerce.number().int().min(1)),

  // ── Gebeya: Telegram bot & Mini App ────────────────────────────────────────
  TELEGRAM_BOT_TOKEN: optionalText,
  TELEGRAM_BOT_USERNAME: optionalText,
  TELEGRAM_MINIAPP_SHORT_NAME: optionalText,
  TELEGRAM_MINIAPP_URL: optionalUrl,
  TELEGRAM_UPDATE_MODE: optionalText.pipe(z.enum(['webhook', 'polling']).optional()),
  TELEGRAM_WEBHOOK_URL: optionalUrl,
  TELEGRAM_WEBHOOK_SECRET: optionalText.pipe(
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{16,256}$/, '16–256 characters of A-Z a-z 0-9 _ -')
      .optional(),
  ),
  TELEGRAM_API_BASE_URL: optionalUrl,
  TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: optionalNumber(z.coerce.number().int().min(1)),
  TELEGRAM_SUPPORT_TEXT: optionalText,
  TELEGRAM_DEV_BYPASS_USER_ID: optionalText,

  // ── Gebeya: NIB USSD push payments ─────────────────────────────────────────
  NIB_PUSH_BASE_URL: optionalUrl,
  NIB_PUSH_USERNAME: optionalText,
  NIB_PUSH_PASSWORD: optionalText,
  NIB_PUSH_COMPANY: optionalText,
  NIB_PUSH_CALLBACK_USERNAME: optionalText,
  NIB_PUSH_CALLBACK_PASSWORD: optionalText,
  NIB_PUSH_SERVER_PRIVATE_KEY: optionalText,
  NIB_PUSH_CHECKSUM: optionalText.pipe(z.enum(['bytes', 'hex']).optional()),
  NIB_PUSH_BANK_PUBLIC_KEY: optionalText,
  NIB_PUSH_RECONCILE_INTERVAL_MINUTES: optionalNumber(z.coerce.number().min(0)),
  /** Seconds the transfer (PIN prompt) request may take (default 60): the bank can be slow to answer. */
  NIB_PUSH_TRANSFER_TIMEOUT_SECONDS: optionalNumber(z.coerce.number().int().min(10).max(110)),
  /** Seconds a status check may take (default 20). */
  NIB_PUSH_STATUS_TIMEOUT_SECONDS: optionalNumber(z.coerce.number().int().min(5).max(60)),

  // ── Gebeya: affiliate program ──────────────────────────────────────────────
  /** Minutes between commission runs of affiliate-service (default 1440, a day). */
  AFFILIATE_JOB_INTERVAL_MINUTES: optionalNumber(z.coerce.number().min(0)),
  /** CBS transfer endpoint for affiliate payouts and points transfers (default EXTERNAL_DISBURSEMENT_URL). */
  AFFILIATE_PAYOUT_URL: optionalUrl,
  /** CBS provider id that debits the Affiliate Program account when the account has none (default FORCE_PROVIDER_ID, then PRO0002). */
  AFFILIATE_PAYOUT_PROVIDER_ID: optionalText,
  /** "true": text people when a payout reaches their account (uses SMS_URL, the real gateway). */
  AFFILIATE_PAYOUT_SMS: optionalText.pipe(z.enum(['true', 'false']).optional()),

  // ── Gebeya: YagoutPay wallet push payments ─────────────────────────────────
  /** Checkout page (UAT: https://uatcheckout.yagoutpay.com/ms-transaction-core-1-0/paymentRedirection/checksumGatewayPage). */
  YAGOUTPAY_POST_URL: optionalUrl,
  /** me_id and the base64 AES-256 key YagoutPay issued. */
  YAGOUTPAY_MERCHANT_ID: optionalText,
  YAGOUTPAY_ENCRYPTION_KEY: optionalText,
  /** Default "yagout". */
  YAGOUTPAY_AGGREGATOR_ID: optionalText,
  /** Sent as the customer's e-mail: YagoutPay requires one, customers have none on file. All four set = YagoutPay offered. */
  YAGOUTPAY_CUSTOMER_EMAIL: optionalText,
  /** mobile_no as 09XXXXXXXX (local, default), 9XXXXXXXX (national) or 2519XXXXXXXX (international). */
  YAGOUTPAY_PHONE_FORMAT: optionalText.pipe(
    z.enum(['local', 'national', 'international']).optional(),
  ),
});

type EnvFields = z.output<typeof envFields>;
type EnvContext = z.RefinementCtx<EnvFields>;

/** Settings that only make sense together. */
function checkDependencies(env: EnvFields, ctx: EnvContext): void {
  if (!env.PAYLOAD_ENCRYPTION_KEYS.has(env.PAYLOAD_ENCRYPTION_ACTIVE_KEY_ID)) {
    ctx.addIssue({
      code: 'custom',
      path: ['PAYLOAD_ENCRYPTION_ACTIVE_KEY_ID'],
      message: 'must reference a key id present in PAYLOAD_ENCRYPTION_KEYS',
    });
  }
  if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_HOST) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_HOST'],
      message: 'is required when MAIL_TRANSPORT=smtp',
    });
  }
  if (env.SERVICE_CLIENTS.size === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['SERVICE_CLIENTS'],
      message: 'at least one client is required',
    });
  }
  if (env.OIDC_ENABLED && (!env.OIDC_ISSUER || !env.OIDC_AUDIENCE)) {
    ctx.addIssue({
      code: 'custom',
      path: ['OIDC_ISSUER'],
      message: 'OIDC_ISSUER and OIDC_AUDIENCE are required when OIDC_ENABLED=true',
    });
  }
  if (env.CORE_BANKING_ADAPTER === 't24' && !env.CORE_BANKING_BASE_URL) {
    ctx.addIssue({
      code: 'custom',
      path: ['CORE_BANKING_BASE_URL'],
      message: 'required when CORE_BANKING_ADAPTER=t24',
    });
  }
  if (env.KV_STORE === 'redis' && !env.REDIS_URL) {
    ctx.addIssue({
      code: 'custom',
      path: ['REDIS_URL'],
      message: 'required when KV_STORE=redis',
    });
  }
}

/** Production runs on durable, locked-down settings only. */
function checkProduction(env: EnvFields, ctx: EnvContext): void {
  if (env.KV_STORE !== 'redis') {
    ctx.addIssue({
      code: 'custom',
      path: ['KV_STORE'],
      message: 'must be "redis" in production (memory store is single-process and non-durable)',
    });
  }
  if (!env.SERVICE_AUTH_ENABLED) {
    ctx.addIssue({
      code: 'custom',
      path: ['SERVICE_AUTH_ENABLED'],
      message: 'must be true in production',
    });
  }
  if (env.CORS_ORIGINS.length === 0 || env.CORS_ORIGINS.includes('*')) {
    ctx.addIssue({
      code: 'custom',
      path: ['CORS_ORIGINS'],
      message: 'must list explicit BFF origins in production',
    });
  }
  if (!env.AUDIT_CHAIN_KEY) {
    ctx.addIssue({
      code: 'custom',
      path: ['AUDIT_CHAIN_KEY'],
      message: 'is required in production (dedicated key for the tamper-evident audit chain)',
    });
  }
  if (env.ALLOW_MINIAPP_BYPASS) {
    ctx.addIssue({
      code: 'custom',
      path: ['ALLOW_MINIAPP_BYPASS'],
      message: 'must be false in production (it skips borrower authentication)',
    });
  }
  if (env.ALLOW_SMS_BYPASS) {
    ctx.addIssue({
      code: 'custom',
      path: ['ALLOW_SMS_BYPASS'],
      message: 'must be false in production (it shows one-time codes and sends no SMS)',
    });
  }
  if (env.LOG_PRETTY) {
    ctx.addIssue({
      code: 'custom',
      path: ['LOG_PRETTY'],
      message: 'must be false in production',
    });
  }
}

export const envSchema = envFields.superRefine((env, ctx) => {
  checkDependencies(env, ctx);
  if (env.NODE_ENV === 'production') checkProduction(env, ctx);
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates raw environment variables. Throws a readable error listing every
 * problem, which aborts Nest bootstrap.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  • ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid AppCore backend configuration:\n${problems}`);
  }
  return result.data;
}
