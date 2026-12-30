import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.ts';

export interface VerifiedSupabaseIdentity {
  supabaseUserId: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  emailVerified: boolean;
}

let cachedAdminClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(
      env.supabaseUrl,
      env.supabaseServiceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    );
  }
  return cachedAdminClient;
}

export async function verifySupabaseAccessToken(
  accessToken: string,
): Promise<VerifiedSupabaseIdentity | null> {
  const trimmed = accessToken.trim();
  if (!trimmed) {
    return null;
  }
  const client = getSupabaseAdminClient();
  if (!client) {
    return null;
  }
  try {
    const { data, error } = await client.auth.getUser(trimmed);
    if (error || !data?.user || !data.user.email) {
      return null;
    }
    const email = data.user.email.trim().toLowerCase();
    const metadata = (data.user.user_metadata ?? {}) as Record<string, unknown>;
    const rawName =
      (typeof metadata.full_name === 'string' && metadata.full_name.trim()) ||
      (typeof metadata.name === 'string' && metadata.name.trim()) ||
      email.split('@')[0] ||
      'DirectEstate User';
    const rawAvatar =
      (typeof metadata.avatar_url === 'string' && metadata.avatar_url.trim()) ||
      (typeof metadata.picture === 'string' && metadata.picture.trim()) ||
      null;

    return {
      supabaseUserId: data.user.id,
      email,
      fullName: rawName.slice(0, 120),
      avatarUrl: rawAvatar,
      emailVerified: Boolean(data.user.email_confirmed_at),
    };
  } catch {
    return null;
  }
}
