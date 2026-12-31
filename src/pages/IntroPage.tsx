import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Heart,
  Home,
  KeyRound,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { CitySkyline } from '../components/CitySkyline';
import { VerificationShowcase } from '../components/VerificationShowcase';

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

  // Scroll-reveal triggers via IntersectionObserver (low threshold for tall mobile sections)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setDiscoverVisible(true);
      setCitiesVisible(true);
      setVerifyVisible(true);
      return;
    }

    const makeObserver = (setter: (v: boolean) => void) =>
      new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) setter(true);
        },
        { threshold: 0.02, rootMargin: '0px 0px 80px 0px' },
      );

    const o1 = makeObserver(setDiscoverVisible);
    const o2 = makeObserver(setCitiesVisible);
    const o3 = makeObserver(setVerifyVisible);

    if (discoverRef.current) o1.observe(discoverRef.current);
    if (citiesRef.current) o2.observe(citiesRef.current);
    if (verifyRef.current) o3.observe(verifyRef.current);

    // Fallback: ensure sections already near the viewport never stay hidden
    const fallbackTimer = window.setTimeout(() => {
      const vh = window.innerHeight || 800;
      if (discoverRef.current && discoverRef.current.getBoundingClientRect().top < vh * 1.15) {
        setDiscoverVisible(true);
      }
      if (citiesRef.current && citiesRef.current.getBoundingClientRect().top < vh * 1.15) {
        setCitiesVisible(true);
      }
      if (verifyRef.current && verifyRef.current.getBoundingClientRect().top < vh * 1.15) {
        setVerifyVisible(true);
      }
    }, 350);

    return () => {
      window.clearTimeout(fallbackTimer);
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
      <section className="relative sm:min-h-[100dvh] w-full flex flex-col justify-between overflow-hidden bg-gradient-to-b from-[#6C0A11] via-[#3A0509] to-[#210305] sm:bg-[#2B0407]">
        {/* Desktop/Tablet: Full-bleed parallax villa hero */}
        <div
          ref={heroBgWrapRef}
          className="hidden sm:block absolute inset-0 overflow-hidden pointer-events-none"
        >
          <img
            src="/images/hero-villa.jpg"
            alt="Contemporary luxury villa with cantilevered warm ivory rooflines and reflecting pool at twilight"
            className="de-anim-hero-zoom w-full h-full object-cover object-[50%_58%] select-none"
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
        </div>

        {/* Subtle Top Sky & Bottom Pool Gradients (desktop/tablet full-bleed) */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute inset-x-0 top-0 h-[44%] bg-gradient-to-b from-[#790B13]/68 via-[#790B13]/22 to-transparent pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-[#240306]/82 via-[#240306]/28 to-transparent pointer-events-none"
        />

        {/* Soft ambient glow on mobile */}
        <div
          aria-hidden="true"
          className="sm:hidden pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[120%] h-64 rounded-full bg-[#B43B2E]/25 blur-3xl"
        />

        {/* Top Bar: Logo Left | Centered Glass Pill Nav | Pill CTA Right */}
        <header className="de-anim-nav relative z-30 max-w-[1440px] w-full mx-auto px-5 sm:px-9 pt-4 sm:pt-7 flex items-center justify-between gap-4">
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
            <div className="md:hidden fixed inset-x-4 top-[72px] z-50 rounded-3xl bg-[#3D0509]/98 border border-[#FFF0DC]/25 p-5 shadow-2xl space-y-2">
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
        <div className="relative z-10 max-w-[1480px] w-full mx-auto px-5 sm:px-8 pt-6 sm:pt-4 sm:flex-1 flex flex-col justify-start">
          {/* Micro metadata line matching video */}
          <div className="de-anim-meta w-full flex items-start justify-between text-[#FFF0DC]/90 text-[11px] sm:text-xs font-semibold tracking-wide px-1 sm:px-3">
            <span className="hidden sm:inline-block opacity-80">Direct Owner Platform</span>
            <div className="hidden sm:block text-right leading-snug opacity-95">
              <p>Homes/</p>
              <p>Land/</p>
              <p>Rentals/</p>
            </div>
          </div>

          <div ref={wordmarkWrapRef} className="text-center">
            <span className="sm:hidden inline-flex items-center gap-1.5 rounded-full bg-[#FFF0DC]/14 border border-[#FFF0DC]/25 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#FFF0DC]/95 mb-3">
              <ShieldCheck size={12} /> Zero Brokers · Verified AP
            </span>
            <h1
              className="de-anim-wordmark font-display font-semibold text-[#FFF0DC] text-center leading-[0.88] tracking-[-0.04em] select-none w-full sm:mt-1"
              style={{
                fontSize: 'clamp(2.85rem, 13.4vw, 13rem)',
                textShadow: '0 10px 30px rgba(40, 6, 9, 0.42)',
              }}
            >
              DirectEstate
            </h1>
            <p className="sm:hidden text-[13px] leading-relaxed text-[#FFF0DC]/85 max-w-[300px] mx-auto mt-3">
              Direct owner homes, plots &amp; budget rentals—every listing checked before going live.
            </p>
          </div>

          {/* Mobile Framed Architectural Villa Showcase (shows full 16:9 house & palms cleanly) */}
          <div className="sm:hidden relative mt-6 rounded-2xl overflow-hidden border border-[#FFF0DC]/25 shadow-[0_24px_50px_-18px_rgba(0,0,0,0.65)]">
            <div className="aspect-[16/10] w-full bg-[#240306]">
              <img
                src="/images/hero-villa.jpg"
                alt="Contemporary luxury villa with cantilevered warm ivory rooflines and reflecting pool at twilight"
                className="w-full h-full object-cover object-[50%_55%] select-none"
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            </div>
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#210305]/85 via-[#210305]/25 to-transparent pointer-events-none"
            />
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#240306]/75 backdrop-blur-sm border border-[#FFF0DC]/25 px-2.5 py-1 text-[10px] font-semibold text-[#FFF0DC]">
                <MapPin size={11} className="text-[#F5C9A8]" /> Andhra Pradesh
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF0DC] text-[#790B13] px-2.5 py-1 text-[10px] font-bold">
                100% Checked Docs
              </span>
            </div>
          </div>
        </div>

        {/* Hero Bottom Edge */}
        <div className="relative z-20 max-w-[1440px] w-full mx-auto px-5 sm:px-9 pt-6 pb-8 sm:pt-0 sm:pb-9 flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-5 sm:gap-6">
          {/* Mobile primary CTAs */}
          <div className="sm:hidden grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="rounded-full bg-[#FFF0DC] text-[#790B13] py-3 px-4 text-xs font-bold shadow-md active:scale-[0.98] transition cursor-pointer"
            >
              Get Started
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="rounded-full bg-[#FFF0DC]/12 border border-[#FFF0DC]/40 text-[#FFF0DC] py-3 px-4 text-xs font-semibold active:scale-[0.98] transition cursor-pointer"
            >
              Sign In
            </button>
          </div>

          {/* Mobile quick category row / Desktop vertical circular icon stack */}
          <div className="flex items-center justify-between sm:justify-start gap-2.5">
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
                  className="de-anim-rail w-9 h-9 rounded-full bg-[#FFF0DC]/20 hover:bg-[#FFF0DC] border border-[#FFF0DC]/35 text-[#FFF0DC] hover:text-[#790B13] backdrop-blur-md grid place-items-center transition-all duration-300 hover:scale-110 cursor-pointer shadow-sm"
                >
                  {item.icon}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => scrollTo('discover')}
              className="sm:hidden inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFF0DC]/90 hover:text-white transition cursor-pointer"
            >
              Explore <ArrowRight size={13} />
            </button>
          </div>

          {/* Bottom-Right concise value statement (tablet/desktop) */}
          <div className="hidden sm:block de-anim-bottom max-w-sm text-right space-y-2">
            <p className="text-[14px] leading-relaxed text-[#FFF0DC]/95 font-medium drop-shadow-xs">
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

        <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-7 pb-12 sm:py-20 lg:py-24 grid lg:grid-cols-12 gap-8 lg:gap-8 items-center">
          {/* Left Column: Massive Stacked Words + Pill Search */}
          <div className="lg:col-span-5 space-y-5 sm:space-y-6">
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
                className="w-full bg-transparent text-base sm:text-sm text-[#261314] placeholder:text-[#8E736C] outline-none"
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

          {/* Mobile Card Showcase: Clean, Zero-Overlap, Readable Layout */}
          <div className="sm:hidden space-y-3.5">
            {/* Primary Featured Card */}
            <div
              onClick={() => onOpenAuth('register')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
              }}
              className={`de-reveal ${
                discoverVisible ? 'is-visible' : ''
              } rounded-2xl bg-white p-2 border border-[#E6D3B8] shadow-[0_18px_40px_-20px_rgba(38,19,20,0.25)] cursor-pointer active:scale-[0.99] transition`}
            >
              <div className="relative aspect-[16/10] rounded-xl overflow-hidden">
                <img
                  src="/images/card-estate-1.jpg"
                  alt="Luxury villa in Benz Circle, Vijayawada"
                  className="w-full h-full object-cover object-center"
                  loading="lazy"
                  decoding="async"
                />
                <span className="absolute top-2.5 left-2.5 rounded-full bg-[#FFF0DC] text-[#790B13] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shadow-xs">
                  Featured Sale
                </span>
              </div>
              <div className="px-2 pt-3 pb-1.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display font-semibold text-2xl text-[#261314] tabular-nums leading-tight">
                    ₹1.25 Cr
                  </p>
                  <p className="text-xs font-semibold text-[#5C4542] truncate mt-0.5">
                    Benz Circle, Vijayawada, AP
                  </p>
                  <p className="text-[11px] text-[#6B4E47] truncate mt-0.5">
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
                  className="w-10 h-10 rounded-full bg-[#FFF0DC] text-[#790B13] grid place-items-center shrink-0 hover:bg-[#790B13] hover:text-[#FFF0DC] transition cursor-pointer"
                >
                  <Heart size={16} fill={likedIds.vijayawada ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>

            {/* Secondary 2-Column Row */}
            <div className="grid grid-cols-2 gap-3">
              {/* Vizag Verified Owner */}
              <div
                onClick={() => onOpenAuth('register')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
                }}
                className={`de-reveal ${
                  discoverVisible ? 'is-visible' : ''
                } rounded-2xl bg-white p-1.5 border border-[#E6D3B8] shadow-[0_14px_30px_-18px_rgba(38,19,20,0.22)] cursor-pointer active:scale-[0.985] transition flex flex-col`}
                style={{ transitionDelay: '100ms' }}
              >
                <div className="relative aspect-[4/3] rounded-xl overflow-hidden">
                  <img
                    src="/images/card-estate-2.jpg"
                    alt="Contemporary apartment residence in Madhurawada, Visakhapatnam"
                    className="w-full h-full object-cover object-center"
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-[#790B13] text-[#FFF0DC] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider">
                    Verified
                  </span>
                </div>
                <div className="px-1.5 pt-2 pb-1 flex items-start justify-between gap-1.5 flex-1">
                  <div className="min-w-0">
                    <p className="font-display font-semibold text-base text-[#790B13] tabular-nums leading-tight">
                      ₹84.5L
                    </p>
                    <p className="text-[11px] font-semibold text-[#261314] truncate mt-0.5">
                      Visakhapatnam
                    </p>
                    <p className="text-[10px] text-[#6B4E47] truncate">
                      3 BHK · 1,680 sq.ft
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLike('vizag');
                    }}
                    aria-label="Save listing"
                    className="w-7 h-7 rounded-full bg-[#FFF0DC] text-[#790B13] grid place-items-center shrink-0 mt-0.5 cursor-pointer"
                  >
                    <Heart size={12} fill={likedIds.vizag ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>

              {/* Tirupati Villa */}
              <div
                onClick={() => onOpenAuth('register')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
                }}
                className={`de-reveal ${
                  discoverVisible ? 'is-visible' : ''
                } rounded-2xl bg-white p-1.5 border border-[#E6D3B8] shadow-[0_14px_30px_-18px_rgba(38,19,20,0.22)] cursor-pointer active:scale-[0.985] transition flex flex-col`}
                style={{ transitionDelay: '180ms' }}
              >
                <div className="relative aspect-[4/3] rounded-xl overflow-hidden">
                  <img
                    src="/images/hero-villa.jpg"
                    alt="Modern villa in Tirupati"
                    className="w-full h-full object-cover object-center"
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-[#FFF0DC]/95 text-[#261314] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider">
                    Villa
                  </span>
                </div>
                <div className="px-1.5 pt-2 pb-1">
                  <p className="font-display font-semibold text-base text-[#790B13] tabular-nums leading-tight">
                    ₹1.48 Cr
                  </p>
                  <p className="text-[11px] font-semibold text-[#261314] truncate mt-0.5">
                    KT Road, Tirupati
                  </p>
                  <p className="text-[10px] text-[#6B4E47] truncate">
                    Direct Owner · Verified
                  </p>
                </div>
              </div>
            </div>

            {/* Direct Rental Banner Card */}
            <div
              onClick={() => onOpenAuth('register')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenAuth('register');
              }}
              className={`de-reveal ${
                discoverVisible ? 'is-visible' : ''
              } flex items-center justify-between gap-3 rounded-2xl bg-[#FFF0DC] p-3.5 border border-[#E6D3B8] shadow-[0_14px_30px_-18px_rgba(38,19,20,0.2)] cursor-pointer active:scale-[0.99] transition`}
              style={{ transitionDelay: '240ms' }}
            >
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-[#5B1F31]/12 text-[#5B1F31] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Direct Rental
                </span>
                <p className="font-display font-semibold text-lg text-[#261314] tabular-nums mt-0.5 leading-tight">
                  ₹18,500
                  <span className="text-xs font-sans font-normal text-[#6B4E47]">/mo</span>
                </p>
                <p className="text-xs text-[#5C4542] truncate">
                  2 BHK Semi-Furnished · Guntur, AP
                </p>
              </div>
              <span className="w-10 h-10 rounded-full bg-[#790B13] text-[#FFF0DC] grid place-items-center shrink-0">
                <ArrowUpRight size={16} />
              </span>
            </div>
          </div>

          {/* Right Column: Signature Diagonal Fanned Card Stack (Tablet & Desktop) */}
          <div className="hidden sm:block lg:col-span-7 relative w-full max-w-[680px] mx-auto aspect-[680/540]">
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
              } absolute top-[2%] right-[1%] w-[44%] rounded-2xl bg-white p-2 border border-[#E6D3B8] shadow-[0_24px_60px_-24px_rgba(38,19,20,0.3)] cursor-pointer hover:z-40 hover:scale-[1.03] z-10`}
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
                <p className="font-display font-semibold text-base text-[#790B13] leading-tight">
                  ₹1.48 Cr
                </p>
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
              } absolute top-[15%] right-[10%] w-[50%] rounded-2xl bg-white p-2 border border-[#E6D3B8] shadow-[0_26px_65px_-24px_rgba(38,19,20,0.32)] cursor-pointer hover:z-40 hover:scale-[1.03] z-20`}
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
                  <p className="font-display font-semibold text-lg text-[#790B13] tabular-nums leading-tight">
                    ₹84.5L
                  </p>
                  <p className="text-xs font-medium text-[#261314] truncate">
                    Madhurawada, Visakhapatnam
                  </p>
                  <p className="text-[11px] text-[#6B4E47] truncate">
                    3 BHK · 1,680 sq.ft
                  </p>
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
                  <Heart className="w-3.5 h-3.5" fill={likedIds.vizag ? 'currentColor' : 'none'} />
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
              } absolute bottom-[17%] left-[2%] w-[54%] rounded-2xl bg-white p-2.5 border border-[#E6D3B8] shadow-[0_32px_75px_-26px_rgba(38,19,20,0.42)] cursor-pointer hover:z-40 hover:-translate-y-1 z-30`}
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
                  <p className="font-display font-semibold text-2xl text-[#261314] tabular-nums leading-tight">
                    ₹1.25 Cr
                  </p>
                  <p className="text-xs font-semibold text-[#5C4542] truncate mt-0.5">
                    Benz Circle, Vijayawada, AP
                  </p>
                  <p className="text-[11px] text-[#6B4E47] truncate mt-0.5">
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
                  <Heart className="w-[15px] h-[15px]" fill={likedIds.vijayawada ? 'currentColor' : 'none'} />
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
              } flex items-center justify-between gap-3 absolute bottom-[1%] left-[13%] w-[52%] rounded-2xl bg-[#FFF0DC]/95 p-3.5 border border-[#E6D3B8] shadow-[0_18px_40px_-20px_rgba(38,19,20,0.25)] cursor-pointer hover:bg-white transition z-20`}
            >
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-[#5B1F31]/12 text-[#5B1F31] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Direct Rental
                </span>
                <p className="font-display font-semibold text-lg text-[#261314] tabular-nums mt-0.5 leading-tight">
                  ₹18,500
                  <span className="text-xs font-sans font-normal text-[#6B4E47]">/mo</span>
                </p>
                <p className="text-[11px] text-[#5C4542] truncate">
                  2 BHK Semi-Furnished · Guntur, AP
                </p>
              </div>
              <span className="w-9 h-9 rounded-full bg-[#790B13] text-[#FFF0DC] grid place-items-center shrink-0">
                <ArrowUpRight className="w-[15px] h-[15px]" />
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
        className="bg-[#FFF0DC] border-t border-[#E6D3B8] pt-14 sm:pt-20 overflow-hidden"
      >
        <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-8 pb-8 sm:pb-12">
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
        <CitySkyline visible={citiesVisible} />
      </section>

      {/* ================================================================
          SECTION 4: INTERACTIVE VERIFICATION SHOWCASE
      ================================================================ */}
      <section
        id="verification"
        ref={verifyRef}
        className="max-w-7xl mx-auto px-5 sm:px-8 py-20 sm:py-24"
      >
        <VerificationShowcase
          visible={verifyVisible}
          onGetStarted={() => onOpenAuth('register')}
        />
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
