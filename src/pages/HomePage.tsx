import { ArrowRight, Building2, CheckCircle2, GraduationCap, ShieldCheck, Users } from 'lucide-react';

export function HomePage({
  isAuthenticated = false,
  onNavigate,
  onOpenAuth,
}: {
  isAuthenticated?: boolean;
  onNavigate: (route: string) => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
}) {
  const goProtected = (route: string) => {
    if (isAuthenticated) {
      onNavigate(route);
    } else if (onOpenAuth) {
      onOpenAuth('register');
    } else {
      onNavigate('auth');
    }
  };

  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="rounded-3xl bg-gradient-to-br from-[#52070D] via-[#790B13] to-[#3B0509] text-[#FFF0DC] p-8 sm:p-12 lg:p-14 relative overflow-hidden shadow-xl border border-[#790B13]/40">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full bg-[#FFF0DC]/10 blur-3xl"
        />
        <div className="max-w-3xl relative z-10">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#FFF0DC]/15 text-[#FFF0DC] ring-1 ring-[#FFF0DC]/30 px-3.5 py-1 text-xs font-bold uppercase tracking-wider">
            <ShieldCheck size={14} /> Zero Brokers · Every Listing Checked First
          </span>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold leading-[1.1] mt-5 text-[#FFF0DC]">
            Direct from verified owners. No fake listings. No broker fees.
          </h1>
          <p className="text-[#FFF0DC]/85 text-base sm:text-lg mt-4 leading-relaxed max-w-2xl">
            DirectEstate is a trusted bridge between owners and buyers or tenants across Andhra
            Pradesh. Every sale property, plot, and rental listing is checked using document
            numbers and owner proof before it ever appears on the site.
          </p>
          <div className="flex flex-wrap gap-3 mt-8">
            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('sales')}
                  className="inline-flex items-center justify-center gap-2 bg-[#FFF0DC] text-[#790B13] font-bold text-sm px-6 py-3.5 rounded-xl hover:bg-white active:scale-[0.985] transition shadow-sm cursor-pointer"
                >
                  <Building2 size={17} /> Buy Property &amp; Land <ArrowRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('rentals')}
                  className="inline-flex items-center justify-center gap-2 bg-[#FFF0DC]/12 text-[#FFF0DC] border border-[#FFF0DC]/40 font-semibold text-sm px-6 py-3.5 rounded-xl hover:bg-[#FFF0DC]/20 active:scale-[0.985] transition cursor-pointer"
                >
                  <GraduationCap size={17} /> Verified Rentals <ArrowRight size={16} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => goProtected('sales')}
                  className="inline-flex items-center justify-center gap-2 bg-[#FFF0DC] text-[#790B13] font-bold text-sm px-6 py-3.5 rounded-xl hover:bg-white active:scale-[0.985] transition shadow-sm cursor-pointer"
                >
                  Get Started — Create Account <ArrowRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => (onOpenAuth ? onOpenAuth('login') : onNavigate('auth'))}
                  className="inline-flex items-center justify-center gap-2 bg-[#FFF0DC]/12 text-[#FFF0DC] border border-[#FFF0DC]/40 font-semibold text-sm px-6 py-3.5 rounded-xl hover:bg-[#FFF0DC]/20 active:scale-[0.985] transition cursor-pointer"
                >
                  Sign In to Continue <ArrowRight size={16} />
                </button>
              </>
            )}
          </div>
          {!isAuthenticated && (
            <p className="text-xs text-[#FFF0DC]/70 mt-4">
              Listings, price comparisons, calculators, and interactive maps open after you sign in
              or create a free zero-broker account.
            </p>
          )}
        </div>
      </section>

      {/* Two Sides */}
      <section className="grid md:grid-cols-2 gap-6">
        <div className="card p-7 flex flex-col justify-between border-t-4 border-t-[#790B13]">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#790B13]">
              <Building2 size={15} /> Side 1 · Real Estate Sales
            </span>
            <h2 className="font-display text-2xl font-semibold text-[#261314] mt-2">
              Verified Properties, Plots &amp; Land
            </h2>
            <p className="text-sm text-stone-600 mt-2 leading-relaxed">
              Find 1BHK, 2BHK, 3BHK homes, villas, plots, and land directly from owners. Compare
              every price per sq.ft against market and government circle rates before you buy.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-stone-700">
              {[
                'Search by city, area, size, BHK/land type, and budget',
                'Compare asking price vs. market & govt circle rates',
                'Built-in EMI loan & stamp duty calculators',
                'Direct owner messaging & visit booking — no brokers',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 size={16} className="text-[#790B13] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2.5 mt-6">
            <button type="button" onClick={() => goProtected('sales')} className="btn-primary">
              {isAuthenticated ? 'Explore Sales' : 'Sign In to View Sales'}
            </button>
            <button
              type="button"
              onClick={() => goProtected('sales/tools')}
              className="btn-secondary"
            >
              Open Calculators &amp; Rates
            </button>
          </div>
        </div>

        <div className="card p-7 flex flex-col justify-between border-t-4 border-t-[#5B1F31]">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#5B1F31]">
              <Users size={15} /> Side 2 · Budget Rentals
            </span>
            <h2 className="font-display text-2xl font-semibold text-[#261314] mt-2">
              Verified Rentals for Everyone
            </h2>
            <p className="text-sm text-stone-600 mt-2 leading-relaxed">
              Find affordable, verified homes, flats, single rooms, sharing PGs, and shared flats
              for families, working professionals, bachelors, and students.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-stone-700">
              {[
                'Filter by city, area, rooms, sharing option, and budget',
                'Per-bed vs. per-room clarity with mess & utility info',
                'Sharing split calculator shows your exact monthly cost',
                'Same strict admin approval gate — zero fake rentals',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 size={16} className="text-[#5B1F31] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2.5 mt-6">
            <button type="button" onClick={() => goProtected('rentals')} className="btn-rental">
              {isAuthenticated ? 'Explore Rentals' : 'Sign In to View Rentals'}
            </button>
            <button
              type="button"
              onClick={() => goProtected('rentals/calculator')}
              className="btn-secondary"
            >
              Split Calculator
            </button>
          </div>
        </div>
      </section>

      {/* How Verification Works */}
      <section className="card p-7 sm:p-9">
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
          How We Stop Fake Listings
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#261314] mt-1">
          Simple 3-Step Approval Process
        </h2>
        <div className="grid sm:grid-cols-3 gap-6 mt-6">
          {[
            {
              step: '01',
              title: 'Owner Submits Proof',
              desc: 'Owners upload property/rental details along with document numbers, ownership proof, address proof, and a no-broker confirmation.',
            },
            {
              step: '02',
              title: 'Admin Verifies First',
              desc: 'Every new listing stays hidden in a pending queue until our admin checks the document details and approves it.',
            },
            {
              step: '03',
              title: 'Direct Safe Contact',
              desc: 'Only approved listings go live. Buyers and tenants message owners and schedule visits directly without any middleman.',
            },
          ].map((s) => (
            <div key={s.step} className="bg-[#FFF0DC] rounded-2xl p-5 border border-[#E6D3B8]/80">
              <span className="text-xs font-bold text-[#790B13] tracking-widest">
                STEP {s.step}
              </span>
              <h3 className="font-semibold text-base text-[#261314] mt-1.5">{s.title}</h3>
              <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
