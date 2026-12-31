import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Heart,
  Home,
  KeyRound,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

const AP_CITIES = [
  { name: 'Visakhapatnam', note: 'Coastal homes & IT corridor' },
  { name: 'Vijayawada', note: 'Prime plots & family residences' },
  { name: 'Guntur', note: 'Residential & commercial hubs' },
  { name: 'Tirupati', note: 'Homes, rentals & growth corridor' },
  { name: 'Nellore', note: 'Open plots & residential layouts' },
  { name: 'Kurnool', note: 'Rayalaseema urban center' },
  { name: 'Rajahmundry', note: 'Godavari apartments & houses' },
  { name: 'Kakinada', note: 'Smart city & coastal estates' },
];

export function IntroPage({ onOpenAuth }: { onOpenAuth: (mode: 'login' | 'register') => void }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [discoverVisible, setDiscoverVisible] = useState(false);
  const [citiesVisible, setCitiesVisible] = useState(false);
  const [verifyVisible, setVerifyVisible] = useState(false);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});

  const wordmarkWrapRef = useRef<HTMLDivElement | null>(null);
  const heroBgWrapRef = useRef<HTMLDivElement | null>(null);
  const discoverRef = useRef<HTMLElement | null>(null);
  const citiesRef = useRef<HTMLElement | null>(null);
  const verifyRef = useRef<HTMLElement | null>(null);

  const scrollTo = (id: string) => {
    setMobileMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleLike = (id: string) => {
    setLikedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Smooth scroll parallax applied to dedicated wrappers (never fights mount animations)
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let rafId = 0;
    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const y = Math.min(window.scrollY, 900);
        const mobile = window.innerWidth < 768;
        if (wordmarkWrapRef.current) {
          wordmarkWrapRef.current.style.transform = `translate3d(0, ${y * (mobile ? 0.12 : 0.22)}px, 0)`;
          wordmarkWrapRef.current.style.opacity = String(Math.max(0.2, 1 - y / (mobile ? 520 : 720)));
        }
        if (heroBgWrapRef.current) {
          heroBgWrapRef.current.style.transform = `translate3d(0, ${y * (mobile ? 0.05 : 0.1)}px, 0)`;
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Scroll-reveal triggers via IntersectionObserver
  useEffect(() => {
    const makeObserver = (setter: (v: boolean) => void) =>
      new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) setter(true);
        },
        { threshold: 0.18 },
      );

    const o1 = makeObserver(setDiscoverVisible);
    const o2 = makeObserver(setCitiesVisible);
    const o3 = makeObserver(setVerifyVisible);

    if (discoverRef.current) o1.observe(discoverRef.current);
    if (citiesRef.current) o2.observe(citiesRef.current);
    if (verifyRef.current) o3.observe(verifyRef.current);

    return () => {
      o1.disconnect();
      o2.disconnect();
      o3.disconnect();
    };
  }, []);

  return (
    <div className="min-h-[100dvh] bg-[#FFF0DC] text-[#261314] overflow-x-clip">
      {/* ================================================================
          SECTION 1: FULL-BLEED VILLA HERO (EXACT VIDEO COMPOSITION)
      ================================================================ */}
      <section className="relative min-h-[100dvh] w-full flex flex-col justify-between overflow-hidden bg-[#2B0407]">
        {/* Dedicated parallax wrapper around animating villa image */}
        <div ref={heroBgWrapRef} className="absolute inset-0 overflow-hidden pointer-events-none">
          <img
            src="/images/hero-villa.jpg"
            alt="Contemporary luxury villa with cantilevered warm ivory rooflines and reflecting pool at twilight"
            className="de-anim-hero-zoom w-full h-full object-cover object-[50%_58%] select-none"
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
        </div>

        {/* Subtle Top Sky & Bottom Pool Gradients ONLY (center villa stays crisp) */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[44%] bg-gradient-to-b from-[#790B13]/68 via-[#790B13]/22 to-transparent pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-[#240306]/82 via-[#240306]/28 to-transparent pointer-events-none"
        />

        {/* Top Bar: Logo Left | Centered Glass Pill Nav | Pill CTA Right */}
        <header className="de-anim-nav relative z-30 max-w-[1440px] w-full mx-auto px-5 sm:px-9 pt-5 sm:pt-7 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 text-[#FFF0DC] cursor-pointer shrink-0 group"
          >
            <span className="w-8 h-8 rounded-full bg-[#FFF0DC] text-[#790B13] grid place-items-center shadow-sm transition-transform duration-300 group-hover:scale-105">
              <ShieldCheck size={16} strokeWidth={2.3} />
            </span>
            <span className="font-display font-semibold text-xl tracking-tight text-[#FFF0DC] drop-shadow-xs">
              DirectEstate
            </span>
          </button>

          {/* Center Translucent Pill Navigation Bar */}
          <nav
            aria-label="Intro navigation"
            className="hidden md:flex items-center gap-1 rounded-full bg-[#2B0407]/38 backdrop-blur-sm border border-[#FFF0DC]/35 p-1 shadow-[0_6px_20px_rgba(38,6,9,0.22)]"
          >
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="px-4 py-1.5 rounded-full bg-[#FFF0DC] text-[#790B13] text-xs font-bold shadow-xs cursor-pointer transition-all duration-300"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => scrollTo('discover')}
              className="px-4 py-1.5 rounded-full text-[#FFF0DC] hover:bg-[#FFF0DC]/20 text-xs font-semibold cursor-pointer transition-all duration-300"
            >
              Buy &amp; Rent
            </button>
            <button
              type="button"
              onClick={() => scrollTo('cities')}
              className="px-4 py-1.5 rounded-full text-[#FFF0DC] hover:bg-[#FFF0DC]/20 text-xs font-semibold cursor-pointer transition-all duration-300"
            >
              Cities
            </button>
            <button
              type="button"
              onClick={() => scrollTo('verification')}
              className="px-4 py-1.5 rounded-full text-[#FFF0DC] hover:bg-[#FFF0DC]/20 text-xs font-semibold cursor-pointer transition-all duration-300"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-4 py-1.5 rounded-full text-[#FFF0DC] hover:bg-[#FFF0DC]/20 text-xs font-semibold cursor-pointer transition-all duration-300"
            >
              Sign In
            </button>
          </nav>

          {/* Right Translucent Pill Button + Mobile Hamburger */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="hidden sm:inline-flex rounded-full bg-[#2B0407]/40 hover:bg-[#FFF0DC] border border-[#FFF0DC]/45 text-[#FFF0DC] hover:text-[#790B13] backdrop-blur-sm px-4 sm:px-5 py-2 text-xs sm:text-[13px] font-semibold shadow-[0_6px_20px_rgba(38,6,9,0.2)] transition-all duration-300 active:scale-[0.97] cursor-pointer whitespace-nowrap"
            >
              Let&apos;s Get Started
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden w-10 h-10 rounded-full bg-[#2B0407]/45 border border-[#FFF0DC]/40 text-[#FFF0DC] grid place-items-center cursor-pointer transition hover:bg-[#2B0407]/65"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </header>

        {/* Mobile Slide-Down Glass Navigation Panel + Tap-Outside Backdrop */}
        {mobileMenuOpen && (
          <>
            <div
              aria-hidden="true"
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden fixed inset-0 z-40 bg-[#240306]/50"
            />
            <div className="md:hidden fixed inset-x-4 top-[76px] z-50 rounded-3xl bg-[#3D0509]/98 border border-[#FFF0DC]/25 p-5 shadow-2xl space-y-2">
            {[
              { label: 'Home', action: () => { setMobileMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Buy & Rent', action: () => scrollTo('discover') },
              { label: 'Andhra Pradesh Cities', action: () => scrollTo('cities') },
              { label: 'How It Works', action: () => scrollTo('verification') },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.action}
                className="w-full text-left px-4 py-3 rounded-2xl text-sm font-semibold text-[#FFF0DC] hover:bg-[#FFF0DC]/15 transition cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            <div className="pt-3 mt-2 border-t border-[#FFF0DC]/20 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('login');
                }}
                className="rounded-full border border-[#FFF0DC]/45 text-[#FFF0DC] py-2.5 text-xs font-semibold hover:bg-[#FFF0DC]/15 transition cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('register');
                }}
                className="rounded-full bg-[#FFF0DC] text-[#790B13] py-2.5 text-xs font-bold hover:bg-white transition cursor-pointer"
              >
                Get Started
              </button>
            </div>
            </div>
          </>
        )}

        {/* Giant Wordmark Band Anchored in Upper Sky (Above Villa Roofline) */}
        <div className="relative z-10 max-w-[1480px] w-full mx-auto px-4 sm:px-8 pt-6 sm:pt-4 flex-1 flex flex-col justify-start">
          {/* Micro metadata line matching video */}
          <div className="de-anim-meta w-full flex items-start justify-between text-[#FFF0DC]/90 text-[11px] sm:text-xs font-semibold tracking-wide px-1 sm:px-3">
            <span className="hidden sm:inline-block opacity-80">Direct Owner Platform</span>
            <div className="hidden sm:block text-right leading-snug opacity-95">
              <p>Homes/</p>
              <p>Land/</p>
              <p>Rentals/</p>
            </div>
          </div>

          <div ref={wordmarkWrapRef}>
            <h1
              className="de-anim-wordmark font-display font-semibold text-[#FFF0DC] text-center leading-[0.86] tracking-[-0.04em] select-none w-full mt-3 sm:mt-1"
              style={{
                fontSize: 'clamp(2.75rem, 13.4vw, 13rem)',
                textShadow: '0 10px 30px rgba(40, 6, 9, 0.42)',
              }}
            >
              DirectEstate
            </h1>
          </div>
        </div>

        {/* Hero Bottom Edge: Vertical Icon Rail (Left) + Crisp Copy (Right) */}
        <div className="relative z-20 max-w-[1440px] w-full mx-auto px-4 sm:px-9 pb-6 sm:pb-9 flex flex-col-reverse sm:flex-row items-start sm:items-end justify-between gap-4 sm:gap-6">
          {/* Vertical circular icon stack on tablet/desktop, compact row on mobile */}
          <div className="flex flex-row sm:flex-col gap-2.5">
            {[
              { icon: <Home size={15} />, label: 'Homes for Sale', delay: '0.52s' },
              { icon: <Building2 size={15} />, label: 'Plots & Land', delay: '0.62s' },
              { icon: <KeyRound size={15} />, label: 'Verified Rentals', delay: '0.72s' },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => scrollTo('discover')}
                style={{ animationDelay: item.delay }}
                title={item.label}
                aria-label={item.label}
                className="de-anim-rail w-9 h-9 rounded-full bg-[#FFF0DC]/22 hover:bg-[#FFF0DC] border border-[#FFF0DC]/40 text-[#FFF0DC] hover:text-[#790B13] backdrop-blur-md grid place-items-center transition-all duration-300 hover:scale-110 cursor-pointer shadow-sm"
              >
                {item.icon}
              </button>
            ))}
          </div>

          {/* Bottom-Right concise value statement */}
          <div className="de-anim-bottom max-w-xs sm:max-w-sm text-left sm:text-right space-y-2">
            <p className="text-xs sm:text-[14px] leading-relaxed text-[#FFF0DC]/95 font-medium drop-shadow-xs">
              Every property, plot, and rental is checked with owner documents before going live—so
              you always get clear costs and zero surprises.
            </p>
            <button
              type="button"
              onClick={() => scrollTo('discover')}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFF0DC]/90 hover:text-white transition cursor-pointer"
            >
              Scroll to explore <ArrowRight size={12} />
            </button>
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 2: EDITORIAL SPLIT + DIAGONAL FANNING PROPERTY CARDS
          (EXACT FRAME 00:04 COMPOSITION)
      ================================================================ */}
      <section
        id="discover"
        ref={discoverRef}
        className="relative bg-[#FFFBF5] border-t border-[#E6D3B8] overflow-hidden"
      >
        {/* Top subtle breadcrumb strip matching video */}
        <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-6 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF0DC] border border-[#E6D3B8] px-3 py-1 text-[11px] font-semibold text-[#6B4E47]">
            <ShieldCheck size={12} className="text-[#790B13]" /> DirectEstate
          </span>
          <span className="text-xs text-[#A3877E]">/</span>
          <span className="text-xs font-semibold text-[#261314]">Buy &amp; Rent</span>
        </div>

        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 sm:py-20 lg:py-24 grid lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left Column: Massive Stacked Words + Pill Search */}
          <div className="lg:col-span-5 space-y-6">
            <span
              className={`de-reveal inline-block text-[11px] font-bold uppercase tracking-[0.2em] text-[#790B13] ${
                discoverVisible ? 'is-visible' : ''
              }`}
            >
              Get Recommendations
            </span>

            <div className="font-display font-semibold tracking-[-0.04em] leading-[0.95] text-[#261314] text-5xl sm:text-6xl lg:text-[4.8rem] space-y-0.5">
              {[
                { word: 'Homes.', color: 'text-[#261314]', delay: '60ms' },
                { word: 'Land.', color: 'text-[#790B13]', delay: '140ms' },
                { word: 'Rentals.', color: 'text-[#261314]', delay: '220ms' },
                { word: 'Visits.', color: 'text-[#5B1F31]', delay: '300ms' },
              ].map((item) => (
                <p
                  key={item.word}
                  style={{ transitionDelay: item.delay }}
                  className={`de-reveal ${discoverVisible ? 'is-visible' : ''} ${item.color}`}
                >
                  {item.word}
                </p>
              ))}
            </div>

            <p
              style={{ transitionDelay: '360ms' }}
              className={`de-reveal ${
                discoverVisible ? 'is-visible' : ''
              } text-sm sm:text-[15px] text-[#5C4542] leading-relaxed max-w-sm`}
            >
              Find verified properties, plots, and rentals across Andhra Pradesh with clear price
              benchmarks—open to families, professionals, bachelors, and students.
            </p>

            {/* Clean Pill Search Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onOpenAuth('register');
              }}
              style={{ transitionDelay: '440ms' }}
              className={`de-reveal ${
                discoverVisible ? 'is-visible' : ''
              } flex items-center gap-2 rounded-full bg-white border border-[#DFC9AC] p-1.5 pl-5 shadow-[0_10px_30px_-16px_rgba(38,19,20,0.22)] focus-within:border-[#790B13] focus-within:ring-2 focus-within:ring-[#790B13]/15 max-w-sm transition`}
            >
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search location"
                className="w-full bg-transparent text-sm text-[#261314] placeholder:text-[#8E736C] outline-none"
              />
              <button
                type="submit"
                aria-label="Search location"
                className="w-10 h-10 rounded-full bg-[#790B13] text-[#FFF0DC] grid place-items-center shrink-0 hover:bg-[#59080E] active:scale-95 transition cursor-pointer"
              >
                <Search size={16} />
              </button>
            </form>
          </div>

          {/* Right Column: Diagonal Card Fan on Desktop, Crisp Responsive Grid on Mobile/Tablet */}
          <div className="lg:col-span-7 relative lg:h-[540px] grid grid-cols-1 sm:grid-cols-2 gap-4 lg:block">
            {/* Back-Right Tilted Card */}
            <div
              style={
                {
                  '--fan-rot': '7deg',
                  '--fan-rot-start': '18deg',
                  transitionDelay: '180ms',
                } as React.CSSProperties
              }
              onClick={() => onOpenAuth('register')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
              }}
              className={`de-card-fan ${
                discoverVisible ? 'is-visible' : ''
              } hidden lg:block absolute top-0 right-0 w-[300px] rounded-2xl bg-white p-2 border border-[#E6D3B8] shadow-[0_24px_60px_-24px_rgba(38,19,20,0.3)] cursor-pointer hover:z-40 hover:scale-[1.03] z-10`}
            >
              <div className="aspect-[16/10] rounded-xl overflow-hidden">
                <img
                  src="/images/hero-villa.jpg"
                  alt="Modern villa in Tirupati"
                  className="w-full h-full object-cover object-center transition-transform duration-700 hover:scale-105"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="px-2 pt-2.5 pb-1">
                <p className="font-display font-semibold text-base text-[#790B13]">₹1.48 Cr</p>
                <p className="text-[11px] text-[#5C4542] truncate">KT Road, Tirupati</p>
              </div>
            </div>

            {/* Middle-Right Overlap Card */}
            <div
              style={
                {
                  '--fan-rot': '-4deg',
                  '--fan-rot-start': '6deg',
                  transitionDelay: '280ms',
                } as React.CSSProperties
              }
              onClick={() => onOpenAuth('register')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
              }}
              className={`de-card-fan ${
                discoverVisible ? 'is-visible' : ''
              } lg:absolute lg:top-[82px] lg:right-[68px] w-full lg:w-[340px] rounded-2xl bg-white p-2 border border-[#E6D3B8] shadow-[0_26px_65px_-24px_rgba(38,19,20,0.32)] cursor-pointer hover:z-40 hover:scale-[1.03] z-20`}
            >
              <div className="relative aspect-[16/10] rounded-xl overflow-hidden">
                <img
                  src="/images/card-estate-2.jpg"
                  alt="Contemporary apartment residence in Madhurawada, Visakhapatnam"
                  className="w-full h-full object-cover object-center transition-transform duration-700 hover:scale-105"
                  loading="lazy"
                  decoding="async"
                />
                <span className="absolute top-2.5 left-2.5 rounded-full bg-[#790B13] text-[#FFF0DC] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Verified Owner
                </span>
              </div>
              <div className="px-2 pt-2.5 pb-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-display font-semibold text-lg text-[#790B13] tabular-nums">
                    ₹84.5L
                  </p>
                  <p className="text-xs font-medium text-[#261314] truncate">
                    Madhurawada, Visakhapatnam
                  </p>
                  <p className="text-[11px] text-[#6B4E47]">3 BHK · 1,680 sq.ft</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLike('vizag');
                  }}
                  aria-label="Save listing"
                  className="w-8 h-8 rounded-full bg-[#FFF0DC] text-[#790B13] grid place-items-center shrink-0 hover:bg-[#790B13] hover:text-[#FFF0DC] transition cursor-pointer"
                >
                  <Heart size={14} fill={likedIds.vizag ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>

            {/* Primary Featured Front Card */}
            <div
              style={
                {
                  '--fan-rot': '0deg',
                  '--fan-rot-start': '-6deg',
                  transitionDelay: '400ms',
                } as React.CSSProperties
              }
              onClick={() => onOpenAuth('register')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
              }}
              className={`de-card-fan ${
                discoverVisible ? 'is-visible' : ''
              } lg:absolute lg:bottom-[86px] lg:left-[18px] w-full lg:w-[365px] rounded-2xl bg-white p-2.5 border border-[#E6D3B8] shadow-[0_32px_75px_-26px_rgba(38,19,20,0.42)] cursor-pointer hover:z-40 hover:-translate-y-1 z-30`}
            >
              <div className="relative aspect-[16/10] rounded-xl overflow-hidden">
                  <img
                    src="/images/card-estate-1.jpg"
                    alt="Luxury villa in Benz Circle, Vijayawada"
                    className="w-full h-full object-cover object-center transition-transform duration-700 hover:scale-105"
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="absolute top-2.5 left-2.5 rounded-full bg-[#FFF0DC] text-[#790B13] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shadow-xs">
                    Featured Sale
                  </span>
                </div>
                <div className="px-2 pt-3 pb-1 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display font-semibold text-2xl text-[#261314] tabular-nums">
                      ₹1.25 Cr
                    </p>
                    <p className="text-xs font-semibold text-[#5C4542] truncate mt-0.5">
                      Benz Circle, Vijayawada, AP
                    </p>
                    <p className="text-[11px] text-[#6B4E47] mt-0.5">
                      4 BHK · 2,400 sq.ft · Verified Docs
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLike('vijayawada');
                    }}
                    aria-label="Save featured listing"
                    className="w-9 h-9 rounded-full bg-[#FFF0DC] text-[#790B13] grid place-items-center shrink-0 hover:bg-[#790B13] hover:text-[#FFF0DC] transition cursor-pointer"
                  >
                    <Heart size={15} fill={likedIds.vijayawada ? 'currentColor' : 'none'} />
                  </button>
                </div>
            </div>

            {/* Subtle Lower Peek Card */}
            <div
              style={
                {
                  '--fan-rot': '2deg',
                  '--fan-rot-start': '10deg',
                  transitionDelay: '520ms',
                } as React.CSSProperties
              }
              onClick={() => onOpenAuth('register')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
              }}
              className={`de-card-fan ${
                discoverVisible ? 'is-visible' : ''
              } flex items-center justify-between gap-3 w-full sm:col-span-2 lg:col-span-1 lg:absolute lg:bottom-0 lg:left-[90px] lg:w-[350px] rounded-2xl bg-[#FFF0DC]/92 p-3.5 border border-[#E6D3B8] shadow-[0_18px_40px_-20px_rgba(38,19,20,0.25)] cursor-pointer hover:bg-white transition z-20`}
            >
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-[#5B1F31]/12 text-[#5B1F31] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Direct Rental
                </span>
                <p className="font-display font-semibold text-lg text-[#261314] tabular-nums mt-0.5">
                  ₹18,500<span className="text-xs font-sans font-normal text-[#6B4E47]">/mo</span>
                </p>
                <p className="text-[11px] text-[#5C4542] truncate">
                  2 BHK Semi-Furnished · Guntur, AP
                </p>
              </div>
              <span className="w-9 h-9 rounded-full bg-[#790B13] text-[#FFF0DC] grid place-items-center shrink-0">
                <ArrowUpRight size={15} />
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 3: ANDHRA PRADESH CITIES
      ================================================================ */}
      <section
        id="cities"
        ref={citiesRef}
        className="bg-[#FFF0DC] border-t border-[#E6D3B8] py-20"
      >
        <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-8">
          <div
            className={`de-reveal ${
              citiesVisible ? 'is-visible' : ''
            } flex flex-wrap items-end justify-between gap-4`}
          >
            <div>
              <span className="inline-flex items-center rounded-full bg-[#790B13]/10 text-[#790B13] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em]">
                Regional Focus
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#261314] mt-3">
                Explore Key Cities Across Andhra Pradesh
              </h2>
            </div>
            <p className="text-sm text-[#6B4E47]">
              Interactive OpenStreetMap search with radius filtering
            </p>
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {AP_CITIES.map((city, idx) => (
              <button
                key={city.name}
                type="button"
                onClick={() => onOpenAuth('register')}
                style={{ transitionDelay: `${idx * 50}ms` }}
                className={`de-reveal ${
                  citiesVisible ? 'is-visible' : ''
                } text-left rounded-2xl bg-[#FFFBF5] border border-[#E6D3B8] p-5 hover:border-[#790B13]/55 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer group shadow-xs`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-[#261314] flex items-center gap-1.5">
                    <MapPin size={14} className="text-[#790B13]" />
                    {city.name}
                  </span>
                  <ArrowUpRight
                    size={13}
                    className="text-[#790B13]/50 group-hover:text-[#790B13] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition"
                  />
                </div>
                <p className="text-xs text-[#6B4E47] mt-1.5">{city.note}</p>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 4: 3-STEP MANUAL REVIEW
      ================================================================ */}
      <section
        id="verification"
        ref={verifyRef}
        className="max-w-7xl mx-auto px-5 sm:px-8 py-20 sm:py-24"
      >
        <div
          className={`de-reveal ${
            verifyVisible ? 'is-visible' : ''
          } rounded-[2rem] bg-[#790B13]/6 p-2 ring-1 ring-[#E6D3B8]`}
        >
          <div className="rounded-[calc(2rem-0.5rem)] bg-[#FFFBF5] p-8 sm:p-12 space-y-8 border border-[#E6D3B8]/80">
            <div className="max-w-2xl">
              <span className="inline-flex items-center rounded-full bg-[#790B13]/10 text-[#790B13] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em]">
                Verification Process
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#261314] mt-3">
                Every listing is checked before you see it
              </h2>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                {
                  step: '01',
                  title: 'Owner Submits Proof',
                  desc: 'Owners provide property or rental details with document numbers, ownership proof, and address confirmation.',
                },
                {
                  step: '02',
                  title: 'Admin Manual Review',
                  desc: 'Every submission stays hidden in a pending queue until an admin manually verifies the documents and approves it.',
                },
                {
                  step: '03',
                  title: 'Direct Owner Contact',
                  desc: 'Approved listings go live so buyers and tenants connect directly with owners and schedule visits—zero middlemen.',
                },
              ].map((item, idx) => (
                <div
                  key={item.step}
                  style={{ transitionDelay: `${120 + idx * 90}ms` }}
                  className={`de-reveal ${
                    verifyVisible ? 'is-visible' : ''
                  } rounded-2xl bg-[#FFF0DC] border border-[#E6D3B8] p-6 space-y-2`}
                >
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#790B13] tracking-[0.18em]">
                    <CheckCircle2 size={14} /> STEP {item.step}
                  </span>
                  <h3 className="font-semibold text-base text-[#261314]">{item.title}</h3>
                  <p className="text-sm text-[#5C4542] leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 5: FINAL CTA BANNER
      ================================================================ */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 pb-20">
        <div className="rounded-[2rem] bg-gradient-to-br from-[#5A080E] via-[#790B13] to-[#3B0509] text-[#FFF0DC] p-9 sm:p-14 flex flex-col md:flex-row md:items-center justify-between gap-8 shadow-xl">
          <div className="max-w-xl space-y-2.5">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold">
              Step inside verified properties.
            </h2>
            <p className="text-sm sm:text-base text-[#FFF0DC]/85">
              Sign in or create an account to unlock listings, maps, rate comparisons, and
              calculators.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="group inline-flex items-center gap-2.5 rounded-full bg-[#FFF0DC] text-[#790B13] pl-6 pr-2 py-2 text-sm font-bold hover:bg-white transition cursor-pointer"
            >
              <span>Create Account</span>
              <span className="w-8 h-8 rounded-full bg-[#790B13] text-[#FFF0DC] grid place-items-center transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                <ArrowUpRight size={14} />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="inline-flex items-center rounded-full border border-[#FFF0DC]/45 text-[#FFF0DC] px-6 py-3 text-sm font-semibold hover:bg-[#FFF0DC]/15 transition cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#E6D3B8] bg-[#FFFBF5] py-6 px-5 text-center text-xs text-[#6B4E47]">
        DirectEstate · Direct Owner Properties &amp; Rentals · Andhra Pradesh
      </footer>
    </div>
  );
}
