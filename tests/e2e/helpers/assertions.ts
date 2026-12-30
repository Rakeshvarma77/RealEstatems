import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  asRecord,
  getSetCookies,
  readNum,
  readStr,
  type ApiResponse,
  type JsonRecord,
} from './client.ts';

export function assertStatus(
  res: ApiResponse<unknown>,
  expected: number | number[],
  context = 'HTTP request',
): void {
  const allowed = Array.isArray(expected) ? expected : [expected];
  assert.ok(
    allowed.includes(res.status),
    `${context}: expected HTTP ${allowed.join(' or ')}, got ${res.status}. Body: ${res.rawText}`,
  );
}

export function assertNoServerError(
  res: ApiResponse<unknown>,
  context = 'HTTP request',
): void {
  assert.ok(
    res.status < 500,
    `${context}: unexpected 5xx status ${res.status}. Body: ${res.rawText}`,
  );
}

export function assertApproxEqual(
  actual: number | undefined,
  expected: number,
  tolerance = 0.05,
  label = 'value',
): void {
  assert.ok(
    typeof actual === 'number' && Number.isFinite(actual),
    `${label}: expected finite number, got ${String(actual)}`,
  );
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tolerance,
    `${label}: expected ${expected} (±${tolerance}), got ${actual} (diff=${diff})`,
  );
}

const SENSITIVE_PROOF_KEYS = new Set([
  'documentNumber',
  'document_number',
  'ownershipProofRef',
  'ownership_proof_ref',
  'addressProofRef',
  'address_proof_ref',
]);

function walkProofKeys(node: unknown, pathTrace: string, secrets: string[]): void {
  if (node === null || node === undefined) {
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      walkProofKeys(node[i], `${pathTrace}[${i}]`, secrets);
    }
    return;
  }
  if (typeof node === 'object') {
    const rec = node as JsonRecord;
    for (const [key, val] of Object.entries(rec)) {
      const nextPath = `${pathTrace}.${key}`;
      if (SENSITIVE_PROOF_KEYS.has(key) && val !== null && val !== undefined) {
        const strVal = String(val);
        for (const secret of secrets) {
          assert.ok(
            !strVal.includes(secret),
            `Redaction leak at ${nextPath}: contains raw secret "${secret}"`,
          );
        }
        const looksRedacted =
          strVal === '' ||
          strVal.includes('*') ||
          strVal.includes('X') ||
          strVal.toLowerCase().includes('redacted') ||
          strVal.toLowerCase().includes('verified');
        assert.ok(
          looksRedacted,
          `Unredacted proof key ${nextPath} present with value "${strVal}"`,
        );
      }
      walkProofKeys(val, nextPath, secrets);
    }
  }
}

export function assertProofsRedacted(
  payload: unknown,
  secretStrings: string[],
  context = 'public response',
): void {
  const nonEmptySecrets = secretStrings.filter((s) => s.trim().length > 0);
  const serialized = JSON.stringify(payload) ?? '';
  for (const secret of nonEmptySecrets) {
    assert.ok(
      !serialized.includes(secret),
      `${context}: serialized JSON leaked raw proof secret "${secret}"`,
    );
  }
  walkProofKeys(payload, '$', nonEmptySecrets);
}

export function assertProofsPresent(
  entity: unknown,
  expected: {
    documentNumber: string;
    ownershipProofRef: string;
    addressProofRef: string;
  },
  context = 'privileged listing response',
): void {
  const doc = readStr(entity, 'documentNumber', 'document_number');
  const own = readStr(entity, 'ownershipProofRef', 'ownership_proof_ref');
  const addr = readStr(entity, 'addressProofRef', 'address_proof_ref');
  assert.equal(doc, expected.documentNumber, `${context}: documentNumber mismatch`);
  assert.equal(own, expected.ownershipProofRef, `${context}: ownershipProofRef mismatch`);
  assert.equal(addr, expected.addressProofRef, `${context}: addressProofRef mismatch`);
}

