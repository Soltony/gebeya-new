// Prisma's SQL Server connection string, read the way the tooling needs it:
//   sqlserver://HOST[:PORT][\INSTANCE];database=NAME;user=USER;password=PASS;encrypt=true;trustServerCertificate=true
// A value may be wrapped in {braces} to carry ; = or } (written }}), as Prisma allows.

/** `key=value;key={va;lue}` → [[key, value], ...], honouring braces. */
function parsePairs(text) {
  const pairs = [];
  let i = 0;
  while (i < text.length) {
    const eq = text.indexOf('=', i);
    if (eq < 0) break;
    const key = text.slice(i, eq).trim().toLowerCase();
    let value = '';
    i = eq + 1;
    if (text[i] === '{') {
      i++;
      while (i < text.length) {
        if (text[i] === '}' && text[i + 1] === '}') {
          value += '}';
          i += 2;
        } else if (text[i] === '}') {
          i++;
          break;
        } else {
          value += text[i++];
        }
      }
      const next = text.indexOf(';', i);
      i = next < 0 ? text.length : next + 1;
    } else {
      const next = text.indexOf(';', i);
      value = text.slice(i, next < 0 ? text.length : next);
      i = next < 0 ? text.length : next + 1;
    }
    if (key) pairs.push([key, value]);
  }
  return pairs;
}

/** The URL as an mssql (tedious) connection config. */
export function parseSqlServerUrl(url) {
  if (!url || !url.startsWith('sqlserver://')) {
    throw new Error('DATABASE_URL must be a sqlserver:// connection string.');
  }
  const rest = url.slice('sqlserver://'.length);
  const semi = rest.indexOf(';');
  const hostPart = semi < 0 ? rest : rest.slice(0, semi);
  const params = Object.fromEntries(parsePairs(semi < 0 ? '' : rest.slice(semi + 1)));
  const [hostAndInstance, port] = hostPart.split(':');
  const [server, instanceName] = hostAndInstance.split('\\');
  return {
    server,
    port: port ? Number(port) : undefined,
    database: params.database ?? params['initial catalog'],
    user: params.user ?? params.username ?? params['user id'],
    password: params.password,
    options: {
      encrypt: (params.encrypt ?? 'true') === 'true',
      trustServerCertificate: params.trustservercertificate === 'true',
      ...(instanceName ? { instanceName } : {}),
    },
  };
}
