import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  apiRequest,
  extractPaginationTotal,
  getAdminToken,
  loginUser,
  readId,
  readNum,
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
  buildBrokerProbePayload,
  buildInquiryPayload,
  buildRentalPayload,
  buildSalePayload,
  buildUserPayload,
  createAndApproveRental,
  createAndApproveSale,
  createRentalListing,
  createSaleListing,
} from './helpers/fixtures.ts';
import {
  assertNoServerError,
  assertProofsPresent,
  assertProofsRedacted,
  assertStatus,
} from './helpers/assertions.ts';

describe('Tier 2 — Boundary & Negative Cases for Auth, Listings, Admin & Anti-Fake Gate (F-01..F-06)', () => {
  // =========================================================================
  // F-01 Boundaries
  // =========================================================================
  it('T2-F01-01: Register with broker, agent, realtor, or admin role is rejected (400/403) and login fails', async () => {
    for (const badRole of ['broker', 'agent', 'realtor', 'admin']) {
      const payload = buildBrokerProbePayload(badRole);
      const regRes = await registerUser(payload);
      assertStatus(regRes, [400, 403], `T2-F01-01 reject role=${badRole}`);

      const loginRes = await loginUser(
        String(payload.email),
        String(payload.password),
      );
      assertStatus(loginRes, 401, `T2-F01-01 login blocked for rejected role=${badRole}`);
    }
  });

  it('T2-F01-02: Register with role=owner plus isBroker=true is rejected (400/403)', async () => {
    const payload = buildUserPayload('owner', { isBroker: true });
    const res = await registerUser(payload);
    assertStatus(res, [400, 403], 'T2-F01-02 reject isBroker=true');
  });

  it('T2-F01-03: Duplicate email and case-insensitive email duplicate rejected (409/400)', async () => {
    const tag = uniqueId('dup');
    const email = `DupUser_${tag}@DirectEstate.test`;
    const first = await registerUser(buildUserPayload('buyer', { email }));
    assertStatus(first, 201, 'T2-F01-03 first register');

    const exactDup = await registerUser(buildUserPayload('buyer', { email }));
    assertStatus(exactDup, [400, 409], 'T2-F01-03 exact duplicate email');

    const caseDup = await registerUser(
      buildUserPayload('buyer', { email: email.toLowerCase() }),
    );
    assertStatus(caseDup, [400, 409], 'T2-F01-03 case-insensitive duplicate email');
  });

  it('T2-F01-04: Wrong password, unknown email, and tampered/missing Bearer token return 401', async () => {
    const user = await registerAndLogin(buildUserPayload('buyer'));

    const wrongPw = await loginUser(user.email, 'WrongPassword!999');
    assertStatus(wrongPw, 401, 'T2-F01-04 wrong password');

    const unknownEmail = await loginUser(`nobody_${uniqueId()}@directestate.test`, 'Pass@12345');
    assertStatus(unknownEmail, 401, 'T2-F01-04 unknown email');

    const noTokenMe = await apiRequest('GET', '/api/auth/me');
    assertStatus(noTokenMe, 401, 'T2-F01-04 missing token');

    const badTokenMe = await apiRequest('GET', '/api/auth/me', {
      token: `${user.token}tampered`,
    });
    assertStatus(badTokenMe, 401, 'T2-F01-04 tampered token');
  });

  it('T2-F01-05: Cross-role privilege escalation (buyer->POST /api/sales, owner->GET /api/admin/listings) returns 403', async () => {
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { payload } = buildSalePayload();

    const buyerPostSale = await apiRequest('POST', '/api/sales', {
      token: buyer.token,
      body: payload,
    });
    assertStatus(buyerPostSale, 403, 'T2-F01-05 buyer cannot POST /api/sales');

    const ownerGetAdmin = await apiRequest('GET', '/api/admin/listings', {
      token: owner.token,
    });
    assertStatus(ownerGetAdmin, 403, 'T2-F01-05 owner cannot GET /api/admin/listings');
  });

  // =========================================================================
  // F-02 Boundaries
  // =========================================================================
  it('T2-F02-01: Spoofing verificationStatus=approved and verifiedBy on POST /api/sales cannot approve listing', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { payload } = buildSalePayload({
      verificationStatus: 'approved',
      verifiedBy: owner.id,
    });
    const res = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: payload,
    });
    assertStatus(res, [201, 400], 'T2-F02-01 spoof sale approval');
    if (res.status === 201) {
      const entity = unwrapEntity(res.data, ['sale', 'listing', 'data']);
      assert.equal(readVerificationStatus(entity), 'pending');
      assert.equal(entity.verifiedBy ?? null, null);
      assert.equal(entity.verified_by ?? null, null);
    }
  });

  it('T2-F02-02: Missing documentNumber, empty ownershipProofRef, or missing addressProofRef rejected (400)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    const p1 = buildSalePayload();
    delete p1.payload.documentNumber;
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: p1.payload }),
      400,
      'T2-F02-02 missing documentNumber',
    );

    const p2 = buildSalePayload({ ownershipProofRef: '' });
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: p2.payload }),
      400,
      'T2-F02-02 empty ownershipProofRef',
    );

    const p3 = buildSalePayload();
    delete p3.payload.addressProofRef;
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: p3.payload }),
      400,
      'T2-F02-02 missing addressProofRef',
    );
  });

  it('T2-F02-03: noBrokerAttestation=false or omitted on POST /api/sales rejected (400/403)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    const pFalse = buildSalePayload({ noBrokerAttestation: false });
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: pFalse.payload }),
      [400, 403],
      'T2-F02-03 noBrokerAttestation=false',
    );

    const pOmitted = buildSalePayload();
    delete pOmitted.payload.noBrokerAttestation;
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: pOmitted.payload }),
      [400, 403],
      'T2-F02-03 noBrokerAttestation omitted',
    );
  });

  it('T2-F02-04: Non-positive sizeSqft (0, -500) and askingPrice (0, -100) rejected (400)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    for (const bad of [
      { sizeSqft: 0 },
      { sizeSqft: -500 },
      { askingPrice: 0 },
      { askingPrice: -100 },
    ]) {
      const { payload } = buildSalePayload(bad);
      assertStatus(
        await apiRequest('POST', '/api/sales', { token: owner.token, body: payload }),
        400,
        `T2-F02-04 reject ${JSON.stringify(bad)}`,
      );
    }
  });

  it('T2-F02-05: Invalid propertyType (spaceship) or propertyCategory (rental) rejected (400)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    const badType = buildSalePayload({ propertyType: 'spaceship' });
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: badType.payload }),
      400,
      'T2-F02-05 invalid propertyType',
    );

    const badCat = buildSalePayload({ propertyCategory: 'rental' });
    assertStatus(
      await apiRequest('POST', '/api/sales', { token: owner.token, body: badCat.payload }),
      400,
      'T2-F02-05 invalid propertyCategory',
    );
  });

  // =========================================================================
  // F-03 Boundaries
  // =========================================================================
  it('T2-F03-01: Spoofing verificationStatus=approved in POST /api/rentals cannot approve listing', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const { payload } = buildRentalPayload({ verificationStatus: 'approved' });
    const res = await apiRequest<JsonRecord>('POST', '/api/rentals', {
      token: owner.token,
      body: payload,
    });
    assertStatus(res, [201, 400], 'T2-F03-01 spoof rental approval');
    if (res.status === 201) {
      const entity = unwrapEntity(res.data, ['rental', 'listing', 'data']);
      assert.equal(readVerificationStatus(entity), 'pending');
    }
  });

  it('T2-F03-02: Missing proofs or noBrokerAttestation=false on POST /api/rentals rejected (400/403)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    const noDoc = buildRentalPayload();
    delete noDoc.payload.documentNumber;
    assertStatus(
      await apiRequest('POST', '/api/rentals', { token: owner.token, body: noDoc.payload }),
      [400, 403],
      'T2-F03-02 missing documentNumber',
    );

    const noAttest = buildRentalPayload({ noBrokerAttestation: false });
    assertStatus(
      await apiRequest('POST', '/api/rentals', { token: owner.token, body: noAttest.payload }),
      [400, 403],
      'T2-F03-02 noBrokerAttestation=false',
    );
  });

  it('T2-F03-03: Invalid rental numeric bounds (roomCount=0, maxOccupants=0, monthlyRent=0, negative deposit/utilities) rejected (400)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    for (const bad of [
      { roomCount: 0 },
      { maxOccupants: 0 },
      { monthlyRent: 0 },
      { securityDeposit: -100 },
      { utilitiesMonthly: -1 },
    ]) {
      const { payload } = buildRentalPayload(bad);
      assertStatus(
        await apiRequest('POST', '/api/rentals', { token: owner.token, body: payload }),
        400,
        `T2-F03-03 reject ${JSON.stringify(bad)}`,
      );
    }
  });

  it('T2-F03-04: Invalid rental enums (sharingOption, rentBasis, genderPreference) rejected (400)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    for (const bad of [
      { sharingOption: 'ten_sharing' },
      { rentBasis: 'per_week' },
      { genderPreference: 'vip' },
    ]) {
      const { payload } = buildRentalPayload(bad);
      assertStatus(
        await apiRequest('POST', '/api/rentals', { token: owner.token, body: payload }),
        400,
        `T2-F03-04 reject ${JSON.stringify(bad)}`,
      );
    }
  });

  it('T2-F03-05: Buyer or tenant attempting POST /api/rentals is rejected (403)', async () => {
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const { payload } = buildRentalPayload();

    assertStatus(
      await apiRequest('POST', '/api/rentals', { token: buyer.token, body: payload }),
      403,
      'T2-F03-05 buyer POST /api/rentals',
    );
    assertStatus(
      await apiRequest('POST', '/api/rentals', { token: tenant.token, body: payload }),
      403,
      'T2-F03-05 tenant POST /api/rentals',
    );
  });

  // =========================================================================
  // F-04 Boundaries
  // =========================================================================
  it('T2-F04-01: Owner B cannot PATCH Owner A listing (403/404) and listing remains unchanged', async () => {
    const ownerA = await registerAndLogin(buildUserPayload('owner'));
    const ownerB = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(ownerA.token, admin.token, {
      askingPrice: 8400000,
    });

    const patchRes = await apiRequest('PATCH', `/api/owner/listings/sale/${sale.id}`, {
      token: ownerB.token,
      body: { askingPrice: 5000000 },
    });
    assertStatus(patchRes, [403, 404], 'T2-F04-01 cross-owner PATCH');

    const checkRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(checkRes, 200, 'T2-F04-01 original sale intact');
    const entity = unwrapEntity(checkRes.data, ['sale', 'listing', 'data']);
    assert.equal(readNum(entity, 'askingPrice', 'asking_price'), 8400000);
  });

  it('T2-F04-02: Owner cannot self-approve via PATCH verificationStatus=approved', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const sale = await createSaleListing(owner.token);

    const patchRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { verificationStatus: 'approved', askingPrice: 8500000 },
      },
    );
    assertStatus(patchRes, [200, 400, 403], 'T2-F04-02 owner spoof status via PATCH');
    const detail = await apiRequest('GET', `/api/sales/${sale.id}`);
    assertStatus(detail, 404, 'T2-F04-02 listing must remain hidden publicly');
  });

  it('T2-F04-03: Owner editing documentNumber on approved rental resets status to pending and hides publicly', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const patchRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/rental/${rental.id}`,
      {
        token: owner.token,
        body: { documentNumber: `DOC-CHANGED-${uniqueId('chg').toUpperCase()}` },
      },
    );
    assertStatus(patchRes, 200, 'T2-F04-03 edit rental documentNumber');
    assert.equal(
      readVerificationStatus(unwrapEntity(patchRes.data, ['rental', 'listing', 'data'])),
      'pending',
    );
    assertStatus(
      await apiRequest('GET', `/api/rentals/${rental.id}`),
      404,
      'T2-F04-03 hidden after documentNumber edit',
    );
  });

  it('T2-F04-04: PATCH with invalid kind or non-existent UUID returns 400 or 404', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));

    assertStatus(
      await apiRequest('PATCH', `/api/owner/listings/villa/${randomUUID()}`, {
        token: owner.token,
        body: { askingPrice: 7000000 },
      }),
      [400, 404],
      'T2-F04-04 invalid kind',
    );

    assertStatus(
      await apiRequest('PATCH', `/api/owner/listings/sale/${randomUUID()}`, {
        token: owner.token,
        body: { askingPrice: 7000000 },
      }),
      [400, 404],
      'T2-F04-04 non-existent UUID',
    );
  });

  it('T2-F04-05: PATCH with invalid values (askingPrice=-1 or sizeSqft=0) returns 400 and leaves approved listing intact', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      askingPrice: 8400000,
      sizeSqft: 1200,
    });

    assertStatus(
      await apiRequest('PATCH', `/api/owner/listings/sale/${sale.id}`, {
        token: owner.token,
        body: { askingPrice: -1 },
      }),
      400,
      'T2-F04-05 negative askingPrice on PATCH',
    );

    assertStatus(
      await apiRequest('PATCH', `/api/owner/listings/sale/${sale.id}`, {
        token: owner.token,
        body: { sizeSqft: 0 },
      }),
      400,
      'T2-F04-05 zero sizeSqft on PATCH',
    );

    const checkRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(checkRes, 200, 'T2-F04-05 approved sale still intact');
  });

  // =========================================================================
  // F-05 Boundaries
  // =========================================================================
  it('T2-F05-01: Non-admin roles (owner, buyer, tenant) cannot access admin queue or verify endpoint (403)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const sale = await createSaleListing(owner.token);

    for (const actor of [owner, buyer, tenant]) {
      assertStatus(
        await apiRequest('GET', '/api/admin/listings', { token: actor.token }),
        403,
        `T2-F05-01 ${actor.role} GET /api/admin/listings`,
      );
      assertStatus(
        await verifyListingAsAdmin(actor.token, 'sale', sale.id, 'approved'),
        403,
        `T2-F05-01 ${actor.role} PATCH verify`,
      );
    }
  });

  it('T2-F05-02: Admin rejecting without rejectionReason returns 400 and listing stays pending', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {}),
      400,
      'T2-F05-02 reject missing reason',
    );
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
        rejectionReason: '   ',
      }),
      400,
      'T2-F05-02 reject blank reason',
    );

    const ownerList = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    const mine = unwrapCombinedListings(ownerList.data).find((i) => readId(i) === sale.id);
    assert.equal(readVerificationStatus(mine), 'pending');
  });

  it('T2-F05-03: Admin revokes previously approved sale listing (approved -> rejected) hides it immediately', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const revokeRes = await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
      rejectionReason: 'Post-approval audit flag',
    });
    assertStatus(revokeRes, 200, 'T2-F05-03 revoke approved sale');
    assert.equal(
      readVerificationStatus(unwrapEntity(revokeRes.data, ['sale', 'listing', 'data'])),
      'rejected',
    );

    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T2-F05-03 revoked sale returns 404',
    );
    const searchRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(searchRes, 200, 'T2-F05-03 public search');
    assert.equal(unwrapList(searchRes.data).length, 0);
  });

  it('T2-F05-04: Admin verify with invalid decision (hold) or non-existent UUID returns 400 or 404', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    const badDecision = await apiRequest(
      'PATCH',
      `/api/admin/listings/sale/${sale.id}/verify`,
      {
        token: admin.token,
        body: { decision: 'hold' },
      },
    );
    assertStatus(badDecision, 400, 'T2-F05-04 invalid decision=hold');

    const missingId = await verifyListingAsAdmin(
      admin.token,
      'sale',
      randomUUID(),
      'approved',
    );
    assertStatus(missingId, 404, 'T2-F05-04 non-existent UUID');
  });

  it('T2-F05-05: Admin view exposes full proof refs while public GET redacts them on the same approved listing', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const adminQueue = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'approved', kind: 'sale' },
    });
    assertStatus(adminQueue, 200, 'T2-F05-05 admin approved queue');
    const adminItem = unwrapCombinedListings(adminQueue.data).find(
      (i) => readId(i) === sale.id,
    );
    assert.ok(adminItem);
    assertProofsPresent(
      adminItem,
      {
        documentNumber: String(sale.payload.documentNumber),
        ownershipProofRef: String(sale.payload.ownershipProofRef),
        addressProofRef: String(sale.payload.addressProofRef),
      },
      'T2-F05-05 admin proof visibility',
    );

    const publicDetail = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(publicDetail, 200, 'T2-F05-05 public detail');
    assertProofsRedacted(publicDetail.data, sale.secrets, 'T2-F05-05 public proof redaction');
  });

  // =========================================================================
  // F-06 Boundaries
  // =========================================================================
  it('T2-F06-01: GET /api/sales/:id and /api/rentals/:id with non-existent UUID and malformed ID return 400/404, never 500', async () => {
    for (const id of [randomUUID(), 'not-a-uuid']) {
      const s = await apiRequest('GET', `/api/sales/${id}`);
      assertNoServerError(s, `T2-F06-01 sale id=${id}`);
      assertStatus(s, [400, 404], `T2-F06-01 sale id=${id}`);

      const r = await apiRequest('GET', `/api/rentals/${id}`);
      assertNoServerError(r, `T2-F06-01 rental id=${id}`);
      assertStatus(r, [400, 404], `T2-F06-01 rental id=${id}`);
    }
  });

  it('T2-F06-02: Public pagination totals exclude pending and rejected listings', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f06total');

    await createSaleListing(owner.token, { title: `PendSale ${batch}` });
    const rejSale = await createSaleListing(owner.token, { title: `RejSale ${batch}` });
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', rejSale.id, 'rejected', {
        rejectionReason: 'Bad doc',
      }),
      200,
      'reject sale',
    );
    const appSale = await createAndApproveSale(owner.token, admin.token, {
      title: `AppSale ${batch}`,
    });

    const salesRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: batch },
    });
    assertStatus(salesRes, 200, 'T2-F06-02 sales search');
    const saleItems = unwrapList(salesRes.data);
    assert.deepEqual(saleItems.map((i) => readId(i)), [appSale.id]);
    const saleTotal = extractPaginationTotal(salesRes.data);
    if (saleTotal !== undefined) {
      assert.equal(saleTotal, 1);
    }

    await createRentalListing(owner.token, { title: `PendRent ${batch}` });
    const appRent = await createAndApproveRental(owner.token, admin.token, {
      title: `AppRent ${batch}`,
    });
    const rentalsRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: batch },
    });
    assertStatus(rentalsRes, 200, 'T2-F06-02 rentals search');
    const rentalItems = unwrapList(rentalsRes.data);
    assert.deepEqual(rentalItems.map((i) => readId(i)), [appRent.id]);
    const rentalTotal = extractPaginationTotal(rentalsRes.data);
    if (rentalTotal !== undefined) {
      assert.equal(rentalTotal, 1);
    }
  });

  it('T2-F06-03: Public GET /api/sales/:id deep JSON walk finds zero occurrences of raw proof strings', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const res = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(res, 200, 'T2-F06-03 sale detail');
    assertProofsRedacted(res.data, sale.secrets, 'T2-F06-03 deep walk');
  });

  it('T2-F06-04: POST /api/inquiries against deactivated listing (isActive=false) is blocked (403/404/409)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    assertStatus(
      await apiRequest('PATCH', `/api/owner/listings/sale/${sale.id}`, {
        token: owner.token,
        body: { isActive: false },
      }),
      200,
      'deactivate sale',
    );

    const inqRes = await apiRequest('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(inqRes, [403, 404, 409], 'T2-F06-04 inquiry on inactive listing');
  });

  it('T2-F06-05: POST /api/inquiries blocked immediately after admin revokes listing (approved -> rejected)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
        rejectionReason: 'Revoked on audit',
      }),
      200,
      'revoke sale',
    );

    const inqRes = await apiRequest('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(inqRes, [403, 409], 'T2-F06-05 inquiry on revoked listing');
  });
});
