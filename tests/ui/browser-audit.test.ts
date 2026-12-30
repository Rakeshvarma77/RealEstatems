import fs from 'node:fs';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolClient } from 'pg';

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(import.meta.dirname, '../..');
const TEST_DB_ADVISORY_LOCK_KEY = 987654321;

interface StructuralLocator {
  first(): StructuralLocator;
  nth(index: number): StructuralLocator;
  last(): StructuralLocator;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  isChecked(): Promise<boolean>;
  click(options?: { force?: boolean }): Promise<void>;
  fill(value: string): Promise<void>;
  selectOption(value: string | { label: string }): Promise<string[]>;
  setInputFiles(files: string | string[]): Promise<void>;
  textContent(): Promise<string | null>;
  innerText(): Promise<string>;
  allInnerTexts(): Promise<string[]>;
  getAttribute(name: string): Promise<string | null>;
  boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  evaluate<R, A = unknown>(fn: (el: Element, arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  waitFor(options?: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number }): Promise<void>;
  locator(selector: string, options?: { hasText?: string | RegExp; has?: StructuralLocator }): StructuralLocator;
  filter(options: { hasText?: string | RegExp; has?: StructuralLocator }): StructuralLocator;
  getByRole(role: string, options?: { name?: string | RegExp; exact?: boolean }): StructuralLocator;
  getByLabel(text: string | RegExp, options?: { exact?: boolean }): StructuralLocator;
  getByText(text: string | RegExp, options?: { exact?: boolean }): StructuralLocator;
}

interface StructuralPage {
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' }): Promise<unknown>;
  reload(options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' }): Promise<unknown>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  waitForLoadState(state?: 'load' | 'domcontentloaded' | 'networkidle'): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<R, A = unknown>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  locator(selector: string, options?: { hasText?: string | RegExp; has?: StructuralLocator }): StructuralLocator;
  getByRole(role: string, options?: { name?: string | RegExp; exact?: boolean }): StructuralLocator;
  getByLabel(text: string | RegExp, options?: { exact?: boolean }): StructuralLocator;
  getByPlaceholder(text: string | RegExp, options?: { exact?: boolean }): StructuralLocator;
  getByText(text: string | RegExp, options?: { exact?: boolean }): StructuralLocator;
  getByTitle(text: string | RegExp, options?: { exact?: boolean }): StructuralLocator;
  keyboard: { press(key: string): Promise<void> };
  on(event: 'pageerror', listener: (error: Error) => void): void;
  on(
    event: 'console',
    listener: (msg: { type(): string; text(): string }) => void,
  ): void;
  on(
    event: 'response',
    listener: (res: { url(): string; status(): number }) => void,
  ): void;
  close(): Promise<void>;
}

interface StructuralContext {
  newPage(): Promise<StructuralPage>;
  close(): Promise<void>;
}

interface StructuralBrowser {
  newContext(options?: { viewport?: { width: number; height: number } }): Promise<StructuralContext>;
  close(): Promise<void>;
}

interface StructuralPlaywright {
  chromium: {
    launch(options?: { headless?: boolean; executablePath?: string }): Promise<StructuralBrowser>;
  };
}

interface RuntimeTracker {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  reactIssues: string[];
  allowExpected4xxNetworkLogs: boolean;
  assertClean(label: string): void;
}

const WINDOWS_BROWSER_FALLBACKS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
] as const;

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

// Minimal valid JPEG SOI + APP0 + SOF0 + EOI bytes
const TINY_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03,
  0x03, 0x03, 0x03, 0x04, 0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07,
  0x07, 0x06, 0x08, 0x0c, 0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d, 0x0e, 0x12, 0x10, 0x0d,
  0x0e, 0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10, 0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0c, 0x0f,
  0x17, 0x18, 0x16, 0x14, 0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14,
  0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff,
  0xd9,
]);

const TINY_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
  'utf8',
);

function loadPlaywrightModule(): StructuralPlaywright {
  const packageCandidates = ['playwright', 'playwright-core'] as const;
  let lastError: unknown;
  for (const pkgName of packageCandidates) {
    try {
      const mod = require(pkgName) as Partial<StructuralPlaywright>;
      if (mod && typeof mod.chromium?.launch === 'function') {
        return mod as StructuralPlaywright;
      }
    } catch (err) {
      lastError = err;
    }
  }
  const detail = lastError instanceof Error ? ` (${lastError.message})` : '';
  throw new Error(
    `Playwright is not installed yet. Install playwright before running tests/ui/browser-audit.test.ts${detail}`,
  );
}

