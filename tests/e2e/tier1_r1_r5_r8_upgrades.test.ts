import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  apiRequest,
  apiRequestRaw,
  apiRequestWithCookies,
  asRecord,
  createCookieJar,
  getAdminToken,
  loginUser,
  readBool,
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
  buildProofBundle,
  buildSalePayload,
  buildSupabaseFallbackBody,
  buildUserPayload,
  buildVisitRequestPayload,
  createAndApproveRental,
  createAndApproveSale,
  createRentalListing,
  createSaleListing,
  createTinyJpeg,
  createTinyPdf,
  uploadTestMedia,
} from './helpers/fixtures.ts';
import {
  assertHelmetHeaders,
  assertSetCookie,
  assertStatus,
} from './helpers/assertions.ts';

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
  if (direct && direct.length > 0) {
    return direct;
  }
  const link = readStr(data, 'resetUrl', 'resetLink', 'verifyUrl', 'verificationUrl', 'devResetUrl');
  if (link) {
    try {
      const url = new URL(link, 'http://127.0.0.1');
      const qp = url.searchParams.get('token');
      if (qp && qp.length > 0) return qp;
    } catch {
      const match = link.match(/[?&]token=([^&]+)/);
      if (match?.[1]) return decodeURIComponent(match[1]);
    }
  }
  return undefined;
}