// ============================================================================
// Independent Mathematical Oracles (derived from Spec §10.1 / ORIGINAL_REQUEST)
// ============================================================================

export type RateComparisonResult = {
  ppsf: number;
  marketRatePerSqft: number;
  govtCircleRatePerSqft: number;
  marketDeltaPerSqft: number;
  marketDeltaPct: number;
  govtDeltaPerSqft: number;
  govtDeltaPct: number;
  band: 'below' | 'near' | 'above';
};

export function oracleRateComparison(
  askingPrice: number,
  sizeSqft: number,
  marketRatePerSqft: number,
  govtCircleRatePerSqft: number,
): RateComparisonResult {
  const ppsf = Math.round((askingPrice / sizeSqft) * 100) / 100;
  const marketDeltaPerSqft = ppsf - marketRatePerSqft;
  const marketDeltaPct = ((ppsf - marketRatePerSqft) / marketRatePerSqft) * 100;
  const govtDeltaPerSqft = ppsf - govtCircleRatePerSqft;
  const govtDeltaPct = ((ppsf - govtCircleRatePerSqft) / govtCircleRatePerSqft) * 100;
  const band: 'below' | 'near' | 'above' =
    marketDeltaPct <= -5 ? 'below' : marketDeltaPct <= 5 ? 'near' : 'above';

  return {
    ppsf,
    marketRatePerSqft,
    govtCircleRatePerSqft,
    marketDeltaPerSqft,
    marketDeltaPct,
    govtDeltaPerSqft,
    govtDeltaPct,
    band,
  };
}

export type EmiInput = {
  propertyPrice: number;
  downPayment: number;
  annualRatePct: number;
  tenureYears: number;
};

export type EmiOutput = {
  loanPrincipal: number;
  monthlyEmi: number;
  totalPayment: number;
  totalInterest: number;
  interestSharePct: number;
  tenureMonths: number;
};

export function oracleEmi(input: EmiInput): EmiOutput {
  const loanPrincipal = Math.max(0, input.propertyPrice - input.downPayment);
  const tenureMonths = Math.max(0, Math.round(input.tenureYears * 12));
  if (loanPrincipal === 0 || tenureMonths === 0) {
    return {
      loanPrincipal,
      monthlyEmi: 0,
      totalPayment: 0,
      totalInterest: 0,
      interestSharePct: 0,
      tenureMonths,
    };
  }
  if (input.annualRatePct <= 0) {
    const monthlyEmi = loanPrincipal / tenureMonths;
    return {
      loanPrincipal,
      monthlyEmi,
      totalPayment: loanPrincipal,
      totalInterest: 0,
      interestSharePct: 0,
      tenureMonths,
    };
  }
  const r = input.annualRatePct / 1200;
  const pow = (1 + r) ** tenureMonths;
  const monthlyEmi = (loanPrincipal * r * pow) / (pow - 1);
  const totalPayment = monthlyEmi * tenureMonths;
  const totalInterest = Math.max(0, totalPayment - loanPrincipal);
  const interestSharePct = totalPayment > 0 ? (totalInterest / totalPayment) * 100 : 0;
  return {
    loanPrincipal,
    monthlyEmi,
    totalPayment,
    totalInterest,
    interestSharePct,
    tenureMonths,
  };
}

export type StampDutyInput = {
  agreedPrice: number;
  govtGuidanceValue: number;
  stampDutyPct: number;
  registrationPct: number;
  registrationCap?: number | null;
  downPayment?: number;
};

export type StampDutyOutput = {
  taxableValue: number;
  stampDuty: number;
  registrationFee: number;
  totalStatutoryCharges: number;
  upfrontCashNeeded: number;
  effectivePct: number;
};

