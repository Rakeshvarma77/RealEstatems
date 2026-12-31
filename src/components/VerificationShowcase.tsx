import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  CheckCircle2,
  FileCheck2,
  FileText,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';

const STEPS = [
  {
    id: 0,
    step: '01',
    title: 'Owner Submits Proof',
    subtitle: 'Encrypted Document Upload',
    desc: 'Owners upload property or rental details alongside private ownership proof (Sale Deed / Khata / Patta), address proof, and a zero-broker attestation.',
    badge: 'Private · Admin Only',
    icon: UploadCloud,
  },
  {
    id: 1,
    step: '02',
    title: 'Anti-Fake & Admin Review',
    subtitle: 'Automated Pre-Check + Human Gate',
    desc: 'Every submission stays hidden in a pending queue while our anti-fake engine scans document format & duplicates before an admin manually approves it.',
    badge: 'Hidden Until Approved',
    icon: ShieldCheck,
  },
  {
    id: 2,
    step: '03',
    title: 'Direct Owner Contact',
    subtitle: 'Verified Live Listing',
    desc: 'Only approved listings go live. Buyers, students, and bachelors compare rates, message verified owners directly, and book visits with zero brokerage.',
    badge: '₹0 Broker Fee',
    icon: KeyIcon,
  },
] as const;

function KeyIcon({ size = 18 }: { size?: number }) {
  return <BadgeCheck size={size} />;
}

const TRUST_STATS = [
  { value: '100%', label: 'Pre-approval gate before going live' },
  { value: '0%', label: 'Broker fees or hidden commissions' },
  { value: 'Private', label: 'Owner deeds & proofs locked to admin' },
  { value: 'Direct', label: 'Verified owner chat & visit booking' },
];

