/** Types of scripts/sqlserver-url.js (plain ESM, shared by db-setup.js and the API test setup). */
export interface SqlServerConnection {
  server: string;
  port?: number;
  database?: string;
  user?: string;
  password?: string;
  options: { encrypt: boolean; trustServerCertificate: boolean; instanceName?: string };
}

export function parseSqlServerUrl(url: string): SqlServerConnection;