export function oracleStampDuty(input: StampDutyInput): StampDutyOutput {
  const taxableValue = Math.max(input.agreedPrice, input.govtGuidanceValue);
  const stampDuty = taxableValue * (input.stampDutyPct / 100);
  const rawReg = taxableValue * (input.registrationPct / 100);
  const cap = input.registrationCap ?? 0;
  const registrationFee = cap > 0 ? Math.min(rawReg, cap) : rawReg;
  const totalStatutoryCharges = stampDuty + registrationFee;
  const upfrontCashNeeded = (input.downPayment ?? 0) + totalStatutoryCharges;
  const effectivePct =
    input.agreedPrice > 0 ? (totalStatutoryCharges / input.agreedPrice) * 100 : 0;
  return {
    taxableValue,
    stampDuty,
    registrationFee,
    totalStatutoryCharges,
    upfrontCashNeeded,
    effectivePct,
  };
}

export type RentalSplitInput = {
  monthlyRent: number;
  rentBasis: 'per_room' | 'per_bed';
  sharers: number;
  securityDeposit: number;
  depositIsTotal: boolean;
  utilitiesMonthly: number;
  utilitiesIsTotal: boolean;
  messFeePerPerson: number;
  userMonthlyBudget?: number;
};

export type RentalSplitOutput = {
  perPersonRent: number;
  perPersonUtilities: number;
  perPersonMess: number;
  perPersonMonthlyTotal: number;
  perPersonDeposit: number;
  perPersonMoveInTotal: number;
  budgetDelta: number;
  withinBudget: boolean;
};

export function oracleRentalSplit(input: RentalSplitInput): RentalSplitOutput {
  const k = Math.max(1, Math.floor(input.sharers));
  const perPersonRent =
    input.rentBasis === 'per_room' ? input.monthlyRent / k : input.monthlyRent;
  const perPersonUtilities = input.utilitiesIsTotal
    ? input.utilitiesMonthly / k
    : input.utilitiesMonthly;
  const perPersonMess = input.messFeePerPerson;
  const perPersonMonthlyTotal = perPersonRent + perPersonUtilities + perPersonMess;
  const perPersonDeposit = input.depositIsTotal
    ? input.securityDeposit / k
    : input.securityDeposit;
  const perPersonMoveInTotal = perPersonDeposit + perPersonMonthlyTotal;
  const budget = input.userMonthlyBudget ?? perPersonMonthlyTotal;
  const budgetDelta = budget - perPersonMonthlyTotal;
  const withinBudget = budgetDelta >= 0;
  return {
    perPersonRent,
    perPersonUtilities,
    perPersonMess,
    perPersonMonthlyTotal,
    perPersonDeposit,
    perPersonMoveInTotal,
    budgetDelta,
    withinBudget,
  };
}

// ============================================================================
// Dynamic Runtime Adapter for shared/calculators.ts
// ============================================================================

type CalcModule = Record<string, unknown>;
let cachedCalcModule: CalcModule | null = null;

function resolveCandidateCalcUrls(): string[] {
  const urls: string[] = [];
  if (process.env.E2E_CALCULATORS_PATH) {
    const raw = process.env.E2E_CALCULATORS_PATH;
    urls.push(
      raw.startsWith('file://') ? raw : pathToFileURL(path.resolve(raw)).href,
    );
  }
  urls.push(new URL('../../../shared/calculators.ts', import.meta.url).href);
  urls.push(pathToFileURL(path.resolve(process.cwd(), 'shared/calculators.ts')).href);
  return urls;
}

