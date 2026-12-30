import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEmi,
  calculateRentalSplit,
  calculateStampDutyAndRegistration,
  comparePriceWithReferenceRates,
  findMatchingReferenceRate,
  mapSaleCategoryToRateCategory,
} from '../../shared/calculators.ts';
import type { ReferenceRate } from '../../shared/types.ts';

const SAMPLE_RATES: ReferenceRate[] = [
  {
    id: 'r1',
    city: 'Bengaluru',
    area: 'Whitefield',
    propertyCategory: 'residential',
    marketRatePerSqft: 8600,
    govtCircleRatePerSqft: 5800,
    defaultStampDutyPct: 5,
    defaultRegistrationPct: 1,
    sourceLabel: 'BLR Whitefield Residential',
    effectiveDate: '2026-12-01',
    updatedBy: null,
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'r2',
    city: 'Bengaluru',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 8200,
    govtCircleRatePerSqft: 5400,
    defaultStampDutyPct: 5,
    defaultRegistrationPct: 1,
    sourceLabel: 'BLR City Residential',
    effectiveDate: '2026-12-01',
    updatedBy: null,
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'r3',
    city: 'Bengaluru',
    area: 'ALL',
    propertyCategory: 'land',
    marketRatePerSqft: 5900,
    govtCircleRatePerSqft: 3900,
    defaultStampDutyPct: 5,
    defaultRegistrationPct: 1,
    sourceLabel: 'BLR City Land',
    effectiveDate: '2026-12-01',
    updatedBy: null,
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'r4',
    city: 'Pune',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 7000,
    govtCircleRatePerSqft: 4700,
    defaultStampDutyPct: 6,
    defaultRegistrationPct: 1,
    sourceLabel: 'Pune City Residential',
    effectiveDate: '2026-12-01',
    updatedBy: null,
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

describe('mapSaleCategoryToRateCategory & findMatchingReferenceRate', () => {
  it('maps property -> residential and land -> land', () => {
    assert.equal(mapSaleCategoryToRateCategory('property'), 'residential');
    assert.equal(mapSaleCategoryToRateCategory('land'), 'land');
    assert.equal(mapSaleCategoryToRateCategory('residential'), 'residential');
  });

  it('finds exact area match case-insensitively with trimmed whitespace', () => {
    const match = findMatchingReferenceRate(
      SAMPLE_RATES,
      ' bengaluru ',
      'WHITEFIELD',
      'property',
    );
    assert.ok(match);
    assert.equal(match.matchLevel, 'exact_area');
    assert.equal(match.rate.id, 'r1');
  });

  it('falls back to (city, ALL, category) when specific area is not listed', () => {
    const match = findMatchingReferenceRate(
      SAMPLE_RATES,
      'Bengaluru',
      'Indiranagar',
      'land',
    );
    assert.ok(match);
    assert.equal(match.matchLevel, 'city_fallback');
    assert.equal(match.rate.id, 'r3');
  });

  it('falls back to (city, ALL, residential) when land fallback is absent', () => {
    const match = findMatchingReferenceRate(
      SAMPLE_RATES,
      'Pune',
      'Kothrud',
      'land',
    );
    assert.ok(match);
    assert.equal(match.matchLevel, 'city_residential_fallback');
    assert.equal(match.rate.id, 'r4');
  });

  it('returns null when city is missing or unknown', () => {
    assert.equal(
      findMatchingReferenceRate(SAMPLE_RATES, 'Jaipur', 'Malviya Nagar', 'property'),
      null,
    );
    assert.equal(
      findMatchingReferenceRate(SAMPLE_RATES, '   ', 'ALL', 'property'),
      null,
    );
  });
});

describe('comparePriceWithReferenceRates', () => {
  it('computes PPSF, market & govt deltas, and classifies below/near/above bands', () => {
    // 8000 / sqft vs market 8600 (-6.98% -> below), govt 5800 (+37.93% -> above)
    const belowRes = comparePriceWithReferenceRates({
      askingPrice: 9_600_000,
      sizeSqft: 1200,
      marketRatePerSqft: 8600,
      govtCircleRatePerSqft: 5800,
      sourceLabel: 'BLR Whitefield Residential',
      matchLevel: 'exact_area',
    });
    assert.equal(belowRes.askingPricePerSqft, 8000);
    assert.equal(belowRes.marketDeltaPerSqft, -600);
    assert.equal(belowRes.marketDeltaPct, -6.98);
    assert.equal(belowRes.marketBand, 'below');
    assert.equal(belowRes.govtDeltaPerSqft, 2200);
    assert.equal(belowRes.govtDeltaPct, 37.93);
    assert.equal(belowRes.govtBand, 'above');
    assert.equal(belowRes.sourceLabel, 'BLR Whitefield Residential');
    assert.equal(belowRes.matchLevel, 'exact_area');

    // Exact boundary: -5% -> below, +5% -> near, +5.1% -> above
    const negBoundary = comparePriceWithReferenceRates({
      askingPrice: 95_000,
      sizeSqft: 100,
      marketRatePerSqft: 1000,
      govtCircleRatePerSqft: 950,
    });
    assert.equal(negBoundary.marketDeltaPct, -5);
    assert.equal(negBoundary.marketBand, 'below');
    assert.equal(negBoundary.govtDeltaPct, 0);
    assert.equal(negBoundary.govtBand, 'near');

    const posBoundary = comparePriceWithReferenceRates({
      askingPrice: 105_000,
      sizeSqft: 100,
      marketRatePerSqft: 1000,
      govtCircleRatePerSqft: 999,
    });
    assert.equal(posBoundary.marketDeltaPct, 5);
    assert.equal(posBoundary.marketBand, 'near');
    assert.equal(posBoundary.govtBand, 'above');
  });

  it('throws on zero, negative, or non-finite inputs', () => {
    assert.throws(() =>
      comparePriceWithReferenceRates({
        askingPrice: 0,
        sizeSqft: 1000,
        marketRatePerSqft: 8000,
        govtCircleRatePerSqft: 5000,
      }),
    );
    assert.throws(() =>
      comparePriceWithReferenceRates({
        askingPrice: 5_000_000,
        sizeSqft: -10,
        marketRatePerSqft: 8000,
        govtCircleRatePerSqft: 5000,
      }),
    );
  });
});

describe('calculateEmi', () => {
  it('computes standard reducing-balance EMI, total payment, and total interest', () => {
    const res = calculateEmi({
      propertyPrice: 5_000_000,
      downPayment: 1_000_000,
      annualRatePct: 8.5,
      tenureYears: 20,
    });
    assert.equal(res.loanPrincipal, 4_000_000);
    assert.equal(res.months, 240);
    assert.equal(res.monthlyEmi, 34712.93);
    assert.equal(res.totalPayment, 8331103.04);
    assert.equal(res.totalInterest, 4331103.04);
  });

  it('handles 0% interest rate cleanly without division by zero', () => {
    const res = calculateEmi({
      propertyPrice: 1_200_000,
      downPayment: 200_000,
      annualRatePct: 0,
      tenureYears: 10,
    });
    assert.equal(res.loanPrincipal, 1_000_000);
    assert.equal(res.months, 120);
    assert.equal(res.monthlyEmi, 8333.33);
    assert.equal(res.totalPayment, 1_000_000);
    assert.equal(res.totalInterest, 0);
  });

  it('handles 100% and >100% down payment cleanly with zero loan & zero EMI', () => {
    const fullDown = calculateEmi({
      propertyPrice: 3_000_000,
      downPayment: 3_000_000,
      annualRatePct: 9,
      tenureYears: 15,
    });
    assert.deepEqual(fullDown, {
      loanPrincipal: 0,
      monthlyEmi: 0,
      totalPayment: 0,
      totalInterest: 0,
      months: 180,
    });

    const overDown = calculateEmi({
      propertyPrice: 3_000_000,
      downPayment: 3_500_000,
      annualRatePct: 9,
      tenureYears: 15,
    });
    assert.equal(overDown.loanPrincipal, 0);
    assert.equal(overDown.monthlyEmi, 0);
  });

  it('rejects non-positive tenure or negative amounts', () => {
    assert.throws(() =>
      calculateEmi({
        propertyPrice: 1_000_000,
        downPayment: 100_000,
        annualRatePct: 8,
        tenureYears: 0,
      }),
    );
  });
});

describe('calculateStampDutyAndRegistration', () => {
  it('uses agreedPrice when higher than govtGuidanceValue and applies registration cap', () => {
    const res = calculateStampDutyAndRegistration({
      agreedPrice: 8_000_000,
      govtGuidanceValue: 6_500_000,
      stampDutyPct: 5,
      registrationPct: 1,
      registrationCap: 30_000,
      downPayment: 1_600_000,
    });
    assert.equal(res.taxableValue, 8_000_000);
    assert.equal(res.appliedGuidanceFloor, false);
    assert.equal(res.stampDuty, 400_000);
    assert.equal(res.registrationFee, 30_000);
    assert.equal(res.registrationCapApplied, true);
    assert.equal(res.totalStatutory, 430_000);
    assert.equal(res.upfrontCashRequired, 2_030_000);
    assert.equal(res.totalCostWithStatutory, 8_430_000);
  });

  it('uses govtGuidanceValue floor when higher than agreedPrice and supports uncapped registration', () => {
    const res = calculateStampDutyAndRegistration({
      agreedPrice: 4_000_000,
      govtGuidanceValue: 5_000_000,
      stampDutyPct: 6,
      registrationPct: 1,
      registrationCap: 0,
      downPayment: 800_000,
    });
    assert.equal(res.taxableValue, 5_000_000);
    assert.equal(res.appliedGuidanceFloor, true);
    assert.equal(res.stampDuty, 300_000);
    assert.equal(res.registrationFee, 50_000);
    assert.equal(res.registrationCapApplied, false);
    assert.equal(res.totalStatutory, 350_000);
    assert.equal(res.upfrontCashRequired, 1_150_000);
    assert.equal(res.totalCostWithStatutory, 4_350_000);
  });
});

describe('calculateRentalSplit', () => {
  it('splits per_room rent, total utilities, total deposit, and per-person mess fee accurately', () => {
    const res = calculateRentalSplit({
      monthlyRent: 18_000,
      rentBasis: 'per_room',
      sharers: 3,
      utilitiesMonthly: 2400,
      utilitiesIsTotal: true,
      messIncluded: false,
      messFeeMonthly: 2500,
      messFeeIsTotal: false,
      securityDeposit: 36_000,
      depositIsTotal: true,
      userMonthlyBudget: 10_000,
    });
    assert.equal(res.sharers, 3);
    assert.equal(res.perPersonRent, 6000);
    assert.equal(res.perPersonUtilities, 800);
    assert.equal(res.perPersonMessFee, 2500);
    assert.equal(res.perPersonMonthlyTotal, 9300);
    assert.equal(res.perPersonDeposit, 12_000);
    assert.equal(res.perPersonMoveInTotal, 21_300);
    assert.equal(res.budgetDelta, 700);
    assert.equal(res.budgetStatus, 'within_budget');
  });

  it('handles per_bed rent, messIncluded=true, non-split deposit, and over-budget delta', () => {
    const res = calculateRentalSplit({
      monthlyRent: 7500,
      rentBasis: 'per_bed',
      sharers: 3,
      utilitiesMonthly: 500,
      utilitiesIsTotal: false,
      messIncluded: true,
      messFeeMonthly: 3000,
      securityDeposit: 7500,
      depositIsTotal: false,
      userMonthlyBudget: 7500,
    });
    assert.equal(res.perPersonRent, 7500);
    assert.equal(res.perPersonUtilities, 500);
    assert.equal(res.perPersonMessFee, 0);
    assert.equal(res.perPersonMonthlyTotal, 8000);
    assert.equal(res.perPersonDeposit, 7500);
    assert.equal(res.perPersonMoveInTotal, 15_500);
    assert.equal(res.budgetDelta, -500);
    assert.equal(res.budgetStatus, 'over_budget');
  });

  it('returns null budget fields when userMonthlyBudget is omitted and rejects invalid sharers', () => {
    const res = calculateRentalSplit({
      monthlyRent: 10_000,
      rentBasis: 'per_room',
      sharers: 2,
    });
    assert.equal(res.budgetDelta, null);
    assert.equal(res.budgetStatus, null);
    assert.equal(res.perPersonMonthlyTotal, 5000);

    assert.throws(() =>
      calculateRentalSplit({
        monthlyRent: 10_000,
        rentBasis: 'per_room',
        sharers: 0,
      }),
    );
    assert.throws(() =>
      calculateRentalSplit({
        monthlyRent: 10_000,
        rentBasis: 'per_room',
        sharers: 1.5,
      }),
    );
  });
});
