export interface MysqlDatabaseConfig {
  kind: 'mysql';
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface PostgresDatabaseConfig {
  kind: 'postgres';
  url: string;
}

export interface MemoryDatabaseConfig {
  kind: 'memory';
}

export type DatabaseConfig =
  | MysqlDatabaseConfig
  | PostgresDatabaseConfig
  | MemoryDatabaseConfig;

const SAFE_DB_NAME_RE = /^[a-zA-Z0-9_]{1,64}$/;

export function assertSafeDatabaseName(database: string): string {
  const trimmed = database.trim();
  if (!SAFE_DB_NAME_RE.test(trimmed)) {
    throw new Error(`Invalid MySQL database name: "${database}"`);
  }
  return trimmed;
}

function parseMysqlUrl(rawUrl: string): MysqlDatabaseConfig {
  const normalized = rawUrl.replace(/^mysql2:\/\//i, 'mysql://');
  const parsed = new URL(normalized);
  const database = assertSafeDatabaseName(parsed.pathname.replace(/^\//, '') || 'lets_meet');
  return {
    kind: 'mysql',
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username || 'root'),
    password: decodeURIComponent(parsed.password || ''),
    database,
  };
}

/**
 * Resolve database connection config from environment variables.
 * Priority:
 * 1. MYSQL_URL
 * 2. MYSQL_ADDRESS (WeChat CloudRun built-in MySQL: "host:port") / MYSQL_HOST
 * 3. DATABASE_URL (supports both mysql:// and postgresql://)
 * 4. Fallback to in-memory store
 */
export function resolveDatabaseConfig(
  env: Record<string, string | undefined> = process.env,
): DatabaseConfig {
  const mysqlUrl = env.MYSQL_URL?.trim();
  if (mysqlUrl) {
    return parseMysqlUrl(mysqlUrl);
  }

  const mysqlAddress = env.MYSQL_ADDRESS?.trim();
  const mysqlHost = env.MYSQL_HOST?.trim();
  if (mysqlAddress || mysqlHost) {
    let host = mysqlHost || '127.0.0.1';
    let port = Number(env.MYSQL_PORT) || 3306;

    if (mysqlAddress) {
      const colonIdx = mysqlAddress.lastIndexOf(':');
      if (colonIdx > 0) {
        host = mysqlAddress.slice(0, colonIdx);
        const parsedPort = Number(mysqlAddress.slice(colonIdx + 1));
        if (Number.isFinite(parsedPort) && parsedPort > 0) {
          port = parsedPort;
        }
      } else {
        host = mysqlAddress;
      }
    }

    const user = (env.MYSQL_USERNAME || env.MYSQL_USER || 'root').trim();
    const password = env.MYSQL_PASSWORD ?? '';
    const database = assertSafeDatabaseName(env.MYSQL_DATABASE || 'lets_meet');

    return {
      kind: 'mysql',
      host,
      port,
      user,
      password,
      database,
    };
  }

  const databaseUrl = env.DATABASE_URL?.trim();
  if (databaseUrl) {
    if (/^mysql2?:\/\//i.test(databaseUrl)) {
      return parseMysqlUrl(databaseUrl);
    }
    return {
      kind: 'postgres',
      url: databaseUrl,
    };
  }

  return { kind: 'memory' };
}
