import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { closePool, pool, withTransaction } from './pool.ts';

function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(import.meta.dirname, 'migrations'),
    path.resolve(import.meta.dirname, '../../../../server/src/db/migrations'),
    path.resolve(process.cwd(), 'server/src/db/migrations'),
  ];
  for (const dir of candidates) {
    if (fsSync.existsSync(dir)) {
      return dir;
    }
  }
  return candidates[0];
}

export async function runMigrations(targetPool: Pool = pool): Promise<string[]> {
  const migrationsDir = resolveMigrationsDir();
  await targetPool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const appliedRes = await targetPool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations',
  );
  const appliedSet = new Set(appliedRes.rows.map((row) => row.filename));

  const newlyApplied: string[] = [];
  for (const filename of sqlFiles) {
    if (appliedSet.has(filename)) {
      continue;
    }
    const fullPath = path.join(migrationsDir, filename);
    const sql = await fs.readFile(fullPath, 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [filename],
      );
    }, targetPool);
    newlyApplied.push(filename);
  }

  return newlyApplied;
}

const isCliEntrypoint =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCliEntrypoint) {
  runMigrations(pool)
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied migrations: ${applied.join(', ')}`
          : 'No pending migrations.',
      );
      return closePool(pool);
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await closePool(pool).catch(() => undefined);
      process.exit(1);
    });
}
