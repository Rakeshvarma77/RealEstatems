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
  loginWithCookies,
  readBool,
  readId,
  readNum,
  readPricePerSqft,
  readRateComparison,
  readStr,
  readVerificationStatus,
  registerAndLogin,
  registerAndLoginWithCookies,
  uniqueId,
  unwrapEntity,
  unwrapList,
  verifyListingAsAdmin,
  type JsonRecord,
} from './helpers/client.ts';
import {
  buildSalePayload,
  buildSupabaseFallbackBody,
  buildUserPayload,
  buildVisitRequestPayload,
  createAndApproveRental,
  createAndApproveSale,
  createTinyJpeg,
  createTinyPng,
  uploadTestMedia,
} from './helpers/fixtures.ts';
import {
  assertApproxEqual,
  assertHelmetHeaders,
  assertProofsRedacted,
  assertSetCookie,
  assertStatus,
  oracleEmi,
  oracleRateComparison,
  oracleRentalSplit,
  runEmiCalculator,
  runRentalSplitCalculator,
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
  if (direct && direct.length > 0) return direct;
  const link = readStr(data, 'resetUrl', 'resetLink', 'verifyUrl', 'verificationUrl', 'devResetUrl');
  if (link) {
    const match = link.match(/[?&]token=([^&]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return undefined;
}

describe('Tier 4 — Real-World Upgrade Scenarios (T4-U01..T4-U05)', () => {
  it('T4-U01: Google OAuth Owner Onboarding -> Profile Completion -> Email Verify -> Password Reset -> Refresh -> Logout Revocation', async () => {
    const jar = createCookieJar();
    const tag = uniqueId('t4u01');
    const email = `${tag}@directestate.test`;

    // 1. Google OAuth onboarding without contact info
    const supa = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
      body: buildSupabaseFallbackBody({
        role: 'buyer',
        email,
        includeContact: false,
      }),
    });
    assertStatus(supa, 200, 'T4-U01 supabase onboarding');
    assert.equal(readBool(supa.data, 'needsProfileCompletion'), true);
    assertSetCookie(supa.headers, 'de_access_token', { httpOnly: true, path: '/' });
    assertSetCookie(supa.headers, 'de_refresh_token', { httpOnly: true, path: '/api/auth' });

    // 2. Complete profile & upgrade to owner
    const patch = await apiRequestWithCookies<JsonRecord>('PATCH', '/api/auth/profile', jar, {
      body: {
        fullName: `Owner ${tag}`,
        phone: '9880011223',
        city: 'Bengaluru',
        role: 'owner',
      },
    });
    assertStatus(patch, 200, 'T4-U01 complete profile');
    assert.equal(readStr(unwrapEntity(patch.data, ['user']), 'role'), 'owner');

    // 3. Resend & verify email via cookies
    const resend = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/resend-verification',
      jar,
    );
    assertStatus(resend, 200, 'T4-U01 resend verification');
    const verifyTok = extractActionToken(resend.data);
    assert.ok(verifyTok, 'Expected verification token in test mode');

    const verify = await apiRequest<JsonRecord>('POST', '/api/auth/verify-email', {
      body: { token: verifyTok },
    });
    assertStatus(verify, 200, 'T4-U01 verify email');

    const meVerified = await apiRequestWithCookies<JsonRecord>('GET', '/api/auth/me', jar);
    assertStatus(meVerified, 200);
    assert.equal(
      readBool(unwrapEntity(meVerified.data, ['user']), 'emailVerified', 'email_verified'),
      true,
    );

    // 4. Forgot + reset password -> login with new password using cookies
    const forgot = await apiRequest<JsonRecord>('POST', '/api/auth/forgot-password', {
      body: { email },
    });
    assertStatus(forgot, 200, 'T4-U01 forgot password');
    const resetTok = extractActionToken(forgot.data);
    assert.ok(resetTok, 'Expected reset token in test mode');

    const newPassword = `DirectOwner@${tag}9`;
    const reset = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token: resetTok, newPassword },
    });
    assertStatus(reset, 200, 'T4-U01 reset password');

    const freshLogin = await loginWithCookies(email, newPassword);
    assertStatus(freshLogin.res, 200, 'T4-U01 cookie login with new password');

    // 5. Refresh cookie rotation & logout revocation
    const prevRefresh = freshLogin.cookies.get('de_refresh_token') ?? '';
    const refresh = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/refresh',
      freshLogin.cookies,
    );
    assertStatus(refresh, 200, 'T4-U01 refresh cookie');
    const activeRefresh = freshLogin.cookies.get('de_refresh_token') ?? '';
    assert.notEqual(activeRefresh, prevRefresh);

    const logout = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/logout',
      freshLogin.cookies,
    );
    assertStatus(logout, 200, 'T4-U01 logout');
    assertSetCookie(logout.headers, 'de_access_token', { cleared: true });
    assertSetCookie(logout.headers, 'de_refresh_token', { cleared: true });

    const revokedRefresh = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_refresh_token: activeRefresh },
    });
    assertStatus(revokedRefresh, 401, 'T4-U01 revoked refresh fails');
  });

  it('T4-U02: Owner Real Media Upload -> Auto Registry Check -> Admin Re-Verify & Approval -> Photo/Proof Isolation -> Notification', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();

    const photo = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'jpeg' });
    const deed = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    const idProof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'address_proof', kind: 'png' },
    );
    assertStatus(photo.res, 201);
    assertStatus(deed.res, 201);
    assertStatus(idProof.res, 201);

    const { payload, secrets } = buildSalePayload({
      city: 'Bengaluru',
      area: 'Whitefield',
      documentNumber: 'KA-BLR-DEED-2025-600123',
      ownershipProofType: 'sale_deed',
      ownershipProofRef: 'SRO-BLR-2025-600123',
      addressProofRef: 'BESCOM-BLR-600123',
      mediaIds: [photo.id, deed.id, idProof.id],
    });
    const createRes = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: payload,
    });
    assertStatus(createRes, 201, 'T4-U02 create sale');
    const saleId = readId(unwrapEntity(createRes.data, ['sale', 'listing', 'data']));

    // Pre-approval gate check
    const autoVerify = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${saleId}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(autoVerify, 200, 'T4-U02 admin auto-verify');
    assert.equal(readStr(unwrapEntity(autoVerify.data, ['verification']), 'status'), 'passed');
    assertStatus(await apiRequest('GET', `/api/sales/${saleId}`), 404, 'T4-U02 gated until admin approves');

    // Admin approves
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', saleId, 'approved', {
        adminNotes: 'Deed, ID proof, and auto-check verified.',
      }),
      200,
      'T4-U02 admin approve',
    );

    // Public photo readable, private proofs isolated, raw text secrets redacted
    const pubPhoto = await apiRequestRaw('GET', `/api/uploads/${photo.id}`);
    assert.equal(pubPhoto.status, 200);
    assert.deepEqual(pubPhoto.buffer, createTinyJpeg());

    const buyerDeed = await apiRequestRaw('GET', `/api/uploads/${deed.id}`, { token: buyer.token });
    assert.ok(buyerDeed.status === 403 || buyerDeed.status === 404);
    const adminId = await apiRequestRaw('GET', `/api/uploads/${idProof.id}`, { token: admin.token });
    assert.equal(adminId.status, 200);
    assert.deepEqual(adminId.buffer, createTinyPng());

    const pubSale = await apiRequest<JsonRecord>('GET', `/api/sales/${saleId}`);
    assertStatus(pubSale, 200);
    assertProofsRedacted(pubSale.data, secrets, 'T4-U02 public sale');

    // Owner receives listing_approved notification
    const notifs = await apiRequest<JsonRecord>('GET', '/api/notifications', { token: owner.token });
    assertStatus(notifs, 200);
    assert.ok(
      unwrapList(notifs.data, ['notifications', 'items']).some(
        (n) =>
          readStr(n, 'category') === 'listing_approved' &&
          readStr(n, 'listingId', 'listing_id') === saleId,
      ),
    );
  });

  it('T4-U03: Failed Auto-Check -> Admin Rejection -> Notification -> Owner Re-Upload & Coordinate Fix -> Pass -> Approval', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    // 1. Submit weak/placeholder proof -> needs_review/failed auto-check
    const weakSale = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: buildSalePayload({
        city: 'Pune',
        area: 'Wakad',
        documentNumber: 'TEST-000',
        ownershipProofRef: 'TBD-000',
        addressProofRef: 'FAKE-000',
        latitude: 18.5987,
        longitude: 73.7604,
      }).payload,
    });
    assertStatus(weakSale, 201, 'T4-U03 submit weak listing');
    const saleId = readId(unwrapEntity(weakSale.data, ['sale', 'listing', 'data']));

    const initialCheck = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${saleId}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(initialCheck, 200);
    const initialStatus = readStr(unwrapEntity(initialCheck.data, ['verification']), 'status');
    assert.ok(initialStatus === 'needs_review' || initialStatus === 'failed');

    // 2. Admin rejects with reason -> owner gets listing_rejected notification
    const rejectRes = await verifyListingAsAdmin(admin.token, 'sale', saleId, 'rejected', {
      rejectionReason: 'Placeholder deed number and missing uploaded deed PDF.',
    });
    assertStatus(rejectRes, 200, 'T4-U03 reject');

    const notifRes = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(notifRes, 200);
    assert.ok(
      unwrapList(notifRes.data, ['notifications', 'items']).some(
        (n) =>
          readStr(n, 'category') === 'listing_rejected' &&
          readStr(n, 'listingId', 'listing_id') === saleId,
      ),
    );

    // 3. Owner uploads real deed PDF + fixes documentNumber & coordinates
    const realDeed = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(realDeed.res, 201);

    const fixRes = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${saleId}`, {
      token: owner.token,
      body: {
        documentNumber: 'MH-PUN-DEED-2025-994120',
        ownershipProofType: 'sale_deed',
        ownershipProofRef: 'SRO-PUN-2025-994120',
        addressProofRef: 'MSEDCL-PUN-994120',
        latitude: 18.6012,
        longitude: 73.7655,
        mediaIds: [realDeed.id],
      },
    });
    assertStatus(fixRes, 200, 'T4-U03 owner remediation patch');
    assert.equal(
      readVerificationStatus(unwrapEntity(fixRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );

    // 4. Re-run auto-check -> passes -> admin approves
    const recheck = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${saleId}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(recheck, 200);
    assert.equal(readStr(unwrapEntity(recheck.data, ['verification']), 'status'), 'passed');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', saleId, 'approved'),
      200,
      'T4-U03 final approve',
    );
    assertStatus(await apiRequest('GET', `/api/sales/${saleId}`), 200, 'T4-U03 now public');
  });

  it('T4-U04: Map-Driven Buyer & Student Discovery -> BBox Filter -> Rate Benchmark & Calculators -> Visit -> Bidirectional Notifs', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const tag = uniqueId('mapdisc');

    const sale = await createAndApproveSale(owner.token, admin.token, {
      title: `Map Pin Sale ${tag}`,
      city: 'Bengaluru',
      area: 'Whitefield',
      sizeSqft: 1200,
      askingPrice: 9000000,
      latitude: 12.9698,
      longitude: 77.75,
    });
    const rental = await createAndApproveRental(owner.token, admin.token, {
      title: `Map Pin Student Flat ${tag}`,
      city: 'Bengaluru',
      area: 'Whitefield',
      roomCount: 2,
      rentBasis: 'per_room',
      monthlyRent: 22000,
      securityDeposit: 44000,
      utilitiesMonthly: 2000,
      messIncluded: false,
      messFeeMonthly: 0,
      latitude: 12.9712,
      longitude: 77.7485,
    });

    // 1. BBox discovery
    const bboxSales = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: tag, minLat: 12.95, maxLat: 13.0, minLng: 77.7, maxLng: 77.8 },
    });
    assertStatus(bboxSales, 200);
    const foundSale = unwrapList(bboxSales.data, ['items']).find((s) => readId(s) === sale.id);
    assert.ok(foundSale, 'Expected pinned sale in Whitefield bbox');

    const bboxRentals = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: tag, minLat: 12.95, maxLat: 13.0, minLng: 77.7, maxLng: 77.8 },
    });
    assertStatus(bboxRentals, 200);
    assert.ok(unwrapList(bboxRentals.data, ['items']).some((r) => readId(r) === rental.id));

    // 2. Rate benchmark & calculators consistency
    const rc = asRecord(readRateComparison(foundSale));
    const mkt = readNum(rc, 'marketRatePerSqft', 'market_rate_per_sqft');
    const govt = readNum(rc, 'govtCircleRatePerSqft', 'govt_circle_rate_per_sqft');
    if (mkt && govt) {
      const oracle = oracleRateComparison(9000000, 1200, mkt, govt);
      assertApproxEqual(readPricePerSqft(foundSale), oracle.ppsf, 0.05, 'ppsf');
    }

    const emiActual = await runEmiCalculator({
      propertyPrice: 9000000,
      downPayment: 1800000,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    const emiExpected = oracleEmi({
      propertyPrice: 9000000,
      downPayment: 1800000,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    assertApproxEqual(emiActual.monthlyEmi, emiExpected.monthlyEmi, 5, 'EMI');

    const splitActual = await runRentalSplitCalculator({
      monthlyRent: 22000,
      rentBasis: 'per_room',
      sharers: 2,
      securityDeposit: 44000,
      depositIsTotal: true,
      utilitiesMonthly: 2000,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
      userMonthlyBudget: 15000,
    });
    const splitExpected = oracleRentalSplit({
      monthlyRent: 22000,
      rentBasis: 'per_room',
      sharers: 2,
      securityDeposit: 44000,
      depositIsTotal: true,
      utilitiesMonthly: 2000,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
      userMonthlyBudget: 15000,
    });
    assertApproxEqual(splitActual.perPersonMonthlyTotal, splitExpected.perPersonMonthlyTotal, 1);

    // 3. Visit requests + owner schedule -> bidirectional notifications
    const buyerVisit = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(buyerVisit, 201);
    const buyerInqId = readId(unwrapEntity(buyerVisit.data, ['inquiry']));

    const tenantVisit = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildVisitRequestPayload('rental', rental.id, { visitMode: 'video' }),
    });
    assertStatus(tenantVisit, 201);

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${buyerInqId}`, {
        token: owner.token,
        body: { status: 'scheduled', ownerReply: 'Visit scheduled for 11 AM.' },
      }),
      200,
    );

    const ownerNotifs = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assert.ok((readNum(ownerNotifs.data, 'unreadCount') ?? 0) >= 4);

    const buyerNotifs = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: buyer.token,
    });
    assert.ok((readNum(buyerNotifs.data, 'unreadCount') ?? 0) >= 1);
  });

  it('T4-U05: Production Hardening & Zero-Broker Adversarial End-to-End Audit', async () => {
    // 1. Security headers + HttpOnly cookie flags
    const health = await apiRequest<JsonRecord>('GET', '/api/health');
    assertStatus(health, 200);
    assertHelmetHeaders(health.headers);

    const ownerCookies = await registerAndLoginWithCookies(buildUserPayload('owner'));
    const r1 = ownerCookies.cookies.get('de_refresh_token') ?? '';
    assert.ok(r1.length > 0);
    const rot = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/refresh',
      ownerCookies.cookies,
    );
    assertStatus(rot, 200);
    const replay = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_refresh_token: r1 },
    });
    assertStatus(replay, 401, 'T4-U05 refresh replay rejected');

    // 2. Production secret gating check in child process against directestate_test
    const { env } = await import('../../server/src/config/env.ts');
    const prodCheck = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--input-type=module',
        '-e',
        "const { createApp } = await import('./server/src/app.ts'); createApp();",
      ],
      {
        cwd: path.resolve(import.meta.dirname, '../..'),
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
    assert.notEqual(prodCheck.status, 0);

    // 3. Broker rejection across Supabase OAuth & profile patch
    assertStatus(
      await apiRequest('POST', '/api/auth/supabase', {
        body: buildSupabaseFallbackBody({ role: 'broker' }),
      }),
      403,
    );
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    assertStatus(
      await apiRequest('PATCH', '/api/auth/profile', {
        token: buyer.token,
        body: { role: 'broker' },
      }),
      403,
    );

    // 4. Private upload & proof redaction enforcement
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const deed = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(deed.res, 201);
    const sale = await createAndApproveSale(owner.token, admin.token, {
      mediaIds: [deed.id],
    });
    const buyerDeedAttempt = await apiRequestRaw('GET', `/api/uploads/${deed.id}`, {
      token: buyer.token,
    });
    assert.ok(buyerDeedAttempt.status === 403 || buyerDeedAttempt.status === 404);
    const pub = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertProofsRedacted(pub.data, sale.secrets, 'T4-U05 public redaction');
  });
});