describe('Tier 1 — R1–R5 & R8 Upgrade Contracts (F-15..F-20)', () => {
  // =========================================================================
  // F-15: Security Middleware & Production Gating (Feature #3)
  // =========================================================================
  it('T1-F15-01: GET /api/health returns 200, brokerMode=disabled, and Helmet security headers', async () => {
    const res = await apiRequest<JsonRecord>('GET', '/api/health');
    assertStatus(res, 200, 'T1-F15-01 /api/health');
    assert.equal(readStr(res.data, 'status'), 'ok');
    assert.equal(readStr(res.data, 'brokerMode'), 'disabled');
    assertHelmetHeaders(res.headers);
  });

  it('T1-F15-02: Normal sequential auth traffic under rate-limit threshold succeeds without 429', async () => {
    const payload = buildUserPayload('buyer');
    const reg = await registerUser(payload);
    assertStatus(reg, 201, 'T1-F15-02 register');

    for (let i = 0; i < 2; i += 1) {
      const login = await loginUser(String(payload.email), String(payload.password));
      assertStatus(login, 200, `T1-F15-02 login #${i + 1}`);
      const token = readStr(login.data, 'token', 'accessToken');
      assert.ok(token);
      const me = await apiRequest<JsonRecord>('GET', '/api/auth/me', { token });
      assertStatus(me, 200, `T1-F15-02 /me #${i + 1}`);
    }
  });

  it('T1-F15-03: Cookie-parser authenticates GET /api/auth/me via de_access_token cookie without Bearer header', async () => {
    const session = await registerAndLoginWithCookies(buildUserPayload('buyer'));
    const accessCookie = session.cookies.get('de_access_token');
    assert.ok(accessCookie && accessCookie.length > 0, 'Expected de_access_token cookie');

    const meRes = await apiRequest<JsonRecord>('GET', '/api/auth/me', {
      cookies: { de_access_token: accessCookie },
    });
    assertStatus(meRes, 200, 'T1-F15-03 cookie-only /api/auth/me');
    const user = unwrapEntity(meRes.data, ['user', 'data']);
    assert.equal(readStr(user, 'email')?.toLowerCase(), session.email.toLowerCase());
  });

  it('T1-F15-04: NODE_ENV=production fails fast when AUTH_SECRET is empty or missing', async () => {
    const { env } = await import('../../server/src/config/env.ts');
    const rootDir = path.resolve(import.meta.dirname, '../..');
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
          AUTH_SECRET: '',
        },
      },
    );

    assert.notEqual(
      child.status,
      0,
      `Expected non-zero exit when NODE_ENV=production and AUTH_SECRET is empty. stdout=${child.stdout} stderr=${child.stderr}`,
    );
    const combined = `${child.stdout ?? ''}\n${child.stderr ?? ''}`;
    assert.match(combined, /AUTH_SECRET|secret|production/i);
  });

  it('T1-F15-05: Production seeding gate refuses or skips demo seed credentials in NODE_ENV=production', async () => {
    const { env } = await import('../../server/src/config/env.ts');
    const { createPool } = await import('../../server/src/db/pool.ts');
    const { runMigrations } = await import('../../server/src/db/migrate.ts');
    const rootDir = path.resolve(import.meta.dirname, '../..');
    const schemaName = 'e2e_prod_seed_probe';

    const testPool = createPool(env.testDatabaseUrl);
    try {
      const dbCheck = await testPool.query<{ current_database: string }>(
        'SELECT current_database()',
      );
      const dbName = dbCheck.rows[0]?.current_database ?? '';
      assert.ok(dbName.endsWith('_test'), `Refusing non-test DB ${dbName}`);

      await testPool.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await testPool.query(`CREATE SCHEMA ${schemaName}`);

      const scopedPool = createPool(env.testDatabaseUrl);
      try {
        await scopedPool.query(`SET search_path TO ${schemaName}`);
        await runMigrations(scopedPool);
      } finally {
        await scopedPool.end();
      }

      const child = spawnSync(
        process.execPath,
        [
          '--experimental-strip-types',
          '--input-type=module',
          '-e',
          `import { createPool } from './server/src/db/pool.ts';
           import { seedDatabase } from './server/src/db/seed.ts';
           const p = createPool(process.env.DATABASE_URL);
           try {
             await p.query('SET search_path TO ${schemaName}');
             await seedDatabase(p);
           } finally {
             await p.end();
           }`,
        ],
        {
          cwd: rootDir,
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_ENV: 'production',
            DATABASE_URL: env.testDatabaseUrl,
            TEST_DATABASE_URL: env.testDatabaseUrl,
            AUTH_SECRET: 'prod-e2e-strong-secret-key-at-least-32-chars',
          },
        },
      );

      const countRes = await testPool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM ${schemaName}.users`,
      );
      const insertedUsers = Number(countRes.rows[0]?.count ?? 0);
      assert.equal(
        insertedUsers,
        0,
        `Expected 0 demo users seeded in production mode, found ${insertedUsers}. stdout=${child.stdout} stderr=${child.stderr}`,
      );
      if (child.status !== 0) {
        assert.match(
          `${child.stdout}\n${child.stderr}`,
          /prod|demo|seed|refus|skip/i,
          'Production seed refusal should emit clear error',
        );
      }
    } finally {
      await testPool.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`).catch(() => {});
      await testPool.end();
    }
  });

  // =========================================================================
  // F-15B: HTTP-Only Cookie Auth, Refresh, Logout, Reset & Email Verify (#4)
  // =========================================================================
  it('T1-F15B-01: Register and login set HttpOnly SameSite=Lax de_access_token & de_refresh_token cookies', async () => {
    const payload = buildUserPayload('buyer');
    const jar = createCookieJar();

    const regRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/register', jar, {
      body: payload,
    });
    assertStatus(regRes, 201, 'T1-F15B-01 register');
    assertSetCookie(regRes.headers, 'de_access_token', {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });
    assertSetCookie(regRes.headers, 'de_refresh_token', {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/api/auth',
    });

    const loginJar = createCookieJar();
    const loginRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/login', loginJar, {
      body: { email: payload.email, password: payload.password },
    });
    assertStatus(loginRes, 200, 'T1-F15B-01 login');
    assertSetCookie(loginRes.headers, 'de_access_token', {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });
    assertSetCookie(loginRes.headers, 'de_refresh_token', {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/api/auth',
    });

    const meRes = await apiRequestWithCookies<JsonRecord>('GET', '/api/auth/me', loginJar);
    assertStatus(meRes, 200, 'T1-F15B-01 cookie /api/auth/me');
    const user = unwrapEntity(meRes.data, ['user', 'data']);
    assert.equal(readStr(user, 'email')?.toLowerCase(), String(payload.email).toLowerCase());
  });

  it('T1-F15B-02: POST /api/auth/refresh rotates refresh token and issues fresh de_access_token', async () => {
    const session = await registerAndLoginWithCookies(buildUserPayload('owner'));
    const originalRefresh = session.cookies.get('de_refresh_token');
    assert.ok(originalRefresh, 'Expected initial de_refresh_token');

    const refreshRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/refresh',
      session.cookies,
    );
    assertStatus(refreshRes, 200, 'T1-F15B-02 refresh');
    const refreshedUser = unwrapEntity(refreshRes.data, ['user', 'data']);
    assert.equal(readStr(refreshedUser, 'id'), session.id);

    const newAccess = assertSetCookie(refreshRes.headers, 'de_access_token', {
      httpOnly: true,
      path: '/',
    });
    const newRefresh = assertSetCookie(refreshRes.headers, 'de_refresh_token', {
      httpOnly: true,
      path: '/api/auth',
    });
    assert.notEqual(newRefresh, originalRefresh, 'Refresh token must rotate on /refresh');
    assert.ok(newAccess.length > 0);

    const meRes = await apiRequestWithCookies<JsonRecord>('GET', '/api/auth/me', session.cookies);
    assertStatus(meRes, 200, 'T1-F15B-02 /api/auth/me with rotated cookie');
  });

  it('T1-F15B-03: POST /api/auth/logout clears cookies and revokes refresh token in DB', async () => {
    const session = await registerAndLoginWithCookies(buildUserPayload('buyer'));
    const savedRefresh = session.cookies.get('de_refresh_token');
    assert.ok(savedRefresh, 'Expected de_refresh_token before logout');

    const logoutRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/logout',
      session.cookies,
    );
    assertStatus(logoutRes, 200, 'T1-F15B-03 logout');
    assert.equal(readBool(logoutRes.data, 'ok'), true);
    assertSetCookie(logoutRes.headers, 'de_access_token', { cleared: true });
    assertSetCookie(logoutRes.headers, 'de_refresh_token', { cleared: true });

    const reuseRes = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_refresh_token: savedRefresh },
    });
    assertStatus(reuseRes, 401, 'T1-F15B-03 refresh after logout must be rejected');
  });

  it('T1-F15B-04: Forgot-password + reset-password updates password and invalidates old password', async () => {
    const payload = buildUserPayload('buyer');
    const oldPassword = String(payload.password);
    const newPassword = `UpdatedPass@${uniqueId('pw')}9`;
    const reg = await registerUser(payload);
    assertStatus(reg, 201, 'T1-F15B-04 register');

    const forgotRes = await apiRequest<JsonRecord>('POST', '/api/auth/forgot-password', {
      body: { email: payload.email },
    });
    assertStatus(forgotRes, 200, 'T1-F15B-04 forgot-password');
    assert.equal(readBool(forgotRes.data, 'ok'), true);
    const resetToken = extractActionToken(forgotRes.data);
    assert.ok(resetToken, `Expected test-mode reset token in ${forgotRes.rawText}`);

    const resetRes = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token: resetToken, newPassword },
    });
    assertStatus(resetRes, 200, 'T1-F15B-04 reset-password');

    const oldLogin = await loginUser(String(payload.email), oldPassword);
    assertStatus(oldLogin, 401, 'T1-F15B-04 old password should fail');

    const newLogin = await loginUser(String(payload.email), newPassword);
    assertStatus(newLogin, 200, 'T1-F15B-04 new password should succeed');
  });

  it('T1-F15B-05: Resend-verification + verify-email marks emailVerified=true on /api/auth/me', async () => {
    const session = await registerAndLogin(buildUserPayload('owner'));

    const resendRes = await apiRequest<JsonRecord>('POST', '/api/auth/resend-verification', {
      token: session.token,
    });
    assertStatus(resendRes, 200, 'T1-F15B-05 resend-verification');
    const verifyToken = extractActionToken(resendRes.data);
    assert.ok(verifyToken, `Expected test-mode verification token in ${resendRes.rawText}`);

    const verifyRes = await apiRequest<JsonRecord>('POST', '/api/auth/verify-email', {
      body: { token: verifyToken },
    });
    assertStatus(verifyRes, 200, 'T1-F15B-05 verify-email');

    const meRes = await apiRequest<JsonRecord>('GET', '/api/auth/me', {
      token: session.token,
    });
    assertStatus(meRes, 200, 'T1-F15B-05 /api/auth/me');
    const user = unwrapEntity(meRes.data, ['user', 'data']);
    assert.equal(readBool(user, 'emailVerified', 'email_verified'), true);
  });

  // =========================================================================
  // F-16: Supabase Google OAuth Backend Sync & Profile Completion (#5)
  // =========================================================================
  it('T1-F16-01: POST /api/auth/supabase with devFallbackProfile (buyer + contact) sets cookies & needsProfileCompletion=false', async () => {
    const jar = createCookieJar();
    const body = buildSupabaseFallbackBody({ role: 'buyer', includeContact: true });

    const res = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
      body,
    });
    assertStatus(res, 200, 'T1-F16-01 supabase buyer login');
    assert.equal(readBool(res.data, 'needsProfileCompletion'), false);
    const user = unwrapEntity(res.data, ['user', 'data']);
    assert.equal(readStr(user, 'role'), 'buyer');
    assert.equal(readBool(user, 'isBroker', 'is_broker'), false);
    assertSetCookie(res.headers, 'de_access_token', { httpOnly: true });
  });

  it('T1-F16-02: POST /api/auth/supabase without phone/city returns needsProfileCompletion=true and phone=null', async () => {
    const jar = createCookieJar();
    const body = buildSupabaseFallbackBody({ role: 'buyer', includeContact: false });

    const res = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
      body,
    });
    assertStatus(res, 200, 'T1-F16-02 supabase missing contact');
    assert.equal(readBool(res.data, 'needsProfileCompletion'), true);
    const user = unwrapEntity(res.data, ['user', 'data']);
    assert.equal(user.phone ?? null, null);
  });

  it('T1-F16-03: PATCH /api/auth/profile updates contact info and switches buyer->owner enabling listing submit', async () => {
    const jar = createCookieJar();
    const supaRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
      body: buildSupabaseFallbackBody({ role: 'buyer', includeContact: false }),
    });
    assertStatus(supaRes, 200, 'T1-F16-03 initial supabase auth');

    const patchRes = await apiRequestWithCookies<JsonRecord>('PATCH', '/api/auth/profile', jar, {
      body: {
        fullName: 'Updated Google Owner',
        phone: '9876501234',
        city: 'Hyderabad',
        role: 'owner',
      },
    });
    assertStatus(patchRes, 200, 'T1-F16-03 profile patch');
    const patchedUser = unwrapEntity(patchRes.data, ['user', 'data']);
    assert.equal(readStr(patchedUser, 'role'), 'owner');
    assert.equal(readStr(patchedUser, 'city'), 'Hyderabad');
    assert.equal(readStr(patchedUser, 'phone'), '9876501234');

    const meRes = await apiRequestWithCookies<JsonRecord>('GET', '/api/auth/me', jar);
    assertStatus(meRes, 200, 'T1-F16-03 /me after profile patch');
    assert.equal(readStr(unwrapEntity(meRes.data, ['user', 'data']), 'role'), 'owner');

    const { payload } = buildSalePayload({ city: 'Hyderabad', area: 'Gachibowli' });
    const saleRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/sales', jar, {
      body: payload,
    });
    assertStatus(saleRes, 201, 'T1-F16-03 owner can now create sale listing');
  });

  it('T1-F16-04: Re-authenticating via POST /api/auth/supabase syncs same user idempotently and preserves profile', async () => {
    const tag = uniqueId('idem');
    const email = `${tag}@directestate.test`;
    const providerId = `google-sub-${tag}`;

    const jar1 = createCookieJar();
    const first = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar1, {
      body: buildSupabaseFallbackBody({
        role: 'buyer',
        includeContact: true,
        email,
        providerId,
        city: 'Chennai',
      }),
    });
    assertStatus(first, 200, 'T1-F16-04 first login');
    const firstId = readId(unwrapEntity(first.data, ['user', 'data']));

    const patch = await apiRequestWithCookies<JsonRecord>('PATCH', '/api/auth/profile', jar1, {
      body: { role: 'owner', city: 'Pune' },
    });
    assertStatus(patch, 200, 'T1-F16-04 upgrade to owner');

    const jar2 = createCookieJar();
    const second = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar2, {
      body: buildSupabaseFallbackBody({
        email,
        providerId,
        includeContact: false,
      }),
    });
    assertStatus(second, 200, 'T1-F16-04 re-auth');
    const secondUser = unwrapEntity(second.data, ['user', 'data']);
    assert.equal(readId(secondUser), firstId, 'Must not create duplicate user row');
    assert.equal(readStr(secondUser, 'role'), 'owner', 'Must preserve upgraded owner role');
    assert.equal(readStr(secondUser, 'city'), 'Pune', 'Must preserve saved city');
  });

  it('T1-F16-05: POST /api/auth/supabase supports tenant and owner roles with Google/Supabase provider & emailVerified=true', async () => {
    for (const role of ['tenant', 'owner'] as const) {
      const jar = createCookieJar();
      const res = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
        body: buildSupabaseFallbackBody({ role, includeContact: true }),
      });
      assertStatus(res, 200, `T1-F16-05 ${role}`);
      const user = unwrapEntity(res.data, ['user', 'data']);
      assert.equal(readStr(user, 'role'), role);
      assert.equal(readBool(user, 'isBroker', 'is_broker'), false);
      assert.equal(readBool(user, 'emailVerified', 'email_verified'), true);
      const provider = readStr(user, 'authProvider', 'auth_provider');
      assert.ok(
        provider === 'google' || provider === 'supabase' || provider === 'supabase_google',
        `Expected authProvider 'google', 'supabase', or 'supabase_google', got ${String(provider)}`,
      );
    }
  });

  // =========================================================================
  // F-17: Real File Storage & Upload Endpoints (Feature #6)
  // =========================================================================
  it('T1-F17-01: Owner uploads JPEG photo via POST /api/uploads and receives 201 ListingMediaItem', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { res, media, id } = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'photo', kind: 'jpeg' },
    );
    assertStatus(res, 201, 'T1-F17-01 upload JPEG photo');
    assert.ok(id.length > 0);
    assert.equal(readStr(media, 'mediaType', 'media_type'), 'photo');
    assert.equal(readStr(media, 'mimeType', 'mime_type'), 'image/jpeg');
  });

  it('T1-F17-02: Owner uploads PDF ownership_proof and PNG address_proof via POST /api/uploads', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    const own = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(own.res, 201, 'T1-F17-02 upload PDF ownership_proof');
    assert.equal(readStr(own.media, 'mediaType', 'media_type'), 'ownership_proof');
    assert.equal(readStr(own.media, 'mimeType', 'mime_type'), 'application/pdf');

    const addr = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'address_proof', kind: 'png' },
    );
    assertStatus(addr.res, 201, 'T1-F17-02 upload PNG address_proof');
    assert.equal(readStr(addr.media, 'mediaType', 'media_type'), 'address_proof');
    assert.equal(readStr(addr.media, 'mimeType', 'mime_type'), 'image/png');
  });

  it('T1-F17-03: Owner links mediaIds in POST /api/sales and POST /api/rentals and listings expose linked media', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const salePhoto = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'jpeg' });
    const saleDeed = await uploadTestMedia({ token: owner.token }, { mediaType: 'ownership_proof', kind: 'pdf' });
    assertStatus(salePhoto.res, 201, 'T1-F17-03 sale photo');
    assertStatus(saleDeed.res, 201, 'T1-F17-03 sale deed');

    const sale = await createSaleListing(owner.token, {
      mediaIds: [salePhoto.id, saleDeed.id],
    });
    const rentalPhoto = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'png' });
    assertStatus(rentalPhoto.res, 201, 'T1-F17-03 rental photo');
    const rental = await createRentalListing(owner.token, {
      mediaIds: [rentalPhoto.id],
    });

    const ownerListRes = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    assertStatus(ownerListRes, 200, 'T1-F17-03 owner listings');
    const ownerSales = unwrapList(ownerListRes.data, ['sales']);
    const foundSale = ownerSales.find((s) => readId(s) === sale.id);
    assert.ok(foundSale, 'Expected created sale in owner listings');
    const saleMedia = unwrapList(foundSale, ['media', 'photos', 'mediaItems']);
    assert.ok(
      saleMedia.some((m) => readId(m) === salePhoto.id) &&
        saleMedia.some((m) => readId(m) === saleDeed.id),
      'Expected linked sale media items in owner listing',
    );

    // Also verify direct attachment via POST /api/uploads (listingKind + listingId)
    const directProof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'address_proof', kind: 'png', listingKind: 'sale', listingId: sale.id },
    );
    assertStatus(directProof.res, 201, 'T1-F17-03 direct listingKind+listingId upload');
    assert.equal(readStr(directProof.media, 'listingKind', 'listing_kind'), 'sale');
    assert.equal(readStr(directProof.media, 'listingId', 'listing_id'), sale.id);

    // Also verify PATCH /api/owner/listings/rental/:id accepts mediaIds
    const extraRentalPhoto = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'jpeg' });
    assertStatus(extraRentalPhoto.res, 201, 'T1-F17-03 extra rental photo');
    const patchRentalRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/rental/${rental.id}`,
      {
        token: owner.token,
        body: { mediaIds: [rentalPhoto.id, extraRentalPhoto.id] },
      },
    );
    assertStatus(patchRentalRes, 200, 'T1-F17-03 PATCH rental mediaIds');

    const adminListRes = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'pending' },
    });
    assertStatus(adminListRes, 200, 'T1-F17-03 admin listings');
    const adminRentals = unwrapList(adminListRes.data, ['rentals']);
    const foundRental = adminRentals.find((r) => readId(r) === rental.id);
    assert.ok(foundRental, 'Expected created rental in admin listings');
    const rentalMedia = unwrapList(foundRental, ['media', 'photos', 'mediaItems']);
    assert.ok(rentalMedia.some((m) => readId(m) === rentalPhoto.id));
    assert.ok(
      rentalMedia.some((m) => readId(m) === extraRentalPhoto.id),
      'Expected PATCH rental mediaIds to attach extra photo',
    );
  });

  it('T1-F17-04: Public GET /api/uploads/:photoId succeeds on approved+active listing while private proofs require owner/admin', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const photo = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'jpeg' });
    const proof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(photo.res, 201, 'T1-F17-04 upload photo');
    assertStatus(proof.res, 201, 'T1-F17-04 upload proof');

    const approved = await createAndApproveSale(owner.token, admin.token, {
      mediaIds: [photo.id, proof.id],
    });
    assert.ok(approved.id);

    const publicPhotoRes = await apiRequestRaw('GET', `/api/uploads/${photo.id}`);
    assert.equal(
      publicPhotoRes.status,
      200,
      `Expected 200 for public approved photo, got ${publicPhotoRes.status}`,
    );
    assert.deepEqual(publicPhotoRes.buffer, createTinyJpeg());

    const ownerProofRes = await apiRequestRaw('GET', `/api/uploads/${proof.id}`, {
      token: owner.token,
    });
    assert.equal(ownerProofRes.status, 200);
    assert.deepEqual(ownerProofRes.buffer, createTinyPdf());

    const adminProofRes = await apiRequestRaw('GET', `/api/uploads/${proof.id}`, {
      token: admin.token,
    });
    assert.equal(adminProofRes.status, 200);
    assert.deepEqual(adminProofRes.buffer, createTinyPdf());
  });

  it('T1-F17-05: Owner deletes own upload via DELETE /api/uploads/:id and subsequent GET returns 404', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const uploaded = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'png' });
    assertStatus(uploaded.res, 201, 'T1-F17-05 upload');

    const delRes = await apiRequest<JsonRecord>('DELETE', `/api/uploads/${uploaded.id}`, {
      token: owner.token,
    });
    assertStatus(delRes, [200, 204], 'T1-F17-05 delete');

    const getAfter = await apiRequestRaw('GET', `/api/uploads/${uploaded.id}`, {
      token: owner.token,
    });
    assert.equal(getAfter.status, 404, 'Deleted upload should return 404');
  });

  // =========================================================================
  // F-18: Automated Govt Land-Registry Verification & Gate (Feature #7)
  // =========================================================================
  it('T1-F18-01: Creating a sale listing auto-triggers verification and persists VerificationCheckResult', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    const adminList = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { kind: 'sale', status: 'pending' },
    });
    assertStatus(adminList, 200, 'T1-F18-01 admin listings');
    const found = unwrapList(adminList.data, ['sales']).find((s) => readId(s) === sale.id);
    assert.ok(found, 'Sale should appear in admin pending queue');

    const verification = asRecord(
      found.autoVerification ??
        found.latestVerification ??
        found.verificationCheck ??
        found.verification ??
        sale.entity.autoVerification ??
        sale.entity.verification,
    );
    const status = readStr(verification, 'status');
    assert.ok(
      status === 'passed' || status === 'needs_review' || status === 'failed',
      `Expected persisted VerificationCheckResult status, got ${JSON.stringify(found)}`,
    );
    const score = readNum(verification, 'score');
    assert.ok(score !== undefined && score >= 0 && score <= 100, 'Expected numeric score 0..100');
    assert.ok(Array.isArray(verification.checks) && verification.checks.length > 0, 'Expected checks[]');
  });

  it('T1-F18-02: Creating a rental listing auto-triggers verification while keeping verificationStatus=pending', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    assert.equal(readVerificationStatus(rental.entity), 'pending');

    const adminList = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { kind: 'rental', status: 'pending' },
    });
    assertStatus(adminList, 200, 'T1-F18-02 admin listings');
    const found = unwrapList(adminList.data, ['rentals']).find((r) => readId(r) === rental.id);
    assert.ok(found);
    assert.equal(readVerificationStatus(found), 'pending');
    const verification = asRecord(
      found.autoVerification ??
        found.latestVerification ??
        found.verificationCheck ??
        found.verification ??
        rental.entity.autoVerification ??
        rental.entity.verification,
    );
    assert.ok(
      ['passed', 'needs_review', 'failed'].includes(readStr(verification, 'status') ?? ''),
      `Expected auto-check result on rental, got ${JSON.stringify(found)}`,
    );
  });

  it('T1-F18-03: Owner editing content/proofs re-triggers verification check and resets status to pending', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const approved = await createAndApproveSale(owner.token, admin.token);

    const newProof = buildProofBundle('RECHK', 'sale_deed');
    const patchRes = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${approved.id}`, {
      token: owner.token,
      body: {
        documentNumber: newProof.documentNumber,
        ownershipProofRef: newProof.ownershipProofRef,
        askingPrice: 8900000,
      },
    });
    assertStatus(patchRes, 200, 'T1-F18-03 owner patch');
    const updatedSale = unwrapEntity(patchRes.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(updatedSale), 'pending');

    const adminList = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { kind: 'sale', status: 'pending' },
    });
    assertStatus(adminList, 200, 'T1-F18-03 admin pending');
    const found = unwrapList(adminList.data, ['sales']).find((s) => readId(s) === approved.id);
    assert.ok(found, 'Edited listing should re-enter pending queue');
    const verification = asRecord(
      found.autoVerification ??
        found.latestVerification ??
        found.verificationCheck ??
        found.verification ??
        updatedSale.autoVerification ??
        patchRes.data.autoVerification ??
        patchRes.data.verification,
    );
    assert.ok(Array.isArray(verification.checks) && verification.checks.length > 0);
  });

  it('T1-F18-04: Admin POST /api/admin/listings/:kind/:id/auto-verify re-runs check and logs audit entry', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);
    const rental = await createRentalListing(owner.token);

    const saleVerify = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(saleVerify, 200, 'T1-F18-04 admin auto-verify sale');
    const saleCheck = unwrapEntity(saleVerify.data, ['verification', 'check', 'data']);
    assert.equal(readStr(saleCheck, 'listingKind', 'listing_kind'), 'sale');
    assert.equal(readStr(saleCheck, 'listingId', 'listing_id'), sale.id);
    assert.ok(Array.isArray(saleCheck.checks) && saleCheck.checks.length > 0);

    const rentalVerify = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/rental/${rental.id}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(rentalVerify, 200, 'T1-F18-04 admin auto-verify rental');
    const rentalCheck = unwrapEntity(rentalVerify.data, ['verification', 'check', 'data']);
    assert.equal(readStr(rentalCheck, 'listingKind', 'listing_kind'), 'rental');
    assert.equal(readStr(rentalCheck, 'listingId', 'listing_id'), rental.id);

    const auditRes = await apiRequest<JsonRecord>('GET', '/api/admin/audit-logs', {
      token: admin.token,
    });
    assertStatus(auditRes, 200, 'T1-F18-04 audit logs');
    const logs = unwrapList(auditRes.data, ['logs', 'items', 'data']);
    assert.ok(
      logs.some((l) => readStr(l, 'targetId', 'target_id') === sale.id && /auto/i.test(readStr(l, 'action') ?? '')),
      'Expected auto-verify audit log entry for sale',
    );
  });

  it('T1-F18-05: Valid state-formatted deed & proofs pass auto-check yet stay pending until admin decision', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const sale = await createSaleListing(owner.token, {
      city: 'Bengaluru',
      area: 'Whitefield',
      documentNumber: 'KA-BLR-DEED-2025-482190',
      ownershipProofType: 'sale_deed',
      ownershipProofRef: 'SRO-BLR-2025-991024',
      addressProofRef: 'BESCOM-BLR-8829104',
    });

    const autoRes = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(autoRes, 200, 'T1-F18-05 auto-verify');
    const verification = unwrapEntity(autoRes.data, ['verification', 'data']);
    assert.equal(readStr(verification, 'status'), 'passed');
    assert.ok((readNum(verification, 'score') ?? 0) >= 70);

    // Pre-approval gate invariant: automated check NEVER auto-approves
    const ownerList = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    assertStatus(ownerList, 200, 'T1-F18-05 owner listings');
    const found = unwrapList(ownerList.data, ['sales']).find((s) => readId(s) === sale.id);
    assert.equal(readVerificationStatus(found), 'pending');

    const publicGet = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(publicGet, 404, 'T1-F18-05 unapproved listing must remain 404 publicly');
  });

  // =========================================================================
  // F-19: In-App, Email & SMS Notifications (Feature #8)
  // =========================================================================
  it('T1-F19-01: Admin approving a listing creates persisted listing_approved notification for owner', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const approved = await createAndApproveSale(owner.token, admin.token);

    const notifRes = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(notifRes, 200, 'T1-F19-01 GET /api/notifications');
    const items = unwrapList(notifRes.data, ['notifications', 'items', 'data']);
    const match = items.find(
      (n) =>
        readStr(n, 'category') === 'listing_approved' &&
        readStr(n, 'listingId', 'listing_id') === approved.id,
    );
    assert.ok(match, `Expected listing_approved notification for ${approved.id}`);
    assert.equal(match.readAt ?? match.read_at ?? null, null);
    assert.ok((readNum(notifRes.data, 'unreadCount') ?? 0) >= 1);
  });

  it('T1-F19-02: Admin rejecting a listing creates persisted listing_rejected notification with rejection context', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    const reason = 'Uploaded sale deed document number could not be matched.';
    const rejectRes = await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
      rejectionReason: reason,
    });
    assertStatus(rejectRes, 200, 'T1-F19-02 reject sale');

    const notifRes = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(notifRes, 200, 'T1-F19-02 notifications');
    const items = unwrapList(notifRes.data, ['notifications', 'items', 'data']);
    const match = items.find(
      (n) =>
        readStr(n, 'category') === 'listing_rejected' &&
        readStr(n, 'listingId', 'listing_id') === sale.id,
    );
    assert.ok(match, 'Expected listing_rejected notification');
    const text = `${readStr(match, 'title') ?? ''} ${readStr(match, 'message') ?? ''}`;
    assert.match(text, /reject|matched|document/i);
  });

  it('T1-F19-03: Inquiry create notifies owner (new_inquiry) and owner schedule notifies buyer (visit_scheduled/inquiry_updated)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const inqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(inqRes, 201, 'T1-F19-03 create visit inquiry');
    const inqId = readId(unwrapEntity(inqRes.data, ['inquiry', 'data']));

    const ownerNotifs = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(ownerNotifs, 200, 'T1-F19-03 owner notifications');
    const ownerMatch = unwrapList(ownerNotifs.data, ['notifications', 'items']).find(
      (n) =>
        readStr(n, 'category') === 'new_inquiry' &&
        (readStr(n, 'inquiryId', 'inquiry_id') === inqId ||
          readStr(n, 'listingId', 'listing_id') === sale.id),
    );
    assert.ok(ownerMatch, 'Expected new_inquiry notification for owner');

    const scheduleRes = await apiRequest<JsonRecord>('PATCH', `/api/inquiries/${inqId}`, {
      token: owner.token,
      body: { status: 'scheduled', ownerReply: 'Saturday 11 AM confirmed.' },
    });
    assertStatus(scheduleRes, 200, 'T1-F19-03 schedule visit');

    const buyerNotifs = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: buyer.token,
    });
    assertStatus(buyerNotifs, 200, 'T1-F19-03 buyer notifications');
    const buyerMatch = unwrapList(buyerNotifs.data, ['notifications', 'items']).find((n) => {
      const cat = readStr(n, 'category');
      return cat === 'visit_scheduled' || cat === 'inquiry_updated';
    });
    assert.ok(buyerMatch, 'Expected visit_scheduled or inquiry_updated notification for buyer');
  });

  it('T1-F19-04: PATCH /api/notifications/:id/read marks notification read and decrements unreadCount', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    await createAndApproveSale(owner.token, admin.token);
    await createAndApproveRental(owner.token, admin.token);

    const beforeRes = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(beforeRes, 200, 'T1-F19-04 before');
    const beforeUnread = readNum(beforeRes.data, 'unreadCount') ?? 0;
    assert.ok(beforeUnread >= 2, `Expected >=2 unread notifications, got ${beforeUnread}`);
    const firstId = readId(unwrapList(beforeRes.data, ['notifications', 'items'])[0]);

    const readRes = await apiRequest<JsonRecord>('PATCH', `/api/notifications/${firstId}/read`, {
      token: owner.token,
    });
    assertStatus(readRes, 200, 'T1-F19-04 mark read');
    const notif = unwrapEntity(readRes.data, ['notification', 'data']);
    assert.ok(readStr(notif, 'readAt', 'read_at'), 'Expected non-null readAt timestamp');

    const afterRes = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(afterRes, 200, 'T1-F19-04 after');
    assert.equal(readNum(afterRes.data, 'unreadCount'), beforeUnread - 1);
  });

  it('T1-F19-05: POST /api/notifications/read-all marks all unread notifications read and sets unreadCount=0', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    await createAndApproveSale(owner.token, admin.token);
    await createAndApproveRental(owner.token, admin.token);

    const readAllRes = await apiRequest<JsonRecord>('POST', '/api/notifications/read-all', {
      token: owner.token,
    });
    assertStatus(readAllRes, 200, 'T1-F19-05 read-all');
    assert.ok((readNum(readAllRes.data, 'updatedCount') ?? 0) >= 2);

    const afterRes = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(afterRes, 200, 'T1-F19-05 after');
    assert.equal(readNum(afterRes.data, 'unreadCount'), 0);
  });

  // =========================================================================
  // F-20: Owner Coordinate PATCH & Map BBox Filtering (Feature #9 / R5)
  // =========================================================================
  it('T1-F20-01: Owner PATCH /api/owner/listings/sale/:id updates lat/lng and resets approved listing to pending', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const patchRes = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${sale.id}`, {
      token: owner.token,
      body: { latitude: 17.4401, longitude: 78.3489 },
    });
    assertStatus(patchRes, 200, 'T1-F20-01 patch sale coordinates');
    const updated = unwrapEntity(patchRes.data, ['sale', 'listing', 'data']);
    assert.equal(readNum(updated, 'latitude'), 17.4401);
    assert.equal(readNum(updated, 'longitude'), 78.3489);
    assert.equal(readVerificationStatus(updated), 'pending');
  });

  it('T1-F20-02: Owner PATCH /api/owner/listings/rental/:id updates and clears (null) coordinates cleanly', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const rental = await createRentalListing(owner.token, {
      latitude: 18.5204,
      longitude: 73.8567,
    });

    const updateRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/rental/${rental.id}`,
      {
        token: owner.token,
        body: { latitude: 18.5912, longitude: 73.7389 },
      },
    );
    assertStatus(updateRes, 200, 'T1-F20-02 update rental coords');
    const updated = unwrapEntity(updateRes.data, ['rental', 'listing', 'data']);
    assert.equal(readNum(updated, 'latitude'), 18.5912);
    assert.equal(readNum(updated, 'longitude'), 73.7389);

    const clearRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/rental/${rental.id}`,
      {
        token: owner.token,
        body: { latitude: null, longitude: null },
      },
    );
    assertStatus(clearRes, 200, 'T1-F20-02 clear rental coords');
    const cleared = unwrapEntity(clearRes.data, ['rental', 'listing', 'data']);
    assert.equal(cleared.latitude ?? null, null);
    assert.equal(cleared.longitude ?? null, null);
  });

  it('T1-F20-03: GET /api/sales with minLat/maxLat/minLng/maxLng returns only approved+active listings inside bbox', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const inside = await createAndApproveSale(owner.token, admin.token, {
      title: `Inside BBox Sale ${uniqueId('in')}`,
      latitude: 28.5355,
      longitude: 77.391,
      city: 'Noida',
      area: 'Sector 62',
    });
    const outside = await createAndApproveSale(owner.token, admin.token, {
      title: `Outside BBox Sale ${uniqueId('out')}`,
      latitude: 13.0827,
      longitude: 80.2707,
      city: 'Chennai',
      area: 'Adyar',
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: {
        minLat: 28.45,
        maxLat: 28.65,
        minLng: 77.3,
        maxLng: 77.5,
      },
    });
    assertStatus(res, 200, 'T1-F20-03 sales bbox search');
    const items = unwrapList(res.data, ['items', 'sales', 'data']);
    assert.ok(items.some((i) => readId(i) === inside.id), 'Expected inside listing');
    assert.ok(!items.some((i) => readId(i) === outside.id), 'Outside listing must be excluded');
  });

  it('T1-F20-04: GET /api/rentals with minLat/maxLat/minLng/maxLng returns only approved+active listings inside bbox', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const inside = await createAndApproveRental(owner.token, admin.token, {
      title: `Inside BBox Rental ${uniqueId('rin')}`,
      latitude: 17.4435,
      longitude: 78.3772,
      city: 'Hyderabad',
      area: 'Madhapur',
    });
    const outside = await createAndApproveRental(owner.token, admin.token, {
      title: `Outside BBox Rental ${uniqueId('rout')}`,
      latitude: 12.9716,
      longitude: 77.5946,
      city: 'Bengaluru',
      area: 'Indiranagar',
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: {
        minLat: 17.35,
        maxLat: 17.55,
        minLng: 78.25,
        maxLng: 78.48,
      },
    });
    assertStatus(res, 200, 'T1-F20-04 rentals bbox search');
    const items = unwrapList(res.data, ['items', 'rentals', 'data']);
    assert.ok(items.some((i) => readId(i) === inside.id), 'Expected inside rental');
    assert.ok(!items.some((i) => readId(i) === outside.id), 'Outside rental must be excluded');
  });

  it('T1-F20-05: GET /api/reference-rates exposes market and govt circle rates across all seeded cities', async () => {
    const res = await apiRequest<JsonRecord>('GET', '/api/reference-rates');
    assertStatus(res, 200, 'T1-F20-05 reference rates');
    const rates = unwrapList(res.data, ['rates', 'referenceRates', 'items', 'data']);
    assert.ok(rates.length >= 10, `Expected >=10 seeded rates, got ${rates.length}`);

    const cities = new Set(rates.map((r) => readStr(r, 'city')?.toLowerCase()));
    for (const expectedCity of ['bengaluru', 'pune', 'hyderabad', 'chennai', 'noida']) {
      assert.ok(cities.has(expectedCity), `Missing seeded reference rates for ${expectedCity}`);
    }

    for (const rate of rates) {
      const mkt = readNum(rate, 'marketRatePerSqft', 'market_rate_per_sqft') ?? 0;
      const govt = readNum(rate, 'govtCircleRatePerSqft', 'govt_circle_rate_per_sqft') ?? 0;
      const src = readStr(rate, 'sourceLabel', 'source_label') ?? '';
      assert.ok(mkt > 0, 'Market rate must be positive');
      assert.ok(govt > 0, 'Govt circle rate must be positive');
      assert.ok(src.length > 0, 'Source label must be non-empty');
    }

    // Verify inquiry creation still functions seamlessly on a verified listing
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, { city: 'Bengaluru' });
    const inq = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(inq, 201, 'T1-F20-05 inquiry sanity');
  });
});
