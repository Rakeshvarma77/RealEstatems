import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  Check,
  GraduationCap,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { InstallAppPrompt } from './components/InstallAppPrompt';
import { isGoogleOAuthPending } from './lib/supabase';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { IntroPage } from './pages/IntroPage';
import { MyInquiriesPage } from './pages/MyInquiriesPage';
import { OwnerDashboardPage, type OwnerTab } from './pages/OwnerDashboardPage';
import { RentalCalculatorPage, RentalsPage } from './pages/RentalsPage';
import { SalesPage, SalesToolsPage } from './pages/SalesPage';

function getRouteFromHash(): string {
  const raw = location.hash.replace(/^#\/?/, '').trim();
  return raw || 'home';
}

function hasOAuthCallbackParams(): boolean {
  return (
    isGoogleOAuthPending() ||
    window.location.search.includes('code=') ||
    window.location.hash.includes('access_token=')
  );
}

function AppShell() {
  const { user, loading, logout } = useAuth();
  const [route, setRoute] = useState<string>(getRouteFromHash);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('listings');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  const defaultRouteForRole = (role: string) =>
    role === 'admin'
      ? 'admin'
      : role === 'owner'
        ? 'owner'
        : role === 'tenant'
          ? 'rentals'
          : 'sales';

  const navigate = (next: string) => {
    setMobileNavOpen(false);
    setRoute(next);
    location.hash = next === 'home' ? '#/' : `#/${next}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateOwnerTab = (nextTab: OwnerTab) => {
    setOwnerTab(nextTab);
    navigate('owner');
  };

  const openAuth = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    navigate('auth');
  };

  useEffect(() => {
    const onHash = () => setRoute(getRouteFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Smoothly route into the user's portal immediately after login, signup, or Google OAuth
  useEffect(() => {
    const prevId = prevUserIdRef.current;
    const nextId = user?.id ?? null;
    prevUserIdRef.current = nextId;

    if (user && prevId !== nextId && (route === 'auth' || route === 'home')) {
      const next = defaultRouteForRole(user.role);
      setRoute(next);
      location.hash = `#/${next}`;
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      if (prevId === null) {
        setToast(`Welcome, ${user.fullName}!`);
      }
    }
  }, [user, route]);

  // Eliminate IntroPage/HomePage flash while resolving session, OAuth callback, or post-login redirect
  const isRedirectingToPortal = Boolean(user && (route === 'auth' || route === 'home'));
  if (loading || (!user && hasOAuthCallbackParams()) || isRedirectingToPortal) {
    return (
      <div className="min-h-screen bg-[#FFF0DC] flex flex-col items-center justify-center gap-3 px-4">
        <span className="w-12 h-12 rounded-2xl bg-[#790B13] text-[#FFF0DC] grid place-items-center shadow-md">
          <ShieldCheck size={24} />
        </span>
        <p className="font-display text-xl font-semibold text-[#261314]">DirectEstate</p>
        <p className="text-xs font-medium text-[#6B4E47]">Opening your verified portal…</p>
      </div>
    );
  }

  const isPublicRoute = route === 'home' || route === 'auth';
  const showProtectedGate = !user && !isPublicRoute;

  // Signed-out visitors on the landing route get the dedicated full-bleed IntroPage
  if (!user && route === 'home') {
    return (
      <>
        <IntroPage onOpenAuth={openAuth} />
        <InstallAppPrompt />
        {toast && (
          <div
            role="status"
            className="fixed bottom-5 right-5 z-50 bg-[#261314] text-[#FFF0DC] px-4 py-3 rounded-xl shadow-xl text-sm font-medium flex items-center gap-2"
          >
            <Check size={16} className="text-emerald-400" />
            <span>{toast}</span>
          </div>
        )}
      </>
    );
  }

  const isOwnerPortal = user?.role === 'owner';
  const isAdminPortal = user?.role === 'admin';

  const navBtn = (
    id: string,
    label: string,
    icon: React.ReactNode,
    active: boolean,
    onClick: () => void,
    accent: 'sales' | 'rental' | 'dark' = 'dark',
  ) => {
    const activeCls =
      accent === 'rental'
        ? 'bg-[#5B1F31] text-white'
        : accent === 'sales'
          ? 'bg-[#790B13] text-white'
          : 'bg-[#261314] text-white';
    return (
      <button
        key={id}
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
          active ? activeCls : 'text-stone-600 hover:bg-stone-100 hover:text-[#261314]'
        }`}
      >
        {icon}
        <span>{label}</span>
      </button>
    );
  };

  const renderNavItems = () => {
    if (!user) return null;

    if (isOwnerPortal) {
      return (
        <>
          {navBtn(
            'owner-listings',
            'My Listings',
            <Building2 size={14} />,
            route === 'owner' && ownerTab === 'listings',
            () => navigateOwnerTab('listings'),
            'rental',
          )}
          {navBtn(
            'owner-sale',
            'Submit Sale',
            <Plus size={14} />,
            route === 'owner' && ownerTab === 'submit-sale',
            () => navigateOwnerTab('submit-sale'),
            'sales',
          )}
          {navBtn(
            'owner-rental',
            'Submit Rental',
            <GraduationCap size={14} />,
            route === 'owner' && ownerTab === 'submit-rental',
            () => navigateOwnerTab('submit-rental'),
            'rental',
          )}
          {navBtn(
            'owner-inquiries',
            'Received Inquiries',
            <MessageSquare size={14} />,
            route === 'owner' && ownerTab === 'inquiries',
            () => navigateOwnerTab('inquiries'),
            'dark',
          )}
        </>
      );
    }

    if (isAdminPortal) {
      return (
        <>
          {navBtn(
            'admin',
            'Admin Queue',
            <ShieldCheck size={14} />,
            route === 'admin',
            () => navigate('admin'),
            'dark',
          )}
          {navBtn(
            'sales',
            'Buy / Land',
            <Building2 size={14} />,
            route === 'sales',
            () => navigate('sales'),
            'sales',
          )}
          {navBtn(
            'rentals',
            'Rentals',
            <GraduationCap size={14} />,
            route === 'rentals',
            () => navigate('rentals'),
            'rental',
          )}
        </>
      );
    }

    // Buyer / Rental Portal (clients)
    return (
      <>
        {navBtn(
          'sales',
          'Buy / Land',
          <Building2 size={14} />,
          route === 'sales',
          () => navigate('sales'),
          'sales',
        )}
        {navBtn(
          'sales/tools',
          'Calculators',
          <Calculator size={14} />,
          route === 'sales/tools',
          () => navigate('sales/tools'),
          'sales',
        )}
        {navBtn(
          'rentals',
          'Rentals',
          <GraduationCap size={14} />,
          route === 'rentals',
          () => navigate('rentals'),
          'rental',
        )}
        {navBtn(
          'inquiries',
          'My Inquiries',
          <MessageSquare size={14} />,
          route === 'inquiries',
          () => navigate('inquiries'),
          'dark',
        )}
      </>
    );
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 bg-[#FFF0DC]/95 backdrop-blur-md border-b border-[#E6D3B8]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[64px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(user ? defaultRouteForRole(user.role) : 'home')}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <span
              className={`w-9 h-9 rounded-xl text-[#FFF0DC] grid place-items-center shadow-xs ${
                isOwnerPortal ? 'bg-[#5B1F31]' : 'bg-[#790B13]'
              }`}
            >
              <ShieldCheck size={18} className="text-[#FFF0DC]" />
            </span>
            <div className="text-left leading-tight">
              <p className="font-display font-semibold text-lg text-[#261314]">DirectEstate</p>
              {user && (
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B4E47]">
                  {isOwnerPortal
                    ? 'Owner Portal'
                    : isAdminPortal
                      ? 'Admin Verification'
                      : 'Buyer / Rental Portal'}
                </p>
              )}
            </div>
          </button>

          {user && (
            <nav className="hidden lg:flex items-center gap-1 bg-[#FFFBF5] border border-[#E6D3B8] rounded-2xl p-1">
              {renderNavItems()}
            </nav>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <>
                <div className="hidden sm:flex items-center gap-2 bg-[#FFFBF5] border border-[#E6D3B8] rounded-xl px-3 py-1.5 text-xs">
                  <span className="font-semibold text-[#261314] max-w-[140px] truncate">
                    {user.fullName}
                  </span>
                  <span
                    className={`uppercase text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      isOwnerPortal
                        ? 'bg-[#5B1F31]/12 text-[#5B1F31]'
                        : 'bg-[#790B13]/10 text-[#790B13]'
                    }`}
                  >
                    {user.role}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setToast('Signed out.');
                      navigate('home');
                    }}
                    title="Sign out"
                    aria-label="Sign out"
                    className="text-stone-400 hover:text-rose-600 ml-1 cursor-pointer"
                  >
                    <LogOut size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen((v) => !v)}
                  aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
                  aria-expanded={mobileNavOpen}
                  className="lg:hidden w-9 h-9 rounded-xl bg-[#FFFBF5] border border-[#E6D3B8] text-[#261314] grid place-items-center cursor-pointer"
                >
                  {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
                </button>
              </>
            ) : route === 'auth' ? null : (
              <>
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="btn-secondary !py-2 !px-4 !text-xs"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => openAuth('register')}
                  className="btn-primary !py-2 !px-4 !text-xs"
                >
                  Register
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mobile / Tablet Slide-Down App Navigation */}
        {user && mobileNavOpen && (
          <div className="lg:hidden border-t border-[#E6D3B8] bg-[#FFFBF5] px-4 py-4 space-y-3 shadow-lg">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{renderNavItems()}</div>
            <div className="flex items-center justify-between pt-3 border-t border-[#E6D3B8] text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-[#261314] truncate">{user.fullName}</span>
                <span className="uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#790B13]/10 text-[#790B13] shrink-0">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  logout();
                  setToast('Signed out.');
                  navigate('home');
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-[#790B13] hover:text-[#59080E] cursor-pointer shrink-0"
              >
                <LogOut size={14} /> Sign out
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 flex-1">
        {route === 'home' && (
          <HomePage
            isAuthenticated={Boolean(user)}
            onNavigate={navigate}
            onOpenAuth={openAuth}
          />
        )}
        {(route === 'auth' || showProtectedGate) && (
          <AuthPage
            key={showProtectedGate ? 'gate' : authMode}
            initialMode={authMode}
            notice={
              showProtectedGate
                ? 'Please sign in or create an account to access your DirectEstate portal.'
                : undefined
            }
            onToast={setToast}
            onAuthed={(role) => navigate(defaultRouteForRole(role))}
          />
        )}
        {user && route === 'sales' && (
          <SalesPage onToast={setToast} onRequireAuth={() => openAuth('login')} />
        )}
        {user && route === 'sales/tools' && <SalesToolsPage />}
        {user && route === 'rentals' && (
          <RentalsPage onToast={setToast} onRequireAuth={() => openAuth('login')} />
        )}
        {user && route === 'rentals/calculator' && <RentalCalculatorPage />}
        {user && route === 'owner' && (
          <OwnerDashboardPage
            activeTab={ownerTab}
            onTabChange={setOwnerTab}
            onToast={setToast}
            onRequireAuth={() => openAuth('login')}
          />
        )}
        {user && route === 'admin' && (
          <AdminDashboardPage onToast={setToast} onRequireAuth={() => openAuth('login')} />
        )}
        {user && route === 'inquiries' && (
          <MyInquiriesPage onRequireAuth={() => openAuth('login')} />
        )}
      </main>

      <footer className="border-t border-[#E6D3B8] bg-white/80 py-5 px-4 text-center text-xs text-stone-500">
        DirectEstate · Broker-Free Verified Properties &amp; Rentals · React + TypeScript +
        Node.js + PostgreSQL
      </footer>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-[#261314] text-white px-4 py-3 rounded-xl shadow-xl text-sm font-medium flex items-center gap-2"
        >
          <Check size={16} className="text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
      <InstallAppPrompt />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
export default App;
