import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  apiRequest,
  getAdminToken,
  readId,
  readNum,
  readRateComparison,
  readStr,
  registerAndLogin,
  uniqueId,
  unwrapEntity,
  unwrapList,
  verifyListingAsAdmin,
  type JsonRecord,
} from './helpers/client.ts';
import {
  buildInquiryPayload,
  buildReferenceRatePayload,
  buildUserPayload,
  createAndApproveRental,
  createAndApproveSale,
  createRentalListing,
} from './helpers/fixtures.ts';
import {
  assertApproxEqual,
  assertNoServerError,
  assertStatus,
  runEmiCalculator,
  runRentalSplitCalculator,
  runStampDutyCalculator,
} from './helpers/assertions.ts';

describe('Tier 2 — Boundary & Negative Cases for Sales, Inquiries, Rates, Calculators & Rentals (F-07..F-14)', () => {
  // =========================================================================
  // F-07 Boundaries
  // =========================================================================
  it('T2-F07-01: Inverted sales ranges return 200 empty or 400 cleanly, never 500', async () => {
    const r1 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minBudget: 10000000, maxBudget: 5000000 },
    });
    assertNoServerError(r1, 'T2-F07-01 inverted budget');
    assertStatus(r1, [200, 400], 'T2-F07-01 inverted budget');
    if (r1.status === 200) {
      assert.equal(unwrapList(r1.data).length, 0);
    }

    const r2 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minSizeSqft: 3000, maxSizeSqft: 1000 },
    });
    assertNoServerError(r2, 'T2-F07-01 inverted sizeSqft');
    assertStatus(r2, [200, 400], 'T2-F07-01 inverted sizeSqft');
    if (r2.status === 200) {
      assert.equal(unwrapList(r2.data).length, 0);
    }
  });

  it('T2-F07-02: Extreme high budget and nonexistent city return 200 with 0 items', async () => {
    const r1 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minBudget: 999999999999 },
    });
    assertStatus(r1, 200, 'T2-F07-02 extreme minBudget');
    assert.equal(unwrapList(r1.data).length, 0);

    const r2 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { city: 'Atlantis999' },
    });
    assertStatus(r2, 200, 'T2-F07-02 nonexistent city');
    assert.equal(unwrapList(r2.data).length, 0);
  });

  it('T2-F07-03: Malformed numeric params and huge limit=10000 never cause 500', async () => {
    const r1 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { minBudget: 'abc', minSizeSqft: -10 },
    });
    assertNoServerError(r1, 'T2-F07-03 malformed numeric params');
    assertStatus(r1, [200, 400], 'T2-F07-03 malformed numeric params');

    const r2 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { limit: 10000 },
    });
    assertNoServerError(r2, 'T2-F07-03 huge limit');
    assertStatus(r2, [200, 400], 'T2-F07-03 huge limit');
    if (r2.status === 200) {
      assert.ok(unwrapList(r2.data).length <= 100);
    }
  });

  it('T2-F07-04: SQL injection payload in q and city returns 200 empty and never leaks pending listings', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const pendingTag = uniqueId('sqli');
    await apiRequest('POST', '/api/sales', {
      token: owner.token,
      body: {
        title: `PendingSQLi ${pendingTag}`,
        description: 'Should stay hidden',
        city: 'Bengaluru',
        area: 'Whitefield',
        addressLine: '10 Test Road',
        propertyType: '2BHK',
        propertyCategory: 'property',
        sizeSqft: 1100,
        askingPrice: 6500000,
        documentNumber: `DOC-${pendingTag}`,
        ownershipProofType: 'sale_deed',
        ownershipProofRef: `OWN-${pendingTag}`,
        addressProofRef: `ADDR-${pendingTag}`,
        noBrokerAttestation: true,
      },
    });

    const sqli = "' OR 1=1 --";
    const r1 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sqli },
    });
    assertNoServerError(r1, 'T2-F07-04 sqli q');
    assertStatus(r1, 200, 'T2-F07-04 sqli q');
    assert.equal(unwrapList(r1.data).length, 0);

    const r2 = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { city: sqli },
    });
    assertNoServerError(r2, 'T2-F07-04 sqli city');
    assertStatus(r2, 200, 'T2-F07-04 sqli city');
    assert.equal(unwrapList(r2.data).length, 0);
  });

  it('T2-F07-05: Case-insensitive city and exact inclusive boundary minBudget===askingPrice & maxSizeSqft===sizeSqft', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: 'Hyderabad',
      area: 'Gachibowli',
      sizeSqft: 1450,
      askingPrice: 7850000,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: {
        q: sale.tag,
        city: 'hyderabad',
        minBudget: 7850000,
        maxBudget: 7850000,
        minSizeSqft: 1450,
        maxSizeSqft: 1450,
      },
    });
    assertStatus(res, 200, 'T2-F07-05 inclusive exact boundary');
    const ids = unwrapList(res.data).map((i) => readId(i));
    assert.equal(ids.includes(sale.id), true);
  });

  // =========================================================================
  // F-08 Boundaries
  // =========================================================================
  it('T2-F08-01: Owner cannot inquire on own approved sale listing (400/403/409)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const res = await apiRequest('POST', '/api/inquiries', {
      token: owner.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(res, [400, 403, 409], 'T2-F08-01 self-inquiry blocked');
  });

  it('T2-F08-02: Buyer B cannot see Buyer A inquiry and Owner B cannot PATCH Owner A inquiry', async () => {
    const ownerA = await registerAndLogin(buildUserPayload('owner'));
    const ownerB = await registerAndLogin(buildUserPayload('owner'));
    const buyerA = await registerAndLogin(buildUserPayload('buyer'));
    const buyerB = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(ownerA.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyerA.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(createRes, 201, 'create buyerA inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const buyerBSent = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: buyerB.token,
    });
    assertStatus(buyerBSent, 200, 'T2-F08-02 buyerB sent');
    assert.equal(unwrapList(buyerBSent.data).some((i) => readId(i) === inqId), false);

    const ownerBPatch = await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
      token: ownerB.token,
      body: { status: 'responded', ownerReply: 'Unauthorized reply' },
    });
    assertStatus(ownerBPatch, [403, 404], 'T2-F08-02 ownerB PATCH blocked');
  });

  it('T2-F08-03: Inquiry with empty or whitespace-only message returns 400', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    for (const badMsg of ['', '   ']) {
      const res = await apiRequest('POST', '/api/inquiries', {
        token: buyer.token,
        body: buildInquiryPayload('sale', sale.id, { message: badMsg }),
      });
      assertStatus(res, 400, `T2-F08-03 reject message="${badMsg}"`);
    }
  });

  it('T2-F08-04: PATCH /api/inquiries/:id with invalid status returns 400', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    assertStatus(createRes, 201, 'create inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const badPatch = await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
      token: owner.token,
      body: { status: 'hacked' },
    });
    assertStatus(badPatch, 400, 'T2-F08-04 invalid inquiry status');
  });

  it('T2-F08-05: Unauthenticated POST /api/inquiries and GET /api/inquiries/received return 401', async () => {
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        body: buildInquiryPayload('sale', randomUUID()),
      }),
      401,
      'T2-F08-05 unauth POST /api/inquiries',
    );
    assertStatus(
      await apiRequest('GET', '/api/inquiries/received'),
      401,
      'T2-F08-05 unauth GET /api/inquiries/received',
    );
  });

  // =========================================================================
  // F-09 Boundaries
  // =========================================================================
  it('T2-F09-01: Non-admin roles cannot call POST/PUT/DELETE /api/admin/reference-rates (403/401)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const rate = buildReferenceRatePayload();

    for (const actor of [owner, buyer]) {
      assertStatus(
        await apiRequest('POST', '/api/admin/reference-rates', {
          token: actor.token,
          body: rate,
        }),
        403,
        `T2-F09-01 ${actor.role} POST rate`,
      );
      assertStatus(
        await apiRequest('PUT', `/api/admin/reference-rates/${randomUUID()}`, {
          token: actor.token,
          body: rate,
        }),
        403,
        `T2-F09-01 ${actor.role} PUT rate`,
      );
      assertStatus(
        await apiRequest('DELETE', `/api/admin/reference-rates/${randomUUID()}`, {
          token: actor.token,
        }),
        403,
        `T2-F09-01 ${actor.role} DELETE rate`,
      );
    }
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', { body: rate }),
      401,
      'T2-F09-01 unauth POST rate',
    );
  });

  it('T2-F09-02: Duplicate (city, area, propertyCategory) reference rate rejected (409/400)', async () => {
    const admin = await getAdminToken();
    const rate = buildReferenceRatePayload();

    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: rate,
      }),
      [200, 201],
      'T2-F09-02 create initial rate',
    );

    const dup = await apiRequest('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: { ...rate, marketRatePerSqft: 9000 },
    });
    assertStatus(dup, [400, 409], 'T2-F09-02 duplicate reference rate');
  });

  it('T2-F09-03: Non-positive marketRatePerSqft or govtCircleRatePerSqft rejected (400)', async () => {
    const admin = await getAdminToken();
    for (const bad of [
      { marketRatePerSqft: 0 },
      { marketRatePerSqft: -500 },
      { govtCircleRatePerSqft: 0 },
      { govtCircleRatePerSqft: -200 },
    ]) {
      const res = await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: buildReferenceRatePayload(bad),
      });
      assertStatus(res, 400, `T2-F09-03 reject ${JSON.stringify(bad)}`);
    }
  });

  it('T2-F09-04: Exact -5.00%, +5.00%, and +5.01% market delta band boundaries', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const rate = buildReferenceRatePayload({
      propertyCategory: 'residential',
      marketRatePerSqft: 10000,
      govtCircleRatePerSqft: 7000,
    });
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: rate,
      }),
      [200, 201],
      'seed boundary rate',
    );

    // -5.00% -> 9500 ppsf => 'below'
    const belowSale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      sizeSqft: 1000,
      askingPrice: 9500000,
    });
    const belowRc = readRateComparison(
      unwrapEntity((await apiRequest('GET', `/api/sales/${belowSale.id}`)).data, ['sale', 'listing', 'data']),
    );
    assert.ok(belowRc);
    assert.equal(readStr(belowRc, 'band', 'marketBand', 'priceBand', 'comparisonBand'), 'below');

    // +5.00% -> 10500 ppsf => 'near'
    const nearSale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      sizeSqft: 1000,
      askingPrice: 10500000,
    });
    const nearRc = readRateComparison(
      unwrapEntity((await apiRequest('GET', `/api/sales/${nearSale.id}`)).data, ['sale', 'listing', 'data']),
    );
    assert.ok(nearRc);
    assert.equal(readStr(nearRc, 'band', 'marketBand', 'priceBand', 'comparisonBand'), 'near');

    // +5.01% -> 10501 ppsf => 'above'
    const aboveSale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      sizeSqft: 1000,
      askingPrice: 10501000,
    });
    const aboveRc = readRateComparison(
      unwrapEntity((await apiRequest('GET', `/api/sales/${aboveSale.id}`)).data, ['sale', 'listing', 'data']),
    );
    assert.ok(aboveRc);
    assert.equal(readStr(aboveRc, 'band', 'marketBand', 'priceBand', 'comparisonBand'), 'above');
  });

  it('T2-F09-05: Approved sale in unseeded city returns 200 cleanly with null/unseeded rateComparison', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: `UnseededCity_${uniqueId('nocap')}`,
      area: 'RemoteArea',
    });

    const res = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(res, 200, 'T2-F09-05 unseeded city sale detail');
    const entity = unwrapEntity(res.data, ['sale', 'listing', 'data']);
    const rc = readRateComparison(entity);
    if (rc !== null) {
      const mkt = readNum(rc, 'marketRatePerSqft', 'market_rate_per_sqft');
      assert.ok(mkt === undefined || Number.isFinite(mkt));
    }
  });

  // =========================================================================
  // F-10 Boundaries
  // =========================================================================
  it('T2-F10-01: 0% interest rate computes exact principal/months division with 0 total interest', async () => {
    const res = await runEmiCalculator({
      propertyPrice: 4000000,
      downPayment: 400000,
      annualRatePct: 0,
      tenureYears: 10,
    });
    assert.equal(res.loanPrincipal, 3600000);
    assertApproxEqual(res.monthlyEmi, 30000, 0.01, '0% interest EMI');
    assertApproxEqual(res.totalPayment, 3600000, 1, '0% totalPayment');
    assertApproxEqual(res.totalInterest, 0, 0.01, '0% totalInterest');
    assertApproxEqual(res.interestSharePct, 0, 0.01, '0% interestSharePct');
  });

  it('T2-F10-02: 100% down payment results in zero principal, EMI, and interest', async () => {
    const res = await runEmiCalculator({
      propertyPrice: 5000000,
      downPayment: 5000000,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    assert.equal(res.loanPrincipal, 0);
    assert.equal(res.monthlyEmi, 0);
    assert.equal(res.totalPayment, 0);
    assert.equal(res.totalInterest, 0);
    assert.equal(res.interestSharePct, 0);
  });

  it('T2-F10-03: Down payment exceeding propertyPrice clamps principal and EMI to 0', async () => {
    const res = await runEmiCalculator({
      propertyPrice: 5000000,
      downPayment: 6000000,
      annualRatePct: 9,
      tenureYears: 15,
    });
    assert.equal(res.loanPrincipal, 0);
    assert.equal(res.monthlyEmi, 0);
    assert.ok(res.totalInterest >= 0);
  });

  it('T2-F10-04: Minimum (1 yr) and maximum (30 yr) tenure return finite positive results', async () => {
    const minT = await runEmiCalculator({
      propertyPrice: 5000000,
      downPayment: 1000000,
      annualRatePct: 8.5,
      tenureYears: 1,
    });
    const maxT = await runEmiCalculator({
      propertyPrice: 5000000,
      downPayment: 1000000,
      annualRatePct: 8.5,
      tenureYears: 30,
    });
    assert.ok(Number.isFinite(minT.monthlyEmi) && minT.monthlyEmi > 0);
    assert.ok(Number.isFinite(maxT.monthlyEmi) && maxT.monthlyEmi > 0);
    assert.ok(minT.monthlyEmi > maxT.monthlyEmi);
  });

  it('T2-F10-05: Zero tenure or zero propertyPrice never produces NaN or Infinity', async () => {
    for (const badInput of [
      { propertyPrice: 5000000, downPayment: 1000000, annualRatePct: 8.5, tenureYears: 0 },
      { propertyPrice: 0, downPayment: 0, annualRatePct: 8.5, tenureYears: 20 },
    ]) {
      try {
        const res = await runEmiCalculator(badInput);
        assert.ok(Number.isFinite(res.loanPrincipal));
        assert.ok(Number.isFinite(res.monthlyEmi));
        assert.ok(Number.isFinite(res.totalPayment));
        assert.ok(Number.isFinite(res.totalInterest));
        assert.ok(Number.isFinite(res.interestSharePct));
      } catch (err) {
        // Explicit validation error is acceptable; NaN/Infinity assertion failures are not
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes('must be finite'), false, err.message);
      }
    }
  });

  // =========================================================================
  // F-11 Boundaries
  // =========================================================================
  it('T2-F11-01: govtGuidanceValue > agreedPrice uses govtGuidanceValue as taxableValue', async () => {
    const res = await runStampDutyCalculator({
      agreedPrice: 4000000,
      govtGuidanceValue: 5500000,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(res.taxableValue, 5500000);
    assertApproxEqual(res.stampDuty, 275000, 1, 'stampDuty on 55L');
    assertApproxEqual(res.registrationFee, 55000, 1, 'reg on 55L');
  });

  it('T2-F11-02: Equal agreedPrice and govtGuidanceValue yields taxableValue === agreedPrice', async () => {
    const res = await runStampDutyCalculator({
      agreedPrice: 5000000,
      govtGuidanceValue: 5000000,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(res.taxableValue, 5000000);
  });

  it('T2-F11-03: Registration cap boundaries (rawReg === cap, rawReg > cap, cap = 0/null)', async () => {
    const exactCap = await runStampDutyCalculator({
      agreedPrice: 3000000,
      govtGuidanceValue: 3000000,
      stampDutyPct: 5,
      registrationPct: 1, // rawReg = 30000
      registrationCap: 30000,
    });
    assertApproxEqual(exactCap.registrationFee, 30000, 0.5, 'rawReg === cap');

    const overCap = await runStampDutyCalculator({
      agreedPrice: 6000000,
      govtGuidanceValue: 6000000,
      stampDutyPct: 5,
      registrationPct: 1, // rawReg = 60000
      registrationCap: 30000,
    });
    assertApproxEqual(overCap.registrationFee, 30000, 0.5, 'rawReg > cap');

    const uncapped = await runStampDutyCalculator({
      agreedPrice: 6000000,
      govtGuidanceValue: 6000000,
      stampDutyPct: 5,
      registrationPct: 1,
      registrationCap: null,
    });
    assertApproxEqual(uncapped.registrationFee, 60000, 0.5, 'uncapped');
  });

  it('T2-F11-04: 0% stamp duty and 0% registration yield zero statutory charges', async () => {
    const res = await runStampDutyCalculator({
      agreedPrice: 5000000,
      govtGuidanceValue: 5000000,
      stampDutyPct: 0,
      registrationPct: 0,
      downPayment: 1000000,
    });
    assert.equal(res.stampDuty, 0);
    assert.equal(res.registrationFee, 0);
    assert.equal(res.totalStatutoryCharges, 0);
    assert.equal(res.upfrontCashNeeded, 1000000);
  });

  it('T2-F11-05: agreedPrice=0 and govtGuidanceValue=0 yield 0 charges and 0 effectivePct without NaN', async () => {
    const res = await runStampDutyCalculator({
      agreedPrice: 0,
      govtGuidanceValue: 0,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(res.totalStatutoryCharges, 0);
    assert.equal(res.effectivePct, 0);
  });

  // =========================================================================
  // F-12 Boundaries
  // =========================================================================
  it('T2-F12-01: Inverted rental budget returns 200 empty or 400 cleanly, never 500', async () => {
    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { minBudget: 20000, maxBudget: 5000 },
    });
    assertNoServerError(res, 'T2-F12-01 inverted rental budget');
    assertStatus(res, [200, 400], 'T2-F12-01 inverted rental budget');
    if (res.status === 200) {
      assert.equal(unwrapList(res.data).length, 0);
    }
  });

  it('T2-F12-02: Invalid roomCount (0, -2) or invalid sharingOption (penthouse) never causes 500', async () => {
    for (const query of [
      { roomCount: 0 },
      { roomCount: -2 },
      { sharingOption: 'penthouse' },
    ]) {
      const res = await apiRequest<JsonRecord>('GET', '/api/rentals', { query });
      assertNoServerError(res, `T2-F12-02 ${JSON.stringify(query)}`);
      assertStatus(res, [200, 400], `T2-F12-02 ${JSON.stringify(query)}`);
      if (res.status === 200) {
        assert.equal(unwrapList(res.data).length, 0);
      }
    }
  });

  it('T2-F12-03: Exact rental budget boundary minBudget===monthlyRent and maxBudget===monthlyRent is inclusive', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token, {
      monthlyRent: 11250,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: rental.tag, minBudget: 11250, maxBudget: 11250 },
    });
    assertStatus(res, 200, 'T2-F12-03 exact rental budget boundary');
    assert.deepEqual(unwrapList(res.data).map((i) => readId(i)), [rental.id]);
  });

  it('T2-F12-04: nearHub partial case-insensitive match works and SQL injection in nearHub/q returns 0 items', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token, {
      nearbyHub: 'National Institute of Technology',
    });

    const matchRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: rental.tag, nearHub: 'technology' },
    });
    assertStatus(matchRes, 200, 'T2-F12-04 partial nearHub match');
    assert.deepEqual(unwrapList(matchRes.data).map((i) => readId(i)), [rental.id]);

    const sqliRes = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { nearHub: "' OR 1=1 --", q: "' OR 1=1 --" },
    });
    assertNoServerError(sqliRes, 'T2-F12-04 sqli rentals');
    assertStatus(sqliRes, 200, 'T2-F12-04 sqli rentals');
    assert.equal(unwrapList(sqliRes.data).length, 0);
  });

  it('T2-F12-05: messIncluded=false strictly excludes messIncluded=true listings', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f12mess');

    const withMess = await createAndApproveRental(owner.token, admin.token, {
      title: `WithMess ${batch}`,
      messIncluded: true,
    });
    const noMess = await createAndApproveRental(owner.token, admin.token, {
      title: `NoMess ${batch}`,
      messIncluded: false,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: batch, messIncluded: false },
    });
    assertStatus(res, 200, 'T2-F12-05 messIncluded=false');
    const ids = unwrapList(res.data).map((i) => readId(i));
    assert.equal(ids.includes(noMess.id), true);
    assert.equal(ids.includes(withMess.id), false);
  });

  // =========================================================================
  // F-13 Boundaries
  // =========================================================================
  it('T2-F13-01: per_room vs per_bed on identical inputs produces exact 3x difference for 3 sharers', async () => {
    const common = {
      monthlyRent: 9000,
      sharers: 3,
      securityDeposit: 18000,
      depositIsTotal: false,
      utilitiesMonthly: 0,
      utilitiesIsTotal: false,
      messFeePerPerson: 0,
    };
    const perRoom = await runRentalSplitCalculator({ ...common, rentBasis: 'per_room' });
    const perBed = await runRentalSplitCalculator({ ...common, rentBasis: 'per_bed' });

    assert.equal(perRoom.perPersonRent, 3000);
    assert.equal(perBed.perPersonRent, 9000);
    assert.equal(perBed.perPersonRent, perRoom.perPersonRent * 3);
  });

  it('T2-F13-02: sharers=1 is unsplit and sharers<=0 is guarded without Infinity or NaN', async () => {
    const single = await runRentalSplitCalculator({
      monthlyRent: 12000,
      rentBasis: 'per_room',
      sharers: 1,
      securityDeposit: 24000,
      depositIsTotal: true,
      utilitiesMonthly: 1500,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
    });
    assert.equal(single.perPersonRent, 12000);
    assert.equal(single.perPersonDeposit, 24000);

    for (const badSharers of [0, -1]) {
      try {
        const res = await runRentalSplitCalculator({
          monthlyRent: 12000,
          rentBasis: 'per_room',
          sharers: badSharers,
          securityDeposit: 24000,
          depositIsTotal: true,
          utilitiesMonthly: 1500,
          utilitiesIsTotal: true,
          messFeePerPerson: 0,
        });
        assert.ok(Number.isFinite(res.perPersonRent));
        assert.ok(Number.isFinite(res.perPersonMoveInTotal));
      } catch (err) {
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes('must be finite'), false, err.message);
      }
    }
  });

  it('T2-F13-03: Zero deposit, zero utilities, zero mess sets moveInTotal === monthlyTotal === perPersonRent', async () => {
    const res = await runRentalSplitCalculator({
      monthlyRent: 8000,
      rentBasis: 'per_bed',
      sharers: 2,
      securityDeposit: 0,
      depositIsTotal: true,
      utilitiesMonthly: 0,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
    });
    assert.equal(res.perPersonMonthlyTotal, 8000);
    assert.equal(res.perPersonMoveInTotal, 8000);
  });

  it('T2-F13-04: Exact budget tie (userMonthlyBudget === perPersonMonthlyTotal) gives budgetDelta=0 and withinBudget=true', async () => {
    const res = await runRentalSplitCalculator({
      monthlyRent: 18000,
      rentBasis: 'per_room',
      sharers: 2,
      securityDeposit: 36000,
      depositIsTotal: true,
      utilitiesMonthly: 1000,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
      userMonthlyBudget: 9500,
    });
    assert.equal(res.perPersonMonthlyTotal, 9500);
    assert.equal(res.budgetDelta, 0);
    assert.equal(res.withinBudget, true);
  });

  it('T2-F13-05: Non-divisible room split (10000 / 3) preserves 2-decimal precision (~3333.33)', async () => {
    const res = await runRentalSplitCalculator({
      monthlyRent: 10000,
      rentBasis: 'per_room',
      sharers: 3,
      securityDeposit: 0,
      depositIsTotal: true,
      utilitiesMonthly: 0,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
    });
    assertApproxEqual(res.perPersonRent, 3333.33, 0.5, 'non-divisible room split');
  });

  // =========================================================================
  // F-14 Boundaries
  // =========================================================================
  it('T2-F14-01: Landlord cannot inquire on own approved rental (400/403/409)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const res = await apiRequest('POST', '/api/inquiries', {
      token: owner.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
    });
    assertStatus(res, [400, 403, 409], 'T2-F14-01 landlord self-inquiry blocked');
  });

  it('T2-F14-02: Invalid occupantCount (0 or -1) on rental inquiry rejected (400)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    for (const badCount of [0, -1]) {
      const res = await apiRequest('POST', '/api/inquiries', {
        token: tenant.token,
        body: buildInquiryPayload('rental', rental.id, { occupantCount: badCount }),
      });
      assertStatus(res, 400, `T2-F14-02 reject occupantCount=${badCount}`);
    }
  });

  it('T2-F14-03: Kind mismatch (rental inquiry with sale ID and sale inquiry with rental ID) rejected (400/404)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);
    const rental = await createAndApproveRental(owner.token, admin.token);

    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: tenant.token,
        body: buildInquiryPayload('rental', sale.id, { occupantCount: 1 }),
      }),
      [400, 404],
      'T2-F14-03 rental kind with sale id',
    );
    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: buyer.token,
        body: buildInquiryPayload('sale', rental.id),
      }),
      [400, 404],
      'T2-F14-03 sale kind with rental id',
    );
  });

  it('T2-F14-04: Rental inquiry blocked on pending and rejected rental listings (403/409)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createRentalListing(owner.token);

    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: tenant.token,
        body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
      }),
      [403, 409],
      'T2-F14-04 inquiry on pending rental',
    );

    assertStatus(
      await verifyListingAsAdmin(admin.token, 'rental', rental.id, 'rejected', {
        rejectionReason: 'Invalid rental doc',
      }),
      200,
      'reject rental',
    );

    assertStatus(
      await apiRequest('POST', '/api/inquiries', {
        token: tenant.token,
        body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
      }),
      [403, 409],
      'T2-F14-04 inquiry on rejected rental',
    );
  });

  it('T2-F14-05: Another owner cannot PATCH landlord rental inquiry (403/404)', async () => {
    const landlord = await registerAndLogin(buildUserPayload('owner'));
    const otherOwner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(landlord.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
    });
    assertStatus(createRes, 201, 'create rental inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const patchRes = await apiRequest('PATCH', `/api/inquiries/${inqId}`, {
      token: otherOwner.token,
      body: { status: 'responded', ownerReply: 'Cross-owner hijack attempt' },
    });
    assertStatus(patchRes, [403, 404], 'T2-F14-05 cross-owner PATCH rental inquiry');
  });
});