export function VerificationShowcase({
  visible,
  onGetStarted,
}: {
  visible: boolean;
  onGetStarted: () => void;
}) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!visible || paused) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const timer = window.setInterval(() => {
      setActive((prev) => (prev + 1) % STEPS.length);
    }, 4800);
    return () => window.clearInterval(timer);
  }, [visible, paused]);

  const progressCircumference = 2 * Math.PI * 36;
  const scorePct = 0.92;

  return (
    <div
      className={`de-reveal ${
        visible ? 'is-visible' : ''
      } rounded-[2rem] bg-gradient-to-br from-[#790B13]/10 via-[#E6D3B8]/40 to-[#5B1F31]/10 p-1.5 sm:p-2 ring-1 ring-[#E6D3B8] shadow-[0_30px_80px_-40px_rgba(38,19,20,0.28)]`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative overflow-hidden rounded-[calc(2rem-0.5rem)] bg-[#FFFBF5] border border-[#E6D3B8]/80 p-6 sm:p-10 lg:p-12 space-y-8">
        {/* Subtle decorative warm glow orbs */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#790B13]/6 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-[#5B1F31]/6 blur-3xl"
        />

        {/* Header */}
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#790B13]/10 text-[#790B13] px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em]">
              <Sparkles size={12} /> Verification Process
            </span>
            <h2 className="font-display text-3xl sm:text-4xl lg:text-[2.65rem] font-semibold text-[#261314] leading-[1.08] mt-3">
              Every listing is checked before you see it
            </h2>
            <p className="text-sm sm:text-[15px] text-[#5C4542] mt-2.5 max-w-xl leading-relaxed">
              Tap any step below to see how DirectEstate blocks fake listings, protects owner
              documents, and connects you directly with real owners.
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1.5 text-xs font-bold text-emerald-800 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 de-pulse-dot" />
            Live Pre-Approval Gate
          </span>
        </div>

        {/* Main Interactive Grid */}
        <div className="relative grid lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          {/* Left: Interactive Animated Step Timeline */}
          <div className="lg:col-span-7 flex flex-col gap-3.5" role="tablist" aria-label="Verification steps">
            {STEPS.map((item, idx) => {
              const Icon = item.icon;
              const isActive = active === idx;
              return (
                <button
                  key={item.step}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActive(idx)}
                  style={{ transitionDelay: `${80 + idx * 60}ms` }}
                  className={`group relative text-left overflow-hidden rounded-2xl border p-5 sm:p-6 transition-all duration-300 cursor-pointer ${
                    isActive
                      ? 'bg-[#FFF0DC] border-[#790B13]/45 shadow-[0_18px_40px_-24px_rgba(121,11,19,0.35)] -translate-y-0.5'
                      : 'bg-white/90 border-[#E6D3B8] hover:border-[#790B13]/30 hover:bg-[#FFF0DC]/45'
                  }`}
                >
                  {/* Step watermark number */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none select-none font-display font-semibold text-5xl sm:text-6xl leading-none absolute right-5 top-3 transition-all duration-300 ${
                      isActive ? 'text-[#790B13]/14 scale-105' : 'text-stone-200/70'
                    }`}
                  >
                    {item.step}
                  </span>

                  <div className="relative flex items-start gap-4 pr-12">
                    <span
                      className={`w-11 h-11 rounded-2xl grid place-items-center shrink-0 transition-all duration-300 ${
                        isActive
                          ? 'bg-[#790B13] text-[#FFF0DC] shadow-md scale-105'
                          : 'bg-[#FFF0DC] text-[#790B13] border border-[#E6D3B8] group-hover:scale-105'
                      }`}
                    >
                      <Icon size={20} />
                    </span>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#790B13]">
                          Step {item.step}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full transition ${
                            isActive
                              ? 'bg-[#790B13]/12 text-[#790B13]'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          {item.badge}
                        </span>
                      </div>
                      <h3 className="font-semibold text-base sm:text-lg text-[#261314]">
                        {item.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#5C4542] leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </div>

                  {/* Auto-advance progress bar */}
                  {isActive && (
                    <div className="mt-4 h-1 w-full rounded-full bg-[#E6D3B8]/80 overflow-hidden">
                      <div
                        key={`prog-${active}-${paused ? 'p' : 'r'}`}
                        className={`h-full w-full rounded-full bg-gradient-to-r from-[#790B13] to-[#5B1F31] ${
                          paused ? 'scale-x-100' : 'de-step-progress'
                        }`}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Animated Live Verification Preview Stage */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="flex-1 rounded-2xl bg-gradient-to-br from-[#2B0407] via-[#4A0810] to-[#261314] text-[#FFF0DC] p-5 sm:p-6 shadow-[0_26px_60px_-28px_rgba(38,6,9,0.65)] flex flex-col justify-between gap-5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#FFF0DC]/75 border-b border-[#FFF0DC]/15 pb-3">
                <span className="inline-flex items-center gap-1.5">
                  <Lock size={12} className="text-amber-300" />
                  DirectEstate Trust Engine
                </span>
                <span className="uppercase tracking-wider text-[10px] px-2 py-0.5 rounded-full bg-[#FFF0DC]/12 text-[#FFF0DC]">
                  Step {STEPS[active]?.step} / 03
                </span>
              </div>

              {/* Animated Step Preview Body */}
              <div key={active} className="de-panel-in space-y-4 my-auto">
                {active === 0 && (
                  <>
                    <div>
                      <p className="text-xs uppercase tracking-wider text-amber-200/90 font-bold">
                        Owner Submission Dossier
                      </p>
                      <h4 className="font-display text-xl font-semibold text-white mt-1">
                        3BHK Villa · Vijayawada
                      </h4>
                    </div>

                    <div className="space-y-2.5">
                      {[
                        {
                          label: 'Sale Deed / Khata Extract',
                          meta: 'deed_vja_2026.pdf · Encrypted',
                        },
                        {
                          label: 'Electricity Bill (Address Proof)',
                          meta: 'bill_proof.jpg · Private Vault',
                        },
                        {
                          label: 'Zero-Broker Owner Attestation',
                          meta: 'Signed by Property Owner',
                        },
                      ].map((row, i) => (
                        <div
                          key={row.label}
                          style={{ animationDelay: `${i * 90}ms` }}
                          className="de-panel-in flex items-center justify-between gap-3 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText size={16} className="text-amber-200 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">
                                {row.label}
                              </p>
                              <p className="text-[10px] text-[#FFF0DC]/70 truncate">{row.meta}</p>
                            </div>
                          </div>
                          <CheckCircle2 size={16} className="text-emerald-300 shrink-0" />
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {active === 1 && (
                  <>
                    <div className="flex items-center gap-4">
                      <div className="relative w-20 h-20 shrink-0 grid place-items-center">
                        <svg className="w-20 h-20 -rotate-90" viewBox="0 0 84 84">
                          <circle
                            cx="42"
                            cy="42"
                            r="36"
                            fill="none"
                            stroke="rgba(255,240,220,0.16)"
                            strokeWidth="7"
                          />
                          <circle
                            cx="42"
                            cy="42"
                            r="36"
                            fill="none"
                            stroke="#6EE7B7"
                            strokeWidth="7"
                            strokeLinecap="round"
                            strokeDasharray={progressCircumference}
                            strokeDashoffset={progressCircumference * (1 - scorePct)}
                            className="transition-all duration-700"
                          />
                        </svg>
                        <span className="absolute font-display text-lg font-bold text-white tabular-nums">
                          92
                        </span>
                      </div>
                      <div>
                        <p className="text-xs uppercase tracking-wider text-emerald-300 font-bold">
                          Pre-Check Score
                        </p>
                        <h4 className="font-display text-xl font-semibold text-white mt-0.5">
                          Ready for Admin Sign-Off
                        </h4>
                        <p className="text-[11px] text-[#FFF0DC]/75 mt-1">
                          Listing remains hidden until approved.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {[
                        'Document number format verified',
                        'Zero duplicate listings across owners',
                        'Magic-byte file security passed',
                      ].map((check, i) => (
                        <div
                          key={check}
                          style={{ animationDelay: `${i * 80}ms` }}
                          className="de-panel-in flex items-center gap-2 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2 text-xs text-white"
                        >
                          <FileCheck2 size={14} className="text-emerald-300 shrink-0" />
                          <span>{check}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {active === 2 && (
                  <>
                    <div className="rounded-xl bg-[#FFFBF5] text-[#261314] p-4 space-y-3 shadow-lg">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
                          <BadgeCheck size={12} /> Verified Owner
                        </span>
                        <span className="text-[10px] font-bold uppercase text-[#790B13]">
                          ₹0 Brokerage
                        </span>
                      </div>
                      <div>
                        <h4 className="font-display font-semibold text-lg text-[#261314]">
                          Sunlit 3BHK · Benz Circle
                        </h4>
                        <p className="text-xs text-[#6B4E47] mt-0.5">
                          Vijayawada, AP · Rate compared to govt circle value
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#790B13] text-[#FFF0DC] py-2 px-3 text-[11px] font-bold">
                          <MessageSquare size={12} /> Chat Owner
                        </div>
                        <div className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FFF0DC] border border-[#E6D3B8] text-[#261314] py-2 px-3 text-[11px] font-bold">
                          <CalendarCheck size={12} /> Book Visit
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-[#FFF0DC]/80 text-center">
                      No middlemen. Private proof numbers stay redacted from public view.
                    </p>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onGetStarted}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFF0DC] hover:bg-white text-[#790B13] py-2.5 px-4 text-xs sm:text-sm font-bold transition active:scale-[0.98] cursor-pointer"
              >
                <span>Start Exploring Verified Listings</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Trust Metrics Bar */}
        <div className="relative grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#E6D3B8]/80">
          {TRUST_STATS.map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl bg-[#FFF0DC]/65 border border-[#E6D3B8]/70 px-4 py-3 text-center sm:text-left"
            >
              <p className="font-display font-semibold text-xl sm:text-2xl text-[#790B13] tabular-nums">
                {stat.value}
              </p>
              <p className="text-[11px] text-[#5C4542] mt-0.5 leading-snug">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
