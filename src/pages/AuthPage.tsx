import { useState } from 'react';
import { Building2, Home } from 'lucide-react';
import type { PublicRegistrableRole } from '../../shared/types';
import { useAuth } from '../context/AuthContext';

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

type PortalChoice = 'client' | 'owner';

export function AuthPage({
  initialMode = 'login',
  notice,
  onAuthed,
  onToast,
}: {
  initialMode?: 'login' | 'register';
  notice?: string;
  onAuthed: (role: string) => void;
  onToast: (msg: string) => void;
}) {
  const { login, register, loginWithGoogle, updateProfile, googleEnabled, authError, clearAuthError } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [portal, setPortal] = useState<PortalChoice>('client');
  const [clientSubRole, setClientSubRole] = useState<'buyer' | 'tenant'>('buyer');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const selectedRole: PublicRegistrableRole = portal === 'owner' ? 'owner' : clientSubRole;
  const portalLabel = portal === 'owner' ? 'Owner Portal' : 'Buyer / Rental Portal';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    clearAuthError();
    setBusy(true);
    try {
      let user =
        mode === 'login'
          ? await login(email, password)
          : await register({
              fullName,
              email,
              phone,
              password,
              role: selectedRole,
              city,
            });
      // Honor the explicitly chosen portal on email sign-in for non-admin accounts
      if (mode === 'login' && user.role !== 'admin') {
        const wantsOwner = portal === 'owner';
        const isOwner = user.role === 'owner';
        if (wantsOwner !== isOwner) {
          user = await updateProfile({ role: selectedRole });
        }
      }
      onToast(`Welcome, ${user.fullName}!`);
      onAuthed(user.role);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErr('');
    clearAuthError();
    setGoogleBusy(true);
    try {
      await loginWithGoogle(selectedRole);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Google Sign-In failed.');
      setGoogleBusy(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-4 sm:py-6 space-y-4">
      {notice && (
        <div className="rounded-xl bg-[#790B13]/8 border border-[#790B13]/20 px-4 py-3 text-xs font-medium text-[#790B13]">
          {notice}
        </div>
      )}

      <div className="card p-6 sm:p-8 space-y-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#261314]">
            {mode === 'login' ? 'Sign in to DirectEstate' : 'Create your account'}
          </h1>
          <p className="text-sm text-[#6B4E47] mt-1">
            Choose your portal first — works for email sign-in, registration, and Google.
          </p>
        </div>

        {/* Two-Side Portal Chooser (One unified auth screen) */}
        <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Select portal">
          <button
            type="button"
            role="radio"
            aria-checked={portal === 'client'}
            onClick={() => {
              setPortal('client');
              setErr('');
            }}
            className={`text-left rounded-2xl border p-3.5 transition cursor-pointer ${
              portal === 'client'
                ? 'border-[#790B13] bg-[#790B13]/6 ring-2 ring-[#790B13]/20'
                : 'border-[#E6D3B8] bg-white hover:border-[#790B13]/40'
            }`}
          >
            <span
              className={`w-8 h-8 rounded-xl grid place-items-center mb-2 ${
                portal === 'client' ? 'bg-[#790B13] text-[#FFF0DC]' : 'bg-stone-100 text-stone-600'
              }`}
            >
              <Home size={16} />
            </span>
            <p className="text-xs sm:text-sm font-bold text-[#261314]">Buyer / Rental</p>
            <p className="text-[11px] text-[#6B4E47] leading-snug mt-0.5">
              Buy homes, land, calculators &amp; rentals
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={portal === 'owner'}
            onClick={() => {
              setPortal('owner');
              setErr('');
            }}
            className={`text-left rounded-2xl border p-3.5 transition cursor-pointer ${
              portal === 'owner'
                ? 'border-[#5B1F31] bg-[#5B1F31]/8 ring-2 ring-[#5B1F31]/20'
                : 'border-[#E6D3B8] bg-white hover:border-[#5B1F31]/40'
            }`}
          >
            <span
              className={`w-8 h-8 rounded-xl grid place-items-center mb-2 ${
                portal === 'owner' ? 'bg-[#5B1F31] text-[#FFF0DC]' : 'bg-stone-100 text-stone-600'
              }`}
            >
              <Building2 size={16} />
            </span>
            <p className="text-xs sm:text-sm font-bold text-[#261314]">Owner Portal</p>
            <p className="text-[11px] text-[#6B4E47] leading-snug mt-0.5">
              Upload verified sales &amp; rental listings
            </p>
          </button>
        </div>

        {/* Sign In / Create Account switch */}
        <div className="grid grid-cols-2 gap-1 bg-stone-100 rounded-xl p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErr('');
            }}
            className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${
              mode === 'login' ? 'bg-white text-[#261314] shadow-xs' : 'text-stone-500'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setErr('');
            }}
            className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${
              mode === 'register' ? 'bg-white text-[#261314] shadow-xs' : 'text-stone-500'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Google Sign-In scoped to the chosen portal */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={googleBusy || busy}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 px-4 py-2.5 text-sm font-semibold text-[#261314] shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            <GoogleLogo />
            <span>
              {googleBusy
                ? 'Redirecting to Google…'
                : `Continue with Google → ${portalLabel}`}
            </span>
          </button>

          {!googleEnabled && (
            <p className="text-[11px] leading-relaxed text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              To enable live Google Sign-In, add{' '}
              <code className="font-mono font-semibold">VITE_SUPABASE_URL</code>,{' '}
              <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code>,{' '}
              <code className="font-mono font-semibold">SUPABASE_URL</code>, and{' '}
              <code className="font-mono font-semibold">SUPABASE_SERVICE_ROLE_KEY</code> to{' '}
              <code className="font-mono">.env</code> and enable Google under{' '}
              <strong>Supabase → Authentication → Providers</strong>.
            </p>
          )}
        </div>

        <div className="relative flex items-center gap-3 text-[11px] uppercase tracking-wider text-stone-400">
          <span className="h-px flex-1 bg-stone-200" />
          <span>or with email</span>
          <span className="h-px flex-1 bg-stone-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <label className="block">
                <span className="lbl">Full Name</span>
                <input
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="input"
                  placeholder="Your full name"
                />
              </label>
              {portal === 'client' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setClientSubRole('buyer')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                      clientSubRole === 'buyer'
                        ? 'bg-[#790B13] text-[#FFF0DC] border-[#790B13]'
                        : 'bg-white text-stone-600 border-[#DFC9AC]'
                    }`}
                  >
                    Buying Property / Land
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientSubRole('tenant')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                      clientSubRole === 'tenant'
                        ? 'bg-[#790B13] text-[#FFF0DC] border-[#790B13]'
                        : 'bg-white text-stone-600 border-[#DFC9AC]'
                    }`}
                  >
                    Looking for a Rental
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="lbl">Phone Number</span>
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="input"
                    placeholder="+91-98XXXXXXXX"
                  />
                </label>
                <label className="block">
                  <span className="lbl">City</span>
                  <input
                    autoComplete="address-level2"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="input"
                    placeholder="e.g. Visakhapatnam"
                  />
                </label>
              </div>
            </>
          )}

          <label className="block">
            <span className="lbl">Email Address</span>
            <input
              required
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
              placeholder="you@example.com"
            />
          </label>

          <label className="block">
            <span className="lbl">Password {mode === 'register' ? '(min 8 characters)' : ''}</span>
            <input
              required
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
              placeholder="••••••••"
            />
          </label>

          {(err || authError) && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {err || authError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || googleBusy}
            className={`w-full py-3 ${portal === 'owner' ? 'btn-rental' : 'btn-primary'}`}
          >
            {busy
              ? 'Please wait…'
              : mode === 'login'
                ? `Sign In to ${portalLabel}`
                : `Create Account → ${portalLabel}`}
          </button>
        </form>
      </div>
    </div>
  );
}