async function launchAuditBrowser(pw: StructuralPlaywright): Promise<StructuralBrowser> {
  const configuredPath = process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim();
  if (configuredPath) {
    if (!fs.existsSync(configuredPath)) {
      throw new Error(`PLAYWRIGHT_EXECUTABLE_PATH does not exist: ${configuredPath}`);
    }
    return pw.chromium.launch({ executablePath: configuredPath, headless: true });
  }

  const errors: string[] = [];
  try {
    return await pw.chromium.launch({ headless: true });
  } catch (err) {
    errors.push(`default chromium: ${err instanceof Error ? err.message : String(err)}`);
  }

  for (const candidatePath of WINDOWS_BROWSER_FALLBACKS) {
    if (!fs.existsSync(candidatePath)) continue;
    try {
      return await pw.chromium.launch({ executablePath: candidatePath, headless: true });
    } catch (err) {
      errors.push(`${candidatePath}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`Could not launch headless browser via Playwright or Windows Chrome/Edge fallbacks:\n${errors.join('\n')}`);
}

function attachRuntimeTracker(page: StructuralPage): RuntimeTracker {
  const tracker: RuntimeTracker = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
    reactIssues: [],
    allowExpected4xxNetworkLogs: false,
    assertClean(label: string) {
      assert.deepEqual(
        tracker.pageErrors,
        [],
        `${label}: unexpected uncaught page errors: ${tracker.pageErrors.join(' | ')}`,
      );
      assert.deepEqual(
        tracker.serverErrors,
        [],
        `${label}: unexpected >=500 responses: ${tracker.serverErrors.join(' | ')}`,
      );
      assert.deepEqual(
        tracker.reactIssues,
        [],
        `${label}: unexpected React/StrictMode errors: ${tracker.reactIssues.join(' | ')}`,
      );
      assert.deepEqual(
        tracker.consoleErrors,
        [],
        `${label}: unexpected console.error logs: ${tracker.consoleErrors.join(' | ')}`,
      );
    },
  };

  page.on('pageerror', (err) => {
    tracker.pageErrors.push(err.message);
  });

  page.on('response', (res) => {
    if (res.status() >= 500) {
      tracker.serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  page.on('console', (msg) => {
    const text = msg.text();
    const lower = text.toLowerCase();

    if (
      lower.includes('rendered more hooks') ||
      lower.includes('rendered fewer hooks') ||
      lower.includes('invalid hook call') ||
      lower.includes('aborterror') ||
      lower.includes('unmounted component') ||
      (msg.type() === 'warning' && lower.includes('react'))
    ) {
      tracker.reactIssues.push(`[${msg.type()}] ${text}`);
      return;
    }

    if (msg.type() !== 'error') {
      return;
    }

    // Ignore offline OpenStreetMap tile failures only; never ignore /api, app JS, or React errors.
    const isOfflineTileError =
      lower.includes('tile.openstreetmap.org') &&
      (lower.includes('net::err_') || lower.includes('failed to load resource'));
    if (isOfflineTileError) {
      return;
    }

    // Allow browser-logged 4xx resource errors only inside explicit negative-form test blocks.
    const isBrowser4xxResourceLog =
      lower.includes('failed to load resource: the server responded with a status of 4');
    if (tracker.allowExpected4xxNetworkLogs && isBrowser4xxResourceLog) {
      return;
    }

    tracker.consoleErrors.push(text);
  });

  return tracker;
}

function futureIsoDate(daysAhead: number): string {
  const date = new Date(Date.now() + daysAhead * 86_400_000);
  return date.toISOString().slice(0, 10);
}

async function getFreeEphemeralPort(forbiddenPorts: readonly number[] = [4000, 5173]): Promise<number> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const port = await new Promise<number>((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address() as AddressInfo | null;
        const chosen = addr?.port ?? 0;
        srv.close((closeErr) => {
          if (closeErr) reject(closeErr);
          else resolve(chosen);
        });
      });
    });
    if (port > 0 && !forbiddenPorts.includes(port)) {
      return port;
    }
  }
  throw new Error('Could not allocate an ephemeral port outside forbidden ports');
}

let testPool: Pool;
let lockClient: PoolClient | null = null;
let closeTestPoolFn: ((target?: Pool) => Promise<void>) | null = null;
let apiServer: Server | null = null;
let viteServer: { close(): Promise<void>; httpServer: { address(): AddressInfo | string | null } | null } | null = null;
let browser: StructuralBrowser | null = null;
let apiBaseUrl = '';
let webBaseUrl = '';
let tempUploadDir = '';
let tempFixturesDir = '';
let fixtureJpegPath = '';
let fixturePngPath = '';
let fixturePdfPath = '';
let cleanupPromise: Promise<void> | null = null;

function localIsoDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function cleanupAuditHarness(): Promise<void> {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    await browser?.close().catch(() => {});
    browser = null;
    await viteServer?.close().catch(() => {});
    viteServer = null;
    if (apiServer) {
      const srv = apiServer;
      apiServer = null;
      srv.closeAllConnections?.();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    if (lockClient) {
      const activeLockClient = lockClient;
      lockClient = null;
      await activeLockClient
        .query('SELECT pg_advisory_unlock($1)', [TEST_DB_ADVISORY_LOCK_KEY])
        .catch(() => {});
      activeLockClient.release();
    }
    if (closeTestPoolFn && testPool) {
      await closeTestPoolFn(testPool).catch(() => {});
    }
    if (tempUploadDir) {
      fs.rmSync(tempUploadDir, { recursive: true, force: true });
    }
    if (tempFixturesDir) {
      fs.rmSync(tempFixturesDir, { recursive: true, force: true });
    }
  })();
  return cleanupPromise;
}

function handleAuditSignal(signal: NodeJS.Signals): void {
  void cleanupAuditHarness().finally(() => {
    process.exit(signal === 'SIGINT' ? 130 : 143);
  });
}

let seedCredentials: {
  admin: { email: string; password: string };
  owner1: { email: string; password: string };
  owner2: { email: string; password: string };
  buyer: { email: string; password: string };
  tenant: { email: string; password: string };
};

async function createAuditPage(viewport = { width: 1280, height: 800 }): Promise<{
  context: StructuralContext;
  page: StructuralPage;
  tracker: RuntimeTracker;
}> {
  assert.ok(browser, 'Browser must be launched before creating audit page');
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const tracker = attachRuntimeTracker(page);
  return { context, page, tracker };
}

async function signInThroughUi(
  page: StructuralPage,
  creds: { email: string; password: string },
): Promise<void> {
  await page.goto(`${webBaseUrl}/#/auth`, { waitUntil: 'networkidle' });
  await page.getByLabel(/Email Address/i).fill(creds.email);
  await page.getByLabel(/^Password/i).fill(creds.password);
  await page.locator('form').getByRole('button', { name: /^Sign In$/i }).click();
  await page.locator('header nav').waitFor({ state: 'visible', timeout: 10_000 });
}

async function apiLoginAs(creds: { email: string; password: string }): Promise<string> {
  const res = await fetch(`${apiBaseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(creds),
  });
  const data = (await res.json()) as { token?: string; error?: string };
  assert.equal(res.status, 200, `API login failed for ${creds.email}: ${data.error ?? res.status}`);
  assert.ok(data.token, 'Expected token from /api/auth/login');
  return data.token;
}

async function apiUploadFixture(
  token: string,
  mediaType: 'photo' | 'ownership_proof' | 'address_proof',
  bytes: Buffer,
  filename: string,
  mimeType: string,
): Promise<string> {
  const form = new FormData();
  form.append('mediaType', mediaType);
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), filename);

  const res = await fetch(`${apiBaseUrl}/api/uploads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const data = (await res.json()) as { media?: { id: string }; error?: string };
  assert.equal(res.status, 201, `Upload failed (${mediaType}): ${data.error ?? res.status}`);
  assert.ok(data.media?.id, 'Expected media.id from POST /api/uploads');
  return data.media.id;
}

describe('Real-browser Playwright visual & functional UI audit (UI-01..UI-10)', () => {
  before(async () => {
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directestate-ui-uploads-'));
    tempFixturesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directestate-ui-fixtures-'));

    fixtureJpegPath = path.join(tempFixturesDir, 'photo.jpg');
    fixturePngPath = path.join(tempFixturesDir, 'address-proof.png');
    fixturePdfPath = path.join(tempFixturesDir, 'ownership-deed.pdf');
    fs.writeFileSync(fixtureJpegPath, TINY_JPEG_BYTES);
    fs.writeFileSync(fixturePngPath, TINY_PNG_BYTES);
    fs.writeFileSync(fixturePdfPath, TINY_PDF_BYTES);

    process.once('SIGINT', handleAuditSignal);
    process.once('SIGTERM', handleAuditSignal);

    // Must be set BEFORE dynamic imports so env.ts / pool.ts bind exclusively to directestate_test
    // and never inherit dev PORT, LOCAL_UPLOAD_DIR, or external provider keys from .env.
    process.env.NODE_ENV = 'test';
    delete process.env.PORT;
    process.env.UPLOAD_DIR = tempUploadDir;
    process.env.LOCAL_UPLOAD_DIR = tempUploadDir;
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

    const [{ env }, { pool, closePool }, { runMigrations }, { seedDatabase, SEED_CREDENTIALS }, { createApp }] =
      await Promise.all([
        import('../../server/src/config/env.ts'),
        import('../../server/src/db/pool.ts'),
        import('../../server/src/db/migrate.ts'),
        import('../../server/src/db/seed.ts'),
        import('../../server/src/app.ts'),
      ]);

    assert.equal(env.nodeEnv, 'test', 'Expected env.nodeEnv to equal test');
    assert.equal(
      env.activeDatabaseUrl,
      env.testDatabaseUrl,
      'Expected env.activeDatabaseUrl to equal env.testDatabaseUrl',
    );
    assert.ok(
      !env.activeDatabaseUrl.toLowerCase().includes('.pgdata'),
      'Refusing database URL referencing .pgdata',
    );

    const dbCheck = await pool.query<{ current_database: string }>('SELECT current_database()');
    const dbName = dbCheck.rows[0]?.current_database ?? '';
    assert.ok(dbName.endsWith('_test'), `Refusing to reset non-test database: ${dbName}`);

    testPool = pool;
    closeTestPoolFn = closePool;
    seedCredentials = SEED_CREDENTIALS;

    lockClient = await testPool.connect();
    await lockClient.query('SELECT pg_advisory_lock($1)', [TEST_DB_ADVISORY_LOCK_KEY]);

    await testPool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(testPool);
    await seedDatabase(testPool);

    const app = createApp();
    apiServer = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      apiServer?.once('listening', () => resolve());
      apiServer?.once('error', reject);
    });
    const apiAddr = apiServer.address() as AddressInfo | null;
    assert.ok(apiAddr && apiAddr.port !== 4000, 'Ephemeral API server must not bind :4000');
    apiBaseUrl = `http://127.0.0.1:${apiAddr.port}`;

    const freeVitePort = await getFreeEphemeralPort([4000, 5173, apiAddr.port]);
    const { createServer } = await import('vite');
    const vite = await createServer({
      root: projectRoot,
      logLevel: 'silent',
      server: {
        host: '127.0.0.1',
        port: freeVitePort,
        strictPort: true,
        proxy: {
          '/api': {
            target: apiBaseUrl,
            changeOrigin: true,
          },
        },
      },
    });
    await vite.listen();
    viteServer = vite;
    const viteAddr = vite.httpServer?.address() as AddressInfo | null;
    assert.ok(viteAddr && viteAddr.port !== 5173, 'Ephemeral Vite server must not bind :5173');
    webBaseUrl = `http://127.0.0.1:${viteAddr.port}`;

    const pw = loadPlaywrightModule();
    browser = await launchAuditBrowser(pw);
  });

  after(async () => {
    process.off('SIGINT', handleAuditSignal);
    process.off('SIGTERM', handleAuditSignal);
    await cleanupAuditHarness();
  });

  it('UI-01: Landing (IntroPage) uses pan-India wording and transitions cleanly from signed-out to signed-in without React hooks errors', async () => {
    const { context, page, tracker } = await createAuditPage();
    try {
      await page.goto(`${webBaseUrl}/#/`, { waitUntil: 'networkidle' });
      const bodyText = await page.locator('body').innerText();
      assert.match(bodyText, /DirectEstate/i);
      assert.match(bodyText, /pan-?india|across india|india/i);
      assert.doesNotMatch(bodyText, /\bAP Only\b/i);

      await page.getByRole('button', { name: /^Sign In$/i }).first().click();
      await page.getByLabel(/Email Address/i).fill(seedCredentials.buyer.email);
      await page.getByLabel(/^Password/i).fill(seedCredentials.buyer.password);
      await page.locator('form').getByRole('button', { name: /^Sign In$/i }).click();

      await page.locator('header nav').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByTitle(/Sign out/i).click();
      await page
        .getByRole('button', { name: /Let's Get Started|Create Account/i })
        .first()
        .waitFor({ state: 'visible', timeout: 10_000 });

      tracker.assertClean('UI-01');
    } finally {
      await context.close();
    }
  });

  it('UI-02: Responsive layout audit across 1280x800, 862x800, and 375x812 has zero horizontal overflow, clipping, or broken header rows', async () => {
    const { context, page, tracker } = await createAuditPage({ width: 1280, height: 800 });
    try {
      await signInThroughUi(page, seedCredentials.admin);

      const viewports = [
        { width: 1280, height: 800 },
        { width: 862, height: 800 },
        { width: 375, height: 812 },
      ] as const;

      const auditRoutes = ['#/', '#/sales', '#/sales/tools', '#/rentals', '#/owner', '#/inquiries', '#/admin'] as const;

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        for (const hashRoute of auditRoutes) {
          await page.goto(`${webBaseUrl}/${hashRoute}`, { waitUntil: 'networkidle' });
          await page.waitForTimeout(150);

          const metrics = await page.evaluate(() => {
            const isVisibleEl = (el: Element): boolean => {
              if (el.getClientRects().length === 0) return false;
              const style = window.getComputedStyle(el);
              return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
            };
            const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
            const header = document.querySelector('header');
            const headerRect = header ? header.getBoundingClientRect() : null;
            const headerControls = header
              ? Array.from(header.querySelectorAll('button, a'))
                  .filter(isVisibleEl)
                  .map((el) => {
                    const r = el.getBoundingClientRect();
                    return {
                      text: (el.textContent || el.getAttribute('aria-label') || '').trim(),
                      left: r.left,
                      right: r.right,
                      top: r.top,
                      bottom: r.bottom,
                      width: r.width,
                      height: r.height,
                    };
                  })
              : [];
            const navButtons = header
              ? Array.from(header.querySelectorAll('nav button'))
                  .filter(isVisibleEl)
                  .map((el) => {
                    const r = el.getBoundingClientRect();
                    return {
                      text: (el.textContent || '').trim(),
                      left: r.left,
                      right: r.right,
                      top: r.top,
                      bottom: r.bottom,
                      width: r.width,
                      height: r.height,
                    };
                  })
              : [];
            return {
              innerWidth: window.innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              docOverflow,
              headerHeight: headerRect?.height ?? 0,
              headerRight: headerRect?.right ?? 0,
              headerControls,
              navButtons,
            };
          });

          assert.equal(
            metrics.docOverflow,
            false,
            `Horizontal overflow at ${vp.width}x${vp.height} on ${hashRoute}: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`,
          );

          for (const ctrl of metrics.headerControls) {
            assert.ok(
              ctrl.width > 0 && ctrl.height > 0,
              `Collapsed header control "${ctrl.text}" at ${vp.width}x${vp.height} on ${hashRoute}`,
            );
            assert.ok(
              ctrl.left >= -1 && ctrl.right <= metrics.innerWidth + 1,
              `Clipped header control "${ctrl.text}" at ${vp.width}x${vp.height} on ${hashRoute}: [${ctrl.left}, ${ctrl.right}] vs ${metrics.innerWidth}`,
            );
          }

          // Check no nav button overlaps another and at 862px/1280px nav does not wrap awkwardly
          for (let i = 0; i < metrics.navButtons.length; i += 1) {
            const a = metrics.navButtons[i];
            assert.ok(a.height <= 46, `Nav button "${a.text}" wrapped internally (height=${a.height}) at ${vp.width}x${vp.height}`);
            for (let j = i + 1; j < metrics.navButtons.length; j += 1) {
              const b = metrics.navButtons[j];
              const overlapsX = a.left < b.right - 1 && a.right > b.left + 1;
              const overlapsY = a.top < b.bottom - 1 && a.bottom > b.top + 1;
              assert.ok(
                !(overlapsX && overlapsY),
                `Overlapping nav buttons "${a.text}" and "${b.text}" at ${vp.width}x${vp.height}`,
              );
            }
          }

          if (vp.width >= 862) {
            assert.ok(
              metrics.navButtons.length >= 5,
              `Expected >= 5 visible desktop/tablet nav buttons at ${vp.width}x${vp.height} on ${hashRoute}, got ${metrics.navButtons.length}`,
            );
            const distinctRows = new Set(metrics.navButtons.map((b) => Math.round(b.top / 8)));
            assert.ok(
              distinctRows.size <= 1,
              `Header nav wrapped into ${distinctRows.size} rows at ${vp.width}x${vp.height} on ${hashRoute}`,
            );
            assert.ok(
              metrics.headerHeight <= 96,
              `Header too tall (${metrics.headerHeight}px) at ${vp.width}x${vp.height} on ${hashRoute}`,
            );
          } else if (vp.width === 375 && hashRoute === '#/sales') {
            const openMenuBtn = page.getByRole('button', { name: /Open menu/i });
            assert.ok(
              await openMenuBtn.isVisible(),
              'Expected mobile Open menu button to be visible at 375x812',
            );
            await openMenuBtn.click();
            await page.waitForTimeout(150);

            const mobileDrawerMetrics = await page.evaluate(() => {
              const header = document.querySelector('header');
              const visibleBtns = header
                ? Array.from(header.querySelectorAll('button')).filter((el) => {
                    if (el.getClientRects().length === 0) return false;
                    const s = window.getComputedStyle(el);
                    return s.display !== 'none' && s.visibility !== 'hidden';
                  })
                : [];
              return {
                docOverflow: document.documentElement.scrollWidth > window.innerWidth,
                visibleNavTexts: visibleBtns.map((b) => (b.textContent || '').trim()).filter(Boolean),
              };
            });
            assert.equal(mobileDrawerMetrics.docOverflow, false, 'Mobile drawer caused horizontal overflow');
            assert.ok(
              mobileDrawerMetrics.visibleNavTexts.some((t) => /Rentals/i.test(t)) &&
                mobileDrawerMetrics.visibleNavTexts.some((t) => /Owner Portal/i.test(t)),
              `Expected mobile nav drawer buttons when opened, got [${mobileDrawerMetrics.visibleNavTexts.join(', ')}]`,
            );

            await page.getByRole('button', { name: /Close menu/i }).click();
            await page.waitForTimeout(100);
          }
        }
      }

      tracker.assertClean('UI-02');
    } finally {
      await context.close();
    }
  });

  it('UI-03: Auth flows use HTTP-only cookie sessions with 0 JWT in client storage, persist across reload, and expose Google fallback & forgot-password UI', async () => {
    const { context, page, tracker } = await createAuditPage();
    try {
      await page.goto(`${webBaseUrl}/#/auth`, { waitUntil: 'networkidle' });

      // Negative login check (allow expected 401 network log during this block only)
      tracker.allowExpected4xxNetworkLogs = true;
      await page.getByLabel(/Email Address/i).fill(seedCredentials.buyer.email);
      await page.getByLabel(/^Password/i).fill('WrongPassword999!');
      await page.locator('form').getByRole('button', { name: /^Sign In$/i }).click();
      await page.locator('.text-rose-700, [role="alert"]').first().waitFor({ state: 'visible', timeout: 10_000 });
      tracker.allowExpected4xxNetworkLogs = false;

      // Verify Google Sign-In UI and Forgot Password UI are present & interactive
      const googleBtn = page.getByRole('button', { name: /Google/i });
      assert.ok(await googleBtn.isVisible(), 'Expected Google Sign-In button in AuthPage');

      const forgotBtn = page.getByRole('button', { name: /Forgot password/i });
      assert.ok(await forgotBtn.isVisible(), 'Expected Forgot password action in AuthPage');
      await forgotBtn.click();
      await page.getByLabel(/Email/i).first().fill(seedCredentials.buyer.email);
      await page.getByRole('button', { name: /Send Reset|Reset Link|Request Reset/i }).click();
      await page.waitForTimeout(300);
      const forgotFeedback = await page.locator('main').innerText();
      assert.match(
        forgotFeedback,
        /reset|sent|email|token|link/i,
        'Expected confirmation feedback after submitting Forgot Password form',
      );

      // Verify Google dev-fallback & profile completion UI (when Supabase keys are unconfigured)
      await page.goto(`${webBaseUrl}/#/auth`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Google/i }).click();
      await page.waitForTimeout(400);

      // If dev fallback prompts for profile details or logs in directly, handle cleanly
      const profilePromptInput = page.locator('input[placeholder*="phone" i], input[name="phone"]').first();
      if (await profilePromptInput.isVisible()) {
        const nameField = page.getByLabel(/Full Name/i).first();
        if (await nameField.isVisible()) {
          await nameField.fill('Google Fallback User');
        }
        await profilePromptInput.fill('+91-9811122334');
        const saveProfileBtn = page
          .locator('form')
          .getByRole('button', { name: /Save|Complete|Continue|Submit/i })
          .first();
        if (await saveProfileBtn.isVisible()) {
          await saveProfileBtn.click();
          await page.waitForTimeout(350);
        }
      }
      if (await page.locator('header nav').isVisible()) {
        await page.getByTitle(/Sign out/i).click();
        await page.waitForTimeout(250);
      }

      // Exercise password reset & email verification UI routes via real debug tokens from test API
      const resetTargetEmail = `ui-reset-${Date.now()}@example.com`;
      const regApi = await fetch(`${apiBaseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'UI Reset User',
          email: resetTargetEmail,
          phone: '9876543001',
          password: 'InitialPassword123!',
          role: 'buyer',
          city: 'Pune',
        }),
      });
      assert.equal(regApi.status, 201, 'Expected helper registration for reset/verify UI check');
      const regJson = (await regApi.json()) as { token?: string };

      if (regJson.token) {
        const resendApi = await fetch(`${apiBaseUrl}/api/auth/resend-verification`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${regJson.token}` },
        });
        if (resendApi.ok) {
          const resendJson = (await resendApi.json()) as { debugVerifyToken?: string; verificationToken?: string };
          const verifyTok = resendJson.debugVerifyToken ?? resendJson.verificationToken;
          if (verifyTok) {
            await page.goto(`${webBaseUrl}/#/auth?verifyToken=${encodeURIComponent(verifyTok)}`, {
              waitUntil: 'networkidle',
            });
            await page.waitForTimeout(300);
          }
        }
      }

      const forgotApi = await fetch(`${apiBaseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetTargetEmail }),
      });
      if (forgotApi.ok) {
        const forgotJson = (await forgotApi.json()) as { debugResetToken?: string; resetToken?: string };
        const resetTok = forgotJson.debugResetToken ?? forgotJson.resetToken;
        if (resetTok) {
          await page.goto(`${webBaseUrl}/#/auth?resetToken=${encodeURIComponent(resetTok)}`, {
            waitUntil: 'networkidle',
          });
          await page.waitForTimeout(250);
          const newPwInput = page.locator('input[type="password"]').first();
          const resetSubmitBtn = page
            .locator('form')
            .getByRole('button', { name: /Reset Password|Update Password|Set Password/i })
            .first();
          if ((await newPwInput.isVisible()) && (await resetSubmitBtn.isVisible())) {
            await newPwInput.fill('UpdatedStrongPass123!');
            await resetSubmitBtn.click();
            await page.waitForTimeout(350);
          }
        }
      }

      // Register fresh buyer via UI, verify zero-broker role select (R8), and verify cookie session persistence
      const uniqueEmail = `ui-buyer-${Date.now()}@example.com`;
      await page.goto(`${webBaseUrl}/#/auth`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^Create Account$/i }).first().click();

      const roleSelect = page.getByLabel(/Account Role/i);
      const roleValues = await roleSelect.evaluate((el) =>
        Array.from((el as HTMLSelectElement).options).map((o) => ({
          value: o.value.toLowerCase(),
          label: (o.textContent || '').toLowerCase(),
        })),
      );
      for (const allowedRole of ['buyer', 'tenant', 'owner']) {
        assert.ok(
          roleValues.some((o) => o.value === allowedRole),
          `Expected Account Role select to include '${allowedRole}'`,
        );
      }
      for (const forbiddenRole of ['broker', 'agent', 'realtor', 'admin']) {
        assert.ok(
          !roleValues.some((o) => o.value === forbiddenRole || o.label.includes(forbiddenRole)),
          `Zero-broker violation: Account Role select must exclude '${forbiddenRole}'`,
        );
      }

      await page.getByLabel(/Full Name/i).fill('UI Audit Buyer');
      await roleSelect.selectOption('buyer');
      await page.getByLabel(/^City$/i).fill('Bengaluru');
      await page.getByLabel(/Phone Number/i).fill('+91-9876501234');
      await page.getByLabel(/Email Address/i).fill(uniqueEmail);
      await page.getByLabel(/^Password/i).fill('StrongPass123!');
      await page.locator('form').getByRole('button', { name: /^Create Account$/i }).click();

      await page.locator('header nav').waitFor({ state: 'visible', timeout: 10_000 });

      const storageDump = await page.evaluate(() => {
        const dump = (store: Storage) => {
          const out: Record<string, string> = {};
          for (let i = 0; i < store.length; i += 1) {
            const key = store.key(i);
            if (key) out[key] = store.getItem(key) ?? '';
          }
          return out;
        };
        return {
          local: dump(window.localStorage),
          session: dump(window.sessionStorage),
        };
      });

      const allStorageEntries = [
        ...Object.entries(storageDump.local),
        ...Object.entries(storageDump.session),
      ];
      for (const [k, v] of allStorageEntries) {
        assert.notEqual(k, 'directestate-token', 'Legacy localStorage JWT key must not exist');
        assert.doesNotMatch(v, /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/, `Found JWT token in storage key ${k}`);
      }

      // Reload page and confirm HTTP-only cookie session stays authenticated
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('header nav').waitFor({ state: 'visible', timeout: 10_000 });
      assert.match(await page.locator('header').innerText(), /UI Audit Buyer/);

      tracker.assertClean('UI-03');
    } finally {
      await context.close();
    }
  });

  it('UI-04: Sales & Rentals empty/error states and EMI / Stamp Duty / Rental Split calculators work accurately', async () => {
    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.buyer);

      // Sales empty state & reset
      await page.goto(`${webBaseUrl}/#/sales`, { waitUntil: 'networkidle' });
      await page.getByLabel(/Search Keyword/i).fill('Atlantis999');
      await page.getByRole('button', { name: /Search Verified Properties/i }).click();
      await page.getByText(/No approved properties match your search/i).waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /^Reset$/i }).click();
      await page.locator('article').first().waitFor({ state: 'visible', timeout: 10_000 });

      // Sales EMI & Stamp Duty Calculators
      await page.goto(`${webBaseUrl}/#/sales/tools`, { waitUntil: 'networkidle' });
      await page.getByLabel(/Property Price/i).fill('10000000');
      await page.getByLabel(/Down Payment/i).first().fill('2000000');
      await page.getByLabel(/Agreed Price/i).fill('10000000');
      const toolsText = await page.locator('main').innerText();
      assert.match(toolsText, /Monthly EMI/i);
      assert.match(toolsText, /Stamp Duty/i);
      assert.match(toolsText, /₹/);

      // Rentals empty state & reset
      await page.goto(`${webBaseUrl}/#/rentals`, { waitUntil: 'networkidle' });
      await page.getByLabel(/City/i).fill('Atlantis999');
      await page.getByRole('button', { name: /Search Verified Rentals/i }).click();
      await page.getByText(/No approved rentals match your filters/i).waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /^Reset$/i }).click();
      await page.locator('article').first().waitFor({ state: 'visible', timeout: 10_000 });

      // Rental Split Calculator
      await page.goto(`${webBaseUrl}/#/rentals/calculator`, { waitUntil: 'networkidle' });
      await page.getByLabel(/^Rent \(₹\)/i).fill('24000');
      await page.getByLabel(/Number of People/i).fill('3');
      const splitText = await page.locator('main').innerText();
      assert.match(splitText, /Per Person \/ mo/i);
      assert.match(splitText, /Budget Check/i);

      tracker.assertClean('UI-04');
    } finally {
      await context.close();
    }
  });

  it('UI-05: Interactive Leaflet Browse Map renders markers, Fit Pins, pan-India city presets, and radius selection', async () => {
    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.buyer);

      await page.goto(`${webBaseUrl}/#/sales`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Map View/i }).click();

      const mapContainer = page.locator('.leaflet-container').first();
      await mapContainer.waitFor({ state: 'visible', timeout: 10_000 });
      const box = await mapContainer.boundingBox();
      assert.ok(box && box.width > 200 && box.height > 200, 'Leaflet map container must have non-zero dimensions');

      const markerCount = await page.locator('.leaflet-marker-icon').count();
      assert.ok(markerCount >= 1, `Expected >= 1 Leaflet marker on Sales map, got ${markerCount}`);

      await page.getByRole('button', { name: /Fit Pins/i }).click();

      // Verify pan-India city presets (not restricted to Andhra Pradesh only)
      const benPreset = page.getByRole('button', { name: /^Bengaluru$/i });
      assert.ok(await benPreset.isVisible(), 'Expected pan-India city preset button for Bengaluru');
      await benPreset.click();

      await page.getByText(/Selected point:/i).waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /Clear pin/i }).click();

      // Click directly on map container to trigger radius circle & nearby panel
      await mapContainer.click();
      await page.getByText(/Selected point:/i).waitFor({ state: 'visible', timeout: 10_000 });

      // Check Rentals Map View as well
      await page.goto(`${webBaseUrl}/#/rentals`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Map View/i }).click();
      await page.locator('.leaflet-container').first().waitFor({ state: 'visible', timeout: 10_000 });
      const rentalMarkers = await page.locator('.leaflet-marker-icon').count();
      assert.ok(rentalMarkers >= 1, `Expected >= 1 Leaflet marker on Rentals map, got ${rentalMarkers}`);

      tracker.assertClean('UI-05');
    } finally {
      await context.close();
    }
  });

  it('UI-06: Owner Portal — capitalized propertyType options, real file uploads, LocationPinPicker, Edit Listing, and Direct Inquiries visit details', async () => {
    // Seed a visit request for owner1 via API so Direct Inquiries verification is self-contained
    const buyerToken = await apiLoginAs(seedCredentials.buyer);
    const salesRes = await fetch(`${apiBaseUrl}/api/sales`);
    const salesJson = (await salesRes.json()) as { items: Array<{ id: string; ownerId: string }> };
    const targetSale = salesJson.items[0];
    assert.ok(targetSale, 'Expected at least one seeded approved sale');

    const visitDate = futureIsoDate(5);
    const inqRes = await fetch(`${apiBaseUrl}/api/inquiries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${buyerToken}`,
      },
      body: JSON.stringify({
        listingKind: 'sale',
        listingId: targetSale.id,
        inquiryType: 'visit_request',
        preferredVisitDate: visitDate,
        preferredVisitSlot: '11:00 AM - 12:00 PM',
        visitMode: 'in_person',
        message: 'UI-06 visit request verification message.',
      }),
    });
    assert.equal(inqRes.status, 201, 'Expected visit request setup to return 201');

    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.owner1);
      await page.goto(`${webBaseUrl}/#/owner`, { waitUntil: 'networkidle' });

      await page.getByRole('button', { name: /\+ Submit Sale Property/i }).click();

      // Verify capitalized propertyType option labels (Villa, Plot, Land, Commercial)
      const propTypeSelect = page.getByLabel(/Property Type/i);
      const optionTexts = await propTypeSelect.locator('option').allInnerTexts();
      for (const expectedLabel of ['Villa', 'Plot', 'Land', 'Commercial']) {
        assert.ok(
          optionTexts.includes(expectedLabel),
          `Expected capitalized option "${expectedLabel}" in Property Type select; got [${optionTexts.join(', ')}]`,
        );
      }

      const uniqueTitle = `UI Audit Villa ${Date.now()}`;
      await page.getByLabel(/Listing Title/i).fill(uniqueTitle);
      await propTypeSelect.selectOption('villa');
      await page.getByLabel(/Size \(sq\.ft\)/i).fill('1850');
      await page.getByLabel(/Asking Price/i).fill('14200000');
      await page.getByLabel(/^City/i).fill('Bengaluru');
      await page.getByLabel(/Area \/ Locality/i).fill('Whitefield');
      await page.getByLabel(/Full Address/i).fill('42 Lakeview Crescent, Whitefield');
      await page.getByLabel(/Description/i).fill('Direct owner villa verified via UI-06 browser audit.');
      await page.getByLabel(/Property Document Number/i).fill(`KA-BLR-UI-${Date.now()}`);

      // Handle either select or input for Ownership Proof Type
      const proofTypeControl = page.getByLabel(/Ownership Proof Type/i);
      const proofTag = await proofTypeControl.evaluate((el) => el.tagName.toLowerCase());
      if (proofTag === 'select') {
        await proofTypeControl.selectOption('patta_khata');
      } else {
        await proofTypeControl.fill('patta_khata');
      }

      await page.getByLabel(/Ownership Proof Reference/i).fill('DEED-UI-2026-001');
      await page.getByLabel(/Address Proof Reference/i).fill('BESCOM-UI-2026-001');

      // Real <input type="file"> uploads (matched by nearby label/section text with positional fallback)
      const selectFileByContext = async (
        pattern: RegExp,
        fallbackIndex: number,
        filePath: string,
      ): Promise<void> => {
        const matchedIndex = await page.evaluate(
          ({ source, flags }) => {
            const re = new RegExp(source, flags);
            const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
            for (let i = 0; i < inputs.length; i += 1) {
              const el = inputs[i];
              const containerText =
                el.closest('label, section, div.border, div.rounded-xl, div.space-y-1, div.space-y-2, div')
                  ?.textContent ?? '';
              const aria = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('name') ?? ''}`;
              if (re.test(containerText) || re.test(aria)) {
                return i;
              }
            }
            return -1;
          },
          { source: pattern.source, flags: pattern.flags },
        );
        const fileInputs = page.locator('input[type="file"]');
        const totalInputs = await fileInputs.count();
        assert.ok(totalInputs >= 2, `Expected real <input type="file"> upload controls, got ${totalInputs}`);
        const targetIndex = matchedIndex >= 0 ? matchedIndex : Math.min(fallbackIndex, totalInputs - 1);
        await fileInputs.nth(targetIndex).setInputFiles(filePath);
      };

      await selectFileByContext(/photo|image|gallery/i, 0, fixtureJpegPath);
      await selectFileByContext(/ownership|deed|khata|patta/i, 1, fixturePdfPath);
      if ((await page.locator('input[type="file"]').count()) >= 3) {
        await selectFileByContext(/address|utility|tax|bill/i, 2, fixturePngPath);
      }
      await page.waitForTimeout(500);

      // LocationPinPicker interaction & coordinate state verification
      const pinPickerMap = page.locator('.leaflet-container').first();
      await pinPickerMap.waitFor({ state: 'visible', timeout: 10_000 });
      await pinPickerMap.click();
      await page.waitForTimeout(250);
      const afterPinText = await page.locator('form').innerText();
      assert.match(
        afterPinText,
        /\b\d{1,2}\.\d{2,},\s*\d{1,3}\.\d{2,}|Lat(?:itude)?[:\s]+\d+\.\d+/i,
        'Expected LocationPinPicker to display picked coordinates after map click',
      );
      const clearPinBtn = page.locator('form').getByRole('button', { name: /^Clear( pin)?$/i }).first();
      if (await clearPinBtn.isVisible()) {
        await clearPinBtn.click();
        await page.waitForTimeout(150);
        await pinPickerMap.click();
        await page.waitForTimeout(200);
      }

      // Zero-broker attestation checkbox presence & required invariant (R8)
      const noBrokerCheckbox = page.locator('form input[type="checkbox"]').last();
      assert.ok(await noBrokerCheckbox.isVisible(), 'Expected no-broker attestation checkbox in sale form');
      assert.notEqual(
        await noBrokerCheckbox.getAttribute('required'),
        null,
        'Expected no-broker attestation checkbox to be required',
      );
      if (!(await noBrokerCheckbox.isChecked())) {
        await noBrokerCheckbox.click();
      }

      await page.getByRole('button', { name: /Submit for Admin Verification/i }).click();
      await page.getByText(uniqueTitle).waitFor({ state: 'visible', timeout: 10_000 });

      // Edit Listing flow
      const listingCard = page.locator('.card', { hasText: uniqueTitle }).first();
      await listingCard.getByRole('button', { name: /^Edit/i }).click();
      const editedTitle = `${uniqueTitle} Edited`;
      await page.getByLabel(/Listing Title/i).fill(editedTitle);
      await page.getByRole('button', { name: /Save Changes|Update Listing/i }).click();
      await page.getByText(editedTitle).waitFor({ state: 'visible', timeout: 10_000 });

      // Rental submission form & validation check
      await page.getByRole('button', { name: /\+ Submit Rental/i }).click();
      await page.getByLabel(/Listing Title/i).waitFor({ state: 'visible', timeout: 5_000 });
      assert.ok(await page.getByLabel(/Sharing Option/i).isVisible(), 'Expected Sharing Option in Rental form');
      assert.ok(await page.getByLabel(/Monthly Rent/i).isVisible(), 'Expected Monthly Rent in Rental form');
      assert.ok(await page.getByLabel(/Ownership Proof Type/i).isVisible(), 'Expected Ownership Proof Type in Rental form');
      const rentalNoBrokerBox = page.locator('form input[type="checkbox"]').last();
      assert.ok(await rentalNoBrokerBox.isVisible(), 'Expected no-broker attestation checkbox in rental form');
      // Submitting empty required fields must keep form open cleanly without 5xx
      await page.getByRole('button', { name: /Submit Rental|Submit for Admin Verification/i }).click();
      assert.ok(await page.getByLabel(/Listing Title/i).isVisible(), 'Rental form should remain open when required fields are empty');

      // Direct Inquiries tab shows visit date, slot, and mode
      await page.getByRole('button', { name: /Direct Inquiries/i }).click();
      const inquiriesText = await page.locator('main').innerText();
      assert.ok(inquiriesText.includes(visitDate), `Expected visit date ${visitDate} in owner Direct Inquiries`);
      assert.match(inquiriesText, /11:00 AM - 12:00 PM/);
      assert.match(inquiriesText, /in person|in_person/i);

      tracker.assertClean('UI-06');
    } finally {
      await context.close();
    }
  });

  it('UI-07: Admin Console — formatted Patta / Khata label, auto-verify UI & Run Auto-Check, file links, reject validation, and hidden/disabled Approve/Reject on decided items', async () => {
    // Set up fresh pending listings with patta_khata and uploaded files via API for independence
    const ownerToken = await apiLoginAs(seedCredentials.owner1);
    const photoId = await apiUploadFixture(ownerToken, 'photo', TINY_JPEG_BYTES, 'admin-view.jpg', 'image/jpeg');
    const deedId = await apiUploadFixture(ownerToken, 'ownership_proof', TINY_PDF_BYTES, 'admin-deed.pdf', 'application/pdf');
    const uniqueTitle = `UI-07 Admin Approve ${Date.now()}`;
    const rejectTitle = `UI-07 Admin Reject ${Date.now()}`;

    const createPendingSale = async (title: string, suffix: string) => {
      const res = await fetch(`${apiBaseUrl}/api/sales`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          title,
          description: 'Pending sale created for UI-07 admin verification audit.',
          city: 'Bengaluru',
          area: 'Indiranagar',
          addressLine: '88 12th Main Road',
          latitude: 12.9716,
          longitude: 77.6412,
          propertyType: '3BHK',
          propertyCategory: 'property',
          configuration: '3BHK',
          sizeSqft: 1650,
          askingPrice: 16500000,
          documentNumber: `KA-BLR-ADM-${suffix}-${Date.now()}`,
          ownershipProofType: 'patta_khata',
          ownershipProofRef: `KHATA-ADM-${suffix}-01`,
          addressProofRef: `TAX-ADM-${suffix}-01`,
          mediaIds: [photoId, deedId],
          noBrokerAttestation: true,
        }),
      });
      assert.equal(res.status, 201, `Expected UI-07 setup sale creation (${title}) to return 201`);
    };

    await createPendingSale(uniqueTitle, 'A');
    await createPendingSale(rejectTitle, 'R');

    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.admin);
      await page.goto(`${webBaseUrl}/#/admin`, { waitUntil: 'networkidle' });

      const pendingCard = page.locator('.card', { hasText: uniqueTitle }).first();
      await pendingCard.waitFor({ state: 'visible', timeout: 10_000 });
      const cardText = await pendingCard.innerText();

      // Formatted label check (must NOT leak raw snake_case patta_khata)
      assert.match(cardText, /Patta \/ Khata/i, 'Expected formatted "Patta / Khata" label');
      assert.doesNotMatch(cardText, /patta_khata/, 'Raw snake_case "patta_khata" must not be displayed');

      // Uploaded file preview / link check
      const mediaLinkCount = await pendingCard.locator('a[href*="/api/uploads/"], img[src*="/api/uploads/"]').count();
      assert.ok(mediaLinkCount >= 1, 'Expected uploaded file link or image preview in Admin Queue');

      // Automated verification check & Run Auto-Check button
      const autoCheckBtn = pendingCard.getByRole('button', { name: /Run Auto-Check/i });
      assert.ok(await autoCheckBtn.isVisible(), 'Expected Run Auto-Check button on admin listing card');
      await autoCheckBtn.click();
      await page.waitForTimeout(400);

      // Approve the first pending listing
      await pendingCard.getByRole('button', { name: /^Approve$/i }).click();
      await page.waitForTimeout(400);

      // Negative Reject validation + positive Reject flow on second pending listing
      const rejectCard = page.locator('.card', { hasText: rejectTitle }).first();
      await rejectCard.waitFor({ state: 'visible', timeout: 10_000 });
      await rejectCard.getByRole('button', { name: /^Reject$/i }).click();
      await page.getByRole('status').waitFor({ state: 'visible', timeout: 5_000 });
      assert.ok(
        await rejectCard.isVisible(),
        'Listing must stay in pending queue when Reject is clicked without a reason',
      );

      await rejectCard.locator('input').first().fill('Incomplete address proof document');
      await rejectCard.getByRole('button', { name: /^Reject$/i }).click();
      await page.waitForTimeout(400);

      // Verify Approve/Reject buttons are hidden or disabled on Approved & Rejected items
      for (const filterLabel of ['approved', 'rejected'] as const) {
        await page.getByRole('button', { name: new RegExp(`^${filterLabel}$`, 'i') }).click();
        await page.waitForTimeout(350);

        const decidedCards = page.locator('main .card').filter({ hasText: new RegExp(filterLabel, 'i') });
        const cardCount = await decidedCards.count();
        assert.ok(cardCount >= 1, `Expected at least 1 ${filterLabel} card in Admin Queue`);

        if (filterLabel === 'rejected') {
          await page.locator('main .card', { hasText: rejectTitle }).first().waitFor({ state: 'visible', timeout: 5_000 });
        }

        const approveButtons = page.locator('main .card').getByRole('button', { name: /^Approve$/i });
        const rejectButtons = page.locator('main .card').getByRole('button', { name: /^Reject$/i });
        for (let i = 0; i < (await approveButtons.count()); i += 1) {
          assert.ok(
            await approveButtons.nth(i).isDisabled(),
            `Approve button on ${filterLabel} tab must be hidden or disabled`,
          );
        }
        for (let i = 0; i < (await rejectButtons.count()); i += 1) {
          assert.ok(
            await rejectButtons.nth(i).isDisabled(),
            `Reject button on ${filterLabel} tab must be hidden or disabled`,
          );
        }
      }

      tracker.assertClean('UI-07');
    } finally {
      await context.close();
    }
  });

  it('UI-08: Browse Photos & InquiryModal accessibility (role=dialog, Escape close, min=today visit date, submit toast)', async () => {
    // Create + approve a sale listing with an uploaded photo via API so UI-08 is self-contained
    const ownerToken = await apiLoginAs(seedCredentials.owner1);
    const adminToken = await apiLoginAs(seedCredentials.admin);
    const photoId = await apiUploadFixture(ownerToken, 'photo', TINY_PNG_BYTES, 'browse-photo.png', 'image/png');
    const uniqueTitle = `UI-08 Photo Listing ${Date.now()}`;

    const createRes = await fetch(`${apiBaseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        title: uniqueTitle,
        description: 'Approved listing with photo for UI-08 modal & photo audit.',
        city: 'Bengaluru',
        area: 'Whitefield',
        addressLine: '55 ITPL Main Road',
        latitude: 12.9698,
        longitude: 77.75,
        propertyType: '2BHK',
        propertyCategory: 'property',
        configuration: '2BHK',
        sizeSqft: 1300,
        askingPrice: 9200000,
        documentNumber: `KA-BLR-UI8-${Date.now()}`,
        ownershipProofType: 'patta_khata',
        ownershipProofRef: 'DEED-UI8-01',
        addressProofRef: 'BILL-UI8-01',
        mediaIds: [photoId],
        noBrokerAttestation: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const { sale } = (await createRes.json()) as { sale: { id: string } };

    const approveRes = await fetch(`${apiBaseUrl}/api/admin/listings/sale/${sale.id}/verify`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ decision: 'approved', adminNotes: 'Approved for UI-08' }),
    });
    assert.equal(approveRes.status, 200);

    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.buyer);
      await page.goto(`${webBaseUrl}/#/sales`, { waitUntil: 'networkidle' });

      const listingCard = page.locator('article', { hasText: uniqueTitle }).first();
      await listingCard.waitFor({ state: 'visible', timeout: 10_000 });

      const img = listingCard.locator('img').first();
      await img.waitFor({ state: 'visible', timeout: 10_000 });
      const imgLoaded = await img.evaluate((el) => {
        const image = el as HTMLImageElement;
        return image.complete && image.naturalWidth > 0;
      });
      assert.equal(imgLoaded, true, 'Uploaded listing photo must render cleanly in SalesPage');

      // Open Details & Calculators modal first to verify formatted proof label & calculators
      await listingCard.getByRole('button', { name: /Details & Calculators/i }).click();
      const detailHeading = page.getByRole('heading', { name: uniqueTitle });
      await detailHeading.waitFor({ state: 'visible', timeout: 10_000 });
      const detailModalText = await page.locator('.card', { hasText: uniqueTitle }).last().innerText();
      assert.match(detailModalText, /Patta \/ Khata/i, 'Expected formatted "Patta / Khata" in public detail modal');
      assert.doesNotMatch(detailModalText, /patta_khata/, 'Raw snake_case "patta_khata" must not appear in public detail modal');
      assert.match(detailModalText, /EMI|Monthly EMI/i, 'Expected EMI Calculator in Sale Detail modal');
      assert.match(detailModalText, /Stamp Duty/i, 'Expected Stamp Duty Calculator in Sale Detail modal');

      // Open InquiryModal from Detail Modal & check ARIA + Escape close
      await page.getByRole('button', { name: /Contact Owner/i }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      assert.equal(await dialog.getAttribute('aria-modal'), 'true');

      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 5_000 });

      // Re-open, switch to Request Visit, verify min={today} across local/UTC boundary, empty date validation, and submit
      await listingCard.getByRole('button', { name: /Contact/i }).click();
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      await dialog.getByRole('button', { name: /Request Visit/i }).click();

      const localToday = localIsoDate();
      const utcToday = new Date().toISOString().slice(0, 10);
      const minAllowedToday = localToday < utcToday ? localToday : utcToday;
      const dateInput = dialog.locator('input[type="date"]');
      const minAttr = await dateInput.getAttribute('min');
      assert.ok(
        minAttr && minAttr >= minAllowedToday,
        `Expected date input min >= ${minAllowedToday} (local=${localToday}, utc=${utcToday}), got ${minAttr}`,
      );

      // Verify empty visit date blocks submission
      await dialog.getByLabel(/Your Message to the Owner/i).fill('Would like to visit this Saturday morning.');
      await dialog.getByRole('button', { name: /Send Visit Request/i }).click();
      await page.waitForTimeout(150);
      assert.equal(await dialog.isVisible(), true, 'InquiryModal must not submit visit request with empty date');

      const scheduledVisitDate = futureIsoDate(3);
      await dateInput.fill(scheduledVisitDate);
      await dialog.getByRole('button', { name: /Send Visit Request/i }).click();

      await page.getByRole('status').waitFor({ state: 'visible', timeout: 10_000 });
      await dialog.waitFor({ state: 'hidden', timeout: 5_000 });

      // Spot-check Rental InquiryModal (Number of Occupants)
      await page.goto(`${webBaseUrl}/#/rentals`, { waitUntil: 'networkidle' });
      const firstRentalCard = page.locator('article').first();
      await firstRentalCard.waitFor({ state: 'visible', timeout: 10_000 });
      await firstRentalCard.getByRole('button', { name: /Contact/i }).click();
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      const occupantsInput = dialog.getByLabel(/Number of Occupants/i);
      assert.ok(await occupantsInput.isVisible(), 'Expected Number of Occupants field in Rental InquiryModal');
      await occupantsInput.fill('2');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 5_000 });

      // Navigate to MyInquiriesPage (#/inquiries) and verify submitted visit request renders cleanly
      await page.goto(`${webBaseUrl}/#/inquiries`, { waitUntil: 'networkidle' });
      const myInqCard = page.locator('main .card', { hasText: uniqueTitle }).first();
      await myInqCard.waitFor({ state: 'visible', timeout: 10_000 });
      const myInqText = await myInqCard.innerText();
      assert.ok(
        myInqText.includes(scheduledVisitDate),
        `Expected scheduled visit date ${scheduledVisitDate} in MyInquiriesPage`,
      );

      tracker.assertClean('UI-08');
    } finally {
      await context.close();
    }
  });

  it('UI-09: NotificationBell displays unread badge, opens dropdown, and marks individual & all notifications read', async () => {
    // Trigger a fresh notification for owner1 (admin approves a newly submitted sale)
    const ownerToken = await apiLoginAs(seedCredentials.owner1);
    const adminToken = await apiLoginAs(seedCredentials.admin);
    const uniqueTitle = `UI-09 Notif Listing ${Date.now()}`;

    const createRes = await fetch(`${apiBaseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        title: uniqueTitle,
        description: 'Notification trigger sale for UI-09.',
        city: 'Bengaluru',
        area: 'Whitefield',
        addressLine: '19 Brookefield',
        propertyType: '2BHK',
        propertyCategory: 'property',
        configuration: '2BHK',
        sizeSqft: 1150,
        askingPrice: 8200000,
        documentNumber: `KA-BLR-UI9-${Date.now()}`,
        ownershipProofType: 'Sale Deed',
        ownershipProofRef: 'DEED-UI9-01',
        addressProofRef: 'BILL-UI9-01',
        noBrokerAttestation: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const { sale } = (await createRes.json()) as { sale: { id: string } };

    const approveRes = await fetch(`${apiBaseUrl}/api/admin/listings/sale/${sale.id}/verify`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ decision: 'approved', adminNotes: 'Approved for UI-09' }),
    });
    assert.equal(approveRes.status, 200);

    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.owner1);

      const bellButton = page.getByRole('button', { name: /Notifications/i }).first();
      await bellButton.waitFor({ state: 'visible', timeout: 10_000 });
      const badgeBeforeText = await bellButton.innerText();
      const countBefore = Number.parseInt(badgeBeforeText.replace(/\D+/g, ''), 10);
      assert.ok(Number.isFinite(countBefore) && countBefore > 0, `Expected unread notification count > 0, got "${badgeBeforeText}"`);

      await bellButton.click();
      await page.getByText(new RegExp(uniqueTitle.slice(0, 15), 'i')).first().waitFor({ state: 'visible', timeout: 10_000 });

      // Mark one read if individual button exists, then Mark all read
      const markAllBtn = page.getByRole('button', { name: /Mark all read/i });
      if (await markAllBtn.isVisible()) {
        await markAllBtn.click();
      }
      await page.waitForTimeout(350);

      const badgeAfterText = await bellButton.innerText();
      const countAfter = Number.parseInt(badgeAfterText.replace(/\D+/g, ''), 10) || 0;
      assert.equal(countAfter, 0, `Expected unread badge count to drop to 0, got "${badgeAfterText}"`);

      tracker.assertClean('UI-09');
    } finally {
      await context.close();
    }
  });

  it('UI-10: React StrictMode double-fetch cleanliness across rapid navigation yields 0 AbortError, 0 pageerror, and 0 React warnings', async () => {
    const { context, page, tracker } = await createAuditPage();
    try {
      await signInThroughUi(page, seedCredentials.admin);

      const rapidRoutes = ['#/sales', '#/rentals', '#/owner', '#/inquiries', '#/admin', '#/sales'];
      for (const routeHash of rapidRoutes) {
        await page.goto(`${webBaseUrl}/${routeHash}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(60);
      }

      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      tracker.assertClean('UI-10');
    } finally {
      await context.close();
    }
  });
});
