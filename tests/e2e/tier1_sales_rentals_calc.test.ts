import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  apiRequest,
  getAdminToken,
  readId,
  readNum,
  readPricePerSqft,
  readRateComparison,
  readStr,
  registerAndLogin,
  uniqueId,
  unwrapEntity,
  unwrapList,
  type JsonRecord,
} from './helpers/client.ts';
import {
  buildInquiryPayload,
  buildReferenceRatePayload,
  buildUserPayload,
  buildVisitRequestPayload,
  createAndApproveRental,
  createAndApproveSale,
} from './helpers/fixtures.ts';
import {
  assertApproxEqual,
  assertStatus,
  oracleEmi,
  oracleRateComparison,
  oracleRentalSplit,
  oracleStampDuty,
  runEmiCalculator,
  runRentalSplitCalculator,
  runStampDutyCalculator,
} from './helpers/assertions.ts';

describe('Tier 1 — Sales Search, Inquiries, Reference Rates, Calculators & Rentals (F-07..F-14)', () => {
  // =========================================================================
  // F-07: Sales Multi-Criteria Search & Map
  // =========================================================================
  it('T1-F07-01: Filter approved sales by city and area', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f07city');

    const blr = await createAndApproveSale(owner.token, admin.token, {
      title: `BlrHome ${batch}`,
      city: 'Bengaluru',
      area: 'Whitefield',
    });
    const pune = await createAndApproveSale(owner.token, admin.token, {
      title: `PuneHome ${batch}`,
      city: 'Pune',
      area: 'Kothrud',
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { city: 'Bengaluru', area: 'Whitefield', q: batch },
    });
    assertStatus(res, 200, 'T1-F07-01 sales filter city+area');
    const items = unwrapList(res.data);
    assert.equal(items.some((i) => readId(i) === blr.id), true);
    assert.equal(items.some((i) => readId(i) === pune.id), false);
  });

  it('T1-F07-02: Filter approved sales by propertyType and propertyCategory', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f07type');

    const flat = await createAndApproveSale(owner.token, admin.token, {
      title: `Flat2BHK ${batch}`,
      propertyType: '2BHK',
      propertyCategory: 'property',
      configuration: '2BHK',
    });
    const plot = await createAndApproveSale(owner.token, admin.token, {
      title: `OpenPlot ${batch}`,
      propertyType: 'plot',
      propertyCategory: 'land',
      configuration: 'plot',
      ownershipProofType: 'patta_khata',
    });

    const typeRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { propertyType: '2BHK', q: batch },
    });
    assertStatus(typeRes, 200, 'T1-F07-02 filter propertyType');
    const typeItems = unwrapList(typeRes.data);
    assert.equal(typeItems.some((i) => readId(i) === flat.id), true);
    assert.equal(typeItems.some((i) => readId(i) === plot.id), false);

    const catRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { propertyCategory: 'land', q: batch },
    });
    assertStatus(catRes, 200, 'T1-F07-02 filter propertyCategory');
    const catItems = unwrapList(catRes.data);
    assert.equal(catItems.some((i) => readId(i) === plot.id), true);
    assert.equal(catItems.some((i) => readId(i) === flat.id), false);
  });

  it('T1-F07-03: Filter approved sales by size (minSizeSqft/maxSizeSqft) and budget (minBudget/maxBudget)', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f07range');

    const small = await createAndApproveSale(owner.token, admin.token, {
      title: `Small ${batch}`,
      sizeSqft: 1000,
      askingPrice: 5000000,
    });
    const mid = await createAndApproveSale(owner.token, admin.token, {
      title: `Mid ${batch}`,
      sizeSqft: 1500,
      askingPrice: 9000000,
    });
    const large = await createAndApproveSale(owner.token, admin.token, {
      title: `Large ${batch}`,
      sizeSqft: 2500,
      askingPrice: 16000000,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: {
        q: batch,
        minSizeSqft: 1200,
        maxSizeSqft: 2000,
        minBudget: 6000000,
        maxBudget: 10000000,
      },
    });
    assertStatus(res, 200, 'T1-F07-03 sales range filter');
    const ids = unwrapList(res.data).map((i) => readId(i));
    assert.deepEqual(ids, [mid.id]);
    assert.equal(ids.includes(small.id), false);
    assert.equal(ids.includes(large.id), false);
  });

  it('T1-F07-04: Sort order verification (price_asc, price_desc, ppsf_asc) and pagination', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f07sort');

    await createAndApproveSale(owner.token, admin.token, {
      title: `A ${batch}`,
      sizeSqft: 1000,
      askingPrice: 9000000, // ppsf 9000
    });
    await createAndApproveSale(owner.token, admin.token, {
      title: `B ${batch}`,
      sizeSqft: 2000,
      askingPrice: 6000000, // ppsf 3000
    });
    await createAndApproveSale(owner.token, admin.token, {
      title: `C ${batch}`,
      sizeSqft: 1000,
      askingPrice: 12000000, // ppsf 12000
    });

    const ascRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: batch, sort: 'price_asc' },
    });
    assertStatus(ascRes, 200, 'T1-F07-04 sort price_asc');
    const ascPrices = unwrapList(ascRes.data).map((i) =>
      readNum(i, 'askingPrice', 'asking_price') ?? 0,
    );
    assert.equal(ascPrices.length, 3);
    assert.ok(ascPrices[0] <= ascPrices[1] && ascPrices[1] <= ascPrices[2]);

    const descRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: batch, sort: 'price_desc' },
    });
    assertStatus(descRes, 200, 'T1-F07-04 sort price_desc');
    const descPrices = unwrapList(descRes.data).map((i) =>
      readNum(i, 'askingPrice', 'asking_price') ?? 0,
    );
    assert.equal(descPrices.length, 3);
    assert.ok(descPrices[0] >= descPrices[1] && descPrices[1] >= descPrices[2]);

    const ppsfRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: batch, sort: 'ppsf_asc' },
    });
    assertStatus(ppsfRes, 200, 'T1-F07-04 sort ppsf_asc');
    const ppsfs = unwrapList(ppsfRes.data).map((i) => readPricePerSqft(i) ?? 0);
    assert.equal(ppsfs.length, 3);
    assert.ok(ppsfs[0] <= ppsfs[1] && ppsfs[1] <= ppsfs[2]);

    const pageRes = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: batch, page: 1, limit: 2 },
    });
    assertStatus(pageRes, 200, 'T1-F07-04 pagination limit=2');
    assert.ok(unwrapList(pageRes.data).length <= 2);
  });

  it('T1-F07-05: Coordinates and rateComparison fields present for map and property cards', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: 'Bengaluru',
      area: 'Whitefield',
      latitude: 12.9698,
      longitude: 77.75,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: sale.tag },
    });
    assertStatus(res, 200, 'T1-F07-05 sales search');
    const found = unwrapList(res.data).find((i) => readId(i) === sale.id);
    assert.ok(found, 'Expected approved listing');
    assertApproxEqual(readNum(found, 'latitude'), 12.9698, 0.001, 'latitude');
    assertApproxEqual(readNum(found, 'longitude'), 77.75, 0.001, 'longitude');
    assert.ok(readPricePerSqft(found) !== undefined, 'Expected pricePerSqft');
    assert.ok('rateComparison' in found || 'rate_comparison' in found, 'Expected rateComparison key');
  });

  // =========================================================================
  // F-08: Direct Buyer–Owner Inquiry & Visit Workflow
  // =========================================================================
  it('T1-F08-01: Buyer submits direct inquiry on approved sale', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const res = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id, { message: 'Interested in 2BHK' }),
    });
    assertStatus(res, 201, 'T1-F08-01 create sale inquiry');
    const inq = unwrapEntity(res.data, ['inquiry', 'data']);
    assert.equal(readStr(inq, 'listingId', 'listing_id'), sale.id);
    assert.equal(readStr(inq, 'requesterId', 'requester_id'), buyer.id);
    assert.equal(readStr(inq, 'ownerId', 'owner_id'), owner.id);
    assert.equal(readStr(inq, 'status'), 'open');
  });

  it('T1-F08-02: Buyer submits scheduled visit request with date, slot, and visitMode', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const res = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id, {
        preferredVisitDate: '2027-02-15',
        preferredVisitSlot: '11:00-12:00',
        visitMode: 'in_person',
      }),
    });
    assertStatus(res, 201, 'T1-F08-02 create visit_request');
    const inq = unwrapEntity(res.data, ['inquiry', 'data']);
    assert.equal(readStr(inq, 'inquiryType', 'inquiry_type'), 'visit_request');
    assert.equal(readStr(inq, 'preferredVisitSlot', 'preferred_visit_slot'), '11:00-12:00');
    assert.equal(readStr(inq, 'visitMode', 'visit_mode'), 'in_person');
  });

  it('T1-F08-03: Buyer views sent inquiries via GET /api/inquiries/sent', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const r1 = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id),
    });
    const r2 = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(r1, 201, 'inq 1');
    assertStatus(r2, 201, 'inq 2');

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: buyer.token,
    });
    assertStatus(sentRes, 200, 'T1-F08-03 GET /api/inquiries/sent');
    const sentIds = unwrapList(sentRes.data).map((i) => readId(i));
    assert.ok(sentIds.includes(readId(unwrapEntity(r1.data, ['inquiry', 'data']))));
    assert.ok(sentIds.includes(readId(unwrapEntity(r2.data, ['inquiry', 'data']))));
  });

  it('T1-F08-04: Owner views received inquiries directly without broker intermediary', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildInquiryPayload('sale', sale.id, { message: 'Direct buyer check' }),
    });
    assertStatus(createRes, 201, 'create inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const recRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/received', {
      token: owner.token,
    });
    assertStatus(recRes, 200, 'T1-F08-04 GET /api/inquiries/received');
    const received = unwrapList(recRes.data);
    const mine = received.find((i) => readId(i) === inqId);
    assert.ok(mine, 'Owner should see buyer inquiry in /received');
    assert.equal(mine.brokerId, undefined);
    assert.equal(mine.broker_id, undefined);
  });

  it('T1-F08-05: Owner schedules and replies to inquiry and buyer observes update', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const buyer = await registerAndLogin(buildUserPayload('buyer'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: buyer.token,
      body: buildVisitRequestPayload('sale', sale.id),
    });
    assertStatus(createRes, 201, 'create visit');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const patchRes = await apiRequest<JsonRecord>('PATCH', `/api/inquiries/${inqId}`, {
      token: owner.token,
      body: {
        status: 'scheduled',
        ownerReply: 'Confirmed Saturday 11 AM',
      },
    });
    assertStatus(patchRes, 200, 'T1-F08-05 owner PATCH inquiry');

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: buyer.token,
    });
    assertStatus(sentRes, 200, 'T1-F08-05 buyer sent check');
    const updated = unwrapList(sentRes.data).find((i) => readId(i) === inqId);
    assert.ok(updated);
    assert.equal(readStr(updated, 'status'), 'scheduled');
    assert.equal(
      readStr(updated, 'ownerReply', 'owner_reply'),
      'Confirmed Saturday 11 AM',
    );
  });

  // =========================================================================
  // F-09: Price/Sq.Ft vs Market & Govt Reference Rates
  // =========================================================================
  it('T1-F09-01: Public GET /api/reference-rates exposes labeled market and govt circle rates', async () => {
    const res = await apiRequest<JsonRecord>('GET', '/api/reference-rates');
    assertStatus(res, 200, 'T1-F09-01 GET /api/reference-rates');
    const rates = unwrapList(res.data);
    assert.ok(rates.length > 0, 'Expected non-empty seeded reference rates');
    for (const rate of rates) {
      assert.ok(readStr(rate, 'city'));
      assert.ok(readStr(rate, 'area'));
      assert.ok(readStr(rate, 'propertyCategory', 'property_category'));
      const mkt = readNum(rate, 'marketRatePerSqft', 'market_rate_per_sqft');
      const govt = readNum(rate, 'govtCircleRatePerSqft', 'govt_circle_rate_per_sqft');
      assert.ok(mkt !== undefined && mkt > 0, 'Expected positive marketRatePerSqft');
      assert.ok(govt !== undefined && govt > 0, 'Expected positive govtCircleRatePerSqft');
      assert.ok(
        (readStr(rate, 'sourceLabel', 'source_label') ?? '').length > 0,
        'Expected non-empty sourceLabel',
      );
      assert.ok(
        (readStr(rate, 'effectiveDate', 'effective_date') ?? '').length > 0,
        'Expected effectiveDate',
      );
    }
  });

  it('T1-F09-02: Approved sale attaches accurate rateComparison math against matching area rate', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const ratePayload = buildReferenceRatePayload({
      propertyCategory: 'residential',
      marketRatePerSqft: 8000,
      govtCircleRatePerSqft: 5000,
    });
    const rateRes = await apiRequest<JsonRecord>('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: ratePayload,
    });
    assertStatus(rateRes, [200, 201], 'T1-F09-02 seed rate');

    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: ratePayload.city,
      area: ratePayload.area,
      propertyType: '2BHK',
      propertyCategory: 'property',
      sizeSqft: 1000,
      askingPrice: 7200000, // ppsf = 7200
    });

    const detailRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(detailRes, 200, 'T1-F09-02 sale detail');
    const entity = unwrapEntity(detailRes.data, ['sale', 'listing', 'data']);
    const rc = readRateComparison(entity);
    assert.ok(rc, 'Expected non-null rateComparison');

    const expected = oracleRateComparison(7200000, 1000, 8000, 5000);
    assertApproxEqual(
      readNum(rc, 'ppsf', 'listingPricePerSqft', 'pricePerSqft') ?? readPricePerSqft(entity),
      expected.ppsf,
      0.05,
      'ppsf',
    );
    assertApproxEqual(
      readNum(rc, 'marketDeltaPerSqft', 'marketDelta', 'deltaVsMarketPerSqft'),
      expected.marketDeltaPerSqft,
      0.5,
      'marketDeltaPerSqft',
    );
    assertApproxEqual(
      readNum(rc, 'marketDeltaPct', 'marketDiffPct', 'deltaVsMarketPct'),
      expected.marketDeltaPct,
      0.1,
      'marketDeltaPct',
    );
    assert.equal(
      readStr(rc, 'band', 'marketBand', 'priceBand', 'comparisonBand'),
      expected.band,
    );
    assertApproxEqual(
      readNum(rc, 'govtDeltaPerSqft', 'govtDelta', 'deltaVsGovtPerSqft'),
      expected.govtDeltaPerSqft,
      0.5,
      'govtDeltaPerSqft',
    );
    assertApproxEqual(
      readNum(rc, 'govtDeltaPct', 'govtDiffPct', 'deltaVsGovtPct'),
      expected.govtDeltaPct,
      0.1,
      'govtDeltaPct',
    );
  });

  it('T1-F09-03: City-wide ALL fallback lookup resolves when specific area is unseeded', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const uniqueCity = `AllCity_${uniqueId('c')}`;

    const rateRes = await apiRequest<JsonRecord>('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: buildReferenceRatePayload({
        city: uniqueCity,
        area: 'ALL',
        propertyCategory: 'residential',
        marketRatePerSqft: 6000,
        govtCircleRatePerSqft: 4000,
      }),
    });
    assertStatus(rateRes, [200, 201], 'T1-F09-03 create ALL rate');

    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: uniqueCity,
      area: 'UnseededSuburbX',
      propertyType: '2BHK',
      propertyCategory: 'property',
      sizeSqft: 1000,
      askingPrice: 6000000,
    });

    const detailRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(detailRes, 200, 'T1-F09-03 detail');
    const rc = readRateComparison(unwrapEntity(detailRes.data, ['sale', 'listing', 'data']));
    assert.ok(rc, 'Expected city-wide ALL fallback rateComparison');
    assertApproxEqual(
      readNum(rc, 'marketRatePerSqft', 'market_rate_per_sqft'),
      6000,
      0.05,
      'fallback marketRatePerSqft',
    );
  });

  it('T1-F09-04: Admin creates and updates reference rate via POST/PUT and sale reflects live change', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const ratePayload = buildReferenceRatePayload({
      propertyCategory: 'residential',
      marketRatePerSqft: 7000,
      govtCircleRatePerSqft: 5000,
    });

    const createRes = await apiRequest<JsonRecord>('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: ratePayload,
    });
    assertStatus(createRes, [200, 201], 'T1-F09-04 create rate');
    const rateId = readId(unwrapEntity(createRes.data, ['rate', 'referenceRate', 'data']));

    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: ratePayload.city,
      area: ratePayload.area,
      propertyType: '2BHK',
      propertyCategory: 'property',
      sizeSqft: 1000,
      askingPrice: 7000000,
    });

    const putRes = await apiRequest<JsonRecord>(
      'PUT',
      `/api/admin/reference-rates/${rateId}`,
      {
        token: admin.token,
        body: {
          ...ratePayload,
          marketRatePerSqft: 10000,
          govtCircleRatePerSqft: 6000,
        },
      },
    );
    assertStatus(putRes, 200, 'T1-F09-04 update rate');

    const afterRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(afterRes, 200, 'T1-F09-04 sale detail after update');
    const rcAfter = readRateComparison(
      unwrapEntity(afterRes.data, ['sale', 'listing', 'data']),
    );
    assert.ok(rcAfter);
    // ppsf=7000 vs new market=10000 -> -30% ('below')
    assertApproxEqual(
      readNum(rcAfter, 'marketDeltaPct', 'marketDiffPct', 'deltaVsMarketPct'),
      -30,
      0.1,
      'updated marketDeltaPct',
    );
  });

  it('T1-F09-05: Admin deletes custom reference rate and it is removed from public list', async () => {
    const admin = await getAdminToken();
    const ratePayload = buildReferenceRatePayload();
    const createRes = await apiRequest<JsonRecord>('POST', '/api/admin/reference-rates', {
      token: admin.token,
      body: ratePayload,
    });
    assertStatus(createRes, [200, 201], 'T1-F09-05 create rate');
    const rateId = readId(unwrapEntity(createRes.data, ['rate', 'referenceRate', 'data']));

    const delRes = await apiRequest<JsonRecord>(
      'DELETE',
      `/api/admin/reference-rates/${rateId}`,
      { token: admin.token },
    );
    assertStatus(delRes, [200, 204], 'T1-F09-05 delete rate');

    const listRes = await apiRequest<JsonRecord>('GET', '/api/reference-rates');
    assertStatus(listRes, 200, 'T1-F09-05 list rates');
    assert.equal(
      unwrapList(listRes.data).some((r) => readId(r) === rateId),
      false,
      'Deleted reference rate should no longer appear',
    );
  });

  // =========================================================================
  // F-10: Client-Side EMI / Home Loan Calculator
  // =========================================================================
  it('T1-F10-01: Standard home loan EMI seeded from approved sale listing matches oracle', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token, {
      askingPrice: 6000000,
      sizeSqft: 1000,
    });

    const detailRes = await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`);
    assertStatus(detailRes, 200, 'T1-F10-01 fetch sale');
    const entity = unwrapEntity(detailRes.data, ['sale', 'listing', 'data']);
    const price = readNum(entity, 'askingPrice', 'asking_price') ?? 0;
    assert.equal(price, 6000000);

    const input = {
      propertyPrice: price,
      downPayment: price * 0.2,
      annualRatePct: 8.5,
      tenureYears: 20,
    };
    const actual = await runEmiCalculator(input);
    const expected = oracleEmi(input);

    assertApproxEqual(actual.loanPrincipal, expected.loanPrincipal, 1, 'loanPrincipal');
    assertApproxEqual(actual.monthlyEmi, expected.monthlyEmi, 2, 'monthlyEmi');
    assertApproxEqual(actual.totalPayment, expected.totalPayment, 25, 'totalPayment');
    assertApproxEqual(actual.totalInterest, expected.totalInterest, 25, 'totalInterest');
  });

  it('T1-F10-02: Down payment amount vs percentage equivalence yields identical EMI', async () => {
    const price = 6000000;
    const byAmount = await runEmiCalculator({
      propertyPrice: price,
      downPayment: 1500000,
      annualRatePct: 8.75,
      tenureYears: 20,
    });
    const byPct = await runEmiCalculator({
      propertyPrice: price,
      downPayment: Math.round(price * 0.25),
      annualRatePct: 8.75,
      tenureYears: 20,
    });

    assert.equal(byAmount.loanPrincipal, 4500000);
    assert.equal(byAmount.loanPrincipal, byPct.loanPrincipal);
    assertApproxEqual(byAmount.monthlyEmi, byPct.monthlyEmi, 0.01, 'EMI equivalence');
    assertApproxEqual(byAmount.totalInterest, byPct.totalInterest, 1, 'interest equivalence');
  });

  it('T1-F10-03: Tenure monotonicity (10 vs 20 vs 30 yrs): EMI decreases, totalInterest increases', async () => {
    const r10 = await runEmiCalculator({
      propertyPrice: 6000000,
      downPayment: 1000000,
      annualRatePct: 9,
      tenureYears: 10,
    });
    const r20 = await runEmiCalculator({
      propertyPrice: 6000000,
      downPayment: 1000000,
      annualRatePct: 9,
      tenureYears: 20,
    });
    const r30 = await runEmiCalculator({
      propertyPrice: 6000000,
      downPayment: 1000000,
      annualRatePct: 9,
      tenureYears: 30,
    });

    assert.ok(r10.monthlyEmi > r20.monthlyEmi && r20.monthlyEmi > r30.monthlyEmi);
    assert.ok(r10.totalInterest < r20.totalInterest && r20.totalInterest < r30.totalInterest);
  });

  it('T1-F10-04: Interest rate monotonicity (7% vs 9% vs 11%) strictly increases EMI and interest', async () => {
    const low = await runEmiCalculator({
      propertyPrice: 6000000,
      downPayment: 1000000,
      annualRatePct: 7,
      tenureYears: 15,
    });
    const mid = await runEmiCalculator({
      propertyPrice: 6000000,
      downPayment: 1000000,
      annualRatePct: 9,
      tenureYears: 15,
    });
    const high = await runEmiCalculator({
      propertyPrice: 6000000,
      downPayment: 1000000,
      annualRatePct: 11,
      tenureYears: 15,
    });

    assert.ok(low.monthlyEmi < mid.monthlyEmi && mid.monthlyEmi < high.monthlyEmi);
    assert.ok(low.totalPayment < mid.totalPayment && mid.totalPayment < high.totalPayment);
    assert.ok(low.totalInterest < mid.totalInterest && mid.totalInterest < high.totalInterest);
    assert.ok(
      low.interestSharePct < mid.interestSharePct &&
        mid.interestSharePct < high.interestSharePct,
    );
  });

  it('T1-F10-05: Mathematical identity invariant across 5 price tiers (20L..2Cr)', async () => {
    const prices = [2000000, 4500000, 8000000, 13000000, 20000000];
    for (const propertyPrice of prices) {
      const res = await runEmiCalculator({
        propertyPrice,
        downPayment: propertyPrice * 0.2,
        annualRatePct: 8.6,
        tenureYears: 20,
      });
      assertApproxEqual(
        res.totalPayment - res.loanPrincipal,
        res.totalInterest,
        2,
        `interest identity for ${propertyPrice}`,
      );
      assert.ok(res.interestSharePct >= 0 && res.interestSharePct < 100);
    }
  });

  // =========================================================================
  // F-11: Client-Side Stamp Duty & Registration Estimator
  // =========================================================================
  it('T1-F11-01: Standard sale stamp duty (agreedPrice > govtValue) matches oracle', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const rate = buildReferenceRatePayload({
      marketRatePerSqft: 7000,
      govtCircleRatePerSqft: 5000,
    });
    assertStatus(
      await apiRequest('POST', '/api/admin/reference-rates', {
        token: admin.token,
        body: rate,
      }),
      [200, 201],
      'seed rate',
    );
    const sale = await createAndApproveSale(owner.token, admin.token, {
      city: rate.city,
      area: rate.area,
      sizeSqft: 1200,
      askingPrice: 8400000,
    });

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/sales/${sale.id}`)).data,
      ['sale', 'listing', 'data'],
    );
    const agreedPrice = readNum(detail, 'askingPrice', 'asking_price') ?? 0;
    const sizeSqft = readNum(detail, 'sizeSqft', 'size_sqft') ?? 0;
    const rc = readRateComparison(detail);
    const govtRate = readNum(rc, 'govtCircleRatePerSqft', 'govt_circle_rate_per_sqft') ?? 5000;
    const govtGuidanceValue = sizeSqft * govtRate; // 60,00,000

    const actual = await runStampDutyCalculator({
      agreedPrice,
      govtGuidanceValue,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(actual.taxableValue, 8400000);
    assertApproxEqual(actual.stampDuty, 420000, 1, 'stampDuty');
    assertApproxEqual(actual.registrationFee, 84000, 1, 'registrationFee');
    assertApproxEqual(actual.totalStatutoryCharges, 504000, 1, 'totalStatutoryCharges');
  });

  it('T1-F11-02: Undervalued sale triggers max(price, govtValue) statutory base', async () => {
    const admin = await getAdminToken();
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const sale = await createAndApproveSale(owner.token, admin.token, {
      sizeSqft: 2000,
      askingPrice: 6000000,
    });
    const govtGuidanceValue = 2000 * 4500; // 90,00,000

    const actual = await runStampDutyCalculator({
      agreedPrice: readNum(sale.entity, 'askingPrice', 'asking_price') ?? 6000000,
      govtGuidanceValue,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    const expected = oracleStampDuty({
      agreedPrice: 6000000,
      govtGuidanceValue: 9000000,
      stampDutyPct: 5,
      registrationPct: 1,
    });
    assert.equal(actual.taxableValue, expected.taxableValue);
    assertApproxEqual(actual.stampDuty, expected.stampDuty, 1, 'stampDuty');
    assertApproxEqual(actual.registrationFee, expected.registrationFee, 1, 'registrationFee');
    assertApproxEqual(
      actual.totalStatutoryCharges,
      expected.totalStatutoryCharges,
      1,
      'totalStatutoryCharges',
    );
  });

  it('T1-F11-03: Concession stamp duty preset (4% vs 6%) saves exact 2% of taxableValue', async () => {
    const base = { agreedPrice: 8000000, govtGuidanceValue: 7000000, registrationPct: 1 };
    const concession = await runStampDutyCalculator({ ...base, stampDutyPct: 4 });
    const standard = await runStampDutyCalculator({ ...base, stampDutyPct: 6 });

    assertApproxEqual(
      standard.totalStatutoryCharges - concession.totalStatutoryCharges,
      160000,
      1,
      '2% concession savings',
    );
  });

  it('T1-F11-04: Registration fee cap applied when rawReg exceeds cap', async () => {
    const actual = await runStampDutyCalculator({
      agreedPrice: 10000000,
      govtGuidanceValue: 8000000,
      stampDutyPct: 5,
      registrationPct: 1,
      registrationCap: 30000,
    });
    assertApproxEqual(actual.registrationFee, 30000, 1, 'capped registrationFee');
    assertApproxEqual(actual.totalStatutoryCharges, 530000, 1, 'total with cap');
  });

  it('T1-F11-05: Upfront closing cash integrates downPayment plus statutory charges', async () => {
    const actual = await runStampDutyCalculator({
      agreedPrice: 8000000,
      govtGuidanceValue: 7000000,
      stampDutyPct: 5,
      registrationPct: 1,
      downPayment: 1600000,
    });
    assertApproxEqual(actual.upfrontCashNeeded, 2080000, 1, 'upfrontCashNeeded');
  });

  // =========================================================================
  // F-12: Dedicated Bachelor & Student Rentals Search
  // =========================================================================
  it('T1-F12-01: Sales and rentals remain strictly isolated across /api/sales and /api/rentals', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const sale = await createAndApproveSale(owner.token, admin.token);
    const rental = await createAndApproveRental(owner.token, admin.token);

    const rentalsWithSaleTag = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: sale.tag },
    });
    assertStatus(rentalsWithSaleTag, 200, 'T1-F12-01 rentals with sale tag');
    assert.equal(unwrapList(rentalsWithSaleTag.data).length, 0);

    const salesWithRentalTag = await apiRequest<JsonRecord>('GET', '/api/sales', {
      query: { q: rental.tag },
    });
    assertStatus(salesWithRentalTag, 200, 'T1-F12-01 sales with rental tag');
    assert.equal(unwrapList(salesWithRentalTag.data).length, 0);
  });

  it('T1-F12-02: Filter rentals by city, area, roomCount, and sharingOption', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f12share');

    const shared = await createAndApproveRental(owner.token, admin.token, {
      title: `SharedFlat ${batch}`,
      city: 'Bengaluru',
      area: 'BTM',
      roomCount: 2,
      sharingOption: 'shared_flat',
    });
    const triple = await createAndApproveRental(owner.token, admin.token, {
      title: `TriplePG ${batch}`,
      city: 'Bengaluru',
      area: 'BTM',
      roomCount: 1,
      sharingOption: 'triple',
      rentBasis: 'per_bed',
      monthlyRent: 7500,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: {
        q: batch,
        city: 'Bengaluru',
        area: 'BTM',
        roomCount: 1,
        sharingOption: 'triple',
      },
    });
    assertStatus(res, 200, 'T1-F12-02 filter rentals');
    const ids = unwrapList(res.data).map((i) => readId(i));
    assert.deepEqual(ids, [triple.id]);
    assert.equal(ids.includes(shared.id), false);
  });

  it('T1-F12-03: Filter rentals by minBudget and maxBudget', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f12budget');

    await createAndApproveRental(owner.token, admin.token, {
      title: `Low ${batch}`,
      monthlyRent: 6000,
    });
    const mid = await createAndApproveRental(owner.token, admin.token, {
      title: `Mid ${batch}`,
      monthlyRent: 9500,
    });
    await createAndApproveRental(owner.token, admin.token, {
      title: `High ${batch}`,
      monthlyRent: 16000,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: { q: batch, minBudget: 7000, maxBudget: 12000 },
    });
    assertStatus(res, 200, 'T1-F12-03 rental budget filter');
    const ids = unwrapList(res.data).map((i) => readId(i));
    assert.deepEqual(ids, [mid.id]);
  });

  it('T1-F12-04: Filter rentals by genderPreference, messIncluded, and nearHub', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f12hub');

    const boysPg = await createAndApproveRental(owner.token, admin.token, {
      title: `BoysPG ${batch}`,
      city: 'Chennai',
      area: 'Adyar',
      genderPreference: 'boys',
      messIncluded: true,
      nearbyHub: 'IIT Madras',
    });
    await createAndApproveRental(owner.token, admin.token, {
      title: `GirlsFlat ${batch}`,
      city: 'Chennai',
      area: 'Adyar',
      genderPreference: 'girls',
      messIncluded: false,
      nearbyHub: 'Anna University',
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: {
        q: batch,
        genderPreference: 'boys',
        messIncluded: true,
        nearHub: 'IIT',
      },
    });
    assertStatus(res, 200, 'T1-F12-04 gender+mess+nearHub filter');
    const ids = unwrapList(res.data).map((i) => readId(i));
    assert.deepEqual(ids, [boysPg.id]);
  });

  it('T1-F12-05: Filter rentals by bachelorAllowed and studentAllowed with rent sorting', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const batch = uniqueId('f12allow');

    const allowed = await createAndApproveRental(owner.token, admin.token, {
      title: `Allowed ${batch}`,
      bachelorAllowed: true,
      studentAllowed: true,
      monthlyRent: 8000,
    });
    await createAndApproveRental(owner.token, admin.token, {
      title: `NoBach ${batch}`,
      bachelorAllowed: false,
      studentAllowed: true,
      monthlyRent: 7000,
    });

    const res = await apiRequest<JsonRecord>('GET', '/api/rentals', {
      query: {
        q: batch,
        bachelorAllowed: true,
        studentAllowed: true,
        sort: 'rent_asc',
      },
    });
    assertStatus(res, 200, 'T1-F12-05 bachelor+student filter');
    const list = unwrapList(res.data);
    assert.deepEqual(list.map((i) => readId(i)), [allowed.id]);
    assert.ok((readNum(list[0], 'monthlyRent', 'monthly_rent') ?? 0) > 0);
  });

  // =========================================================================
  // F-13: Rental Budget & Sharing Split Calculator
  // =========================================================================
  it('T1-F13-01: per_room flat split among 3 bachelors matches oracle', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token, {
      rentBasis: 'per_room',
      monthlyRent: 21000,
      securityDeposit: 42000,
      utilitiesMonthly: 3000,
      messIncluded: false,
      messFeeMonthly: 0,
    });

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/rentals/${rental.id}`)).data,
      ['rental', 'listing', 'data'],
    );
    const input = {
      monthlyRent: readNum(detail, 'monthlyRent', 'monthly_rent') ?? 21000,
      rentBasis: 'per_room' as const,
      sharers: 3,
      securityDeposit: readNum(detail, 'securityDeposit', 'security_deposit') ?? 42000,
      depositIsTotal: true,
      utilitiesMonthly: readNum(detail, 'utilitiesMonthly', 'utilities_monthly') ?? 3000,
      utilitiesIsTotal: true,
      messFeePerPerson: 0,
    };
    const actual = await runRentalSplitCalculator(input);
    assert.equal(actual.perPersonRent, 7000);
    assert.equal(actual.perPersonUtilities, 1000);
    assert.equal(actual.perPersonMonthlyTotal, 8000);
    assert.equal(actual.perPersonDeposit, 14000);
    assert.equal(actual.perPersonMoveInTotal, 22000);
  });

  it('T1-F13-02: per_bed PG calculation does not divide monthlyRent by sharers', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token, {
      rentBasis: 'per_bed',
      sharingOption: 'triple',
      monthlyRent: 7500,
      securityDeposit: 15000,
      utilitiesMonthly: 0,
      messIncluded: true,
    });

    const detail = unwrapEntity(
      (await apiRequest<JsonRecord>('GET', `/api/rentals/${rental.id}`)).data,
      ['rental', 'listing', 'data'],
    );
    const actual = await runRentalSplitCalculator({
      monthlyRent: readNum(detail, 'monthlyRent', 'monthly_rent') ?? 7500,
      rentBasis: 'per_bed',
      sharers: 3,
      securityDeposit: readNum(detail, 'securityDeposit', 'security_deposit') ?? 15000,
      depositIsTotal: false,
      utilitiesMonthly: 0,
      utilitiesIsTotal: false,
      messFeePerPerson: 0,
    });

    assert.equal(actual.perPersonRent, 7500);
    assert.equal(actual.perPersonDeposit, 15000);
    assert.equal(actual.perPersonMoveInTotal, 22500);
  });

  it('T1-F13-03: Optional mess fee and per-person utilities mode (utilitiesIsTotal=false)', async () => {
    const input = {
      monthlyRent: 16000,
      rentBasis: 'per_room' as const,
      sharers: 2,
      securityDeposit: 32000,
      depositIsTotal: true,
      utilitiesMonthly: 800,
      utilitiesIsTotal: false,
      messFeePerPerson: 3500,
    };
    const actual = await runRentalSplitCalculator(input);
    const expected = oracleRentalSplit(input);
    assert.equal(actual.perPersonRent, expected.perPersonRent); // 8000
    assert.equal(actual.perPersonUtilities, expected.perPersonUtilities); // 800
    assert.equal(actual.perPersonMonthlyTotal, expected.perPersonMonthlyTotal); // 12300
  });

  it('T1-F13-04: Budget fit within budget returns withinBudget=true and positive delta', async () => {
    const actual = await runRentalSplitCalculator({
      monthlyRent: 8500,
      rentBasis: 'per_bed',
      sharers: 1,
      securityDeposit: 17000,
      depositIsTotal: false,
      utilitiesMonthly: 0,
      utilitiesIsTotal: false,
      messFeePerPerson: 0,
      userMonthlyBudget: 10000,
    });
    assert.equal(actual.withinBudget, true);
    assert.equal(actual.budgetDelta, 1500);
  });

  it('T1-F13-05: Budget fit over budget returns withinBudget=false and negative delta', async () => {
    const actual = await runRentalSplitCalculator({
      monthlyRent: 12000,
      rentBasis: 'per_bed',
      sharers: 1,
      securityDeposit: 24000,
      depositIsTotal: false,
      utilitiesMonthly: 0,
      utilitiesIsTotal: false,
      messFeePerPerson: 0,
      userMonthlyBudget: 9500,
    });
    assert.equal(actual.withinBudget, false);
    assert.equal(actual.budgetDelta, -2500);
  });

  // =========================================================================
  // F-14: Direct Student/Tenant–Owner Inquiry & Visit
  // =========================================================================
  it('T1-F14-01: Tenant sends direct inquiry with occupantCount=2 on approved rental', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const res = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, {
        occupantCount: 2,
        message: 'Two BTech students looking to move in',
      }),
    });
    assertStatus(res, 201, 'T1-F14-01 create rental inquiry');
    const inq = unwrapEntity(res.data, ['inquiry', 'data']);
    assert.equal(readStr(inq, 'listingKind', 'listing_kind'), 'rental');
    assert.equal(readNum(inq, 'occupantCount', 'occupant_count'), 2);
    assert.equal(readStr(inq, 'status'), 'open');
  });

  it('T1-F14-02: Tenant requests video_walkthrough room visit on approved rental', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const res = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildVisitRequestPayload('rental', rental.id, {
        preferredVisitDate: '2027-02-20',
        preferredVisitSlot: '17:00-18:00',
        visitMode: 'video_walkthrough',
        occupantCount: 1,
      }),
    });
    assertStatus(res, 201, 'T1-F14-02 rental visit_request');
    const inq = unwrapEntity(res.data, ['inquiry', 'data']);
    assert.equal(readStr(inq, 'inquiryType', 'inquiry_type'), 'visit_request');
    assert.equal(readStr(inq, 'visitMode', 'visit_mode'), 'video_walkthrough');
    assert.equal(readStr(inq, 'preferredVisitSlot', 'preferred_visit_slot'), '17:00-18:00');
  });

  it('T1-F14-03: Tenant views sent rental inquiries via GET /api/inquiries/sent', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 1 }),
    });
    assertStatus(createRes, 201, 'create rental inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: tenant.token,
    });
    assertStatus(sentRes, 200, 'T1-F14-03 sent rental inquiries');
    const match = unwrapList(sentRes.data).find((i) => readId(i) === inqId);
    assert.ok(match);
    assert.equal(readStr(match, 'listingId', 'listing_id'), rental.id);
  });

  it('T1-F14-04: Landlord views received rental inquiries with occupantCount', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 3 }),
    });
    assertStatus(createRes, 201, 'create rental inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const recRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/received', {
      token: owner.token,
    });
    assertStatus(recRes, 200, 'T1-F14-04 received rental inquiries');
    const match = unwrapList(recRes.data).find((i) => readId(i) === inqId);
    assert.ok(match);
    assert.equal(readNum(match, 'occupantCount', 'occupant_count'), 3);
  });

  it('T1-F14-05: Landlord updates rental inquiry status and replies directly to tenant', async () => {
    const owner = await registerAndLogin(buildUserPayload('owner'));
    const tenant = await registerAndLogin(buildUserPayload('tenant'));
    const admin = await getAdminToken();
    const rental = await createAndApproveRental(owner.token, admin.token);

    const createRes = await apiRequest<JsonRecord>('POST', '/api/inquiries', {
      token: tenant.token,
      body: buildInquiryPayload('rental', rental.id, { occupantCount: 2 }),
    });
    assertStatus(createRes, 201, 'create rental inquiry');
    const inqId = readId(unwrapEntity(createRes.data, ['inquiry', 'data']));

    const patchRes = await apiRequest<JsonRecord>('PATCH', `/api/inquiries/${inqId}`, {
      token: owner.token,
      body: {
        status: 'responded',
        ownerReply: '2 beds available from 1st',
      },
    });
    assertStatus(patchRes, 200, 'T1-F14-05 landlord reply');

    const sentRes = await apiRequest<JsonRecord>('GET', '/api/inquiries/sent', {
      token: tenant.token,
    });
    assertStatus(sentRes, 200, 'T1-F14-05 tenant check');
    const updated = unwrapList(sentRes.data).find((i) => readId(i) === inqId);
    assert.ok(updated);
    assert.equal(readStr(updated, 'status'), 'responded');
    assert.equal(
      readStr(updated, 'ownerReply', 'owner_reply'),
      '2 beds available from 1st',
    );
  });
});
