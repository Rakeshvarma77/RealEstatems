import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Pool } from 'pg';
import {
  apiRequest,
  apiRequestRaw,
  apiRequestWithCookies,
  apiUploadFile,
  createCookieJar,
  getAdminToken,
  getApiBaseUrl,
  loginUser,
  readId,
  readNum,
  readStr,
  readVerificationStatus,
  registerAndLogin,
  registerAndLoginWithCookies,
  registerUser,
  uniqueId,
  unwrapEntity,
  unwrapList,
  verifyListingAsAdmin,
  type JsonRecord,
} from './helpers/client.ts';
import {
  buildInquiryPayload,
  buildSalePayload,
  buildSupabaseFallbackBody,
  buildUserPayload,
  createAndApproveSale,
  createInvalidHtml,
  createInvalidSvg,
  createOversizedJpeg,
  createSaleListing,
  uploadTestMedia,
} from './helpers/fixtures.ts';
import { assertNoServerError, assertStatus } from './helpers/assertions.ts';

let isolatedRateLimitPool: Pool | null = null;
let closeIsolatedPoolFn: ((target?: Pool) => Promise<void>) | null = null;

function extractActionToken(data: JsonRecord): string | undefined {
  const direct = readStr(
    data,
    'debugResetToken',
    'debugVerifyToken',
    'resetToken',
    'verificationToken',
    'actionToken',
    'token',
    'devToken',
  );
  if (direct && direct.length > 0) return direct;
  const link = readStr(data, 'resetUrl', 'resetLink', 'verifyUrl', 'verificationUrl', 'devResetUrl');
  if (link) {
    const match = link.match(/[?&]token=([^&]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return undefined;
}

describe('Tier 2 — R1–R5 & R8 Boundary & Negative Paths (F-15..F-20)', () => {
  after(async () => {
    if (closeIsolatedPoolFn && isolatedRateLimitPool) {
      await closeIsolatedPoolFn(isolatedRateLimitPool).catch(() => {});
      isolatedRateLimitPool = null;
      closeIsolatedPoolFn = null;
    }
  });

  // =========================================================================
  // F-15 Boundaries: Security Middleware & Production Gating
  // =========================================================================
  it('T2-F15-01: Auth rate limiting returns 429 after burst on isolated ephemeral server', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    const { createApp } = await import('../../server/src/app.ts');
    const { pool, closePool } = await import('../../server/src/db/pool.ts');
    isolatedRateLimitPool = pool;
    closeIsolatedPoolFn = closePool;

    let localServer: http.Server | null = null;
    try {
      const app = createApp({ authRateLimitMax: 5, rateLimitWindowMs: 60_000 });
      localServer = await new Promise<http.Server>((resolve, reject) => {
        const s = app.listen(0, '127.0.0.1');
        s.once('listening', () => resolve(s));
        s.once('error', (err) => reject(err));
      });
      const addr = localServer.address() as AddressInfo;
      assert.notEqual(addr.port, 4000);
      const isolatedUrl = `http://127.0.0.1:${addr.port}`;

      let got429 = false;
      for (let i = 0; i < 15; i += 1) {
        const res = await fetch(`${isolatedUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: `ratelimit_${i}@directestate.test`,
            password: 'WrongPassword123!',
          }),
        });
        assert.ok(res.status < 500, `Rate-limit burst produced 5xx: ${res.status}`);
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }
      assert.ok(got429, 'Expected 429 Too Many Requests after auth burst');
    } finally {
      if (localServer) {
        const s = localServer;
        s.closeAllConnections?.();
        await new Promise<void>((resolve) => s.close(() => resolve()));
      }
      if (originalNodeEnv !== undefined) {
        process.env.NODE_ENV = originalNodeEnv;
      }
    }
  });

  it('T2-F15-02: Tampered or malformed de_access_token cookie returns 401 on GET /api/auth/me', async () => {
    const res1 = await apiRequest<JsonRecord>('GET', '/api/auth/me', {
      cookies: { de_access_token: 'not.a.valid.jwt.token' },
    });
    assertStatus(res1, 401, 'T2-F15-02 malformed cookie');

    const session = await registerAndLoginWithCookies(buildUserPayload('buyer'));
    const validCookie = session.cookies.get('de_access_token') ?? '';
    const tamperedCookie = `${validCookie.slice(0, -4)}zzzz`;
    const res2 = await apiRequest<JsonRecord>('GET', '/api/auth/me', {
      cookies: { de_access_token: tamperedCookie },
    });
    assertStatus(res2, 401, 'T2-F15-02 tampered signature cookie');
  });

  it('T2-F15-03: Untrusted CORS origin is not granted credentials or echoed back', async () => {
    const evilOrigin = 'https://evil-attacker.example.com';
    const res = await fetch(`${getApiBaseUrl()}/api/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: evilOrigin,
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.ok(res.status < 500, `Unexpected 5xx on CORS preflight: ${res.status}`);
    const allowOrigin = res.headers.get('access-control-allow-origin');
    const allowCreds = res.headers.get('access-control-allow-credentials');
    assert.notEqual(allowOrigin, evilOrigin, 'Untrusted origin must not be reflected');
    if (allowOrigin === '*') {
      assert.notEqual(allowCreds, 'true');
    }
  });

  it('T2-F15-04: Oversized JSON body (>2MB) returns 413 or 400 without 500 crash', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const hugeDescription = 'A'.repeat(2_500_000);
    const res = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: JSON.stringify({ title: 'Huge payload', description: hugeDescription }),
    });
    assertStatus(res, [400, 413], 'T2-F15-04 oversized JSON');
  });

  it('T2-F15-05: NODE_ENV=production rejects default or weak AUTH_SECRET at startup', async () => {
    const { env } = await import('../../server/src/config/env.ts');
    const rootDir = path.resolve(import.meta.dirname, '../..');
    for (const badSecret of ['directestate-dev-fallback-secret-change-me', 'short-secret']) {
      const child = spawnSync(
        process.execPath,
        [
          '--experimental-strip-types',
          '--input-type=module',
          '-e',
          "const { createApp } = await import('./server/src/app.ts'); createApp();",
        ],
        {
          cwd: rootDir,
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_ENV: 'production',
            DATABASE_URL: env.testDatabaseUrl,
            TEST_DATABASE_URL: env.testDatabaseUrl,
            AUTH_SECRET: badSecret,
          },
        },
      );
      assert.notEqual(
        child.status,
        0,
        `Expected prod boot failure for AUTH_SECRET="${badSecret}"`,
      );
    }
  });

  // =========================================================================
  // F-15B Boundaries: Refresh Reuse, Reset & Verification Edge Cases
  // =========================================================================
  it('T2-F15B-01: Refresh token reuse attack returns 401 and invalidates token family', async () => {
    const session = await registerAndLoginWithCookies(buildUserPayload('buyer'));
    const firstRefresh = session.cookies.get('de_refresh_token') ?? '';
    assert.ok(firstRefresh.length > 0);

    const rotateRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/refresh',
      session.cookies,
    );
    assertStatus(rotateRes, 200, 'T2-F15B-01 initial rotation');
    const secondRefresh = session.cookies.get('de_refresh_token') ?? '';
    assert.notEqual(secondRefresh, firstRefresh);

    // Replay old already-rotated refresh token
    const replayRes = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_refresh_token: firstRefresh },
    });
    assertStatus(replayRes, 401, 'T2-F15B-01 replayed refresh token');

    // Family should now be invalidated
    const afterReplayRes = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_refresh_token: secondRefresh },
    });
    assertStatus(afterReplayRes, 401, 'T2-F15B-01 rotated family invalidated after reuse');
  });

  it('T2-F15B-02: POST /api/auth/refresh without refresh cookie returns 401', async () => {
    const res = await apiRequest<JsonRecord>('POST', '/api/auth/refresh');
    assertStatus(res, 401, 'T2-F15B-02 missing refresh cookie');
  });

  it('T2-F15B-03: Forgot-password unknown email does not leak existence; invalid/reused reset token returns 400 and revokes prior refresh', async () => {
    const unknownRes = await apiRequest<JsonRecord>('POST', '/api/auth/forgot-password', {
      body: { email: `nonexistent_${uniqueId('pw')}@directestate.test` },
    });
    assertStatus(unknownRes, 200, 'T2-F15B-03 unknown email forgot-password');
    assert.equal(readStr(unknownRes.data, 'debugResetToken', 'resetToken', 'token'), undefined);

    const badReset = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token: 'invalid-reset-token-00000', newPassword: 'ValidPassword123!' },
    });
    assertStatus(badReset, [400, 401], 'T2-F15B-03 invalid reset token');

    // Consumed reset token cannot be reused, and prior refresh cookies are revoked
    const session = await registerAndLoginWithCookies(buildUserPayload('buyer'));
    const priorRefresh = session.cookies.get('de_refresh_token') ?? '';
    assert.ok(priorRefresh.length > 0, 'Expected refresh cookie before password reset');

    const forgotKnown = await apiRequest<JsonRecord>('POST', '/api/auth/forgot-password', {
      body: { email: session.email },
    });
    assertStatus(forgotKnown, 200, 'T2-F15B-03 known email forgot-password');
    const resetToken = extractActionToken(forgotKnown.data);
    assert.ok(resetToken, 'Expected debugResetToken in test mode');

    const resetOk = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token: resetToken, newPassword: 'NewStrongPassword123!' },
    });
    assertStatus(resetOk, 200, 'T2-F15B-03 first reset succeeds');

    const resetReuse = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token: resetToken, newPassword: 'AnotherPassword123!' },
    });
    assertStatus(resetReuse, 400, 'T2-F15B-03 consumed reset token reuse must return 400');

    const staleRefresh = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_refresh_token: priorRefresh },
    });
    assertStatus(staleRefresh, 401, 'T2-F15B-03 prior refresh token revoked after password reset');
  });

  it('T2-F15B-04: Reset password with <8 char password returns 400 and preserves existing password', async () => {
    const payload = buildUserPayload('buyer');
    const reg = await registerUser(payload);
    assertStatus(reg, 201, 'T2-F15B-04 register');

    const forgotRes = await apiRequest<JsonRecord>('POST', '/api/auth/forgot-password', {
      body: { email: payload.email },
    });
    assertStatus(forgotRes, 200, 'T2-F15B-04 forgot-password');
    const token =
      readStr(forgotRes.data, 'debugResetToken', 'resetToken', 'token') ?? 'fallback-token';

    const weakReset = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token, newPassword: 'short' },
    });
    assertStatus(weakReset, 400, 'T2-F15B-04 weak password rejected');

    const loginExisting = await loginUser(String(payload.email), String(payload.password));
    assertStatus(loginExisting, 200, 'T2-F15B-04 original password still works');
  });

  it('T2-F15B-05: Verify-email rejects invalid or reused token (400) and unauthenticated resend-verification returns 401', async () => {
    const verifyInvalid = await apiRequest<JsonRecord>('POST', '/api/auth/verify-email', {
      body: { token: 'bogus-email-verify-token' },
    });
    assertStatus(verifyInvalid, [400, 401], 'T2-F15B-05 invalid verify token');

    const unauthResend = await apiRequest<JsonRecord>('POST', '/api/auth/resend-verification');
    assertStatus(unauthResend, 401, 'T2-F15B-05 unauth resend-verification');

    const session = await registerAndLoginWithCookies(buildUserPayload('tenant'));
    const resendRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/resend-verification',
      session.cookies,
    );
    assertStatus(resendRes, 200, 'T2-F15B-05 resend verification');
    const verifyToken = extractActionToken(resendRes.data);
    assert.ok(verifyToken, 'Expected debugVerifyToken in test mode');

    const verifyOk = await apiRequest<JsonRecord>('POST', '/api/auth/verify-email', {
      body: { token: verifyToken },
    });
    assertStatus(verifyOk, 200, 'T2-F15B-05 first verify-email succeeds');

    const verifyReuse = await apiRequest<JsonRecord>('POST', '/api/auth/verify-email', {
      body: { token: verifyToken },
    });
    assertStatus(verifyReuse, 400, 'T2-F15B-05 consumed verify-email token reuse must return 400');
  });

  // =========================================================================
  // F-16 Boundaries: Supabase OAuth Sync & Zero-Broker / Prod Guard
  // =========================================================================
  it('T2-F16-01: POST /api/auth/supabase rejects broker, agent, realtor, admin roles and isBroker=true with 403', async () => {
    for (const forbiddenRole of ['broker', 'agent', 'realtor', 'admin']) {
      const res = await apiRequest<JsonRecord>('POST', '/api/auth/supabase', {
        body: buildSupabaseFallbackBody({ role: forbiddenRole }),
      });
      assertStatus(res, 403, `T2-F16-01 forbidden role ${forbiddenRole}`);
    }

    const brokerFlagRes = await apiRequest<JsonRecord>('POST', '/api/auth/supabase', {
      body: buildSupabaseFallbackBody({ role: 'owner', isBroker: true }),
    });
    assertStatus(brokerFlagRes, 403, 'T2-F16-01 isBroker=true rejected');
  });

  it('T2-F16-02: POST /api/auth/supabase rejects devFallbackProfile when NODE_ENV=production', async () => {
    const { env } = await import('../../server/src/config/env.ts');
    const rootDir = path.resolve(import.meta.dirname, '../..');
    const fallbackBody = JSON.stringify(
      buildSupabaseFallbackBody({ role: 'buyer', includeContact: true }),
    );

    const script = `
      import assert from 'node:assert/strict';
      const { createApp } = await import('./server/src/app.ts');
      const { pool, closePool } = await import('./server/src/db/pool.ts');
      const app = createApp();
      const server = await new Promise((resolve, reject) => {
        const s = app.listen(0, '127.0.0.1');
        s.once('listening', () => resolve(s));
        s.once('error', reject);
      });
      try {
        const { port } = server.address();
        const res = await fetch('http://127.0.0.1:' + port + '/api/auth/supabase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: ${JSON.stringify(fallbackBody)},
        });
        console.log('PROD_SUPABASE_STATUS=' + res.status);
        assert.ok(res.status === 401 || res.status === 403, 'Expected 401 or 403, got ' + res.status);
      } finally {
        server.closeAllConnections?.();
        await new Promise((r) => server.close(r));
        await closePool(pool);
      }
    `;

    const child = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', script],
      {
        cwd: rootDir,
        encoding: 'utf8',
        env: {
          ...process.env,
          NODE_ENV: 'production',
          DATABASE_URL: env.testDatabaseUrl,
          TEST_DATABASE_URL: env.testDatabaseUrl,
          AUTH_SECRET: 'prod-e2e-strong-secret-key-at-least-32-chars',
          SUPABASE_URL: '',
          SUPABASE_ANON_KEY: '',
          SUPABASE_SERVICE_ROLE_KEY: '',
        },
      },
    );

    assert.equal(
      child.status,
      0,
      `Expected devFallbackProfile rejection (401/403) in production. stdout=${child.stdout} stderr=${child.stderr}`,
    );
  });

  it('T2-F16-03: POST /api/auth/supabase without devFallbackProfile and invalid accessToken returns 400/401', async () => {
    const missingToken = await apiRequest<JsonRecord>('POST', '/api/auth/supabase', {
      body: { role: 'buyer' },
    });
    assertStatus(missingToken, [400, 401], 'T2-F16-03 missing accessToken');

    const badToken = await apiRequest<JsonRecord>('POST', '/api/auth/supabase', {
      body: { accessToken: 'not-a-valid-supabase-jwt', role: 'buyer' },
    });
    assertStatus(badToken, [400, 401], 'T2-F16-03 invalid accessToken');
  });

  it('T2-F16-04: PATCH /api/auth/profile rejects escalation to admin/broker or isBroker=true with 403', async () => {
    const jar = createCookieJar();
    const authRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
      body: buildSupabaseFallbackBody({ role: 'buyer', includeContact: true }),
    });
    assertStatus(authRes, 200, 'T2-F16-04 setup');

    for (const attempt of [
      { role: 'admin' },
      { role: 'broker' },
      { isBroker: true },
    ]) {
      const res = await apiRequestWithCookies<JsonRecord>('PATCH', '/api/auth/profile', jar, {
        body: attempt,
      });
      assertStatus(res, 403, `T2-F16-04 escalate ${JSON.stringify(attempt)}`);
    }

    const meRes = await apiRequestWithCookies<JsonRecord>('GET', '/api/auth/me', jar);
    assertStatus(meRes, 200, 'T2-F16-04 /me unchanged');
    assert.equal(readStr(unwrapEntity(meRes.data, ['user', 'data']), 'role'), 'buyer');
  });

  it('T2-F16-05: PATCH /api/auth/profile unauthenticated returns 401; invalid phone or empty fullName returns 400', async () => {
    const unauth = await apiRequest<JsonRecord>('PATCH', '/api/auth/profile', {
      body: { city: 'Pune' },
    });
    assertStatus(unauth, 401, 'T2-F16-05 unauthenticated');

    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const badName = await apiRequest<JsonRecord>('PATCH', '/api/auth/profile', {
      token: buyer.token,
      body: { fullName: '' },
    });
    assertStatus(badName, 400, 'T2-F16-05 empty fullName');

    const badPhone = await apiRequest<JsonRecord>('PATCH', '/api/auth/profile', {
      token: buyer.token,
      body: { phone: '12' },
    });
    assertStatus(badPhone, 400, 'T2-F16-05 invalid short phone');
  });

  // =========================================================================
  // F-17 Boundaries: File Upload Limits, MIME Validation & RBAC
  // =========================================================================
  it('T2-F17-01: POST /api/uploads rejects file >10MB with 400 or 413', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const res = await apiUploadFile<JsonRecord>('/api/uploads', {
      token: owner.token,
      filename: 'oversized-photo.jpg',
      mimeType: 'image/jpeg',
      buffer: createOversizedJpeg(),
      fields: { mediaType: 'photo' },
    });
    assertStatus(res, [400, 413], 'T2-F17-01 >10MB upload rejected');
  });

  it('T2-F17-02: POST /api/uploads rejects HTML, SVG, EXE MIME/extensions and invalid mediaType', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    const htmlRes = await apiUploadFile<JsonRecord>('/api/uploads', {
      token: owner.token,
      filename: 'payload.html',
      mimeType: 'text/html',
      buffer: createInvalidHtml(),
      fields: { mediaType: 'photo' },
    });
    assertStatus(htmlRes, [400, 415], 'T2-F17-02 HTML rejected');

    const svgRes = await apiUploadFile<JsonRecord>('/api/uploads', {
      token: owner.token,
      filename: 'xss.svg',
      mimeType: 'image/svg+xml',
      buffer: createInvalidSvg(),
      fields: { mediaType: 'photo' },
    });
    assertStatus(svgRes, [400, 415], 'T2-F17-02 SVG rejected');

    const exeRes = await apiUploadFile<JsonRecord>('/api/uploads', {
      token: owner.token,
      filename: 'malware.exe',
      mimeType: 'application/x-msdownload',
      buffer: Buffer.from('MZ\x90\x00', 'binary'),
      fields: { mediaType: 'ownership_proof' },
    });
    assertStatus(exeRes, [400, 415], 'T2-F17-02 EXE rejected');

    const badTypeRes = await apiUploadFile<JsonRecord>('/api/uploads', {
      token: owner.token,
      filename: 'bad.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      fields: { mediaType: 'broker_commission_slip' },
    });
    assertStatus(badTypeRes, 400, 'T2-F17-02 invalid mediaType rejected');
  });

  it('T2-F17-03: Unauthenticated upload, delete, and private proof GET all return 401', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const proof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(proof.res, 201, 'T2-F17-03 seed proof');

    const unauthPost = await apiUploadFile<JsonRecord>('/api/uploads', {
      filename: 'anon.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
      fields: { mediaType: 'ownership_proof' },
    });
    assertStatus(unauthPost, 401, 'T2-F17-03 unauth POST /api/uploads');

    const unauthGet = await apiRequestRaw('GET', `/api/uploads/${proof.id}`);
    assert.equal(unauthGet.status, 401, 'T2-F17-03 unauth GET private proof');

    const unauthDel = await apiRequest<JsonRecord>('DELETE', `/api/uploads/${proof.id}`);
    assertStatus(unauthDel, 401, 'T2-F17-03 unauth DELETE');
  });

  it('T2-F17-04: Non-owner buyer cannot read private ownership_proof or pending listing photo', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));

    const photo = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'jpeg' });
    const proof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(photo.res, 201, 'T2-F17-04 photo');
    assertStatus(proof.res, 201, 'T2-F17-04 proof');

    await createSaleListing(owner.token, { mediaIds: [photo.id, proof.id] });

    const buyerProof = await apiRequestRaw('GET', `/api/uploads/${proof.id}`, {
      token: buyer.token,
    });
    assert.ok(
      buyerProof.status === 403 || buyerProof.status === 404,
      `Buyer reading owner proof must be 403/404, got ${buyerProof.status}`,
    );

    const pendingPhoto = await apiRequestRaw('GET', `/api/uploads/${photo.id}`, {
      token: buyer.token,
    });
    assert.ok(
      pendingPhoto.status === 401 || pendingPhoto.status === 403 || pendingPhoto.status === 404,
      `Pending listing photo must not be exposed to buyer, got ${pendingPhoto.status}`,
    );
  });

  it('T2-F17-05: Owner B cannot delete Owner A upload or attach Owner A mediaIds to Owner B listing', async () => {
    const ownerA = await registerAndLogin(buildUserPayload('owner'));
    const ownerB = await registerAndLogin(buildUserPayload('owner'));

    const mediaA = await uploadTestMedia({ token: ownerA.token }, { mediaType: 'photo', kind: 'png' });
    assertStatus(mediaA.res, 201, 'T2-F17-05 ownerA upload');

    const delByB = await apiRequest<JsonRecord>('DELETE', `/api/uploads/${mediaA.id}`, {
      token: ownerB.token,
    });
    assertStatus(delByB, 403, 'T2-F17-05 cross-owner delete');

    const { payload: hijackPayload } = buildSalePayload({
      title: `Hijack attempt ${uniqueId('hj')}`,
      mediaIds: [mediaA.id],
    });
    const linkRes = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: ownerB.token,
      body: hijackPayload,
    });
    assertStatus(linkRes, [400, 403], 'T2-F17-05 cross-owner mediaIds rejected');
  });

  // =========================================================================
  // F-18 Boundaries: Automated Govt Verification Edge Cases
  // =========================================================================
  it('T2-F18-01: Pre-approval gate invariant — passed auto-check NEVER makes listing approved or public', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token, {
      city: 'Pune',
      area: 'Hinjewadi',
      documentNumber: 'MH-PUN-DEED-2025-774120',
      ownershipProofType: 'sale_deed',
      ownershipProofRef: 'SRO-PUN-2025-55210',
      addressProofRef: 'MSEDCL-PUN-9988112',
    });

    const autoRes = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(autoRes, 200, 'T2-F18-01 auto-verify');
    const verification = unwrapEntity(autoRes.data, ['verification', 'data']);
    assert.equal(readStr(verification, 'status'), 'passed');

    const publicRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(publicRes, 404, 'T2-F18-01 public GET must remain 404 before admin approval');
  });

  it('T2-F18-02: Non-admin (owner, buyer, tenant) and unauthenticated callers rejected from auto-verify', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const sale = await createSaleListing(owner.token);

    const unauth = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
    );
    assertStatus(unauth, 401, 'T2-F18-02 unauth auto-verify');

    for (const [label, tok] of [
      ['owner', owner.token],
      ['buyer', buyer.token],
      ['tenant', tenant.token],
    ] as const) {
      const res = await apiRequest<JsonRecord>(
        'POST',
        `/api/admin/listings/sale/${sale.id}/auto-verify`,
        { token: tok },
      );
      assertStatus(res, 403, `T2-F18-02 ${label} auto-verify`);
    }
  });

  it('T2-F18-03: Placeholder or malformed document numbers yield needs_review or failed with checks[] details', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token, {
      documentNumber: 'TEST-000',
      ownershipProofRef: 'FAKE-000',
      addressProofRef: 'TBD-000',
    });

    const autoRes = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(autoRes, 200, 'T2-F18-03 auto-verify weak proof');
    const verification = unwrapEntity(autoRes.data, ['verification', 'data']);
    const status = readStr(verification, 'status');
    assert.ok(
      status === 'needs_review' || status === 'failed',
      `Expected needs_review or failed for placeholder doc, got ${String(status)}`,
    );
    assert.ok(Array.isArray(verification.checks) && verification.checks.length > 0);
  });

  it('T2-F18-04: POST /api/admin/listings/:kind/:id/auto-verify rejects invalid kind or non-existent UUID cleanly', async () => {
    const admin = await getAdminToken();
    const badKind = await apiRequest<JsonRecord>(
      'POST',
      '/api/admin/listings/villa/00000000-0000-4000-8000-000000000099/auto-verify',
      { token: admin.token },
    );
    assertStatus(badKind, 400, 'T2-F18-04 invalid kind');

    const missingId = await apiRequest<JsonRecord>(
      'POST',
      '/api/admin/listings/sale/00000000-0000-4000-8000-999999999999/auto-verify',
      { token: admin.token },
    );
    assertStatus(missingId, 404, 'T2-F18-04 non-existent UUID');
  });

  it('T2-F18-05: Toggling isActive=false keeps approved status, while editing price/proof resets to pending & re-verifies', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const toggleRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { isActive: false },
      },
    );
    assertStatus(toggleRes, 200, 'T2-F18-05 toggle isActive=false');
    assert.equal(
      readVerificationStatus(unwrapEntity(toggleRes.data, ['sale', 'listing', 'data'])),
      'approved',
    );

    const editRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { askingPrice: 9100000, isActive: true },
      },
    );
    assertStatus(editRes, 200, 'T2-F18-05 edit price');
    assert.equal(
      readVerificationStatus(unwrapEntity(editRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );
  });

  // =========================================================================
  // F-19 Boundaries: Notifications RBAC, Validation & Fallback Resilience
  // =========================================================================
  it('T2-F19-01: Unauthenticated requests to /api/notifications* return 401', async () => {
    const listRes = await apiRequest<JsonRecord>('GET', '/api/notifications');
    assertStatus(listRes, 401, 'T2-F19-01 unauth GET /notifications');

    const readOne = await apiRequest<JsonRecord>(
      'PATCH',
      '/api/notifications/00000000-0000-4000-8000-000000000001/read',
    );
    assertStatus(readOne, 401, 'T2-F19-01 unauth PATCH /:id/read');

    const readAll = await apiRequest<JsonRecord>('POST', '/api/notifications/read-all');
    assertStatus(readAll, 401, 'T2-F19-01 unauth POST /read-all');
  });

  it('T2-F19-02: User B cannot mark User A notification read (403/404) and leaves readAt=null', async () => {
    const ownerA = await registerAndLogin(buildUserPayload('owner'));
    const userB = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    await createAndApproveSale(ownerA.token, admin.token);

    const aNotifs = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: ownerA.token,
    });
    assertStatus(aNotifs, 200, 'T2-F19-02 ownerA notifications');
    const firstNotif = unwrapList(aNotifs.data, ['notifications', 'items'])[0];
    const notifId = readId(firstNotif);

    const attack = await apiRequest<JsonRecord>('PATCH', `/api/notifications/${notifId}/read`, {
      token: userB.token,
    });
    assertStatus(attack, [403, 404], 'T2-F19-02 cross-user read blocked');

    const verifyAfter = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: ownerA.token,
    });
    const stillUnread = unwrapList(verifyAfter.data, ['notifications', 'items']).find(
      (n) => readId(n) === notifId,
    );
    assert.ok(stillUnread);
    assert.equal(stillUnread.readAt ?? stillUnread.read_at ?? null, null);
  });

  it('T2-F19-03: Malformed or non-existent notification ID returns 400/404, never 500', async () => {
    const user = await registerAndLogin(buildUserPayload('buyer'));

    const badUuid = await apiRequest<JsonRecord>('PATCH', '/api/notifications/not-a-uuid/read', {
      token: user.token,
    });
    assertNoServerError(badUuid, 'T2-F19-03 bad UUID');
    assertStatus(badUuid, [400, 404], 'T2-F19-03 bad UUID');

    const missingUuid = await apiRequest<JsonRecord>(
      'PATCH',
      '/api/notifications/00000000-0000-4000-8000-999999999999/read',
      { token: user.token },
    );
    assertStatus(missingUuid, 404, 'T2-F19-03 missing UUID');
  });

  it('T2-F19-04: POST /api/notifications/read-all on empty unread queue returns 200 updatedCount=0', async () => {
    const freshUser = await registerAndLogin(buildUserPayload('buyer'));
    const res = await apiRequest<JsonRecord>('POST', '/api/notifications/read-all', {
      token: freshUser.token,
    });
    assertStatus(res, 200, 'T2-F19-04 read-all empty');
    assert.equal(readNum(res.data, 'updatedCount'), 0);
  });

  it('T2-F19-05: Missing Email/SMS provider keys use dev fallback cleanly without failing approval or inquiry', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();

    const sale = await createSaleListing(owner.token);
    const approveRes = await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved');
    assertStatus(approveRes, 200, 'T2-F19-05 approval succeeds without email/SMS keys');

    const inqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(inqRes, 201, 'T2-F19-05 inquiry succeeds without email/SMS keys');
  });

  // =========================================================================
  // F-20 Boundaries: Coordinate Bounds & BBox Filtering Edge Cases
  // =========================================================================
  it('T2-F20-01: Out-of-range latitude/longitude in PATCH /api/owner/listings/:kind/:id returns 400', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const sale = await createSaleListing(owner.token);

    for (const coords of [
      { latitude: 91, longitude: 77.5 },
      { latitude: -91, longitude: 77.5 },
      { latitude: 12.9, longitude: 181 },
      { latitude: 12.9, longitude: -181 },
    ]) {
      const res = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${sale.id}`, {
        token: owner.token,
        body: coords,
      });
      assertStatus(res, 400, `T2-F20-01 out-of-range ${JSON.stringify(coords)}`);
    }
  });

  it('T2-F20-02: Disjoint bounding box returns 200 with 0 items for sales and rentals', async () => {
    const salesRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minLat: 0.1, maxLat: 0.5, minLng: 0.1, maxLng: 0.5 },
    });
    assertStatus(salesRes, 200, 'T2-F20-02 disjoint sales bbox');
    assert.equal(unwrapList(salesRes.data, ['items', 'sales']).length, 0);

    const rentalsRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { minLat: 0.1, maxLat: 0.5, minLng: 0.1, maxLng: 0.5 },
    });
    assertStatus(rentalsRes, 200, 'T2-F20-02 disjoint rentals bbox');
    assert.equal(unwrapList(rentalsRes.data, ['items', 'rentals']).length, 0);
  });

  it('T2-F20-03: Listings with null coordinates appear in normal search and are excluded from bbox search', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const tag = uniqueId('nullcoord');

    const unpinned = await createAndApproveSale(owner.token, admin.token, {
      title: `Unpinned Sale ${tag}`,
      city: 'Bengaluru',
      area: 'Jayanagar',
      latitude: null,
      longitude: null,
    });

    const normalRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: tag },
    });
    assertStatus(normalRes, 200, 'T2-F20-03 normal search');
    assert.ok(
      unwrapList(normalRes.data, ['items']).some((i) => readId(i) === unpinned.id),
      'Unpinned approved listing should appear in non-bbox search',
    );

    const bboxRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: tag, minLat: 12.0, maxLat: 14.0, minLng: 76.5, maxLng: 78.5 },
    });
    assertStatus(bboxRes, 200, 'T2-F20-03 bbox search');
    assert.ok(
      !unwrapList(bboxRes.data, ['items']).some((i) => readId(i) === unpinned.id),
      'Unpinned listing with null coordinates must be excluded from bbox search',
    );
  });

  it('T2-F20-04: Malformed, inverted, or partial bbox queries and mismatched coordinate PATCH never trigger 500', async () => {
    const nonNumeric = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minLat: 'not-a-number', maxLat: 13.5, minLng: 77.0, maxLng: 78.0 },
    });
    assertNoServerError(nonNumeric, 'T2-F20-04 non-numeric bbox');
    assertStatus(nonNumeric, [200, 400], 'T2-F20-04 non-numeric bbox');

    const inverted = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { minLat: 20.0, maxLat: 10.0, minLng: 77.0, maxLng: 78.0 },
    });
    assertNoServerError(inverted, 'T2-F20-04 inverted bbox');
    assertStatus(inverted, [200, 400], 'T2-F20-04 inverted bbox');
    if (inverted.status === 200) {
      assert.equal(unwrapList(inverted.data, ['items']).length, 0);
    }

    const partialBboxSales = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minLat: 12.5 },
    });
    assertNoServerError(partialBboxSales, 'T2-F20-04 partial bbox sales');
    assertStatus(partialBboxSales, [200, 400], 'T2-F20-04 partial bbox sales');

    const partialBboxRentals = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { minLng: 77.0, maxLng: 78.0 },
    });
    assertNoServerError(partialBboxRentals, 'T2-F20-04 partial bbox rentals');
    assertStatus(partialBboxRentals, [200, 400], 'T2-F20-04 partial bbox rentals');

    const owner = await registerAndLogin(buildUserPayload('owner'));
    const sale = await createSaleListing(owner.token);

    const latOnlyPatch = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${sale.id}`, {
      token: owner.token,
      body: { latitude: 12.9716 },
    });
    assertNoServerError(latOnlyPatch, 'T2-F20-04 lat-only PATCH');
    assertStatus(latOnlyPatch, [200, 400], 'T2-F20-04 lat-only PATCH');

    const mismatchedCoordsPatch = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { latitude: 12.9716, longitude: 'not-a-longitude' },
      },
    );
    assertNoServerError(mismatchedCoordsPatch, 'T2-F20-04 mismatched coords PATCH');
    assertStatus(mismatchedCoordsPatch, 400, 'T2-F20-04 invalid longitude rejected with 400');
  });

  it('T2-F20-05: Exact inclusive bbox boundary (lat === minLat, lng === maxLng) includes listing', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const tag = uniqueId('edgebbox');

    const sale = await createAndApproveSale(owner.token, admin.token, {
      title: `Boundary Pin ${tag}`,
      city: 'Chennai',
      area: 'Velachery',
      latitude: 12.9815,
      longitude: 80.218,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: {
        q: tag,
        minLat: 12.9815,
        maxLat: 13.05,
        minLng: 80.1,
        maxLng: 80.218,
      },
    });
    assertStatus(res, 200, 'T2-F20-05 inclusive bbox edge');
    assert.ok(
      unwrapList(res.data, ['items']).some((i) => readId(i) === sale.id),
      'Listing on exact bbox boundary should be included',
    );
  });
});
