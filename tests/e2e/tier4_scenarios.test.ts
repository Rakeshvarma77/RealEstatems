import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  apiRequest,
  getAdminToken,
  readId,
  readNum,
  readPricePerSqft,
  readRateComparison,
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
  buildBrokerProbePayload,
  buildInquiryPayload,
  buildProofBundle,
  buildReferenceRatePayload,
  buildRentalPayload,
  buildSalePayload,
  buildUserPayload,
  buildVisitRequestPayload,
  createAndApproveRental,
  createAndApproveSale,
  createSaleListing,
} from './helpers/fixtures.ts';
import {
  assertApproxEqual,
  assertProofsPresent,
  assertProofsRedacted,
  assertStatus,
  oracleEmi,
  oracleRateComparison,
  oracleStampDuty,
  runEmiCalculator,
  runRentalSplitCalculator,
  runStampDutyCalculator,
} from './helpers/assertions.ts';

describe('Tier 4 — Real-World End-to-End Application Scenarios (T4-01..T4-08)', () => {
  it('T4-01: 2BHK Bengaluru Buyer Journey (submit -> gate -> approve -> search -> rate benchmark -> EMI + stamp duty -> visit -> schedule)', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner', { city: 'Bengaluru' }));
    const buyer = await registerAndLogin(buildUserPayload('buyer', { city: 'Bengaluru' }));

    const areaTag = `Whitefield_${uniqueId('t401')}`;
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: buildReferenceRatePayload({
          city: 'Bengaluru',
          area: areaTag,
          propertyCategory: 'residential',
          marketRatePerSqft: 8000,
          govtCircleRatePerSqft: 5500,
        }),
      }),
      [200, 201],
      'T4-01 seed Bengaluru area rate',
    );

    const proofs = buildProofBundle('T401', 'sale_deed');
    const sale = await createSaleListing(owner.token, {
      city: 'Bengaluru',
      area: areaTag,
      propertyType: '2BHK',
      propertyCategory: 'property',
      configuration: '2BHK',
      sizeSqft: 1250,
      askingPrice: 9500000, // 7600/sqft
      documentNumber: proofs.documentNumber,
      ownershipProofType: proofs.ownershipProofType,
      ownershipProofRef: proofs.ownershipProofRef,
      addressProofRef: proofs.addressProofRef,
    });
    assert.equal(readVerificationStatus(sale.entity), 'pending');

    // Hidden while pending
    assertStatus(
      await apiRequest('GET', `/api/sales/${sale.id}`),
      404,
      'T4-01 hidden while pending',
    );

    // Admin verifies proofs & approves
    const queue = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'pending', kind: 'sale' },
    });
    assertStatus(queue, 200, 'T4-01 admin queue');
    const queuedItem = unwrapCombinedListings(queue.data).find((i) => readId(i) === sale.id);
    assert.ok(queuedItem);
    assertProofsPresent(queuedItem, proofs, 'T4-01 admin sees unredacted proofs');

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved', {
        adminNotes: 'Sale deed verified',
      }),
      200,
      'T4-01 admin approves sale',
    );

    // Buyer searches and views detail
    const searchRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { city: 'Bengaluru', propertyType: '2BHK', maxBudget: 10000000, q: sale.tag },
    });
    assertStatus(searchRes, 200, 'T4-01 buyer search');
    assert.deepEqual(unwrapList(searchRes.data).map((i) => readId(i)), [sale.id]);

    const detailRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(detailRes, 200, 'T4-01 buyer detail');
    assertProofsRedacted(detailRes.data, sale.secrets, 'T4-01 redacted detail');

    const detail = unwrapEntity(detailRes.data, ['sale', 'listing', 'data']);
    assertApproxEqual(readPricePerSqft(detail), 7600, 0.05, 'T4-01 ppsf 7600');
    const rc = readRateComparison(detail);
    assert.ok(rc);
    const expRc = oracleRateComparison(9500000, 1250, 8000, 5500);
    assertApproxEqual(
      readNum(rc, 'marketDeltaPct', 'marketDiffPct', 'deltaVsMarketPct'),
      expRc.marketDeltaPct,
      0.1,
      'T4-01 marketDeltaPct (-5%)',
    );
    assert.equal(
      readStr(rc, 'band', 'marketBand', 'priceBand', 'comparisonBand'),
      expRc.band,
    );

    // Calculators: EMI (20% down, 8.5%, 20y) & Stamp Duty (5% + 1%)
    const emi = await runEmiCalculator({
      propertyPrice: 9500000,
      downPayment: 1900000,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    const expEmi = oracleEmi({
      propertyPrice: 9500000,
      downPayment: 1900000,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    assertApproxEqual(emi.monthlyEmi, expEmi.monthlyEmi, 2, 'T4-01 EMI');

    const stamp = await runStampDutyCalculator({
      agreedPrice: 9500000,
      govtGuidanceValue: 1250 * 5500,
      stampDutyPct: 5,
      registrationPct: 1,
      downPayment: 1900000,
    });
    assert.equal(stamp.taxableValue, 9500000);
    assertApproxEqual(stamp.totalStatutoryCharges, 570000, 1, 'T4-01 stamp+reg');

    // Visit request -> owner schedules -> buyer verifies
    const visitRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(visitRes, 201, 'T4-01 buyer visit request');
    const inqId = readId(unwrapEntity(visitRes.data, ['inquiry', 'data']));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
        token: owner.token,
        body: { status: 'scheduled', ownerReply: 'See you Saturday at 11 AM' },
      }),
      200,
      'T4-01 owner schedules visit',
    );

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: buyer.token,
    });
    const updated = unwrapList(sentRes.data).find((i) => readId(i) === inqId);
    assert.equal(readStr(updated, 'status'), 'scheduled');
  });

  it('T4-02: Agricultural / Residential Plot Buyer Journey (max(price, govtValue) statutory base + direct inquiry)', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));

    const rate = buildReferenceRatePayload({
      propertyCategory: 'land',
      marketRatePerSqft: 2800,
      govtCircleRatePerSqft: 2500,
    });
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: rate,
      }),
      [200, 201],
      'T4-02 seed land rate',
    );

    const plot = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      propertyType: 'plot',
      propertyCategory: 'land',
      configuration: 'plot',
      ownershipProofType: 'patta_khata',
      sizeSqft: 2400,
      askingPrice: 4800000, // 2000/sqft < govt 2500/sqft => govtValue 60,00,000
    });

    const searchRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { propertyCategory: 'land', q: plot.tag },
    });
    assertStatus(searchRes, 200, 'T4-02 buyer land search');
    assert.equal(unwrapList(searchRes.data).length, 1);

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${plot.id}`)).data,
      ['sale', 'listing', 'data'],
    );
    const rc = readRateComparison(detail);
    assert.ok(rc);
    const govtRate = readNum(rc, 'govtCircleRatePerSqft', 'govt_circle_rate_per_sqft') ?? 2500;
    const sizeSqft = readNum(detail, 'sizeSqft', 'size_sqft') ?? 2400;
    const agreedPrice = readNum(detail, 'askingPrice', 'asking_price') ?? 4800000;

    const stamp = await runStampDutyCalculator({
      agreedPrice,
      govtGuidanceValue: sizeSqft * govtRate,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    const expStamp = oracleStampDuty({
      agreedPrice: 4800000,
      govtGuidanceValue: 6000000,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(stamp.taxableValue, 6000000);
    assertApproxEqual(stamp.stampDuty, expStamp.stampDuty, 1, 'T4-02 stamp duty on 60L');

    const inqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', plot.id, {
        message: 'Interested in direct plot purchase',
      }),
    });
    assertStatus(inqRes, 201, 'T4-02 buyer land inquiry');
    const inqId = readId(unwrapEntity(inqRes.data, ['inquiry', 'data']));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
        token: owner.token,
        body: { status: 'responded', ownerReply: 'Khata extract ready to inspect' },
      }),
      200,
      'T4-02 owner replies',
    );
  });

  it('T4-03: College Freshman Triple-Sharing PG Journey (per_bed + messIncluded + nearHub + video_walkthrough)', async () => {
    const admin = await getAdminToken();
    const landlord = await registerAndLogin(buildUserPayload('owner'));
    const student = await registerAndLogin(buildUserPayload('tenant'));

    const pg = await createAndApproveRental(landlord.token, admin.token, {
      sharingOption: 'triple',
      rentBasis: 'per_bed',
      roomCount: 1,
      maxOccupants: 3,
      monthlyRent: 7200,
      securityDeposit: 15000,
      utilitiesMonthly: 0,
      messIncluded: true,
      messFeeMonthly: 0,
      studentAllowed: true,
      nearbyHub: 'RV College',
    });

    const searchRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: {
        q: pg.tag,
        sharingOption: 'triple',
        messIncluded: true,
        nearHub: 'RV',
      },
    });
    assertStatus(searchRes, 200, 'T4-03 student PG search');
    assert.deepEqual(unwrapList(searchRes.data).map((i) => readId(i)), [pg.id]);
    assertProofsRedacted(searchRes.data, pg.secrets, 'T4-03 redacted PG search');

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/rentals/${pg.id}`)).data,
      ['rental', 'listing', 'data'],
    );
    assertProofsRedacted(detail, pg.secrets, 'T4-03 redacted PG detail');

    const split = await runRentalSplitCalculator({
      monthlyRent: readNum(detail, 'monthlyRent', 'monthly_rent') ?? 7200,
      rentBasis: 'per_bed',
      sharers: 3,
      securityDeposit: readNum(detail, 'securityDeposit', 'security_deposit') ?? 15000,
      depositIsTotal: false,
      utilitiesMonthly: 0,
      utilitiesIsTotal: false,
      messFeePerPerson: 0,
      userMonthlyBudget: 8500,
    });
    assert.equal(split.perPersonRent, 7200);
    assert.equal(split.perPersonDeposit, 15000);
    assert.equal(split.perPersonMoveInTotal, 22200);
    assert.equal(split.withinBudget, true);

    const visitRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: student.token,
      body: buildVisitRequestPayload('rental', pg.id, {
        visitMode: 'video_walkthrough',
        occupantCount: 1,
      }),
    });
    assertStatus(visitRes, 201, 'T4-03 student video_walkthrough visit');
    const inqId = readId(unwrapEntity(visitRes.data, ['inquiry', 'data']));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
        token: landlord.token,
        body: { status: 'scheduled', ownerReply: 'Video call link shared for 5 PM' },
      }),
      200,
      'T4-03 landlord schedules visit',
    );
  });

  it('T4-04: 3 Bachelors Splitting a 2BHK Rental Journey (per_room split + occupantCount=3)', async () => {
    const admin = await getAdminToken();
    const landlord = await registerAndLogin(buildUserPayload('owner'));
    const bachelor = await registerAndLogin(buildUserPayload('tenant'));

    const flat = await createAndApproveRental(landlord.token, admin.token, {
      roomCount: 2,
      sharingOption: 'shared_flat',
      rentBasis: 'per_room',
      monthlyRent: 27000,
      securityDeposit: 60000,
      utilitiesMonthly: 3600,
      messIncluded: false,
      messFeeMonthly: 0,
      bachelorAllowed: true,
      maxOccupants: 3,
    });

    const searchRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: flat.tag, bachelorAllowed: true, roomCount: 2, maxBudget: 30000 },
    });
    assertStatus(searchRes, 200, 'T4-04 bachelor search');
    assert.deepEqual(unwrapList(searchRes.data).map((i) => readId(i)), [flat.id]);

    const split = await runRentalSplitCalculator({
      monthlyRent: 27000,
      rentBasis: 'per_room',
      sharers: 3,
      securityDeposit: 60000,
      depositIsTotal: true,
      utilitiesMonthly: 3600,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
      userMonthlyBudget: 11000,
    });
    assert.equal(split.perPersonRent, 9000);
    assert.equal(split.perPersonUtilities, 1200);
    assert.equal(split.perPersonMonthlyTotal, 10200);
    assert.equal(split.perPersonDeposit, 20000);
    assert.equal(split.perPersonMoveInTotal, 30200);
    assert.equal(split.withinBudget, true);
    assert.equal(split.budgetDelta, 800);

    const inqRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: bachelor.token,
      body: buildInquiryPayload('rental', flat.id, {
        occupantCount: 3,
        message: '3 working bachelors ready to move in',
      }),
    });
    assertStatus(inqRes, 201, 'T4-04 bachelor inquiry');
    const inqId = readId(unwrapEntity(inqRes.data, ['inquiry', 'data']));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
        token: landlord.token,
        body: { status: 'responded', ownerReply: 'Available for 3 bachelors from 1st' },
      }),
      200,
      'T4-04 landlord reply',
    );
  });

  it('T4-05: Dual Sale + Rental Landlord Portfolio Journey', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));

    const sale = await createAndApproveSale(owner.token, admin.token, {
      propertyType: '3BHK',
      askingPrice: 12000000,
      sizeSqft: 1650,
    });
    const rental = await createAndApproveRental(owner.token, admin.token, {
      sharingOption: 'single',
      rentBasis: 'per_room',
      roomCount: 1,
      maxOccupants: 1,
      monthlyRent: 11000,
    });

    const saleInq = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(saleInq, 201, 'T4-05 buyer sale inquiry');
    const saleInqId = readId(unwrapEntity(saleInq.data, ['inquiry', 'data']));

    const rentalInq = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
    });
    assertStatus(rentalInq, 201, 'T4-05 tenant rental inquiry');
    const rentalInqId = readId(unwrapEntity(rentalInq.data, ['inquiry', 'data']));

    const portfolio = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    assertStatus(portfolio, 200, 'T4-05 owner portfolio');
    const portfolioIds = unwrapCombinedListings(portfolio.data).map((i) => readId(i));
    assert.ok(portfolioIds.includes(sale.id));
    assert.ok(portfolioIds.includes(rental.id));

    const received = await apiRequest<JsonRecord>('GET', '/api/inquiries/received', {
      token: owner.token,
    });
    assertStatus(received, 200, 'T4-05 owner received inquiries');
    const recIds = unwrapList(received.data).map((i) => readId(i));
    assert.ok(recIds.includes(saleInqId));
    assert.ok(recIds.includes(rentalInqId));

    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${saleInqId}`, {
        token: owner.token,
        body: { status: 'responded', ownerReply: '3BHK papers ready' },
      }),
      200,
      'T4-05 reply to buyer',
    );
    assertStatus(
      await apiRequest('PATCH', `/api/inquiries/${rentalInqId}`, {
        token: owner.token,
        body: { status: 'responded', ownerReply: 'Single room available' },
      }),
      200,
      'T4-05 reply to tenant',
    );
  });

  it('T4-06: Admin Auditing Suspicious Listings, Updating Circle Rates & Revoking Approved Listing', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));

    const ratePayload = buildReferenceRatePayload({
      propertyCategory: 'residential',
      marketRatePerSqft: 7500,
      govtCircleRatePerSqft: 5000,
    });
    const rateRes = await apiRequest<JsonRecord>('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: ratePayload,
    });
    assertStatus(rateRes, [200, 201], 'T4-06 seed rate');
    const rateId = readId(unwrapEntity(rateRes.data, ['rate', 'referenceRate', 'data']));

    const suspicious = await createSaleListing(owner.token, {
      city: ratePayload.city,
      area: ratePayload.area,
      askingPrice: 500000,
      sizeSqft: 1200,
      documentNumber: `SUSPECT-DOC-${uniqueId('bad')}`,
    });
    const valid = await createAndApproveSale(owner.token, admin.token, {
      city: ratePayload.city,
      area: ratePayload.area,
      askingPrice: 7500000,
      sizeSqft: 1000,
    });

    // Admin inspects suspicious pending proofs and rejects
    const pendingRes = await apiRequest<JsonRecord>('GET', '/api/admin/listings', {
      token: admin.token,
      query: { status: 'pending', kind: 'sale' },
    });
    assertStatus(pendingRes, 200, 'T4-06 pending queue');
    const foundSusp = unwrapCombinedListings(pendingRes.data).find(
      (i) => readId(i) === suspicious.id,
    );
    assert.ok(foundSusp);
    assertProofsPresent(
      foundSusp,
      {
        documentNumber: String(suspicious.payload.documentNumber),
        ownershipProofRef: String(suspicious.payload.ownershipProofRef),
        addressProofRef: String(suspicious.payload.addressProofRef),
      },
      'T4-06 admin proof audit',
    );
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', suspicious.id, 'rejected', {
        rejectionReason: 'Suspicious valuation and forged deed ref',
      }),
      200,
      'T4-06 reject suspicious listing',
    );

    // Update circle & market rates -> verify live propagation
    assertStatus(
      await apiRequest('PUT', `/api/admin/reference-rates/${rateId}`, {
        token: admin.token,
        body: { ...ratePayload, marketRatePerSqft: 10000, govtCircleRatePerSqft: 6000 },
      }),
      200,
      'T4-06 update rate',
    );
    const detailAfterRate = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${valid.id}`)).data,
      ['sale', 'listing', 'data'],
    );
    const rc = readRateComparison(detailAfterRate);
    assert.ok(rc);
    assertApproxEqual(
      readNum(rc, 'marketDeltaPct', 'marketDiffPct', 'deltaVsMarketPct'),
      -25,
      0.1,
      'T4-06 live rateComparison update',
    );

    // Revoke previously approved listing -> immediate 404 + inquiry blocked
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', valid.id, 'rejected', {
        rejectionReason: 'Revoked during audit',
      }),
      200,
      'T4-06 revoke valid listing',
    );
    assertStatus(
      await apiRequest('GET', `/api/sales/${valid.id}`),
      404,
      'T4-06 revoked 404',
    );
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer.token,
        body: buildInquiryPayload('sale', valid.id),
      }),
      [403, 409],
      'T4-06 revoked inquiry blocked',
    );
  });

  it('T4-07: Rejected-Then-Resubmitted Property Owner Journey', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));

    const sale = await createSaleListing(owner.token, {
      askingPrice: 8400000,
      sizeSqft: 1200,
    });
    assertStatus(await apiRequest('GET', `/api/sales/${sale.id}`), 404, 'T4-07 pending 404');
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer.token,
        body: buildInquiryPayload('sale', sale.id),
      }),
      [403, 409],
      'T4-07 inquiry blocked while pending',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'rejected', {
        rejectionReason: 'Provide full EC/Deed number',
      }),
      200,
      'T4-07 admin reject',
    );

    const ownerList = await apiRequest<JsonRecord>('GET', '/api/owner/listings', {
      token: owner.token,
    });
    const rejectedItem = unwrapCombinedListings(ownerList.data).find(
      (i) => readId(i) === sale.id,
    );
    assert.equal(readVerificationStatus(rejectedItem), 'rejected');
    assert.equal(readRejectionReason(rejectedItem), 'Provide full EC/Deed number');

    const updatedDoc = `DOC-FULL-EC-${uniqueId('ec').toUpperCase()}`;
    const patchRes = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${sale.id}`,
      {
        token: owner.token,
        body: { documentNumber: updatedDoc },
      },
    );
    assertStatus(patchRes, 200, 'T4-07 owner resubmits');
    assert.equal(
      readVerificationStatus(unwrapEntity(patchRes.data, ['sale', 'listing', 'data'])),
      'pending',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', sale.id, 'approved'),
      200,
      'T4-07 admin approves resubmission',
    );

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`)).data,
      ['sale', 'listing', 'data'],
    );
    const price = readNum(detail, 'askingPrice', 'asking_price') ?? 8400000;
    const emi = await runEmiCalculator({
      propertyPrice: price,
      downPayment: price * 0.2,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    assert.ok(emi.monthlyEmi > 0);

    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer.token,
        body: buildVisitRequestPayload('sale', sale.id),
      }),
      201,
      'T4-07 buyer visit request succeeds after re-approval',
    );
  });

  it('T4-08: Broker Infiltration Attempt Across All Surfaces', async () => {
    const admin = await getAdminToken();
    const buyer = await registerAndLogin(buildUserPayload('buyer'));

    // 1. Register attempts with broker/agent/realtor/isBroker=true all blocked
    for (const role of ['broker', 'agent', 'realtor']) {
      assertStatus(
        await registerUser(buildBrokerProbePayload(role)),
        [400, 403],
        `T4-08 register role=${role}`,
      );
    }
    assertStatus(
      await registerUser(buildUserPayload('owner', { isBroker: true })),
      [400, 403],
      'T4-08 register owner with isBroker=true',
    );

    // 2. Register legitimately as owner, try bypassing attestation & approval
    const owner = await registerAndLogin(buildUserPayload('owner'));
    assertStatus(
      await apiRequest('POST', '/api/sales', {
        token: owner.token,
        body: buildSalePayload({ noBrokerAttestation: false }).payload,
      }),
      [400, 403],
      'T4-08 sale without noBrokerAttestation',
    );
    assertStatus(
      await apiRequest('POST', '/api/rentals', {
        token: owner.token,
        body: buildRentalPayload({ noBrokerAttestation: false }).payload,
      }),
      [400, 403],
      'T4-08 rental without noBrokerAttestation',
    );

    // Spoofed approval on submit
    const spoofSaleRes = await apiRequest<JsonRecord>('POST', '/api/sales', {
      token: owner.token,
      body: buildSalePayload({ verificationStatus: 'approved' }).payload,
    });
    assertStatus(spoofSaleRes, [201, 400], 'T4-08 spoofed sale status');
    let saleId: string;
    if (spoofSaleRes.status === 201) {
      const entity = unwrapEntity(spoofSaleRes.data, ['sale', 'listing', 'data']);
      assert.equal(readVerificationStatus(entity), 'pending');
      saleId = readId(entity);
    } else {
      saleId = (await createSaleListing(owner.token)).id;
    }

    // Cannot inquire while pending
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer.token,
        body: buildInquiryPayload('sale', saleId),
      }),
      [403, 409],
      'T4-08 inquiry blocked before admin verification',
    );

    // Approve, then attempt post-approval price bait-and-switch -> auto re-gated pending
    assertStatus(
      await verifyListingAsAdmin(admin.token, 'sale', saleId, 'approved'),
      200,
      'T4-08 approve sale',
    );
    const baitPatch = await apiRequest<JsonRecord>(
      'PATCH',
      `/api/owner/listings/sale/${saleId}`,
      {
        token: owner.token,
        body: { askingPrice: 14500000 },
      },
    );
    assertStatus(baitPatch, 200, 'T4-08 post-approval edit');
    assert.equal(
      readVerificationStatus(unwrapEntity(baitPatch.data, ['sale', 'listing', 'data'])),
      'pending',
    );
    assertStatus(
      await apiRequest('GET', `/api/sales/${saleId}`),
      404,
      'T4-08 hidden from buyers until admin re-verifies',
    );
  });
});
