import { createApp } from './app.ts';
import { env } from './config/env.ts';
import { closePool } from './db/pool.ts';

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`DirectEstate API running on http://localhost:${env.port}`);
});

function shutdown() {
  server.close(async () => {
    await closePool().catch(() => undefined);
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