export async function loadCalculators(): Promise<CalcModule> {
  if (cachedCalcModule) {
    return cachedCalcModule;
  }
  const candidates = resolveCandidateCalcUrls();
  const errors: string[] = [];
  for (const candidateUrl of candidates) {
    try {
      const mod = (await import(candidateUrl)) as CalcModule;
      cachedCalcModule = mod;
      return mod;
    } catch (err) {
      errors.push(`${candidateUrl}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(
    `Failed to load shared/calculators.ts dynamically. Tried:\n${errors.join('\n')}`,
  );
}

function findExportedFn(
  mod: CalcModule,
  names: string[],
): ((arg: JsonRecord) => unknown) {
  for (const name of names) {
    const candidate = mod[name];
    if (typeof candidate === 'function') {
      return candidate as (arg: JsonRecord) => unknown;
    }
  }
  throw new Error(
    `None of expected calculator exports [${names.join(', ')}] found in shared/calculators.ts (exports: ${Object.keys(mod).join(', ')})`,
  );
}

export async function runEmiCalculator(input: EmiInput): Promise<EmiOutput> {
  const mod = await loadCalculators();
  const fn = findExportedFn(mod, [
    'calculateEmi',
    'computeEmi',
    'calculateHomeLoanEmi',
    'estimateEmi',
  ]);
  const raw = asRecord(
    fn({
      propertyPrice: input.propertyPrice,
      price: input.propertyPrice,
      downPayment: input.downPayment,
      annualRatePct: input.annualRatePct,
      interestRatePct: input.annualRatePct,
      annualInterestRate: input.annualRatePct,
      tenureYears: input.tenureYears,
      years: input.tenureYears,
    }),
  );

  const loanPrincipal = readNum(raw, 'loanPrincipal', 'principal', 'loanAmount');
  const monthlyEmi = readNum(raw, 'monthlyEmi', 'emi', 'monthlyPayment');
  const totalPayment = readNum(raw, 'totalPayment', 'totalPayable', 'totalAmount');
  const totalInterest = readNum(raw, 'totalInterest', 'interestAmount');
  const interestSharePct = readNum(raw, 'interestSharePct', 'interestPercentage');
  const tenureMonths =
    readNum(raw, 'tenureMonths', 'months') ?? Math.round(input.tenureYears * 12);

  assert.ok(loanPrincipal !== undefined && Number.isFinite(loanPrincipal), 'EMI loanPrincipal must be finite');
  assert.ok(monthlyEmi !== undefined && Number.isFinite(monthlyEmi), 'EMI monthlyEmi must be finite');
  assert.ok(totalPayment !== undefined && Number.isFinite(totalPayment), 'EMI totalPayment must be finite');
  assert.ok(totalInterest !== undefined && Number.isFinite(totalInterest), 'EMI totalInterest must be finite');

  const computedShare =
    interestSharePct ??
    (totalPayment > 0 ? (totalInterest / totalPayment) * 100 : 0);

  return {
    loanPrincipal,
    monthlyEmi,
    totalPayment,
    totalInterest,
    interestSharePct: computedShare,
    tenureMonths,
  };
}

export async function runStampDutyCalculator(
  input: StampDutyInput,
): Promise<StampDutyOutput> {
  const mod = await loadCalculators();
  const fn = findExportedFn(mod, [
    'calculateStampDutyAndRegistration',
    'calculateStampDuty',
    'estimateStampDuty',
    'computeStampDuty',
    'calculateRegistrationAndStampDuty',
  ]);
  const raw = asRecord(
    fn({
      agreedPrice: input.agreedPrice,
      propertyPrice: input.agreedPrice,
      price: input.agreedPrice,
      govtGuidanceValue: input.govtGuidanceValue,
      govtValue: input.govtGuidanceValue,
      circleValue: input.govtGuidanceValue,
      stampDutyPct: input.stampDutyPct,
      stampDutyRatePct: input.stampDutyPct,
      registrationPct: input.registrationPct,
      registrationRatePct: input.registrationPct,
      registrationCap: input.registrationCap ?? 0,
      downPayment: input.downPayment ?? 0,
    }),
  );

  const taxableValue = readNum(raw, 'taxableValue', 'valuationBase', 'baseValue', 'assessedValue');
  const stampDuty = readNum(raw, 'stampDuty', 'stampDutyAmount');
  const registrationFee = readNum(raw, 'registrationFee', 'registrationCharges');
  const totalStatutoryCharges = readNum(
    raw,
    'totalStatutoryCharges',
    'totalCharges',
    'totalStatutory',
  );
  const upfrontCashNeeded =
    readNum(
      raw,
      'upfrontCashRequired',
      'upfrontCashNeeded',
      'totalUpfrontCash',
      'closingCash',
    ) ??
    ((input.downPayment ?? 0) + (totalStatutoryCharges ?? 0));
  const effectivePct =
    readNum(raw, 'effectivePct', 'effectiveChargePct') ??
    (input.agreedPrice > 0 && totalStatutoryCharges !== undefined
      ? (totalStatutoryCharges / input.agreedPrice) * 100
      : 0);

  assert.ok(taxableValue !== undefined && Number.isFinite(taxableValue), 'StampDuty taxableValue must be finite');
  assert.ok(stampDuty !== undefined && Number.isFinite(stampDuty), 'StampDuty stampDuty must be finite');
  assert.ok(registrationFee !== undefined && Number.isFinite(registrationFee), 'StampDuty registrationFee must be finite');
  assert.ok(
    totalStatutoryCharges !== undefined && Number.isFinite(totalStatutoryCharges),
    'StampDuty totalStatutoryCharges must be finite',
  );
  assert.ok(Number.isFinite(upfrontCashNeeded), 'StampDuty upfrontCashNeeded must be finite');
  assert.ok(Number.isFinite(effectivePct), 'StampDuty effectivePct must be finite');

  return {
    taxableValue,
    stampDuty,
    registrationFee,
    totalStatutoryCharges,
    upfrontCashNeeded,
    effectivePct,
  };
}

export async function runRentalSplitCalculator(
  input: RentalSplitInput,
): Promise<RentalSplitOutput> {
  const mod = await loadCalculators();
  const fn = findExportedFn(mod, [
    'calculateRentalSplit',
    'computeRentalSplit',
    'calculateBudgetSplit',
    'calculateSharingSplit',
  ]);
  const raw = asRecord(
    fn({
      monthlyRent: input.monthlyRent,
      rent: input.monthlyRent,
      rentBasis: input.rentBasis,
      sharers: input.sharers,
      occupants: input.sharers,
      securityDeposit: input.securityDeposit,
      deposit: input.securityDeposit,
      depositIsTotal: input.depositIsTotal,
      utilitiesMonthly: input.utilitiesMonthly,
      utilities: input.utilitiesMonthly,
      utilitiesIsTotal: input.utilitiesIsTotal,
      messFeePerPerson: input.messFeePerPerson,
      messFeeMonthly: input.messFeePerPerson,
      userMonthlyBudget: input.userMonthlyBudget ?? input.monthlyRent,
      monthlyBudget: input.userMonthlyBudget ?? input.monthlyRent,
    }),
  );

  const perPersonRent = readNum(raw, 'perPersonRent', 'rentPerPerson');
  const perPersonUtilities = readNum(raw, 'perPersonUtilities', 'utilitiesPerPerson');
  const perPersonMess =
    readNum(raw, 'perPersonMessFee', 'perPersonMess', 'messPerPerson') ??
    input.messFeePerPerson;
  const perPersonMonthlyTotal = readNum(
    raw,
    'perPersonMonthlyTotal',
    'monthlyTotalPerPerson',
    'totalMonthlyPerPerson',
  );
  const perPersonDeposit = readNum(raw, 'perPersonDeposit', 'depositPerPerson');
  const perPersonMoveInTotal = readNum(
    raw,
    'perPersonMoveInTotal',
    'moveInTotalPerPerson',
    'upfrontPerPerson',
  );
  const budgetDelta =
    readNum(raw, 'budgetDelta', 'monthlyBudgetDelta') ??
    ((input.userMonthlyBudget ?? perPersonMonthlyTotal ?? 0) -
      (perPersonMonthlyTotal ?? 0));
  const withinBudget =
    typeof raw.withinBudget === 'boolean'
      ? raw.withinBudget
      : typeof raw.budgetStatus === 'string'
        ? raw.budgetStatus === 'within_budget'
        : budgetDelta >= 0;

  assert.ok(perPersonRent !== undefined && Number.isFinite(perPersonRent), 'perPersonRent must be finite');
  assert.ok(
    perPersonUtilities !== undefined && Number.isFinite(perPersonUtilities),
    'perPersonUtilities must be finite',
  );
  assert.ok(
    perPersonMonthlyTotal !== undefined && Number.isFinite(perPersonMonthlyTotal),
    'perPersonMonthlyTotal must be finite',
  );
  assert.ok(
    perPersonDeposit !== undefined && Number.isFinite(perPersonDeposit),
    'perPersonDeposit must be finite',
  );
  assert.ok(
    perPersonMoveInTotal !== undefined && Number.isFinite(perPersonMoveInTotal),
    'perPersonMoveInTotal must be finite',
  );

  return {
    perPersonRent,
    perPersonUtilities,
    perPersonMess,
    perPersonMonthlyTotal,
    perPersonDeposit,
    perPersonMoveInTotal,
    budgetDelta,
    withinBudget,
  };
}

export function assertSetCookie(
  headers: Headers,
  cookieName: string,
  options: {
    httpOnly?: boolean;
    sameSite?: string;
    path?: string;
    cleared?: boolean;
  } = {},
): string {
  const cookies = getSetCookies(headers);
  const matching = cookies.find((c) => c.trim().startsWith(`${cookieName}=`));
  assert.ok(
    matching,
    `Expected Set-Cookie header for "${cookieName}", got: ${JSON.stringify(cookies)}`,
  );

  const parts = matching.split(';').map((p) => p.trim());
  const nameVal = parts[0] ?? '';
  const value = nameVal.slice(cookieName.length + 1);
  const attrs = parts.slice(1).map((a) => a.toLowerCase());

  if (options.cleared) {
    const isCleared =
      value === '' ||
      attrs.some((a) => a === 'max-age=0' || a.startsWith('expires=thu, 01 jan 1970'));
    assert.ok(
      isCleared,
      `Expected Set-Cookie "${cookieName}" to be cleared, got: ${matching}`,
    );
    return value;
  }

  assert.ok(
    value.length > 0,
    `Expected non-empty value for Set-Cookie "${cookieName}", got: ${matching}`,
  );

  if (options.httpOnly ?? true) {
    assert.ok(
      attrs.includes('httponly'),
      `Expected HttpOnly flag on "${cookieName}", got: ${matching}`,
    );
  }
  if (options.sameSite) {
    const expectedAttr = `samesite=${options.sameSite.toLowerCase()}`;
    assert.ok(
      attrs.includes(expectedAttr),
      `Expected ${expectedAttr} on "${cookieName}", got: ${matching}`,
    );
  }
  if (options.path) {
    const expectedPath = `path=${options.path.toLowerCase()}`;
    assert.ok(
      attrs.includes(expectedPath),
      `Expected ${expectedPath} on "${cookieName}", got: ${matching}`,
    );
  }

  return value;
}

export function assertHelmetHeaders(headers: Headers): void {
  const nosniff = headers.get('x-content-type-options');
  assert.equal(
    nosniff?.toLowerCase(),
    'nosniff',
    `Expected X-Content-Type-Options: nosniff, got ${String(nosniff)}`,
  );

  const xfo = headers.get('x-frame-options');
  assert.ok(
    xfo && ['deny', 'sameorigin'].includes(xfo.toLowerCase()),
    `Expected X-Frame-Options (DENY or SAMEORIGIN), got ${String(xfo)}`,
  );

  const referrerPolicy = headers.get('referrer-policy');
  assert.ok(
    referrerPolicy && referrerPolicy.length > 0,
    `Expected Referrer-Policy header, got ${String(referrerPolicy)}`,
  );

  const hasHelmetSignature =
    Boolean(headers.get('content-security-policy')) ||
    Boolean(headers.get('x-dns-prefetch-control')) ||
    Boolean(headers.get('cross-origin-opener-policy')) ||
    Boolean(headers.get('x-permitted-cross-domain-policies'));
  assert.ok(
    hasHelmetSignature,
    'Expected Helmet-specific security headers (e.g., Content-Security-Policy, X-DNS-Prefetch-Control, Cross-Origin-Opener-Policy)',
  );
}
