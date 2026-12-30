import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  apiRequest,
  apiRequestRaw,
  apiRequestWithCookies,
  createCookieJar,
  getAdminToken,
  loginWithCookies,
  readBool,
  readId,
  readNum,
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
  buildProofBundle,
  buildSalePayload,
  buildSupabaseFallbackBody,
  buildUserPayload,
  buildVisitRequestPayload,
  createAndApproveSale,
  createSaleListing,
  createTinyJpeg,
  createTinyPdf,
  uploadTestMedia,
} from './helpers/fixtures.ts';
import {
  assertProofsRedacted,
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
  if (direct && direct.length > 0) return direct;
  const link = readStr(data, 'resetUrl', 'resetLink', 'verifyUrl', 'verificationUrl', 'devResetUrl');
  if (link) {
    const match = link.match(/[?&]token=([^&]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return undefined;
}

describe('Tier 3 — Pairwise R1–R5 & R8 Cross-Feature Interactions (T3-U01..T3-U08)', () => {
  it('T3-U01 (F-15 x F-15B x F-17): Cookie-only owner uploads media, rotates refresh cookie, reads proof, loses access on logout', async () => {
    const owner = await registerAndLoginWithCookies(buildUserPayload('owner'));

    const deed = await uploadTestMedia(
      { cookies: owner.cookies },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    const photo = await uploadTestMedia(
      { cookies: owner.cookies },
      { mediaType: 'photo', kind: 'jpeg' },
    );
    assertStatus(deed.res, 201, 'T3-U01 cookie upload deed');
    assertStatus(photo.res, 201, 'T3-U01 cookie upload photo');

    const oldRefresh = owner.cookies.get('de_refresh_token');
    const refreshRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/refresh',
      owner.cookies,
    );
    assertStatus(refreshRes, 200, 'T3-U01 refresh cookie');
    assert.notEqual(owner.cookies.get('de_refresh_token'), oldRefresh);

    const readDeed = await apiRequestRaw('GET', `/api/uploads/${deed.id}`, {
      cookies: owner.cookies,
    });
    assert.equal(readDeed.status, 200);
    assert.deepEqual(readDeed.buffer, createTinyPdf());

    const staleAccess = owner.cookies.get('de_access_token') ?? '';
    const logoutRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/logout',
      owner.cookies,
    );
    assertStatus(logoutRes, 200, 'T3-U01 logout');
    assertSetCookie(logoutRes.headers, 'de_access_token', { cleared: true });

    const postLogoutProof = await apiRequestRaw('GET', `/api/uploads/${deed.id}`, {
      cookies: owner.cookies,
    });
    assert.equal(postLogoutProof.status, 401, 'Logged-out jar must not access private proof');

    const postLogoutRefresh = await apiRequest<JsonRecord>('POST', '/api/auth/refresh', {
      cookies: { de_access_token: staleAccess },
    });
    assertStatus(postLogoutRefresh, 401, 'Refresh without revoked refresh token must fail');
  });

  it('T3-U02 (F-15B x F-19): Password reset -> cookie login with new password -> reads unread notifications', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    await createAndApproveSale(owner.token, admin.token);

    const forgotRes = await apiRequest<JsonRecord>('POST', '/api/auth/forgot-password', {
      body: { email: owner.email },
    });
    assertStatus(forgotRes, 200, 'T3-U02 forgot-password');
    const resetToken = extractActionToken(forgotRes.data);
    assert.ok(resetToken, 'Expected reset token in test mode');

    const newPassword = `NewOwnerPass@${uniqueId('u02')}9`;
    const resetRes = await apiRequest<JsonRecord>('POST', '/api/auth/reset-password', {
      body: { token: resetToken, newPassword },
    });
    assertStatus(resetRes, 200, 'T3-U02 reset-password');

    const login = await loginWithCookies(owner.email, newPassword);
    assertStatus(login.res, 200, 'T3-U02 login with new password');

    const notifs = await apiRequestWithCookies<JsonRecord>(
      'GET',
      '/api/notifications',
      login.cookies,
    );
    assertStatus(notifs, 200, 'T3-U02 notifications');
    assert.ok((readNum(notifs.data, 'unreadCount') ?? 0) >= 1);

    const readAll = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/notifications/read-all',
      login.cookies,
    );
    assertStatus(readAll, 200, 'T3-U02 read-all');
  });

  it('T3-U03 (F-16 x F-02 x F-17): Google OAuth buyer upgrades to owner -> uploads media -> submits sale listing', async () => {
    const jar = createCookieJar();
    const supaRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/supabase', jar, {
      body: buildSupabaseFallbackBody({ role: 'buyer', includeContact: false }),
    });
    assertStatus(supaRes, 200, 'T3-U03 google buyer');
    assert.equal(readBool(supaRes.data, 'needsProfileCompletion'), true);

    const patchRes = await apiRequestWithCookies<JsonRecord>('PATCH', '/api/auth/profile', jar, {
      body: {
        fullName: 'Converted Direct Owner',
        phone: '9845012345',
        city: 'Bengaluru',
        role: 'owner',
      },
    });
    assertStatus(patchRes, 200, 'T3-U03 upgrade to owner');

    const photo = await uploadTestMedia({ cookies: jar }, { mediaType: 'photo', kind: 'jpeg' });
    const proof = await uploadTestMedia(
      { cookies: jar },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    assertStatus(photo.res, 201, 'T3-U03 photo');
    assertStatus(proof.res, 201, 'T3-U03 proof');

    const { payload } = buildSalePayload({ mediaIds: [photo.id, proof.id] });
    const saleRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/sales', jar, {
      body: payload,
    });
    assertStatus(saleRes, 201, 'T3-U03 sale created');
    const sale = unwrapEntity(saleRes.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(sale), 'pending');
  });

  it('T3-U04 (F-17 x F-06): Pending photo blocked publicly -> approved photo readable publicly while proofs stay private', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();

    const photo = await uploadTestMedia({ token: owner.token }, { mediaType: 'photo', kind: 'jpeg' });
    const ownProof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    const addrProof = await uploadTestMedia(
      { token: owner.token },
      { mediaType: 'address_proof', kind: 'png' },
    );
    assertStatus(photo.res, 201);
    assertStatus(ownProof.res, 201);
    assertStatus(addrProof.res, 201);

    const sale = await createSaleListing(owner.token, {
      mediaIds: [photo.id, ownProof.id, addrProof.id],
    });

    const beforeApprove = await apiRequestRaw('GET', `/api/uploads/${photo.id}`);
    assert.ok(
      beforeApprove.status === 401 || beforeApprove.status === 403 || beforeApprove.status === 404,
      `Pending listing photo must not be public (got ${beforeApprove.status})`,
    );

    const approveRes = await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved');
    assertStatus(approveRes, 200, 'T3-U04 approve sale');

    const afterApprove = await apiRequestRaw('GET', `/api/uploads/${photo.id}`);
    assert.equal(afterApprove.status, 200, 'Approved listing photo must be public');
    assert.deepEqual(afterApprove.buffer, createTinyJpeg());

    const buyerOwn = await apiRequestRaw('GET', `/api/uploads/${ownProof.id}`, {
      token: buyer.token,
    });
    assert.ok(buyerOwn.status === 403 || buyerOwn.status === 404);

    const anonAddr = await apiRequestRaw('GET', `/api/uploads/${addrProof.id}`);
    assert.equal(anonAddr.status, 401);

    const publicSale = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(publicSale, 200, 'T3-U04 public sale');
    assertProofsRedacted(publicSale.data, sale.secrets, 'T3-U04 public sale');
  });

  it('T3-U05 (F-18 x F-05 x F-04): Auto-verify passes -> stays pending -> admin approves -> owner edits -> re-verifies & re-gates -> admin re-approves', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const sale = await createSaleListing(owner.token, {
      city: 'Bengaluru',
      documentNumber: 'KA-BLR-DEED-2025-881201',
      ownershipProofRef: 'SRO-BLR-2025-881201',
      addressProofRef: 'BESCOM-BLR-881201',
    });

    const autoRes = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
      { token: admin.token },
    );
    assertStatus(autoRes, 200, 'T3-U05 auto-verify');
    assert.equal(readStr(unwrapEntity(autoRes.data, ['verification']), 'status'), 'passed');

    assertStatus(await apiRequest('GET', `/api/sales/${sale.id}`), 404, 'T3-U05 still gated');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved'),
      200,
      'T3-U05 approve',
    );
    assertStatus(await apiRequest('GET', `/api/sales/${sale.id}`), 200, 'T3-U05 public');

    const newProof = buildProofBundle('EDITGATE', 'sale_deed');
    const editRes = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${sale.id}`, {
      token: owner.token,
      body: {
        documentNumber: newProof.documentNumber,
        ownershipProofRef: newProof.ownershipProofRef,
      },
    });
    assertStatus(editRes, 200, 'T3-U05 owner edit');
    assert.equal(
      readVerificationStatus(unwrapEntity(editRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );

    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T3-U05 hidden after edit',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved'),
      200,
      'T3-U05 re-approve',
    );
    assertStatus(await apiRequest('GET', `/api/sales/${sale.id}`), 200, 'T3-U05 public again');
  });

  it('T3-U06 (F-19 x F-05 x F-08): Approval + visit inquiry + schedule notifications update owner & buyer unread counts independently', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();

    const sale = await createAndApproveSale(owner.token, admin.token);
    const inqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(inqRes, 201, 'T3-U06 visit request');
    const inqId = readId(unwrapEntity(inqRes.data, ['inquiry', 'data']));

    const ownerBefore = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assertStatus(ownerBefore, 200);
    assert.ok((readNum(ownerBefore.data, 'unreadCount') ?? 0) >= 2);

    const scheduleRes = await apiRequest<JsonRecord>('PATCH', `/api/inquiries/${inqId}`, {
      token: owner.token,
      body: { status: 'scheduled', ownerReply: 'Confirmed visit slot.' },
    });
    assertStatus(scheduleRes, 200, 'T3-U06 owner schedule');

    const buyerBefore = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: buyer.token,
    });
    assertStatus(buyerBefore, 200);
    assert.ok((readNum(buyerBefore.data, 'unreadCount') ?? 0) >= 1);

    // Owner clears all; buyer's unread remains intact
    await apiRequest('POST', '/api/notifications/read-all', { token: owner.token });
    const ownerAfter = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    assert.equal(readNum(ownerAfter.data, 'unreadCount'), 0);

    const buyerStillUnread = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: buyer.token,
    });
    assert.ok((readNum(buyerStillUnread.data, 'unreadCount') ?? 0) >= 1);

    await apiRequest('POST', '/api/notifications/read-all', { token: buyer.token });
    const buyerAfter = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: buyer.token,
    });
    assert.equal(readNum(buyerAfter.data, 'unreadCount'), 0);
  });

  it('T3-U07 (F-20 x F-04 x F-07): Owner updates coordinates -> re-gated -> admin re-approves -> appears in new bbox, excluded from old bbox', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const tag = uniqueId('pinmove');

    // Initial coordinates in Chennai
    const sale = await createAndApproveSale(owner.token, admin.token, {
      title: `Relocated Pin ${tag}`,
      city: 'Chennai',
      area: 'Guindy',
      latitude: 13.0067,
      longitude: 80.2206,
    });

    const patchRes = await apiRequest<JsonRecord>('PATCH', `/api/owner/listings/sale/${sale.id}`, {
      token: owner.token,
      body: { latitude: 18.5204, longitude: 73.8567 },
    });
    assertStatus(patchRes, 200, 'T3-U07 move coordinates');
    assert.equal(
      readVerificationStatus(unwrapEntity(patchRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );

    // Excluded from new bbox while pending
    const pendingBbox = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: tag, minLat: 18.4, maxLat: 18.7, minLng: 73.7, maxLng: 74.0 },
    });
    assert.equal(unwrapList(pendingBbox.data, ['items']).length, 0);

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved'),
      200,
      'T3-U07 re-approve',
    );

    const newBbox = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: tag, minLat: 18.4, maxLat: 18.7, minLng: 73.7, maxLng: 74.0 },
    });
    assert.ok(unwrapList(newBbox.data, ['items']).some((i) => readId(i) === sale.id));

    const oldBbox = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: tag, minLat: 12.9, maxLat: 13.1, minLng: 80.1, maxLng: 80.3 },
    });
    assert.equal(unwrapList(oldBbox.data, ['items']).length, 0);
  });

  it('T3-U08 (F-15 x F-16 x F-01): Zero-broker & RBAC invariants enforced across all new upgrade endpoints', async () => {
    const supaBroker = await apiRequest<JsonRecord>('POST', '/api/auth/supabase', {
      body: buildSupabaseFallbackBody({ role: 'broker' }),
    });
    assertStatus(supaBroker, 403, 'T3-U08 supabase broker rejected');

    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const profileBroker = await apiRequest<JsonRecord>('PATCH', '/api/auth/profile', {
      token: buyer.token,
      body: { role: 'broker' },
    });
    assertStatus(profileBroker, 403, 'T3-U08 profile broker escalation rejected');

    const buyerUpload = await uploadTestMedia(
      { token: buyer.token },
      { mediaType: 'ownership_proof', kind: 'pdf' },
    );
    // Buyer may or may not be allowed to upload media, or at least cannot create listings/auto-verify
    if (buyerUpload.res.status === 201) {
      const buyerSale = await apiRequest<JsonRecord>('POST', '/api/sales', {
        token: buyer.token,
        body: buildSalePayload({ mediaIds: [buyerUpload.id] }).payload,
      });
      assertStatus(buyerSale, 403, 'T3-U08 buyer cannot submit sale');
    } else {
      assertStatus(buyerUpload.res, 403, 'T3-U08 buyer upload blocked');
    }

    const sale = await createSaleListing(owner.token);
    const ownerAutoVerify = await apiRequest<JsonRecord>(
      'POST',
      `/api/admin/listings/sale/${sale.id}/auto-verify`,
      { token: owner.token },
    );
    assertStatus(ownerAutoVerify, 403, 'T3-U08 owner cannot trigger admin auto-verify');

    await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved');
    const ownerNotifs = await apiRequest<JsonRecord>('GET', '/api/notifications', {
      token: owner.token,
    });
    const notifId = readId(unwrapList(ownerNotifs.data, ['notifications', 'items'])[0]);
    const crossRead = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/notifications/${notifId}/read`,
      { token: buyer.token },
    );
    assertStatus(crossRead, [403, 404], 'T3-U08 buyer cannot read owner notification');
  });
});
