import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrate() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('[db:migrate] Missing DATABASE_URL environment variable.');
    process.exit(1);
  }

  const sqlPath = path.resolve(__dirname, '../../sql/001_init.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const client = new pg.Client({ connectionString: databaseUrl });

  await client.connect();
  try {
    await client.query(sql);
    console.log(`[db:migrate] Applied ${path.basename(sqlPath)} successfully.`);
  } finally {
    await client.end();
  }
}

runMigrate().catch((err) => {
  console.error('[db:migrate] Failed:', err);
  process.exit(1);
});
