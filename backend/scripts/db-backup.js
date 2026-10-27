// Backs up the application database before migrations run (deploy_staging
// runs it through the db-backup service). SQL Server writes the backup on the
// DATABASE server: DB_BACKUP_DIR is a folder on that server (default: the
// instance's default backup folder). COPY_ONLY leaves the server's own backup
// chain (full / differential / log) untouched.
//
//   node scripts/db-backup.js                 # ambient env (containers)
//   node scripts/db-backup.js .env.staging    # from a workstation
//
// A database that does not exist yet (a first deploy) is skipped. Any other
// failure exits non-zero, which stops the deploy before a migration runs.
// Old backups are pruned on the database server (its maintenance job), which
// this client cannot reach. The login needs BACKUP DATABASE permission
// (db_backupoperator).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sql from 'mssql';
import { parseSqlServerUrl } from './sqlserver-url.js';

const backendRoot = fileURLToPath(new URL('..', import.meta.url));
const envFile = process.argv[2];
if (envFile) process.loadEnvFile(path.resolve(backendRoot, envFile));

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const target = parseSqlServerUrl(databaseUrl);
const name = target.database;
if (!name) {
  console.error('DATABASE_URL names no database (database=...).');
  process.exit(1);
}

const pool = new sql.ConnectionPool({
  ...target,
  database: 'master',
  connectionTimeout: 10_000,
  // A full backup of a large database takes a while.
  requestTimeout: 60 * 60_000,
});

try {
  await pool.connect();
  process.exitCode = await backup(pool, name);
} catch (error) {
  console.error(`ERROR: the backup failed, nothing was written: ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.close().catch(() => {});
}

async function backup(db, database) {
  const exists = await db
    .request()
    .input('name', sql.NVarChar, database)
    .query('SELECT 1 AS found FROM sys.databases WHERE name = @name');
  if (exists.recordset.length === 0) {
    console.log(`Database ${database} does not exist yet, nothing to back up.`);
    return 0;
  }

  let dir = process.env.DB_BACKUP_DIR?.trim();
  if (!dir) {
    const { recordset } = await db
      .request()
      .query("SELECT CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS nvarchar(4000)) AS dir");
    dir = recordset[0]?.dir;
  }
  if (!dir) throw new Error('No backup folder: set DB_BACKUP_DIR (a folder on the database server).');

  const sep = dir.includes('/') ? '/' : '\\';
  // 20261027-101500Z
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-');
  const file = `${dir.replace(/[\\/]+$/, '')}${sep}${database}-${stamp}.bak`;

  await db
    .request()
    .input('file', sql.NVarChar, file)
    .input('label', sql.NVarChar, `${database} before deploy ${stamp}`)
    .query(
      `BACKUP DATABASE ${quoteName(database)} TO DISK = @file WITH COPY_ONLY, INIT, CHECKSUM, NAME = @label`,
    );
  console.log(`Backup written on the database server: ${file}`);
  return 0;
}

/** QUOTENAME for an identifier: [name], with ] doubled. */
function quoteName(value) {
  return `[${String(value).replace(/]/g, ']]')}]`;
}
