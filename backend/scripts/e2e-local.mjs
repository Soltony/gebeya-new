// Runs the API tests (npm run test:e2e) on this machine against a throwaway
// copy of the database in .env: the same SQL Server, database "<name>_e2e"
// (created, migrated and seeded by test/global-setup.ts; your own database is
// never touched). Turns on the development bypasses the referral and points
// test signs in with (SMS codes on screen, the mini app and Telegram without
// their apps). Development machines only.
//
//   npm run test:e2e:local                                  # every API test
//   npm run test:e2e:local -- test/referral-points.e2e-spec.ts
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = fileURLToPath(new URL('..', import.meta.url));
const envText = readFileSync(path.join(backendRoot, '.env'), 'utf8');
const url = (envText.match(/^DATABASE_URL=(.*)$/m) ?? [])[1]?.trim().replace(/^"|"$/g, '');
if (!url) {
  console.error('DATABASE_URL is not set in backend/.env.');
  process.exit(1);
}
const e2eUrl = url.replace(
  /database=([^;]+)/i,
  (_, name) => `database=${String(name).replace(/_e2e$/i, '')}_e2e`,
);
if (!/database=[^;]+_e2e/i.test(e2eUrl)) {
  console.error('DATABASE_URL in backend/.env names no database (database=...).');
  process.exit(1);
}
// A new affiliate every run, so runs never depend on each other.
const affiliatePhone = `2519${randomInt(10_000_000, 99_999_999)}`;

const vitest = path.join(backendRoot, 'node_modules', 'vitest', 'vitest.mjs');
const result = spawnSync(
  process.execPath,
  [vitest, 'run', '--config', 'vitest.e2e.config.ts', ...process.argv.slice(2)],
  {
    cwd: backendRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DATABASE_URL: e2eUrl,
      E2E_AFFILIATE_PHONE: affiliatePhone,
      DEV_BORROWER_ID: affiliatePhone,
      ALLOW_MINIAPP_BYPASS: 'true',
      ALLOW_SMS_BYPASS: 'true',
      TELEGRAM_DEV_BYPASS_USER_ID: String(randomInt(900_000_000, 999_999_999)),
      // The tests run the jobs themselves: no timers (the referral and points
      // jobs are registered on every backend, so only JOBS_ENABLED stops them).
      JOBS_ENABLED: 'false',
      GEBEYA_JOBS: '',
    },
  },
);
process.exit(result.status ?? 1);
