import { useState } from 'react';
import type { PublicRegistrableRole } from '../../shared/types';
import { useAuth } from '../context/AuthContext';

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
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<PublicRegistrableRole>('buyer');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const user =
        mode === 'login'
          ? await login(email, password)
          : await register({ fullName, email, phone, password, role, city });
      onToast(`Welcome, ${user.fullName}!`);
      onAuthed(user.role);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-6 space-y-4">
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
            Access verified properties, rentals, maps, and calculators.
          </p>
        </div>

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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="lbl">Account Role</span>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as PublicRegistrableRole)}
                    className="input"
                  >
                    <option value="buyer">Buyer (Property/Land)</option>
                    <option value="tenant">Tenant (Looking to Rent)</option>
                    <option value="owner">Owner / Landlord</option>
                  </select>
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

          {err && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {err}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary w-full py-3">
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
