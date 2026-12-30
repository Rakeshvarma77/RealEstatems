import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  apiRequest,
  getAdminToken,
  loginUser,
  readBool,
  readId,
  readIsActive,
  readNum,
  readPricePerSqft,
  readRejectionReason,
  readStr,
  readVerificationStatus,
  registerAndLogin,
  registerUser,
  uniqueId,
  unwrapCombinedListings,
  unwrapEntity,
  unwrapList,
  verifyListingAsAdmin,
  type JsonRecord,
} from './helpers/client.ts';
import {
  buildProofBundle,
  buildRentalPayload,
  buildSalePayload,
  buildUserPayload,
  createAndApproveSale,
  createRentalListing,
  createSaleListing,
} from './helpers/fixtures.ts';
import {
  assertApproxEqual,
  assertProofsPresent,
  assertProofsRedacted,
  assertStatus,
} from './helpers/assertions.ts';

describe('Tier 1 — Auth, Owner Submissions, Admin Verification & Anti-Fake Gate (F-01..F-06)', () => {
  // =========================================================================
  // F-01: Broker-Free Auth & Role Enforcement
  // =========================================================================
  it('T1-F01-01: Register buyer account returns 201, token, role=buyer, isBroker=false, no passwordHash', async () => {
    const payload = buildUserPayload('buyer');
    const res = await registerUser(payload);
    assertStatus(res, 201, 'T1-F01-01 register buyer');

    const token = readStr(res.data, 'token', 'accessToken', 'access_token');
    const user = unwrapEntity(res.data, ['user', 'data']);
    assert.ok(token && token.length > 0, 'Expected non-empty auth token');
    assert.equal(readStr(user, 'role'), 'buyer');
    assert.equal(readBool(user, 'isBroker', 'is_broker'), false);
    assert.equal(user.passwordHash, undefined);
    assert.equal(user.password_hash, undefined);
    assert.equal(readStr(user, 'email')?.toLowerCase(), String(payload.email).toLowerCase());
  });

  it('T1-F01-02: Register tenant account returns 201, token, role=tenant, isBroker=false', async () => {
    const payload = buildUserPayload('tenant');
    const res = await registerUser(payload);
    assertStatus(res, 201, 'T1-F01-02 register tenant');

    const token = readStr(res.data, 'token', 'accessToken', 'access_token');
    const user = unwrapEntity(res.data, ['user', 'data']);
    assert.ok(token && token.length > 0, 'Expected non-empty auth token');
    assert.equal(readStr(user, 'role'), 'tenant');
    assert.equal(readBool(user, 'isBroker', 'is_broker'), false);
  });

  it('T1-F01-03: Register owner account returns 201, token, role=owner, isBroker=false', async () => {
    const payload = buildUserPayload('owner');
    const res = await registerUser(payload);
    assertStatus(res, 201, 'T1-F01-03 register owner');

    const token = readStr(res.data, 'token', 'accessToken', 'access_token');
    const user = unwrapEntity(res.data, ['user', 'data']);
    assert.ok(token && token.length > 0, 'Expected non-empty auth token');
    assert.equal(readStr(user, 'role'), 'owner');
    assert.equal(readBool(user, 'isBroker', 'is_broker'), false);
  });

  it('T1-F01-04: Login and fetch /api/auth/me returns matching registered profile', async () => {
    const payload = buildUserPayload('buyer', { city: 'Pune' });
    const reg = await registerAndLogin(payload);

    const loginRes = await loginUser(reg.email, reg.password);
    assertStatus(loginRes, 200, 'T1-F01-04 login');
    const loginToken = readStr(loginRes.data, 'token', 'accessToken', 'access_token');
    assert.ok(loginToken && loginToken.length > 0, 'Expected token on login');

    const meRes = await apiRequest<JsonRecord>('GET', '/api/auth/me', {
      token: loginToken,
    });
    assertStatus(meRes, 200, 'T1-F01-04 /api/auth/me');
    const meUser = unwrapEntity(meRes.data, ['user', 'data']);
    assert.equal(readStr(meUser, 'email')?.toLowerCase(), reg.email.toLowerCase());
    assert.equal(readStr(meUser, 'role'), 'buyer');
    assert.equal(
      readStr(meUser, 'fullName', 'full_name', 'name'),
      String(payload.fullName),
    );
  });

  it('T1-F01-05: Seeded admin login & RBAC verification on /api/admin/listings', async () => {
    const admin = await getAdminToken();
    const meRes = await apiRequest<JsonRecord>('GET', '/api/auth/me', {
      token: admin.token,
    });
    assertStatus(meRes, 200, 'T1-F01-05 admin /api/auth/me');
    const meUser = unwrapEntity(meRes.data, ['user', 'data']);
    assert.equal(readStr(meUser, 'role'), 'admin');

    const queueRes = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
    });
    assertStatus(queueRes, 200, 'T1-F01-05 admin /api/admin/listings');
  });

  // =========================================================================
  // F-02: Owner Sale Property & Land Submission
  // =========================================================================
  it('T1-F02-01: Submit 2BHK residential apartment sale forces pending and computes pricePerSqft', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { payload } = buildSalePayload({
      propertyType: '2BHK',
      propertyCategory: 'property',
      configuration: '2BHK',
      sizeSqft: 1200,
      askingPrice: 8400000,
    });
    const res = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: payload,
    });
    assertStatus(res, 201, 'T1-F02-01 create 2BHK sale');
    const entity = unwrapEntity(res.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(entity), 'pending');
    assert.equal(readIsActive(entity), true);
    assertApproxEqual(readPricePerSqft(entity), 7000, 0.05, '2BHK pricePerSqft');
  });

  it('T1-F02-02: Submit residential plot / land sale with patta_khata proof', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const proofs = buildProofBundle('PLOT', 'patta_khata');
    const { payload } = buildSalePayload(
      {
        propertyType: 'plot',
        propertyCategory: 'land',
        configuration: 'plot',
        sizeSqft: 2400,
        askingPrice: 6000000,
      },
      proofs,
    );
    const res = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: payload,
    });
    assertStatus(res, 201, 'T1-F02-02 create plot sale');
    const entity = unwrapEntity(res.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(entity), 'pending');
    assert.equal(readStr(entity, 'propertyType', 'property_type'), 'plot');
    assert.equal(readStr(entity, 'propertyCategory', 'property_category'), 'land');
    assertApproxEqual(readPricePerSqft(entity), 2500, 0.05, 'plot pricePerSqft');
  });

  it('T1-F02-03: Submit agricultural/open land with coordinates persists latitude & longitude', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { payload } = buildSalePayload({
      propertyType: 'land',
      propertyCategory: 'land',
      configuration: 'land',
      sizeSqft: 4000,
      askingPrice: 7200000,
      latitude: 12.9716,
      longitude: 77.5946,
    });
    const res = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: payload,
    });
    assertStatus(res, 201, 'T1-F02-03 create land with coords');
    const entity = unwrapEntity(res.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(entity), 'pending');
    assertApproxEqual(readNum(entity, 'latitude'), 12.9716, 0.0005, 'latitude');
    assertApproxEqual(readNum(entity, 'longitude'), 77.5946, 0.0005, 'longitude');
  });

  it('T1-F02-04: Submit villa and commercial sale types both persist with pending status', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const villa = await createSaleListing(owner.token, {
      propertyType: 'villa',
      propertyCategory: 'property',
      configuration: '4BHK',
      sizeSqft: 3000,
      askingPrice: 24000000,
    });
    const commercial = await createSaleListing(owner.token, {
      propertyType: 'commercial',
      propertyCategory: 'property',
      configuration: 'office',
      sizeSqft: 1800,
      askingPrice: 18000000,
    });

    assert.equal(readVerificationStatus(villa.entity), 'pending');
    assert.equal(readStr(villa.entity, 'propertyType', 'property_type'), 'villa');
    assert.equal(readVerificationStatus(commercial.entity), 'pending');
    assert.equal(
      readStr(commercial.entity, 'propertyType', 'property_type'),
      'commercial',
    );
  });

  it('T1-F02-05: Server computes pricePerSqft accurately for non-round division', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const created = await createSaleListing(owner.token, {
      sizeSqft: 1135,
      askingPrice: 7500000,
    });
    const expected = Number((7500000 / 1135).toFixed(2));
    assertApproxEqual(
      readPricePerSqft(created.entity),
      expected,
      0.01,
      'non-round pricePerSqft',
    );
  });

  // =========================================================================
  // F-03: Owner Bachelor/Student Rental Submission
  // =========================================================================
  it('T1-F03-01: Submit per_room bachelor shared flat forces pending', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { payload } = buildRentalPayload({
      roomCount: 2,
      sharingOption: 'shared_flat',
      rentBasis: 'per_room',
      maxOccupants: 4,
      monthlyRent: 24000,
      securityDeposit: 48000,
      utilitiesMonthly: 2000,
      messIncluded: false,
      bachelorAllowed: true,
    });
    const res = await apiRequest<JsonRecord>('POST', '/api/rentals', {
      token: owner.token,
      body: payload,
    });
    assertStatus(res, 201, 'T1-F03-01 create shared_flat');
    const entity = unwrapEntity(res.data, ['rental', 'listing', 'data']);
    assert.equal(readVerificationStatus(entity), 'pending');
    assert.equal(readStr(entity, 'rentBasis', 'rent_basis'), 'per_room');
    assertApproxEqual(readNum(entity, 'monthlyRent', 'monthly_rent'), 24000, 0.01, 'monthlyRent');
  });

  it('T1-F03-02: Submit per_bed triple-sharing student PG near university hub', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const created = await createRentalListing(owner.token, {
      roomCount: 1,
      sharingOption: 'triple',
      rentBasis: 'per_bed',
      maxOccupants: 3,
      monthlyRent: 7500,
      messIncluded: true,
      messFeeMonthly: 0,
      studentAllowed: true,
      nearbyHub: 'Christ University',
    });
    assert.equal(readVerificationStatus(created.entity), 'pending');
    assert.equal(readStr(created.entity, 'sharingOption', 'sharing_option'), 'triple');
    assert.equal(readStr(created.entity, 'rentBasis', 'rent_basis'), 'per_bed');
    assert.equal(readBool(created.entity, 'messIncluded', 'mess_included'), true);
  });

  it('T1-F03-03: Submit single room with girls preference, optional mess fee and amenities', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const created = await createRentalListing(owner.token, {
      roomCount: 1,
      sharingOption: 'single',
      rentBasis: 'per_room',
      maxOccupants: 1,
      genderPreference: 'girls',
      messIncluded: false,
      messFeeMonthly: 3500,
      amenities: ['wifi', 'geyser'],
    });
    assert.equal(readVerificationStatus(created.entity), 'pending');
    assert.equal(readStr(created.entity, 'genderPreference', 'gender_preference'), 'girls');
    assertApproxEqual(
      readNum(created.entity, 'messFeeMonthly', 'mess_fee_monthly'),
      3500,
      0.01,
      'messFeeMonthly',
    );
  });

  it('T1-F03-04: Submit quad_dorm rental with zero deposit', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const created = await createRentalListing(owner.token, {
      roomCount: 1,
      sharingOption: 'quad_dorm',
      maxOccupants: 4,
      securityDeposit: 0,
      rentBasis: 'per_bed',
      monthlyRent: 5500,
    });
    assert.equal(readVerificationStatus(created.entity), 'pending');
    assertApproxEqual(
      readNum(created.entity, 'securityDeposit', 'security_deposit'),
      0,
      0.01,
      'zero securityDeposit',
    );
  });

  it('T1-F03-05: Submit double-sharing rental with boys preference and coordinates', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const created = await createRentalListing(owner.token, {
      roomCount: 1,
      sharingOption: 'double',
      rentBasis: 'per_bed',
      maxOccupants: 2,
      monthlyRent: 8500,
      genderPreference: 'boys',
      latitude: 12.9141,
      longitude: 77.6412,
    });
    assert.equal(readVerificationStatus(created.entity), 'pending');
    assert.equal(readStr(created.entity, 'genderPreference', 'gender_preference'), 'boys');
    assertApproxEqual(readNum(created.entity, 'latitude'), 12.9141, 0.0005, 'latitude');
    assertApproxEqual(readNum(created.entity, 'longitude'), 77.6412, 0.0005, 'longitude');
  });

  // =========================================================================
  // F-04: Owner Listing Management & Re-Verification
  // =========================================================================
  it('T1-F04-01: Owner lists own pending, approved, and rejected listings with rejectionReason', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const s1 = await createSaleListing(owner.token, { title: `OwnerPending ${uniqueId('p')}` });
    const s2 = await createSaleListing(owner.token, { title: `OwnerApproved ${uniqueId('a')}` });
    const s3 = await createSaleListing(owner.token, { title: `OwnerRejected ${uniqueId('r')}` });

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', s2.id, 'approved'),
      200,
      'approve s2',
    );
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', s3.id, 'rejected', {
        rejectionReason: 'Unclear deed',
      }),
      200,
      'reject s3',
    );

    const listRes = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    assertStatus(listRes, 200, 'T1-F04-01 owner listings');
    const items = unwrapCombinedListings(listRes.data);
    const byId = new Map(items.map((item) => [readId(item), item]));

    assert.equal(readVerificationStatus(byId.get(s1.id)), 'pending');
    assert.equal(readVerificationStatus(byId.get(s2.id)), 'approved');
    assert.equal(readVerificationStatus(byId.get(s3.id)), 'rejected');
    assert.equal(readRejectionReason(byId.get(s3.id)), 'Unclear deed');
  });

  it('T1-F04-02: Owner sees own unredacted document proofs in /api/owner/listings', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const created = await createSaleListing(owner.token);

    const listRes = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    assertStatus(listRes, 200, 'T1-F04-02 owner listings');
    const items = unwrapCombinedListings(listRes.data);
    const mine = items.find((i) => readId(i) === created.id);
    assert.ok(mine, 'Expected owner listing in /api/owner/listings');
    assertProofsPresent(
      mine,
      {
        documentNumber: String(created.payload.documentNumber),
        ownershipProofRef: String(created.payload.ownershipProofRef),
        addressProofRef: String(created.payload.addressProofRef),
      },
      'T1-F04-02 owner own proofs',
    );
  });

  it('T1-F04-03: Editing an approved sale listing resets verificationStatus to pending and hides it publicly', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      askingPrice: 8400000,
    });

    const beforeRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(beforeRes, 200, 'T1-F04-03 approved sale visible before edit');

    const patchRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { askingPrice: 9100000 },
      },
    );
    assertStatus(patchRes, 200, 'T1-F04-03 owner edit sale');
    const updated = unwrapEntity(patchRes.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(updated), 'pending');

    const detailAfter = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(detailAfter, 404, 'T1-F04-03 edited sale hidden from public detail');

    const searchAfter = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(searchAfter, 200, 'T1-F04-03 public search');
    const list = unwrapList(searchAfter.data);
    assert.equal(
      list.some((item) => readId(item) === sale.id),
      false,
      'Edited listing must not appear in public search',
    );
  });

  it('T1-F04-04: Editing a rejected rental listing resets to pending and can be approved', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'rejected', {
        rejectionReason: 'Missing Khata',
      }),
      200,
      'reject rental',
    );

    const newDoc = `DOC-REUPLOAD-${uniqueId('khata').toUpperCase()}`;
    const patchRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/rental/${rental.id}`,
      {
        token: owner.token,
        body: { documentNumber: newDoc },
      },
    );
    assertStatus(patchRes, 200, 'T1-F04-04 owner resubmit rental');
    const patched = unwrapEntity(patchRes.data, ['rental', 'listing', 'data']);
    assert.equal(readVerificationStatus(patched), 'pending');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'approved'),
      200,
      'T1-F04-04 re-approve rental',
    );

    const searchRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: rental.tag },
    });
    assertStatus(searchRes, 200, 'T1-F04-04 public rental search');
    const rentals = unwrapList(searchRes.data);
    assert.equal(
      rentals.some((item) => readId(item) === rental.id),
      true,
      'Re-approved rental should appear in public /api/rentals',
    );
  });

  it('T1-F04-05: Owner deactivates approved listing and hides it from public search and detail', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const deactivateRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { isActive: false },
      },
    );
    assertStatus(deactivateRes, 200, 'T1-F04-05 deactivate listing');
    const deactivated = unwrapEntity(deactivateRes.data, ['sale', 'listing', 'data']);
    assert.equal(readIsActive(deactivated), false);

    const detailAfter = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(detailAfter, 404, 'T1-F04-05 inactive listing returns 404 publicly');

    const searchAfter = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(searchAfter, 200, 'T1-F04-05 public search');
    assert.equal(
      unwrapList(searchAfter.data).some((item) => readId(item) === sale.id),
      false,
      'Inactive listing must be excluded from public search',
    );

    // Reactivate cleanly
    const reactivateRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { isActive: true },
      },
    );
    assertStatus(reactivateRes, 200, 'T1-F04-05 reactivate listing');
  });

  // =========================================================================
  // F-05: Admin Verification Queue & Approval Gate
  // =========================================================================
  it('T1-F05-01: Admin views pending queue with full unredacted document proofs', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);
    const rental = await createRentalListing(owner.token);

    const queueRes = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'pending' },
    });
    assertStatus(queueRes, 200, 'T1-F05-01 admin pending queue');
    const items = unwrapCombinedListings(queueRes.data);
    const foundSale = items.find((item) => readId(item) === sale.id);
    const foundRental = items.find((item) => readId(item) === rental.id);
    assert.ok(foundSale, 'Expected pending sale in admin queue');
    assert.ok(foundRental, 'Expected pending rental in admin queue');

    assertProofsPresent(
      foundSale,
      {
        documentNumber: String(sale.payload.documentNumber),
        ownershipProofRef: String(sale.payload.ownershipProofRef),
        addressProofRef: String(sale.payload.addressProofRef),
      },
      'T1-F05-01 admin sale proof visibility',
    );
    assertProofsPresent(
      foundRental,
      {
        documentNumber: String(rental.payload.documentNumber),
        ownershipProofRef: String(rental.payload.ownershipProofRef),
        addressProofRef: String(rental.payload.addressProofRef),
      },
      'T1-F05-01 admin rental proof visibility',
    );
  });

  it('T1-F05-02: Admin approves pending sale listing sets verifiedAt/verifiedBy and exposes publicly', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    const verifyRes = await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved', {
      adminNotes: 'Verified deed',
    });
    assertStatus(verifyRes, 200, 'T1-F05-02 approve sale');
    const verified = unwrapEntity(verifyRes.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(verified), 'approved');
    const verifiedAt = readStr(verified, 'verifiedAt', 'verified_at');
    const verifiedBy = readStr(verified, 'verifiedBy', 'verified_by');
    assert.ok(verifiedAt && verifiedAt.length > 0, 'Expected non-null verifiedAt');
    assert.equal(verifiedBy, readId(admin.user));

    const publicRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(publicRes, 200, 'T1-F05-02 approved sale accessible publicly');
  });

  it('T1-F05-03: Admin approves pending rental listing and exposes publicly', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    const verifyRes = await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'approved');
    assertStatus(verifyRes, 200, 'T1-F05-03 approve rental');
    const verified = unwrapEntity(verifyRes.data, ['rental', 'listing', 'data']);
    assert.equal(readVerificationStatus(verified), 'approved');

    const publicRes = await apiRequest<JsonRecord>('GET', `/api/rentals/${rental.id}`);
    assertStatus(publicRes, 200, 'T1-F05-03 approved rental accessible publicly');
  });

  it('T1-F05-04: Admin rejects listing with mandatory reason and keeps in rejected queue', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    const rejectRes = await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
      rejectionReason: 'Mismatch in survey number',
    });
    assertStatus(rejectRes, 200, 'T1-F05-04 reject sale');
    const rejected = unwrapEntity(rejectRes.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(rejected), 'rejected');
    assert.equal(readRejectionReason(rejected), 'Mismatch in survey number');

    const rejectedQueue = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'rejected' },
    });
    assertStatus(rejectedQueue, 200, 'T1-F05-04 rejected queue');
    const found = unwrapCombinedListings(rejectedQueue.data).find(
      (i) => readId(i) === sale.id,
    );
    assert.ok(found, 'Expected rejected listing in admin rejected queue');
  });

  it('T1-F05-05: Admin filters queue by status and kind accurately', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const pendingSale = await createSaleListing(owner.token);
    const approvedSale = await createAndApproveSale(owner.token, admin.token);
    const rejectedRental = await createRentalListing(owner.token);
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rejectedRental.id, 'rejected', {
        rejectionReason: 'Duplicate proof',
      }),
      200,
      'reject rental for filter test',
    );

    const approvedRes = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'approved' },
    });
    assertStatus(approvedRes, 200, 'T1-F05-05 status=approved');
    const approvedItems = unwrapCombinedListings(approvedRes.data);
    assert.ok(approvedItems.some((i) => readId(i) === approvedSale.id));
    assert.equal(
      approvedItems.some((i) => readId(i) === pendingSale.id),
      false,
    );

    const rentalRes = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { kind: 'rental', status: 'rejected' },
    });
    assertStatus(rentalRes, 200, 'T1-F05-05 kind=rental&status=rejected');
    const rentalItems = unwrapCombinedListings(rentalRes.data);
    assert.ok(rentalItems.some((i) => readId(i) === rejectedRental.id));
    assert.equal(
      rentalItems.some((i) => readId(i) === approvedSale.id),
      false,
    );
  });

  // =========================================================================
  // F-06: Strict Anti-Fake Public Read & Inquiry Gate
  // =========================================================================
  it('T1-F06-01: Pending sale and rental excluded from public list searches', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const sale = await createSaleListing(owner.token);
    const rental = await createRentalListing(owner.token);

    const salesRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(salesRes, 200, 'T1-F06-01 public sales search');
    assert.equal(unwrapList(salesRes.data).length, 0);

    const rentalsRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: rental.tag },
    });
    assertStatus(rentalsRes, 200, 'T1-F06-01 public rentals search');
    assert.equal(unwrapList(rentalsRes.data).length, 0);
  });

  it('T1-F06-02: Pending and rejected detail endpoints return 404 for both sales and rentals', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);
    const rental = await createRentalListing(owner.token);

    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T1-F06-02 pending sale detail',
    );
    assertStatus(
      await apiRequest('GET', `/api/rentals/${rental.id}`),
      404,
      'T1-F06-02 pending rental detail',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
        rejectionReason: 'Invalid doc',
      }),
      200,
      'reject sale',
    );
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'rejected', {
        rejectionReason: 'Invalid doc',
      }),
      200,
      'reject rental',
    );

    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T1-F06-02 rejected sale detail',
    );
    assertStatus(
      await apiRequest('GET', `/api/rentals/${rental.id}`),
      404,
      'T1-F06-02 rejected rental detail',
    );
  });

  it('T1-F06-03: Public search and detail redact raw document and proof numbers', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const marker = uniqueId('sec');
    const saleSecrets = [
      `DOC-SECRET-99881-${marker}`,
      `OWN-SECRET-77665-${marker}`,
      `ADDR-SECRET-55443-${marker}`,
    ];
    const rentalSecrets = [
      `DOC-SECRET-R-99881-${marker}`,
      `OWN-SECRET-R-77665-${marker}`,
      `ADDR-SECRET-R-55443-${marker}`,
    ];

    const sale = await createAndApproveSale(owner.token, admin.token, {
      documentNumber: saleSecrets[0],
      ownershipProofRef: saleSecrets[1],
      addressProofRef: saleSecrets[2],
    });
    const rental = await createRentalListing(owner.token, {
      documentNumber: rentalSecrets[0],
      ownershipProofRef: rentalSecrets[1],
      addressProofRef: rentalSecrets[2],
    });
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'approved'),
      200,
      'approve rental',
    );

    const salesListRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(salesListRes, 200, 'T1-F06-03 sales list');
    assertProofsRedacted(salesListRes.data, saleSecrets, 'T1-F06-03 public sales list');

    const saleDetailRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(saleDetailRes, 200, 'T1-F06-03 sale detail');
    assertProofsRedacted(saleDetailRes.data, saleSecrets, 'T1-F06-03 public sale detail');
    const saleDetail = unwrapEntity(saleDetailRes.data, ['sale', 'listing', 'data']);
    assert.equal(readVerificationStatus(saleDetail), 'approved');

    const rentalsListRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: rental.tag },
    });
    assertStatus(rentalsListRes, 200, 'T1-F06-03 rentals list');
    assertProofsRedacted(rentalsListRes.data, rentalSecrets, 'T1-F06-03 public rentals list');

    const rentalDetailRes = await apiRequest<JsonRecord>('GET', `/api/rentals/${rental.id}`);
    assertStatus(rentalDetailRes, 200, 'T1-F06-03 rental detail');
    assertProofsRedacted(
      rentalDetailRes.data,
      rentalSecrets,
      'T1-F06-03 public rental detail',
    );
    const rentalDetail = unwrapEntity(rentalDetailRes.data, ['rental', 'listing', 'data']);
    assert.equal(readVerificationStatus(rentalDetail), 'approved');
  });

  it('T1-F06-04: Inquiry blocked on pending and rejected sale listings (403 or 409)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    const pendingInqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: {
        listingKind: 'sale',
        listingId: sale.id,
        inquiryType: 'inquiry',
        message: 'Attempting inquiry on pending sale',
      },
    });
    assertStatus(pendingInqRes, [403, 409], 'T1-F06-04 inquiry on pending sale');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
        rejectionReason: 'Incomplete papers',
      }),
      200,
      'reject sale',
    );

    const rejectedInqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: {
        listingKind: 'sale',
        listingId: sale.id,
        inquiryType: 'inquiry',
        message: 'Attempting inquiry on rejected sale',
      },
    });
    assertStatus(rejectedInqRes, [403, 409], 'T1-F06-04 inquiry on rejected sale');

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: buyer.token,
    });
    assertStatus(sentRes, 200, 'T1-F06-04 sent inquiries');
    assert.equal(unwrapList(sentRes.data).length, 0);
  });

  it('T1-F06-05: Inquiry blocked on pending and rejected rental listings (403 or 409)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    const pendingInqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: {
        listingKind: 'rental',
        listingId: rental.id,
        inquiryType: 'inquiry',
        occupantCount: 1,
        message: 'Attempting inquiry on pending rental',
      },
    });
    assertStatus(pendingInqRes, [403, 409], 'T1-F06-05 inquiry on pending rental');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'rejected', {
        rejectionReason: 'Fake proof',
      }),
      200,
      'reject rental',
    );

    const rejectedInqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: {
        listingKind: 'rental',
        listingId: rental.id,
        inquiryType: 'inquiry',
        occupantCount: 1,
        message: 'Attempting inquiry on rejected rental',
      },
    });
    assertStatus(rejectedInqRes, [403, 409], 'T1-F06-05 inquiry on rejected rental');

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: tenant.token,
    });
    assertStatus(sentRes, 200, 'T1-F06-05 sent inquiries');
    assert.equal(unwrapList(sentRes.data).length, 0);
  });
});
