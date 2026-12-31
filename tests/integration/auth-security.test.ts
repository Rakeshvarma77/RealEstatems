import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import type { Pool, PoolClient } from 'pg';

process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';

const { createApp } = await import('../../server/src/app.ts');
const { env } = await import('../../server/src/config/env.ts');
const { runMigrations } = await import('../../server/src/db/migrate.ts');
const { closePool, createPool } = await import('../../server/src/db/pool.ts');
const { SEED_CREDENTIALS, seedDatabase } = await import('../../server/src/db/seed.ts');

const TEST_DB_ADVISORY_LOCK_KEY = 987654321;

let testPool: Pool;
let lockClient: PoolClient | undefined;
let server: http.Server;
let baseUrl: string;
let limitedServer: http.Server;
let limitedBaseUrl: string;

function extractCookies(res: Response): Record<string, { value: string; attrs: string }> {
  const rawList =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];
  const parsed: Record<string, { value: string; attrs: string }> = {};
  for (const raw of rawList) {
    const [pair, ...rest] = raw.split(';');
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    parsed[name] = { value, attrs: rest.join(';').trim() };
  }
  return parsed;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([, val]) => Boolean(val))
    .map(([key, val]) => `${key}=${val}`)
    .join('; ');
}

describe('M1 auth, HTTP-only cookie/refresh, security headers, rate limit & OAuth sync', () => {
  before(async () => {
    assert.equal(env.nodeEnv, 'test');
    assert.equal(env.activeDatabaseUrl, env.testDatabaseUrl);

    testPool = createPool(env.testDatabaseUrl);
    const dbCheck = await testPool.query<{ current_database: string }>(
      'SELECT current_database()',
    );
    const dbName = dbCheck.rows[0]?.current_database ?? '';
    assert.ok(dbName.endsWith('_test'), `Refusing to run against non-test DB: ${dbName}`);

    lockClient = await testPool.connect();
    await lockClient.query('SELECT pg_advisory_lock($1)', [TEST_DB_ADVISORY_LOCK_KEY]);

    await testPool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(testPool);
    await seedDatabase(testPool);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const limitedApp = createApp({ authRateLimitMax: 3, rateLimitWindowMs: 60_000 });
    await new Promise<void>((resolve) => {
      limitedServer = limitedApp.listen(0, '127.0.0.1', () => resolve());
    });
    const limitedAddr = limitedServer.address() as AddressInfo;
    limitedBaseUrl = `http://127.0.0.1:${limitedAddr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      if (server) server.close(() => resolve());
      else resolve();
    });
    await new Promise<void>((resolve) => {
      if (limitedServer) limitedServer.close(() => resolve());
      else resolve();
    });
    if (lockClient) {
      await lockClient
        .query('SELECT pg_advisory_unlock($1)', [TEST_DB_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
      lockClient.release();
      lockClient = undefined;
    }
    if (testPool) {
      await testPool.end();
    }
    await closePool();
  });

  it('sets Helmet security headers including OSM-compatible CSP and disables COEP', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes('https://*.tile.openstreetmap.org'));
    assert.ok(csp.includes('https://*.googleusercontent.com'));
    assert.ok(csp.includes("'unsafe-inline'"));
    assert.notEqual(res.headers.get('cross-origin-embedder-policy'), 'require-corp');
  });

  it('enforces auth rate limiting with HTTP 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await fetch(`${limitedBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: SEED_CREDENTIALS.buyer.email,
          password: 'wrong-password',
        }),
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses.slice(0, 3), [401, 401, 401]);
    assert.equal(statuses[3], 429);
  });

  it('supports HTTP-only cookies and Bearer fallback, refresh rotation, reuse detection, and logout', async () => {
    const email = `cookie-flow-${Date.now()}@directestate.local`;
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Cookie Flow User',
        email,
        phone: '+91-9811112233',
        password: 'StrongPassword123!',
        role: 'buyer',
        city: 'Bengaluru',
      }),
    });
    assert.equal(regRes.status, 201);
    const regCookies = extractCookies(regRes);
    assert.ok(regCookies.de_access_token?.value);
    assert.ok(regCookies.de_access_token.attrs.includes('HttpOnly'));
    assert.ok(regCookies.de_access_token.attrs.includes('SameSite=Lax'));
    assert.ok(regCookies.de_access_token.attrs.includes('Path=/'));

    assert.ok(regCookies.de_refresh_token?.value);
    assert.ok(regCookies.de_refresh_token.attrs.includes('HttpOnly'));
    assert.ok(regCookies.de_refresh_token.attrs.includes('Path=/api/auth'));

    const regJson = (await regRes.json()) as {
      token: string;
      user: { emailVerified: boolean; authProvider: string };
      debugVerifyToken?: string;
    };
    assert.equal(regJson.user.emailVerified, false);
    assert.equal(regJson.user.authProvider, 'local');
    assert.ok(regJson.token);

    // /me via cookie alone
    const cookieMeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Cookie: buildCookieHeader({ de_access_token: regCookies.de_access_token.value }),
      },
    });
    assert.equal(cookieMeRes.status, 200);

    // /me via Bearer alone
    const bearerMeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regJson.token}` },
    });
    assert.equal(bearerMeRes.status, 200);

    // Refresh token rotation
    const refresh1 = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_refresh_token: regCookies.de_refresh_token.value }),
      },
    });
    assert.equal(refresh1.status, 200);
    const rotatedCookies = extractCookies(refresh1);
    assert.ok(rotatedCookies.de_refresh_token?.value);
    assert.notEqual(rotatedCookies.de_refresh_token.value, regCookies.de_refresh_token.value);

    // Reuse of old refresh token must fail and revoke the token family
    const reuseAttempt = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_refresh_token: regCookies.de_refresh_token.value }),
      },
    });
    assert.equal(reuseAttempt.status, 401);

    const familyRevokedCheck = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_refresh_token: rotatedCookies.de_refresh_token.value }),
      },
    });
    assert.equal(familyRevokedCheck.status, 401);

    // Login again and test logout revocation + cookie clearing
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'StrongPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const loginCookies = extractCookies(loginRes);

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({
          de_access_token: loginCookies.de_access_token.value,
          de_refresh_token: loginCookies.de_refresh_token.value,
        }),
      },
    });
    assert.equal(logoutRes.status, 200);
    const clearedCookies = extractCookies(logoutRes);
    assert.equal(clearedCookies.de_access_token?.value, '');
    assert.equal(clearedCookies.de_refresh_token?.value, '');

    const refreshAfterLogout = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_refresh_token: loginCookies.de_refresh_token.value }),
      },
    });
    assert.equal(refreshAfterLogout.status, 401);
  });

  it('handles email verification and password reset with one-time hashed tokens and refresh revocation', async () => {
    const email = `verify-reset-${Date.now()}@directestate.local`;
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Verify Reset User',
        email,
        phone: '+91-9822223344',
        password: 'InitialPassword123!',
        role: 'owner',
        city: 'Pune',
      }),
    });
    assert.equal(regRes.status, 201);
    const regCookies = extractCookies(regRes);

    // Resend verification
    const resendRes = await fetch(`${baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_access_token: regCookies.de_access_token.value }),
      },
    });
    assert.equal(resendRes.status, 200);
    const resendData = (await resendRes.json()) as { debugVerifyToken?: string };
    assert.ok(resendData.debugVerifyToken);

    // Verify email
    const verifyRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resendData.debugVerifyToken }),
    });
    assert.equal(verifyRes.status, 200);

    // Reusing verification token fails
    const reuseVerify = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resendData.debugVerifyToken }),
    });
    assert.equal(reuseVerify.status, 400);

    // Confirm emailVerified = true in /me
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Cookie: buildCookieHeader({ de_access_token: regCookies.de_access_token.value }),
      },
    });
    const meJson = (await meRes.json()) as { user: { emailVerified: boolean } };
    assert.equal(meJson.user.emailVerified, true);

    // Forgot password for unknown email returns 200 without leaking token
    const unknownForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does-not-exist@directestate.local' }),
    });
    assert.equal(unknownForgot.status, 200);
    const unknownForgotJson = (await unknownForgot.json()) as {
      ok: boolean;
      debugResetToken?: string;
    };
    assert.equal(unknownForgotJson.ok, true);
    assert.equal(unknownForgotJson.debugResetToken, undefined);

    // Forgot password for existing email returns debugResetToken in test mode
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(forgotRes.status, 200);
    const forgotJson = (await forgotRes.json()) as { debugResetToken?: string };
    assert.ok(forgotJson.debugResetToken);

    // Reset password
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: forgotJson.debugResetToken,
        newPassword: 'UpdatedPassword456!',
      }),
    });
    assert.equal(resetRes.status, 200);

    // Reuse reset token fails
    const reuseReset = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: forgotJson.debugResetToken,
        newPassword: 'AnotherPassword789!',
      }),
    });
    assert.equal(reuseReset.status, 400);

    // Prior refresh token was revoked upon password reset
    const oldRefreshCheck = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_refresh_token: regCookies.de_refresh_token.value }),
      },
    });
    assert.equal(oldRefreshCheck.status, 401);

    // Old password rejected, new password accepted
    const oldLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'InitialPassword123!' }),
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'UpdatedPassword456!' }),
    });
    assert.equal(newLogin.status, 200);
  });

  it('syncs Supabase Google OAuth fallback user, enforces zero-broker, and updates profile', async () => {
    // Reject broker/admin roles on /supabase
    for (const badRole of ['broker', 'agent', 'realtor', 'admin']) {
      const badRes = await fetch(`${baseUrl}/api/auth/supabase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: '',
          role: badRole,
          devFallbackProfile: {
            email: `bad-${badRole}@directestate.local`,
            fullName: 'Bad Role',
            providerId: `google-${badRole}`,
          },
        }),
      });
      assert.equal(badRes.status, 403);
    }

    const oauthEmail = `oauth-user-${Date.now()}@directestate.local`;
    const syncRes = await fetch(`${baseUrl}/api/auth/supabase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: '',
        role: 'buyer',
        devFallbackProfile: {
          email: oauthEmail,
          fullName: 'Aarav Google User',
          providerId: `google-sub-${Date.now()}`,
          avatarUrl: 'https://example.com/aarav.png',
        },
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncCookies = extractCookies(syncRes);
    assert.ok(syncCookies.de_access_token?.value);
    assert.ok(syncCookies.de_refresh_token?.value);

    const syncJson = (await syncRes.json()) as {
      user: {
        phone: string | null;
        authProvider: string;
        emailVerified: boolean;
        role: string;
        isBroker: boolean;
      };
      needsProfileCompletion: boolean;
    };
    assert.equal(syncJson.needsProfileCompletion, true);
    assert.equal(syncJson.user.phone, null);
    assert.equal(syncJson.user.authProvider, 'supabase_google');
    assert.equal(syncJson.user.emailVerified, true);
    assert.equal(syncJson.user.isBroker, false);

    // Local password login on OAuth-only account must return 401 cleanly
    const passwordLoginOnOAuth = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: oauthEmail, password: 'AnyPassword123!' }),
    });
    assert.equal(passwordLoginOnOAuth.status, 401);

    // Reject broker/admin on /profile
    const badProfileRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: buildCookieHeader({ de_access_token: syncCookies.de_access_token.value }),
      },
      body: JSON.stringify({ role: 'broker' }),
    });
    assert.equal(badProfileRes.status, 403);

    const adminEscalateRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: buildCookieHeader({ de_access_token: syncCookies.de_access_token.value }),
      },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(adminEscalateRes.status, 403);

    // Valid profile completion
    const profileRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: buildCookieHeader({ de_access_token: syncCookies.de_access_token.value }),
      },
      body: JSON.stringify({
        phone: '+91-9876543210',
        city: 'Hyderabad',
        role: 'owner',
      }),
    });
    assert.equal(profileRes.status, 200);
    const profileJson = (await profileRes.json()) as {
      user: { phone: string | null; city: string | null; role: string };
    };
    assert.equal(profileJson.user.phone, '+91-9876543210');
    assert.equal(profileJson.user.city, 'Hyderabad');
    assert.equal(profileJson.user.role, 'owner');
  });

  it('enforces production gates (AUTH_SECRET fail-fast, OAuth fallback 403, no debug tokens, static SPA fallback)', () => {
    const missingSecretProc = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '-e', "import('./server/src/config/env.ts')"],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          AUTH_SECRET: '',
          DATABASE_URL: env.testDatabaseUrl,
        },
        encoding: 'utf8',
      },
    );
    assert.notEqual(missingSecretProc.status, 0);

    const prodCheckScript = `
      import assert from 'node:assert/strict';
      import { createApp } from './server/src/app.ts';
      import { closePool } from './server/src/db/pool.ts';
      const app = createApp();
      const srv = app.listen(0, '127.0.0.1');
      await new Promise((r) => srv.once('listening', r));
      const { port } = srv.address();
      const base = 'http://127.0.0.1:' + port;

      const oauthFallback = await fetch(base + '/api/auth/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: '',
          devFallbackProfile: {
            email: 'prod-bypass@directestate.local',
            fullName: 'Prod Bypass',
            providerId: 'sub-prod-bypass',
          },
        }),
      });
      assert.equal(oauthFallback.status, 403);

      const forgotProd = await fetch(base + '/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: '${SEED_CREDENTIALS.buyer.email}' }),
      });
      assert.equal(forgotProd.status, 200);
      const forgotBody = await forgotProd.json();
      assert.equal(forgotBody.debugResetToken, undefined);

      const spaRes = await fetch(base + '/sales');
      assert.equal(spaRes.status, 200);
      const spaHtml = await spaRes.text();
      assert.ok(spaHtml.toLowerCase().includes('<!doctype html'));

      const api404 = await fetch(base + '/api/nonexistent-endpoint');
      assert.equal(api404.status, 404);

      await new Promise((r) => srv.close(r));
      await closePool();
    `;
    const prodProc = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', prodCheckScript],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          AUTH_SECRET: 'prod-test-secret-with-more-than-32-characters-123456',
          DATABASE_URL: env.testDatabaseUrl,
          SUPABASE_URL: '',
          SUPABASE_SERVICE_ROLE_KEY: '',
        },
        encoding: 'utf8',
      },
    );
    assert.equal(
      prodProc.status,
      0,
      `Production subprocess check failed: ${prodProc.stderr}\n${prodProc.stdout}`,
    );
  });

  it('returns 413 for oversized JSON (>2MB) and 400 for malformed JSON instead of 500', async () => {
    const oversizedPayload = JSON.stringify({
      email: 'big@directestate.local',
      password: 'x'.repeat(2_300_000),
    });
    const oversizedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversizedPayload,
    });
    assert.equal(oversizedRes.status, 413);
    const oversizedJson = (await oversizedRes.json()) as { error: string };
    assert.match(oversizedJson.error, /too large/i);

    const malformedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email": "broken@directestate.local", "password": ',
    });
    assert.equal(malformedRes.status, 400);
    const malformedJson = (await malformedRes.json()) as { error: string };
    assert.match(malformedJson.error, /malformed json/i);
  });

  it('rejects broker/admin/duplicate registrations, verifies initial debugVerifyToken, and handles expired tokens', async () => {
    // Reject broker/agent/realtor/admin and isBroker=true on /register
    for (const payload of [
      { role: 'broker' },
      { role: 'agent' },
      { role: 'realtor' },
      { role: 'admin' },
      { role: 'owner', isBroker: true },
    ]) {
      const rejRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Rejected User',
          email: `rej-${Date.now()}-${Math.random()}@directestate.local`,
          phone: '+91-9810000001',
          password: 'StrongPassword123!',
          city: 'Bengaluru',
          ...payload,
        }),
      });
      assert.equal(rejRes.status, 403);
    }

    // Register valid user and verify via initial debugVerifyToken from /register
    const email = `init-verify-${Date.now()}@directestate.local`;
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Initial Verify User',
        email,
        phone: '+91-9810000002',
        password: 'StrongPassword123!',
        role: 'buyer',
        city: 'Pune',
      }),
    });
    assert.equal(regRes.status, 201);
    const regCookies = extractCookies(regRes);
    const regJson = (await regRes.json()) as {
      user: { id: string; emailVerified: boolean };
      debugVerifyToken?: string;
    };
    assert.ok(regJson.debugVerifyToken);
    assert.equal(regJson.user.emailVerified, false);

    // Duplicate email rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Duplicate User',
        email: email.toUpperCase(),
        phone: '+91-9810000003',
        password: 'StrongPassword123!',
        role: 'buyer',
        city: 'Pune',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Verify using initial debugVerifyToken
    const verifyRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: regJson.debugVerifyToken }),
    });
    assert.equal(verifyRes.status, 200);

    // Resend verification when already verified returns alreadyVerified: true
    const alreadyRes = await fetch(`${baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_access_token: regCookies.de_access_token.value }),
      },
    });
    assert.equal(alreadyRes.status, 200);
    const alreadyJson = (await alreadyRes.json()) as {
      ok: boolean;
      alreadyVerified?: boolean;
      debugVerifyToken?: string;
    };
    assert.equal(alreadyJson.ok, true);
    assert.equal(alreadyJson.alreadyVerified, true);
    assert.equal(alreadyJson.debugVerifyToken, undefined);

    // Expired refresh token returns 401
    const expiredRefreshRaw = 'expired-refresh-token-value-1234567890';
    const expiredRefreshHash = crypto
      .createHash('sha256')
      .update(expiredRefreshRaw)
      .digest('hex');
    await testPool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() - INTERVAL '1 hour')`,
      [regJson.user.id, expiredRefreshHash],
    );
    const expRefreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: buildCookieHeader({ de_refresh_token: expiredRefreshRaw }),
      },
    });
    assert.equal(expRefreshRes.status, 401);

    // Expired auth_action_tokens (password_reset and email_verify) return 400
    const expiredResetRaw = 'expired-reset-token-value-1234567890';
    const expiredResetHash = crypto
      .createHash('sha256')
      .update(expiredResetRaw)
      .digest('hex');
    await testPool.query(
      `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'password_reset', $2, NOW() - INTERVAL '1 hour')`,
      [regJson.user.id, expiredResetHash],
    );
    const expResetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: expiredResetRaw, newPassword: 'NewPassword123!' }),
    });
    assert.equal(expResetRes.status, 400);

    const expiredVerifyRaw = 'expired-verify-token-value-1234567890';
    const expiredVerifyHash = crypto
      .createHash('sha256')
      .update(expiredVerifyRaw)
      .digest('hex');
    await testPool.query(
      `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'email_verify', $2, NOW() - INTERVAL '1 hour')`,
      [regJson.user.id, expiredVerifyHash],
    );
    const expVerifyRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: expiredVerifyRaw }),
    });
    assert.equal(expVerifyRes.status, 400);
  });

  it('respects verifiedIdentity.emailVerified and blocks unverified email-link pre-hijacking on POST /api/auth/supabase', async () => {
    // 1. New OAuth user with emailVerified: false must remain emailVerified: false
    const unverifiedOAuthEmail = `oauth-unverified-${Date.now()}@directestate.local`;
    const unverifiedProviderId = `google-unverified-${Date.now()}`;
    const newUnverifiedRes = await fetch(`${baseUrl}/api/auth/supabase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: '',
        role: 'buyer',
        devFallbackProfile: {
          email: unverifiedOAuthEmail,
          fullName: 'Unverified OAuth User',
          providerId: unverifiedProviderId,
          emailVerified: false,
        },
      }),
    });
    assert.equal(newUnverifiedRes.status, 200);
    const newUnverifiedJson = (await newUnverifiedRes.json()) as {
      user: { emailVerified: boolean; authProvider: string };
    };
    assert.equal(newUnverifiedJson.user.authProvider, 'supabase_google');
    assert.equal(newUnverifiedJson.user.emailVerified, false);

    // Same supabase_user_id updating its own record with emailVerified: false is allowed
    const selfUpdateRes = await fetch(`${baseUrl}/api/auth/supabase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: '',
        devFallbackProfile: {
          email: unverifiedOAuthEmail,
          fullName: 'Unverified OAuth User',
          providerId: unverifiedProviderId,
          emailVerified: false,
        },
      }),
    });
    assert.equal(selfUpdateRes.status, 200);
    const selfUpdateJson = (await selfUpdateRes.json()) as {
      user: { emailVerified: boolean };
    };
    assert.equal(selfUpdateJson.user.emailVerified, false);

    // 2. Existing local account (no supabase_user_id) must reject unverified OAuth link with 403
    const localEmail = `local-hijack-target-${Date.now()}@directestate.local`;
    const localRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Local Victim',
        email: localEmail,
        phone: '+91-9833334444',
        password: 'LocalPassword123!',
        role: 'owner',
        city: 'Noida',
      }),
    });
    assert.equal(localRegRes.status, 201);

    const hijackAttemptRes = await fetch(`${baseUrl}/api/auth/supabase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: '',
        devFallbackProfile: {
          email: localEmail,
          fullName: 'Attacker OAuth',
          providerId: `google-attacker-${Date.now()}`,
          emailVerified: false,
        },
      }),
    });
    assert.equal(hijackAttemptRes.status, 403);
  });

  it('sets Secure cookie attribute when COOKIE_SECURE=true and honors AUTH_RATE_LIMIT_MAX env override', () => {
    const envScript = `
      import assert from 'node:assert/strict';
      import { createApp } from './server/src/app.ts';
      import { closePool } from './server/src/db/pool.ts';
      const app = createApp();
      const srv = app.listen(0, '127.0.0.1');
      await new Promise((r) => srv.once('listening', r));
      const { port } = srv.address();
      const base = 'http://127.0.0.1:' + port;

      const login1 = await fetch(base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: '${SEED_CREDENTIALS.buyer.email}',
          password: '${SEED_CREDENTIALS.buyer.password}',
        }),
      });
      assert.equal(login1.status, 200);
      const setCookies = login1.headers.getSetCookie();
      assert.ok(setCookies.length >= 2);
      for (const c of setCookies) {
        assert.ok(c.includes('HttpOnly'), 'Expected HttpOnly in ' + c);
        assert.ok(c.includes('Secure'), 'Expected Secure in ' + c);
      }

      const login2 = await fetch(base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: '${SEED_CREDENTIALS.buyer.email}', password: 'wrong' }),
      });
      assert.equal(login2.status, 401);

      const login3 = await fetch(base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: '${SEED_CREDENTIALS.buyer.email}', password: 'wrong' }),
      });
      assert.equal(login3.status, 429);

      await new Promise((r) => srv.close(r));
      await closePool();
    `;

    const proc = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', envScript],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'test',
          COOKIE_SECURE: 'true',
          AUTH_RATE_LIMIT_MAX: '2',
          TEST_DATABASE_URL: env.testDatabaseUrl,
        },
        encoding: 'utf8',
      },
    );
    assert.equal(
      proc.status,
      0,
      `COOKIE_SECURE / AUTH_RATE_LIMIT_MAX check failed: ${proc.stderr}\n${proc.stdout}`,
    );
  });
});
