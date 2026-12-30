import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  apiRequest,
  getAdminToken,
  readId,
  readNum,
  readRateComparison,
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
  buildBrokerProbePayload,
  buildInquiryPayload,
  buildReferenceRatePayload,
  buildRentalPayload,
  buildSalePayload,
  buildUserPayload,
  buildVisitRequestPayload,
  createAndApproveRental,
  createAndApproveSale,
  createRentalListing,
  createSaleListing,
} from './helpers/fixtures.ts';
import {
  assertApproxEqual,
  assertProofsRedacted,
  assertStatus,
  oracleEmi,
  oracleRateComparison,
  oracleRentalSplit,
  oracleStampDuty,
  runEmiCalculator,
  runRentalSplitCalculator,
  runStampDutyCalculator,
} from './helpers/assertions.ts';

describe('Tier 3 — Cross-Feature Pairwise Interactions (T3-01..T3-16)', () => {
  it('T3-01 (F-01 x F-02): Owner submission succeeds, buyer submission 403, broker registration blocked', async () => {
    const brokerRes = await registerUser(buildBrokerProbePayload('broker'));
    assertStatus(brokerRes, [400, 403], 'T3-01 broker register blocked');

    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));

    const { payload } = buildSalePayload();
    const ownerRes = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: payload,
    });
    assertStatus(ownerRes, 201, 'T3-01 owner POST /api/sales');
    assert.equal(
      readVerificationStatus(unwrapEntity(ownerRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );

    const buyerRes = await apiRequest('POST', '/api/sales', {
      token: buyer.token,
      body: buildSalePayload().payload,
    });
    assertStatus(buyerRes, 403, 'T3-01 buyer POST /api/sales blocked');
  });

  it('T3-02 (F-01 x F-03): Owner rental submission succeeds, tenant submission blocked 403', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));

    const ownerRes = await apiRequest<JsonRecord>('POST', '/api/rentals', {
      token: owner.token,
      body: buildRentalPayload().payload,
    });
    assertStatus(ownerRes, 201, 'T3-02 owner POST /api/rentals');
    assert.equal(
      readVerificationStatus(unwrapEntity(ownerRes.data, ['rental', 'listing', 'data'])),
      'pending',
    );

    const tenantRes = await apiRequest('POST', '/api/rentals', {
      token: tenant.token,
      body: buildRentalPayload().payload,
    });
    assertStatus(tenantRes, 403, 'T3-02 tenant POST /api/rentals blocked');
  });

  it('T3-03 (F-02 x F-05 x F-06): Sale pending hidden -> admin approves -> public visible with redacted proofs', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createSaleListing(owner.token);

    assertStatus(await apiRequest('GET', `/api/sales/${sale.id}`), 404, 'T3-03 pending 404');
    const preSearch = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assert.equal(unwrapList(preSearch.data).length, 0);

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved'),
      200,
      'T3-03 approve sale',
    );

    const postDetail = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(postDetail, 200, 'T3-03 approved detail');
    assertProofsRedacted(postDetail.data, sale.secrets, 'T3-03 redacted detail');

    const postSearch = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(postSearch, 200, 'T3-03 approved search');
    assert.equal(unwrapList(postSearch.data).some((i) => readId(i) === sale.id), true);
    assertProofsRedacted(postSearch.data, sale.secrets, 'T3-03 redacted search');
  });

  it('T3-04 (F-03 x F-05 x F-06): Rental pending hidden -> admin approves -> public visible with redacted proofs', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    assertStatus(
      await apiRequest('GET', `/api/rentals/${rental.id}`),
      404,
      'T3-04 pending 404',
    );
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'approved'),
      200,
      'T3-04 approve rental',
    );

    const postDetail = await apiRequest<JsonRecord>('GET', `/api/rentals/${rental.id}`);
    assertStatus(postDetail, 200, 'T3-04 approved rental detail');
    assertProofsRedacted(postDetail.data, rental.secrets, 'T3-04 redacted rental detail');
  });

  it('T3-05 (F-04 x F-06 x F-05): Approved sale edited by owner re-gates to pending until admin re-approves', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      askingPrice: 8000000,
    });

    const editRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { askingPrice: 9200000 },
      },
    );
    assertStatus(editRes, 200, 'T3-05 owner edit approved sale');
    assert.equal(
      readVerificationStatus(unwrapEntity(editRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );
    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T3-05 hidden after edit',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved'),
      200,
      'T3-05 admin re-approve',
    );

    const reApproved = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(reApproved, 200, 'T3-05 visible after re-approval');
    assert.equal(
      readNum(unwrapEntity(reApproved.data, ['sale', 'listing', 'data']), 'askingPrice', 'asking_price'),
      9200000,
    );
  });

  it('T3-06 (F-04 x F-05 x F-14): Rejected rental edited -> pending -> admin approves -> tenant inquiry succeeds', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'rejected', {
        rejectionReason: 'Provide updated tax receipt',
      }),
      200,
      'T3-06 reject rental',
    );
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: tenant.token,
        body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
      }),
      [403, 409],
      'T3-06 inquiry blocked while rejected',
    );

    const patchRes = await apiRequest('PATCH', `/api/owner/listings/rental/${rental.id}`, {
      token: owner.token,
      body: { documentNumber: `DOC-FIXED-${uniqueId('r').toUpperCase()}` },
    });
    assertStatus(patchRes, 200, 'T3-06 owner edit rejected rental');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'approved'),
      200,
      'T3-06 admin approve resubmitted rental',
    );

    const inqRes = await apiRequest('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 2 }),
    });
    assertStatus(inqRes, 201, 'T3-06 tenant inquiry succeeds after approval');
  });

  it('T3-07 (F-05 x F-06 x F-08): Buyer inquiry succeeds while approved, blocked immediately upon admin revocation', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer1 = await registerAndLogin(buildUserPayload('buyer'));
    const buyer2 = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer1.token,
        body: buildInquiryPayload('sale', sale.id),
      }),
      201,
      'T3-07 first buyer inquiry succeeds',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
        rejectionReason: 'Suspicious listing revoked',
      }),
      200,
      'T3-07 revoke sale',
    );

    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T3-07 revoked detail 404',
    );
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer2.token,
        body: buildInquiryPayload('sale', sale.id),
      }),
      [403, 409],
      'T3-07 second buyer inquiry blocked',
    );
  });

  it('T3-08 (F-07 x F-09): Multi-criteria sales search attaches accurate rateComparison per matching item', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const rate = buildReferenceRatePayload({
      propertyCategory: 'residential',
      marketRatePerSqft: 8000,
      govtCircleRatePerSqft: 5500,
    });
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: rate,
      }),
      [200, 201],
      'T3-08 seed rate',
    );

    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      propertyType: '2BHK',
      sizeSqft: 1000,
      askingPrice: 7600000, // ppsf = 7600 (-5% => below)
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: {
        city: String(rate.city),
        propertyType: '2BHK',
        maxBudget: 8000000,
        q: sale.tag,
      },
    });
    assertStatus(res, 200, 'T3-08 filtered sales search');
    const items = unwrapList(res.data);
    assert.equal(items.length, 1);
    const rc = readRateComparison(items[0]);
    assert.ok(rc, 'Expected attached rateComparison on search result');
    const exp = oracleRateComparison(7600000, 1000, 8000, 5500);
    assertApproxEqual(
      readNum(rc, 'marketDeltaPct', 'marketDiffPct', 'deltaVsMarketPct'),
      exp.marketDeltaPct,
      0.1,
      'T3-08 search marketDeltaPct',
    );
  });

  it('T3-09 (F-09 x F-05): Admin PUT reference rate update propagates live to GET /api/sales/:id', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const rate = buildReferenceRatePayload({
      propertyCategory: 'residential',
      marketRatePerSqft: 8000,
      govtCircleRatePerSqft: 5000,
    });
    const rateRes = await apiRequest<JsonRecord>('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: rate,
    });
    assertStatus(rateRes, [200, 201], 'T3-09 create rate');
    const rateId = readId(unwrapEntity(rateRes.data, ['rate', 'referenceRate', 'data']));

    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      sizeSqft: 1000,
      askingPrice: 8000000,
    });

    assertStatus(
      await apiRequest('PUT', `/api/admin/reference-rates/${rateId}`, {
        token: admin.token,
        body: { ...rate, marketRatePerSqft: 10000, govtCircleRatePerSqft: 6400 },
      }),
      200,
      'T3-09 update rate',
    );

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`)).data,
      ['sale', 'listing', 'data'],
    );
    const rc = readRateComparison(detail);
    assert.ok(rc);
    // ppsf=8000 vs market=10000 (-20%), vs govt=6400 (+25%)
    assertApproxEqual(
      readNum(rc, 'marketDeltaPct', 'marketDiffPct', 'deltaVsMarketPct'),
      -20,
      0.1,
      'T3-09 live marketDeltaPct',
    );
    assertApproxEqual(
      readNum(rc, 'govtDeltaPct', 'govtDiffPct', 'deltaVsGovtPct'),
      25,
      0.1,
      'T3-09 live govtDeltaPct',
    );
  });

  it('T3-10 (F-09 x F-11): Live rateComparison govtCircleRatePerSqft triggers higher statutory stamp duty base', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const rate = buildReferenceRatePayload({
      propertyCategory: 'land',
      marketRatePerSqft: 3000,
      govtCircleRatePerSqft: 2500,
    });
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: rate,
      }),
      [200, 201],
      'T3-10 create land rate',
    );

    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      propertyType: 'plot',
      propertyCategory: 'land',
      sizeSqft: 2400,
      askingPrice: 4800000, // 2000/sqft < govt 2500/sqft (govt value = 60,00,000)
    });

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`)).data,
      ['sale', 'listing', 'data'],
    );
    const rc = readRateComparison(detail);
    assert.ok(rc);
    const govtRate = readNum(rc, 'govtCircleRatePerSqft', 'govt_circle_rate_per_sqft') ?? 0;
    const sizeSqft = readNum(detail, 'sizeSqft', 'size_sqft') ?? 0;
    const agreedPrice = readNum(detail, 'askingPrice', 'asking_price') ?? 0;

    const stamp = await runStampDutyCalculator({
      agreedPrice,
      govtGuidanceValue: govtRate * sizeSqft,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(stamp.taxableValue, 6000000);
    assertApproxEqual(stamp.stampDuty, 300000, 1, 'T3-10 stampDuty on govt base');
  });

  it('T3-11 (F-07 x F-10 x F-11): Buyer searches 2BHK -> detail -> EMI + Stamp Duty closing cash matches oracle', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      propertyType: '2BHK',
      sizeSqft: 1200,
      askingPrice: 9000000,
    });

    const searchRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag, propertyType: '2BHK', maxBudget: 9500000 },
    });
    assertStatus(searchRes, 200, 'T3-11 search');
    const foundId = readId(unwrapList(searchRes.data)[0]);
    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${foundId}`)).data,
      ['sale', 'listing', 'data'],
    );
    const price = readNum(detail, 'askingPrice', 'asking_price') ?? 0;
    const downPayment = price * 0.2;

    const emi = await runEmiCalculator({
      propertyPrice: price,
      downPayment,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    const stamp = await runStampDutyCalculator({
      agreedPrice: price,
      govtGuidanceValue: price * 0.8,
      stampDutyPct: 5,
      registrationPct: 1,
      downPayment,
    });
    const expEmi = oracleEmi({
      propertyPrice: price,
      downPayment,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    const expStamp = oracleStampDuty({
      agreedPrice: price,
      govtGuidanceValue: price * 0.8,
      stampDutyPct: 5,
      registrationPct: 1,
      downPayment,
    });

    assertApproxEqual(emi.monthlyEmi, expEmi.monthlyEmi, 2, 'T3-11 EMI');
    assertApproxEqual(stamp.upfrontCashNeeded, expStamp.upfrontCashNeeded, 2, 'T3-11 upfrontCash');
  });

  it('T3-12 (F-12 x F-13): Student searches per_room and per_bed rentals under budget and computes split', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('t312');

    const perRoom = await createAndApproveRental(owner.token, admin.token, {
      title: `Room ${batch}`,
      rentBasis: 'per_room',
      monthlyRent: 24000,
      securityDeposit: 48000,
      utilitiesMonthly: 3000,
    });
    const perBed = await createAndApproveRental(owner.token, admin.token, {
      title: `Bed ${batch}`,
      rentBasis: 'per_bed',
      sharingOption: 'triple',
      monthlyRent: 7500,
      securityDeposit: 15000,
      utilitiesMonthly: 0,
      messIncluded: true,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: batch, maxBudget: 25000 },
    });
    assertStatus(res, 200, 'T3-12 search rentals');
    assert.equal(unwrapList(res.data).length, 2);

    const dRoom = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/rentals/${perRoom.id}`)).data,
      ['rental', 'listing', 'data'],
    );
    const splitRoom = await runRentalSplitCalculator({
      monthlyRent: readNum(dRoom, 'monthlyRent', 'monthly_rent') ?? 0,
      rentBasis: 'per_room',
      sharers: 3,
      securityDeposit: readNum(dRoom, 'securityDeposit', 'security_deposit') ?? 0,
      depositIsTotal: true,
      utilitiesMonthly: readNum(dRoom, 'utilitiesMonthly', 'utilities_monthly') ?? 0,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
      userMonthlyBudget: 10000,
    });
    const expRoom = oracleRentalSplit({
      monthlyRent: 24000,
      rentBasis: 'per_room',
      sharers: 3,
      securityDeposit: 48000,
      depositIsTotal: true,
      utilitiesMonthly: 3000,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
      userMonthlyBudget: 10000,
    });
    assert.equal(splitRoom.perPersonMonthlyTotal, expRoom.perPersonMonthlyTotal);
    assert.equal(splitRoom.withinBudget, true);

    const dBed = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/rentals/${perBed.id}`)).data,
      ['rental', 'listing', 'data'],
    );
    const splitBed = await runRentalSplitCalculator({
      monthlyRent: readNum(dBed, 'monthlyRent', 'monthly_rent') ?? 0,
      rentBasis: 'per_bed',
      sharers: 3,
      securityDeposit: readNum(dBed, 'securityDeposit', 'security_deposit') ?? 0,
      depositIsTotal: false,
      utilitiesMonthly: 0,
      utilitiesIsTotal: false,
      messFeePerPerson: 0,
      userMonthlyBudget: 8000,
    });
    assert.equal(splitBed.perPersonRent, 7500);
    assert.equal(splitBed.withinBudget, true);
  });

  it('T3-13 (F-08 x F-04): Bidirectional buyer visit request -> owner schedules -> buyer sees update', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const reqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(reqRes, 201, 'T3-13 buyer visit request');
    const inqId = readId(unwrapEntity(reqRes.data, ['inquiry', 'data']));

    const recRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/received', {
      token: owner.token,
    });
    assert.ok(unwrapList(recRes.data).some((i) => readId(i) === inqId));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
        token: owner.token,
        body: { status: 'scheduled', ownerReply: 'Gate pass ready at 11 AM' },
      }),
      200,
      'T3-13 owner schedule visit',
    );

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: buyer.token,
    });
    const updated = unwrapList(sentRes.data).find((i) => readId(i) === inqId);
    assert.equal(readStr(updated, 'status'), 'scheduled');
  });

  it('T3-14 (F-14 x F-04): Bidirectional student rental inquiry -> landlord replies -> student sees reply', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const reqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 3 }),
    });
    assertStatus(reqRes, 201, 'T3-14 tenant rental inquiry');
    const inqId = readId(unwrapEntity(reqRes.data, ['inquiry', 'data']));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
        token: owner.token,
        body: { status: 'responded', ownerReply: 'Room fits 3 students, visit anytime' },
      }),
      200,
      'T3-14 landlord respond',
    );

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: tenant.token,
    });
    const updated = unwrapList(sentRes.data).find((i) => readId(i) === inqId);
    assert.equal(readStr(updated, 'status'), 'responded');
    assert.equal(
      readStr(updated, 'ownerReply', 'owner_reply'),
      'Room fits 3 students, visit anytime',
    );
  });

  it('T3-15 (F-02 x F-03 x F-04): Unified owner portfolio manages both sale & rental and isolates from other owners', async () => {
    const ownerA = await registerAndLogin(buildUserPayload('owner'));
    const ownerB = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();

    const saleA = await createAndApproveSale(ownerA.token, admin.token);
    const rentalA = await createAndApproveRental(ownerA.token, admin.token);
    const saleB = await createAndApproveSale(ownerB.token, admin.token);

    const listA = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: ownerA.token,
    });
    assertStatus(listA, 200, 'T3-15 ownerA portfolio');
    const idsA = unwrapCombinedListings(listA.data).map((i) => readId(i));
    assert.ok(idsA.includes(saleA.id));
    assert.ok(idsA.includes(rentalA.id));
    assert.equal(idsA.includes(saleB.id), false);
  });

  it('T3-16 (F-07 x F-12): Same city/area sale and rental remain strictly disjoint across /api/sales and /api/rentals', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sharedTag = uniqueId('disjoint');

    const sale = await createAndApproveSale(owner.token, admin.token, {
      title: `SaleItem ${sharedTag}`,
      city: 'Bengaluru',
      area: 'Indiranagar',
    });
    const rental = await createAndApproveRental(owner.token, admin.token, {
      title: `RentalItem ${sharedTag}`,
      city: 'Bengaluru',
      area: 'Indiranagar',
    });

    const salesRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { city: 'Bengaluru', area: 'Indiranagar', q: sharedTag },
    });
    const rentalsRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { city: 'Bengaluru', area: 'Indiranagar', q: sharedTag },
    });
    assert.deepEqual(unwrapList(salesRes.data).map((i) => readId(i)), [sale.id]);
    assert.deepEqual(unwrapList(rentalsRes.data).map((i) => readId(i)), [rental.id]);
  });
});
