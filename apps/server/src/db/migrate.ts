import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function ensureDatabaseSchema(databaseUrl: string): Promise<void> {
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

// Allow direct CLI invocation: `tsx src/db/migrate.ts`
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error('[db:migrate] Missing DATABASE_URL environment variable.');
    process.exit(1);
  }
  ensureDatabaseSchema(url).catch((err) => {
    console.error('[db:migrate] Failed:', err);
    process.exit(1);
  });
}
