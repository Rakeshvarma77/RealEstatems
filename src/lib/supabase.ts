import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const PENDING_GOOGLE_ROLE_KEY = 'directestate-google-role';
export const PENDING_GOOGLE_OAUTH_KEY = 'directestate-google-oauth-pending';

// MUST be captured at module load BEFORE createClient() strips ?code= / #access_token=
let initialOAuthCallback: boolean =
  typeof window !== 'undefined' &&
  (window.location.search.includes('code=') ||
    window.location.hash.includes('access_token=') ||
    window.location.search.includes('error_description='));

export function isGoogleOAuthPending(): boolean {
  if (initialOAuthCallback) return true;
  try {
    return sessionStorage.getItem(PENDING_GOOGLE_OAUTH_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearGoogleOAuthPending(): void {
  initialOAuthCallback = false;
  try {
    sessionStorage.removeItem(PENDING_GOOGLE_OAUTH_KEY);
  } catch {
    /* ignore storage errors */
  }
}

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const isSupabaseClientConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export async function startGoogleOAuth(role?: string): Promise<void> {
  if (!supabase) {
    throw new Error(
      'Google Sign-In is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file and restart the dev server.',
    );
  }
  try {
    sessionStorage.setItem(PENDING_GOOGLE_OAUTH_KEY, '1');
    if (role) {
      sessionStorage.setItem(PENDING_GOOGLE_ROLE_KEY, role);
    }
  } catch {
    /* ignore storage errors */
  }
  const redirectTo = `${window.location.origin}/`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    clearGoogleOAuthPending();
    throw new Error(error.message || 'Unable to start Google Sign-In.');
  }
}
