/**
 * Prisma SQL Server connection strings are not URLs:
 *
 *   sqlserver://host[:port];database=BNPLDB;user=app;password=…;encrypt=true;trustServerCertificate=false
 *
 * These helpers read and mask them for configuration checks and diagnostics.
 */
export interface SqlServerConnection {
  host: string;
  port: number | null;
  /** Parameter names lower-cased; values as written. */
  params: Record<string, string>;
}

export function parseSqlServerUrl(value: string | undefined): SqlServerConnection | null {
  if (!value?.startsWith('sqlserver://')) return null;
  const [hostPart = '', ...rest] = value.slice('sqlserver://'.length).split(';');
  const [host = '', port] = hostPart.split(':');
  if (!host) return null;
  const params: Record<string, string> = {};
  for (const part of rest) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    params[part.slice(0, index).trim().toLowerCase()] = part.slice(index + 1).trim();
  }
  return { host: host.trim(), port: port ? Number(port) : null, params };
}

/** Replaces the password parameter with ****. Other strings pass through. */
export function maskSqlServerPassword(value: string): string {
  if (!value.startsWith('sqlserver://')) return value;
  return value.replace(/(;\s*(?:password|pwd)\s*=)[^;]*/gi, '$1****');
}
