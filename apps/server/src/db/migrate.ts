import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import pg from 'pg';
import {
  assertSafeDatabaseName,
  resolveDatabaseConfig,
  type DatabaseConfig,
  type MysqlDatabaseConfig,
} from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function ensurePostgresSchema(databaseUrl: string): Promise<void> {
  const sqlPath = path.resolve(__dirname, '../../sql/001_init.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const client = new pg.Client({ connectionString: databaseUrl });

  await client.connect();
  try {
    await client.query(sql);
    console.log(`[db:migrate] Ensured PostgreSQL schema (${path.basename(sqlPath)}).`);
  } finally {
    await client.end();
  }
}

async function ensureMysqlSchema(config: MysqlDatabaseConfig): Promise<void> {
  const safeDb = assertSafeDatabaseName(config.database);
  const sqlPath = path.resolve(__dirname, '../../sql/001_init_mysql.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  // Step 1: Ensure target database exists (ignore privilege error if DB already pre-created)
  let adminConn: mysql.Connection | null = null;
  try {
    adminConn = await mysql.createConnection({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      charset: 'utf8mb4',
    });
    await adminConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${safeDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } catch (err) {
    console.warn(
      `[db:migrate] Skipped CREATE DATABASE \`${safeDb}\` (${(err as Error).message}); attempting direct connection.`,
    );
  } finally {
    if (adminConn) {
      await adminConn.end();
    }
  }

  // Step 2: Apply idempotent table/index DDL
  const conn = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: safeDb,
    charset: 'utf8mb4',
    multipleStatements: true,
  });

  try {
    await conn.query(sql);
    console.log(`[db:migrate] Ensured MySQL schema on \`${safeDb}\` (${path.basename(sqlPath)}).`);
  } finally {
    await conn.end();
  }
}

export async function ensureDatabaseSchema(configOrUrl?: DatabaseConfig | string): Promise<void> {
  const config: DatabaseConfig =
    typeof configOrUrl === 'string'
      ? resolveDatabaseConfig({ DATABASE_URL: configOrUrl })
      : (configOrUrl ?? resolveDatabaseConfig());

  if (config.kind === 'mysql') {
    await ensureMysqlSchema(config);
    return;
  }
  if (config.kind === 'postgres') {
    await ensurePostgresSchema(config.url);
    return;
  }
  console.log('[db:migrate] No database configured; skipping migration (memory mode).');
}

// Allow direct CLI invocation: `tsx src/db/migrate.ts`
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const config = resolveDatabaseConfig();
  if (config.kind === 'memory') {
    console.error('[db:migrate] Missing MYSQL_ADDRESS / MYSQL_URL / DATABASE_URL environment variable.');
    process.exit(1);
  }
  ensureDatabaseSchema(config).catch((err) => {
    console.error('[db:migrate] Failed:', err);
    process.exit(1);
  });
}
