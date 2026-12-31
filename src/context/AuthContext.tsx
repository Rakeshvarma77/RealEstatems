import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { PublicRegistrableRole, UserPublic } from '../../shared/types';
import { api, getStoredToken, setStoredToken } from '../api/client';
import {
  clearGoogleOAuthPending,
  isGoogleOAuthPending,
  isSupabaseClientConfigured,
  PENDING_GOOGLE_ROLE_KEY,
  startGoogleOAuth,
  supabase,
} from '../lib/supabase';

interface AuthContextValue {
  user: UserPublic | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  googleEnabled: boolean;
  needsProfileCompletion: boolean;
  login: (email: string, password: string) => Promise<UserPublic>;
  register: (body: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    role: PublicRegistrableRole;
    city?: string;
  }) => Promise<UserPublic>;
  loginWithGoogle: (role?: PublicRegistrableRole) => Promise<void>;
  updateProfile: (body: {
    fullName?: string;
    phone?: string;
    city?: string;
    role?: PublicRegistrableRole;
  }) => Promise<UserPublic>;
  dismissProfileCompletion: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readPendingGoogleRole(): PublicRegistrableRole | undefined {
  try {
    const val = sessionStorage.getItem(PENDING_GOOGLE_ROLE_KEY);
    if (val === 'buyer' || val === 'tenant' || val === 'owner') return val;
    return undefined;
  } catch {
    return undefined;
  }
}

function clearPendingGoogleRole(): void {
  try {
    sessionStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function hasOAuthParams(): boolean {
  return (
    isGoogleOAuthPending() ||
    window.location.search.includes('code=') ||
    window.location.hash.includes('access_token=')
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);
  const syncedTokenRef = useRef<string | null>(null);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const syncSupabaseSession = useCallback(async (accessToken: string) => {
    if (!accessToken || syncedTokenRef.current === accessToken) return;
    syncedTokenRef.current = accessToken;
    setAuthError(null);
    try {
      const role = readPendingGoogleRole();
      const res = await api.supabaseSync({ accessToken, role });
      clearPendingGoogleRole();
      clearGoogleOAuthPending();
      setStoredToken(null);
      setUser(res.user);
      setNeedsProfileCompletion(Boolean(res.needsProfileCompletion));
      // Clean OAuth query/hash params from the URL bar after successful sync
      if (
        window.location.search.includes('code=') ||
        window.location.hash.includes('access_token=')
      ) {
        const cleanHash = window.location.hash.includes('access_token=')
          ? '#/'
          : window.location.hash;
        window.history.replaceState({}, document.title, window.location.pathname + cleanHash);
      }
      setLoading(false);
    } catch (ex) {
      syncedTokenRef.current = null;
      clearGoogleOAuthPending();
      setAuthError(
        ex instanceof Error ? ex.message : 'Unable to finish Google Sign-In. Please try again.',
      );
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        if (supabase) {
          const { data } = await supabase.auth.getSession();
          if (data.session?.access_token) {
            await syncSupabaseSession(data.session.access_token);
            return;
          }
          // If PKCE OAuth callback is still exchanging ?code=..., keep loading until onAuthStateChange fires
          if (hasOAuthParams()) {
            return;
          }
        }
        // Check active HTTP-only cookie session or legacy bearer token
        const res = await api.me();
        if (!cancelled) setUser(res.user);
      } catch {
        setStoredToken(null);
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled && !hasOAuthParams()) setLoading(false);
      }
    };

    bootstrap();

    // Safety timer: if user clicked Back from Google without completing OAuth, release loader
    const oauthTimeout = hasOAuthParams()
      ? window.setTimeout(() => {
          if (!cancelled && !syncedTokenRef.current) {
            clearGoogleOAuthPending();
            setLoading(false);
          }
        }, 4500)
      : undefined;

    if (!supabase) {
      return () => {
        cancelled = true;
        if (oauthTimeout !== undefined) window.clearTimeout(oauthTimeout);
      };
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.access_token) {
        if (oauthTimeout !== undefined) window.clearTimeout(oauthTimeout);
        syncSupabaseSession(session.access_token);
      }
      if (event === 'SIGNED_OUT') {
        syncedTokenRef.current = null;
      }
    });

    return () => {
      cancelled = true;
      if (oauthTimeout !== undefined) window.clearTimeout(oauthTimeout);
      sub.subscription.unsubscribe();
    };
  }, [syncSupabaseSession]);

  const login = useCallback(async (email: string, password: string) => {
    clearGoogleOAuthPending();
    clearPendingGoogleRole();
    const res = await api.login(email, password);
    setStoredToken(res.token);
    setUser(res.user);
    setNeedsProfileCompletion(false);
    return res.user;
  }, []);

  const register = useCallback(
    async (body: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
      role: PublicRegistrableRole;
      city?: string;
    }) => {
      clearGoogleOAuthPending();
      clearPendingGoogleRole();
      const res = await api.register(body);
      setStoredToken(res.token);
      setUser(res.user);
      setNeedsProfileCompletion(false);
      return res.user;
    },
    [],
  );

  const loginWithGoogle = useCallback(async (role?: PublicRegistrableRole) => {
    await startGoogleOAuth(role);
  }, []);

  const updateProfile = useCallback(
    async (body: {
      fullName?: string;
      phone?: string;
      city?: string;
      role?: PublicRegistrableRole;
    }) => {
      const res = await api.updateProfile(body);
      setUser(res.user);
      if (res.user.phone && res.user.phone.trim().length >= 7) {
        setNeedsProfileCompletion(false);
      }
      return res.user;
    },
    [],
  );

  const dismissProfileCompletion = useCallback(() => {
    setNeedsProfileCompletion(false);
  }, []);

  const logout = useCallback(() => {
    const hadToken = Boolean(getStoredToken());
    clearGoogleOAuthPending();
    clearPendingGoogleRole();
    setStoredToken(null);
    syncedTokenRef.current = null;
    setUser(null);
    setNeedsProfileCompletion(false);
    api.logout().catch(() => {
      if (hadToken) {
        /* ignore network errors on logout */
      }
    });
    if (supabase) {
      supabase.auth.signOut().catch(() => {
        /* ignore sign-out errors */
      });
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authError,
        clearAuthError,
        googleEnabled: isSupabaseClientConfigured,
        needsProfileCompletion,
        login,
        register,
        loginWithGoogle,
        updateProfile,
        dismissProfileCompletion,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
