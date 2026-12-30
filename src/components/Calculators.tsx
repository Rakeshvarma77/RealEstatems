import { useMemo, useState } from 'react';
import { Calculator, IndianRupee, Scale, Users } from 'lucide-react';
import {
  calculateEmi,
  calculateRentalSplit,
  calculateStampDutyAndRegistration,
} from '../../shared/calculators';
import type { RateComparisonResult, RentBasis } from '../../shared/types';
import { fmtINR } from '../api/client';

export function RateComparisonCard({ comparison }: { comparison: RateComparisonResult }) {
  const bandBadge = (band: 'below' | 'near' | 'above', label: string) => {
    const cls =
      band === 'below'
        ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20'
        : band === 'near'
          ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-600/20'
          : 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20';
    return (
      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${cls}`}>
        {band === 'below' ? 'Below' : band === 'near' ? 'Near' : 'Above'} {label}
      </span>
    );
  };

  return (
    <div className="bg-[#FFF0DC] border border-[#E6D3B8] rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13] flex items-center gap-1.5">
          <Scale size={14} /> Price vs. Market &amp; Govt Rate
        </p>
        {comparison.sourceLabel && (
          <span className="text-[11px] text-stone-500">
            Reference: {comparison.sourceLabel}
          </span>
        )}
      </div>
      <div className="grid sm:grid-cols-3 gap-2.5 text-center">
        <div className="bg-white rounded-xl p-3 border border-[#E6D3B8]/80">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Asking / sq.ft
          </p>
          <p className="text-lg font-extrabold text-[#261314] tabular-nums mt-0.5">
            ₹{comparison.askingPricePerSqft.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="bg-white rounded-xl p-3 border border-[#E6D3B8]/80 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Market Rate / sq.ft
          </p>
          <p className="text-lg font-extrabold text-[#790B13] tabular-nums">
            ₹{comparison.marketRatePerSqft.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {comparison.marketDeltaPct > 0 ? '+' : ''}
            {comparison.marketDeltaPct}% ({comparison.marketDeltaPerSqft > 0 ? '+' : ''}₹
            {comparison.marketDeltaPerSqft.toLocaleString('en-IN')})
          </p>
          {bandBadge(comparison.marketBand, 'Market')}
        </div>
        <div className="bg-white rounded-xl p-3 border border-[#E6D3B8]/80 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Govt Circle Rate
          </p>
          <p className="text-lg font-extrabold text-stone-800 tabular-nums">
            ₹{comparison.govtCircleRatePerSqft.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {comparison.govtDeltaPct > 0 ? '+' : ''}
            {comparison.govtDeltaPct}% ({comparison.govtDeltaPerSqft > 0 ? '+' : ''}₹
            {comparison.govtDeltaPerSqft.toLocaleString('en-IN')})
          </p>
          {bandBadge(comparison.govtBand, 'Govt')}
        </div>
      </div>
      <p className="text-[11px] text-stone-500">
        Note: Market and government circle rates are platform-managed reference figures to help
        you check whether the asking price is reasonable.
      </p>
    </div>
  );
}

export function EmiCalculator({
  initialPrice = 8000000,
}: {
  initialPrice?: number;
}) {
  const [price, setPrice] = useState(initialPrice);
  const [downPayment, setDownPayment] = useState(Math.round(initialPrice * 0.2));
  const [rate, setRate] = useState(8.5);
  const [years, setYears] = useState(20);

  const result = useMemo(() => {
    try {
      return calculateEmi({
        propertyPrice: Math.max(0, price),
        downPayment: Math.max(0, downPayment),
        annualRatePct: Math.max(0, rate),
        tenureYears: Math.max(1, years),
      });
    } catch {
      return null;
    }
  }, [price, downPayment, rate, years]);

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <span className="w-9 h-9 rounded-xl bg-emerald-50 text-[#790B13] grid place-items-center">
          <Calculator size={18} />
        </span>
        <div>
          <h3 className="font-semibold text-base text-[#261314]">EMI / Home Loan Calculator</h3>
          <p className="text-xs text-stone-500">Estimate your monthly loan payment</p>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="lbl">Property Price (₹)</span>
          <input
            type="number"
            min={0}
            value={price}
            onChange={(e) => setPrice(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Down Payment (₹)</span>
          <input
            type="number"
            min={0}
            value={downPayment}
            onChange={(e) => setDownPayment(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Interest Rate (% / year)</span>
          <input
            type="number"
            min={0}
            max={30}
            step={0.1}
            value={rate}
            onChange={(e) => setRate(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Loan Tenure (Years)</span>
          <input
            type="number"
            min={1}
            max={40}
            value={years}
            onChange={(e) => setYears(Math.max(1, Number(e.target.value) || 1))}
            className="input tabular-nums"
          />
        </label>
      </div>

      {result && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[#FFF0DC] rounded-xl p-3.5 text-center border border-[#E6D3B8]/80">
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Monthly EMI</p>
            <p className="text-lg font-extrabold text-[#790B13] tabular-nums">
              {fmtINR(result.monthlyEmi)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Loan Amount</p>
            <p className="text-sm font-bold text-[#261314] tabular-nums mt-1">
              {fmtINR(result.loanPrincipal)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Total Interest</p>
            <p className="text-sm font-bold text-amber-700 tabular-nums mt-1">
              {fmtINR(result.totalInterest)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Total Payable</p>
            <p className="text-sm font-bold text-[#261314] tabular-nums mt-1">
              {fmtINR(result.totalPayment)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export function StampDutyCalculator({
  initialPrice = 8000000,
  initialGuidanceValue = 5800000,
  initialStampPct = 5,
  initialRegPct = 1,
}: {
  initialPrice?: number;
  initialGuidanceValue?: number;
  initialStampPct?: number;
  initialRegPct?: number;
}) {
  const [agreedPrice, setAgreedPrice] = useState(initialPrice);
  const [guidanceValue, setGuidanceValue] = useState(initialGuidanceValue);
  const [stampPct, setStampPct] = useState(initialStampPct);
  const [regPct, setRegPct] = useState(initialRegPct);
  const [regCap, setRegCap] = useState(0);
  const [downPayment, setDownPayment] = useState(Math.round(initialPrice * 0.2));

  const result = useMemo(() => {
    try {
      return calculateStampDutyAndRegistration({
        agreedPrice: Math.max(0, agreedPrice),
        govtGuidanceValue: Math.max(0, guidanceValue),
        stampDutyPct: Math.max(0, stampPct),
        registrationPct: Math.max(0, regPct),
        registrationCap: Math.max(0, regCap),
        downPayment: Math.max(0, downPayment),
      });
    } catch {
      return null;
    }
  }, [agreedPrice, guidanceValue, stampPct, regPct, regCap, downPayment]);

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 grid place-items-center">
          <IndianRupee size={18} />
        </span>
        <div>
          <h3 className="font-semibold text-base text-[#261314]">
            Stamp Duty &amp; Registration Estimate
          </h3>
          <p className="text-xs text-stone-500">
            Calculated on whichever is higher: agreed price or govt guidance value
          </p>
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block">
          <span className="lbl">Agreed Price (₹)</span>
          <input
            type="number"
            min={0}
            value={agreedPrice}
            onChange={(e) => setAgreedPrice(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Govt Guidance Value (₹)</span>
          <input
            type="number"
            min={0}
            value={guidanceValue}
            onChange={(e) => setGuidanceValue(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Down Payment (₹)</span>
          <input
            type="number"
            min={0}
            value={downPayment}
            onChange={(e) => setDownPayment(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Stamp Duty (%)</span>
          <input
            type="number"
            min={0}
            max={25}
            step={0.5}
            value={stampPct}
            onChange={(e) => setStampPct(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Registration (%)</span>
          <input
            type="number"
            min={0}
            max={10}
            step={0.25}
            value={regPct}
            onChange={(e) => setRegPct(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Reg. Fee Cap (₹, 0 = none)</span>
          <input
            type="number"
            min={0}
            value={regCap}
            onChange={(e) => setRegCap(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
      </div>

      {result && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[#FFF0DC] rounded-xl p-3.5 text-center border border-[#E6D3B8]/80">
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Stamp Duty</p>
            <p className="text-sm font-extrabold text-[#261314] tabular-nums mt-1">
              {fmtINR(result.stampDuty)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Registration Fee</p>
            <p className="text-sm font-extrabold text-[#261314] tabular-nums mt-1">
              {fmtINR(result.registrationFee)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Total Govt Fees</p>
            <p className="text-sm font-extrabold text-[#790B13] tabular-nums mt-1">
              {fmtINR(result.totalStatutory)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-400">Upfront Cash Needed</p>
            <p className="text-sm font-extrabold text-amber-800 tabular-nums mt-1">
              {fmtINR(result.upfrontCashRequired)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export function RentalSplitCalculator({
  initialRent = 18000,
  initialBasis = 'per_room',
  initialSharers = 3,
  initialUtilities = 2400,
  initialMessIncluded = false,
  initialMessFee = 0,
  initialDeposit = 36000,
}: {
  initialRent?: number;
  initialBasis?: RentBasis;
  initialSharers?: number;
  initialUtilities?: number;
  initialMessIncluded?: boolean;
  initialMessFee?: number;
  initialDeposit?: number;
}) {
  const [monthlyRent, setMonthlyRent] = useState(initialRent);
  const [rentBasis, setRentBasis] = useState<RentBasis>(initialBasis);
  const [sharers, setSharers] = useState(initialSharers);
  const [utilities, setUtilities] = useState(initialUtilities);
  const [messIncluded, setMessIncluded] = useState(initialMessIncluded);
  const [messFee, setMessFee] = useState(initialMessFee);
  const [deposit, setDeposit] = useState(initialDeposit);
  const [budget, setBudget] = useState(10000);

  const result = useMemo(() => {
    try {
      return calculateRentalSplit({
        monthlyRent: Math.max(1, monthlyRent),
        rentBasis,
        sharers: Math.max(1, Math.round(sharers)),
        utilitiesMonthly: Math.max(0, utilities),
        utilitiesIsTotal: true,
        messIncluded,
        messFeeMonthly: Math.max(0, messFee),
        messFeeIsTotal: false,
        securityDeposit: Math.max(0, deposit),
        depositIsTotal: rentBasis === 'per_room',
        userMonthlyBudget: budget > 0 ? budget : null,
      });
    } catch {
      return null;
    }
  }, [monthlyRent, rentBasis, sharers, utilities, messIncluded, messFee, deposit, budget]);

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <span className="w-9 h-9 rounded-xl bg-indigo-50 text-[#5B1F31] grid place-items-center">
          <Users size={18} />
        </span>
        <div>
          <h3 className="font-semibold text-base text-[#261314]">
            Rental Split Calculator
          </h3>
          <p className="text-xs text-stone-500">
            See exact monthly rent, utilities, and move-in deposit per person
          </p>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="block">
          <span className="lbl">Rent (₹)</span>
          <input
            type="number"
            min={1}
            value={monthlyRent}
            onChange={(e) => setMonthlyRent(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Rent Basis</span>
          <select
            value={rentBasis}
            onChange={(e) => setRentBasis(e.target.value as RentBasis)}
            className="input"
          >
            <option value="per_room">Whole Room / Flat</option>
            <option value="per_bed">Per Bed</option>
          </select>
        </label>
        <label className="block">
          <span className="lbl">Number of People</span>
          <input
            type="number"
            min={1}
            max={12}
            value={sharers}
            onChange={(e) => setSharers(Math.max(1, Number(e.target.value) || 1))}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Your Monthly Budget (₹)</span>
          <input
            type="number"
            min={0}
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Total Utilities / mo (₹)</span>
          <input
            type="number"
            min={0}
            value={utilities}
            onChange={(e) => setUtilities(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Security Deposit (₹)</span>
          <input
            type="number"
            min={0}
            value={deposit}
            onChange={(e) => setDeposit(Number(e.target.value) || 0)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="lbl">Mess / Food Fee (per person)</span>
          <input
            type="number"
            min={0}
            disabled={messIncluded}
            value={messIncluded ? 0 : messFee}
            onChange={(e) => setMessFee(Number(e.target.value) || 0)}
            className="input tabular-nums disabled:bg-stone-100"
          />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-stone-700 pt-6 cursor-pointer">
          <input
            type="checkbox"
            checked={messIncluded}
            onChange={(e) => setMessIncluded(e.target.checked)}
            className="w-4 h-4 accent-[#5B1F31]"
          />
          Mess included in rent
        </label>
      </div>

      {result && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div>
            <p className="text-[10px] font-bold uppercase text-indigo-500">Per Person / mo</p>
            <p className="text-xl font-extrabold text-[#5B1F31] tabular-nums">
              {fmtINR(result.perPersonMonthlyTotal)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-500">Deposit / Person</p>
            <p className="text-sm font-bold text-[#261314] tabular-nums mt-1">
              {fmtINR(result.perPersonDeposit)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-500">First Month Move-In</p>
            <p className="text-sm font-bold text-[#261314] tabular-nums mt-1">
              {fmtINR(result.perPersonMoveInTotal)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-stone-500">Budget Check</p>
            {result.budgetStatus === 'within_budget' ? (
              <p className="text-xs font-bold text-emerald-700 mt-1.5">
                Within budget (+{fmtINR(result.budgetDelta ?? 0)} left)
              </p>
            ) : result.budgetStatus === 'over_budget' ? (
              <p className="text-xs font-bold text-rose-700 mt-1.5">
                Over budget by {fmtINR(Math.abs(result.budgetDelta ?? 0))}
              </p>
            ) : (
              <p className="text-xs text-stone-500 mt-1.5">Set a budget</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
