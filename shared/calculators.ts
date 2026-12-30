import type {
  EmiInput,
  EmiResult,
  RateBand,
  RateComparisonInput,
  RateComparisonResult,
  RateMatchLevel,
  ReferenceRate,
  ReferenceRateCategory,
  RentalBudgetStatus,
  RentalSplitInput,
  RentalSplitResult,
  SalePropertyCategory,
  StampDutyInput,
  StampDutyResult,
} from './types.ts';

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
}

function assertPositive(value: number, name: string): void {
  assertFinite(value, name);
  if (value <= 0) {
    throw new RangeError(`${name} must be greater than 0`);
  }
}

function assertNonNegative(value: number, name: string): void {
  assertFinite(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be non-negative`);
  }
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

export function mapSaleCategoryToRateCategory(
  category: SalePropertyCategory | ReferenceRateCategory,
): ReferenceRateCategory {
  return category === 'land' ? 'land' : 'residential';
}

export interface MatchedReferenceRate {
  rate: ReferenceRate;
  matchLevel: RateMatchLevel;
}

export function findMatchingReferenceRate(
  rates: readonly ReferenceRate[],
  city: string,
  area: string,
  category: SalePropertyCategory | ReferenceRateCategory,
): MatchedReferenceRate | null {
  const normCity = normalizeToken(city);
  const normArea = normalizeToken(area);
  if (!normCity) {
    return null;
  }

  const targetCat = mapSaleCategoryToRateCategory(category);

  // 1) Exact (city, area, category)
  if (normArea) {
    const exactMatch = rates.find(
      (r) =>
        normalizeToken(r.city) === normCity &&
        normalizeToken(r.area) === normArea &&
        r.propertyCategory === targetCat,
    );
    if (exactMatch) {
      return { rate: exactMatch, matchLevel: 'exact_area' };
    }
  }

  // 2) City-wide fallback (city, 'ALL', category)
  const cityFallback = rates.find(
    (r) =>
      normalizeToken(r.city) === normCity &&
      normalizeToken(r.area) === 'all' &&
      r.propertyCategory === targetCat,
  );
  if (cityFallback) {
    return { rate: cityFallback, matchLevel: 'city_fallback' };
  }

  // 3) City-wide residential fallback (city, 'ALL', 'residential')
  const cityResidentialFallback = rates.find(
    (r) =>
      normalizeToken(r.city) === normCity &&
      normalizeToken(r.area) === 'all' &&
      r.propertyCategory === 'residential',
  );
  if (cityResidentialFallback) {
    return { rate: cityResidentialFallback, matchLevel: 'city_residential_fallback' };
  }

  return null;
}

function classifyRateBand(deltaPct: number): RateBand {
  if (deltaPct <= -5) {
    return 'below';
  }
  if (deltaPct > 5) {
    return 'above';
  }
  return 'near';
}

export function comparePriceWithReferenceRates(
  input: RateComparisonInput,
): RateComparisonResult {
  assertPositive(input.askingPrice, 'askingPrice');
  assertPositive(input.sizeSqft, 'sizeSqft');
  assertPositive(input.marketRatePerSqft, 'marketRatePerSqft');
  assertPositive(input.govtCircleRatePerSqft, 'govtCircleRatePerSqft');

  const ppsf = input.askingPrice / input.sizeSqft;
  const marketDeltaPerSqft = ppsf - input.marketRatePerSqft;
  const marketDeltaPct = (marketDeltaPerSqft / input.marketRatePerSqft) * 100;
  const govtDeltaPerSqft = ppsf - input.govtCircleRatePerSqft;
  const govtDeltaPct = (govtDeltaPerSqft / input.govtCircleRatePerSqft) * 100;

  return {
    askingPricePerSqft: round2(ppsf),
    marketRatePerSqft: round2(input.marketRatePerSqft),
    govtCircleRatePerSqft: round2(input.govtCircleRatePerSqft),
    marketDeltaPerSqft: round2(marketDeltaPerSqft),
    marketDeltaPct: round2(marketDeltaPct),
    marketBand: classifyRateBand(marketDeltaPct),
    govtDeltaPerSqft: round2(govtDeltaPerSqft),
    govtDeltaPct: round2(govtDeltaPct),
    govtBand: classifyRateBand(govtDeltaPct),
    sourceLabel: input.sourceLabel ?? null,
    matchLevel: input.matchLevel ?? null,
  };
}

export function calculateEmi(input: EmiInput): EmiResult {
  assertNonNegative(input.propertyPrice, 'propertyPrice');
  assertNonNegative(input.downPayment, 'downPayment');
  assertNonNegative(input.annualRatePct, 'annualRatePct');
  assertPositive(input.tenureYears, 'tenureYears');

  const loanPrincipal = Math.max(0, input.propertyPrice - input.downPayment);
  const months = Math.max(1, Math.round(input.tenureYears * 12));
  const monthlyRate = input.annualRatePct / 1200;

  if (loanPrincipal === 0) {
    return {
      loanPrincipal: 0,
      monthlyEmi: 0,
      totalPayment: 0,
      totalInterest: 0,
      months,
    };
  }

  let rawEmi: number;
  if (monthlyRate === 0) {
    rawEmi = loanPrincipal / months;
  } else {
    const factor = Math.pow(1 + monthlyRate, months);
    rawEmi = (loanPrincipal * monthlyRate * factor) / (factor - 1);
  }

  const totalPayment = rawEmi * months;
  const totalInterest = Math.max(0, totalPayment - loanPrincipal);

  return {
    loanPrincipal: round2(loanPrincipal),
    monthlyEmi: round2(rawEmi),
    totalPayment: round2(totalPayment),
    totalInterest: round2(totalInterest),
    months,
  };
}

export function calculateStampDutyAndRegistration(
  input: StampDutyInput,
): StampDutyResult {
  const govtGuidanceValue = input.govtGuidanceValue ?? 0;
  const registrationCap = input.registrationCap ?? 0;
  const downPayment = input.downPayment ?? 0;

  assertNonNegative(input.agreedPrice, 'agreedPrice');
  assertNonNegative(govtGuidanceValue, 'govtGuidanceValue');
  assertNonNegative(input.stampDutyPct, 'stampDutyPct');
  assertNonNegative(input.registrationPct, 'registrationPct');
  assertNonNegative(registrationCap, 'registrationCap');
  assertNonNegative(downPayment, 'downPayment');

  const taxableValue = Math.max(input.agreedPrice, govtGuidanceValue);
  const stampDuty = taxableValue * (input.stampDutyPct / 100);
  const rawRegistrationFee = taxableValue * (input.registrationPct / 100);
  const registrationCapApplied =
    registrationCap > 0 && rawRegistrationFee > registrationCap;
  const registrationFee =
    registrationCap > 0
      ? Math.min(rawRegistrationFee, registrationCap)
      : rawRegistrationFee;
  const totalStatutory = stampDuty + registrationFee;
  const upfrontCashRequired = downPayment + totalStatutory;
  const totalCostWithStatutory = input.agreedPrice + totalStatutory;

  return {
    taxableValue: round2(taxableValue),
    stampDuty: round2(stampDuty),
    registrationFee: round2(registrationFee),
    totalStatutory: round2(totalStatutory),
    upfrontCashRequired: round2(upfrontCashRequired),
    totalCostWithStatutory: round2(totalCostWithStatutory),
    appliedGuidanceFloor: govtGuidanceValue > input.agreedPrice,
    registrationCapApplied,
  };
}

export function calculateRentalSplit(input: RentalSplitInput): RentalSplitResult {
  const utilitiesMonthly = input.utilitiesMonthly ?? 0;
  const utilitiesIsTotal = input.utilitiesIsTotal ?? true;
  const messIncluded = input.messIncluded ?? false;
  const messFeeMonthly = input.messFeeMonthly ?? 0;
  const messFeeIsTotal = input.messFeeIsTotal ?? false;
  const securityDeposit = input.securityDeposit ?? 0;
  const depositIsTotal = input.depositIsTotal ?? true;
  const userMonthlyBudget = input.userMonthlyBudget ?? null;

  assertPositive(input.monthlyRent, 'monthlyRent');
  assertFinite(input.sharers, 'sharers');
  if (input.sharers < 1 || !Number.isInteger(input.sharers)) {
    throw new RangeError('sharers must be a positive integer >= 1');
  }
  assertNonNegative(utilitiesMonthly, 'utilitiesMonthly');
  assertNonNegative(messFeeMonthly, 'messFeeMonthly');
  assertNonNegative(securityDeposit, 'securityDeposit');
  if (userMonthlyBudget !== null) {
    assertNonNegative(userMonthlyBudget, 'userMonthlyBudget');
  }

  const sharers = input.sharers;
  const perPersonRent =
    input.rentBasis === 'per_room' ? input.monthlyRent / sharers : input.monthlyRent;
  const perPersonUtilities = utilitiesIsTotal
    ? utilitiesMonthly / sharers
    : utilitiesMonthly;
  const perPersonMessFee = messIncluded
    ? 0
    : messFeeIsTotal
      ? messFeeMonthly / sharers
      : messFeeMonthly;
  const perPersonMonthlyTotal =
    perPersonRent + perPersonUtilities + perPersonMessFee;
  const perPersonDeposit = depositIsTotal
    ? securityDeposit / sharers
    : securityDeposit;
  const perPersonMoveInTotal = perPersonDeposit + perPersonMonthlyTotal;

  let budgetDelta: number | null = null;
  let budgetStatus: RentalBudgetStatus | null = null;
  if (userMonthlyBudget !== null) {
    budgetDelta = round2(userMonthlyBudget - perPersonMonthlyTotal);
    budgetStatus = budgetDelta >= 0 ? 'within_budget' : 'over_budget';
  }

  return {
    sharers,
    perPersonRent: round2(perPersonRent),
    perPersonUtilities: round2(perPersonUtilities),
    perPersonMessFee: round2(perPersonMessFee),
    perPersonMonthlyTotal: round2(perPersonMonthlyTotal),
    perPersonDeposit: round2(perPersonDeposit),
    perPersonMoveInTotal: round2(perPersonMoveInTotal),
    budgetDelta,
    budgetStatus,
  };
}
