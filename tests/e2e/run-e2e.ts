import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient } from 'pg';

const TEST_DB_ADVISORY_LOCK_KEY = 987654321;

async function main(): Promise<number> {
  // Set test environment & isolated upload/provider overrides BEFORE dynamically importing any
  // server module so static ESM hoisting or .env values never bind to dev DB, disk paths, or live keys.
  process.env.NODE_ENV = 'test';
  delete process.env.PORT;

  const tempUploadDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'directestate-e2e-uploads-'),
  );
  process.env.UPLOAD_DIR = tempUploadDir;
  process.env.LOCAL_UPLOAD_DIR = tempUploadDir;

  // Deterministic fallback provider overrides for isolated E2E runs
  process.env.SUPABASE_URL = '';
  process.env.SUPABASE_ANON_KEY = '';
  process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  process.env.EMAIL_PROVIDER = 'console';
  process.env.RESEND_API_KEY = '';
  process.env.SMTP_HOST = '';
  process.env.SMS_PROVIDER = 'console';
  process.env.TWILIO_ACCOUNT_SID = '';
  process.env.VERIFICATION_PROVIDER = 'mock_sandbox';
  process.env.DATABASE_SSL = 'false';

  const { env } = await import('../../server/src/config/env.ts');
  const { pool, closePool } = await import('../../server/src/db/pool.ts');
  const { runMigrations } = await import('../../server/src/db/migrate.ts');
  const { seedDatabase, SEED_CREDENTIALS } = await import('../../server/src/db/seed.ts');
  const { createApp } = await import('../../server/src/app.ts');

  let server: http.Server | null = null;
  let childProc: ChildProcess | null = null;
  let lockClient: PoolClient | null = null;
  let shuttingDown = false;

  const cleanup = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;

    if (childProc && childProc.exitCode === null && !childProc.killed) {
      childProc.kill('SIGTERM');
    }

    if (server) {
      const activeServer = server;
      server = null;
      activeServer.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        activeServer.close(() => resolve());
      });
    }

    if (lockClient) {
      const activeLockClient = lockClient;
      lockClient = null;
      await activeLockClient
        .query('SELECT pg_advisory_unlock($1)', [TEST_DB_ADVISORY_LOCK_KEY])
        .catch(() => {});
      activeLockClient.release();
    }

    await closePool(pool).catch(() => {});
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  };

  const onSignal = (signal: NodeJS.Signals) => {
    console.error(`[run-e2e] Received ${signal}, tearing down isolated test server...`);
    void cleanup().finally(() => {
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });
  };

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    assert.equal(
      env.nodeEnv,
      'test',
      `Expected env.nodeEnv === 'test', got '${env.nodeEnv}'`,
    );
    assert.equal(
      env.activeDatabaseUrl,
      env.testDatabaseUrl,
      'Refusing to run E2E suite when activeDatabaseUrl !== testDatabaseUrl',
    );
    assert.ok(
      !env.activeDatabaseUrl.toLowerCase().includes('.pgdata') &&
        !env.databaseUrl.toLowerCase().includes('.pgdata') &&
        !env.testDatabaseUrl.toLowerCase().includes('.pgdata'),
      'Refusing to run: .pgdata reference detected in database URL',
    );

    const dbCheck = await pool.query<{ current_database: string }>(
      'SELECT current_database()',
    );
    const dbName = dbCheck.rows[0]?.current_database ?? '';
    assert.ok(
      dbName.endsWith('_test'),
      `Refusing to reset non-test database: "${dbName}". Expected *_test.`,
    );

    lockClient = await pool.connect();
    await lockClient.query('SELECT pg_advisory_lock($1)', [TEST_DB_ADVISORY_LOCK_KEY]);

    console.log(`[run-e2e] Resetting public schema on "${dbName}"...`);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');

    console.log('[run-e2e] Running migrations...');
    const appliedMigrations = await runMigrations(pool);
    console.log(`[run-e2e] Applied migrations: ${appliedMigrations.join(', ') || 'none'}`);

    console.log('[run-e2e] Seeding test database...');
    await seedDatabase(pool);

    const app = createApp();
    server = await new Promise<http.Server>((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1');
      s.once('listening', () => resolve(s));
      s.once('error', (err) => reject(err));
    });

    const addr = server.address() as AddressInfo | null;
    assert.ok(addr && typeof addr.port === 'number' && addr.port > 0, 'Failed to bind ephemeral port');
    assert.notEqual(addr.port, 4000, 'Refusing to run E2E tests on dev port 4000');

    const apiUrl = `http://127.0.0.1:${addr.port}`;
    console.log(`[run-e2e] Ephemeral API server listening at ${apiUrl} (db=${dbName}, uploadDir=${tempUploadDir})`);

    const e2eDir = path.resolve(import.meta.dirname);
    const rawArgs = process.argv.slice(2);
    const extraFlags: string[] = [];
    const fileArgs: string[] = [];

    for (const arg of rawArgs) {
      if (arg.startsWith('--')) {
        extraFlags.push(arg);
      } else {
        fileArgs.push(arg);
      }
    }

    let selectedFiles: string[];
    if (fileArgs.length > 0) {
      selectedFiles = fileArgs.map((arg) => {
        const fromCwd = path.resolve(process.cwd(), arg);
        if (fs.existsSync(fromCwd)) {
          return fromCwd;
        }
        const fromE2eDir = path.resolve(e2eDir, arg);
        if (fs.existsSync(fromE2eDir)) {
          return fromE2eDir;
        }
        throw new Error(`Requested E2E test file not found: ${arg}`);
      });
    } else {
      selectedFiles = fs
        .readdirSync(e2eDir)
        .filter((f) => f.endsWith('.test.ts'))
        .sort()
        .map((f) => path.join(e2eDir, f));
    }

    assert.ok(selectedFiles.length > 0, 'No E2E test files found to execute.');
    console.log(`[run-e2e] Running ${selectedFiles.length} test file(s)...`);

    const childArgs = [
      '--experimental-strip-types',
      '--test',
      '--test-concurrency=1',
      ...extraFlags,
      ...selectedFiles,
    ];

    const exitCode = await new Promise<number>((resolve, reject) => {
      childProc = spawn(process.execPath, childArgs, {
        cwd: path.resolve(e2eDir, '../..'),
        stdio: 'inherit',
        env: {
          ...process.env,
          NODE_ENV: 'test',
          E2E_API_URL: apiUrl,
          E2E_BASE_URL: apiUrl,
          E2E_ADMIN_EMAIL: SEED_CREDENTIALS.admin.email,
          E2E_ADMIN_PASSWORD: SEED_CREDENTIALS.admin.password,
          UPLOAD_DIR: tempUploadDir,
          LOCAL_UPLOAD_DIR: tempUploadDir,
          TEST_DATABASE_URL: env.testDatabaseUrl,
          SUPABASE_URL: '',
          SUPABASE_ANON_KEY: '',
          SUPABASE_SERVICE_ROLE_KEY: '',
          EMAIL_PROVIDER: 'console',
          RESEND_API_KEY: '',
          SMTP_HOST: '',
          SMS_PROVIDER: 'console',
          TWILIO_ACCOUNT_SID: '',
          VERIFICATION_PROVIDER: 'mock_sandbox',
          DATABASE_SSL: 'false',
        },
      });
      childProc.once('error', (err) => reject(err));
      childProc.once('exit', (code, signal) => {
        if (signal) {
          resolve(1);
        } else {
          resolve(code ?? 1);
        }
      });
    });

    return exitCode;
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await cleanup();
  }
}

const code = await main();
process.exit(code);
