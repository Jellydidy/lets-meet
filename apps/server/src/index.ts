import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { ensureDatabaseSchema } from './db/migrate.js';

async function bootstrap() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl && process.env.AUTO_MIGRATE !== 'false') {
    await ensureDatabaseSchema(databaseUrl);
  }

  const port = Number(process.env.PORT) || 3000;
  const app = createApp();

  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`[lets-meet-server] listening on http://0.0.0.0:${info.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[lets-meet-server] Failed to bootstrap:', err);
  process.exit(1);
});
