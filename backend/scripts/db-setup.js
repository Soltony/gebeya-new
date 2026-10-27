// Creates the application database when it does not exist yet, then applies
// pending Prisma migrations. Safe to run on every deploy: both steps are
// no-ops once the database is up to date.
//
//   node scripts/db-setup.js                 # ambient env (containers)
//   node scripts/db-setup.js .env            # npm run db:setup
//   node scripts/db-setup.js .env.staging    # npm run db:setup:staging
//
// DATABASE_URL is Prisma's SQL Server connection string:
//   sqlserver://HOST[:PORT][\INSTANCE];database=NAME;user=USER;password=PASS;encrypt=true;trustServerCertificate=true
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sql from 'mssql';
import { parseSqlServerUrl } from './sqlserver-url.js';

const backendRoot = fileURLToPath(new URL('..', import.meta.url));

const envFile = process.argv[2];
if (envFile) {
  // Loaded before prisma.config.ts runs. Neither loadEnvFile nor dotenv
  // overrides a variable that is already set, so this file wins over .env.
  process.loadEnvFile(path.resolve(backendRoot, envFile));
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

try {
  await ensureDatabase(databaseUrl);
} catch (error) {
  console.error(`Could not create the database: ${error.message}`);
  process.exit(1);
}

process.exit(migrate());

async function ensureDatabase(url) {
  const target = parseSqlServerUrl(url);
  const name = target.database;
  if (!name) throw new Error('DATABASE_URL names no database (database=...).');

  // CREATE DATABASE cannot run inside the database being created, so connect
  // to the "master" database every server has.
  const pool = new sql.ConnectionPool({ ...target, database: 'master', connectionTimeout: 10_000 });
  await pool.connect();

  try {
    const { recordset } = await pool
      .request()
      .input('name', sql.NVarChar, name)
      .query('SELECT 1 AS found FROM sys.databases WHERE name = @name');

    if (recordset.length > 0) {
      console.log(`Database "${name}" already exists on ${target.server}.`);
      return;
    }

    await pool.request().query(`CREATE DATABASE ${quoteName(name)}`);
    console.log(`Created database "${name}" on ${target.server}.`);
  } catch (error) {
    // 1801: database already exists (another run created it after our check).
    if (error.number !== 1801) throw error;
  } finally {
    await pool.close();
  }
}

/** QUOTENAME for an identifier: [name], with ] doubled. */
function quoteName(name) {
  return `[${String(name).replace(/]/g, ']]')}]`;
}

function migrate() {
  // Run the CLI with the current Node binary: no npx and no shell, so it
  // behaves the same on Windows and in the Alpine image.
  const require = createRequire(import.meta.url);
  const manifest = require.resolve('prisma/package.json');
  const prismaPackage = require('prisma/package.json');
  const cli = path.join(path.dirname(manifest), prismaPackage.bin.prisma);

  const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], {
    cwd: backendRoot,
    stdio: 'inherit',
  });

  return result.status ?? 1;
}
