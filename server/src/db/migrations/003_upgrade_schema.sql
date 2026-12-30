-- DirectEstate schema upgrade: OAuth users, file uploads, automated verification,
-- persistent notifications, refresh token rotation, and password/email action tokens.

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'local'
    CHECK (auth_provider IN ('local', 'supabase_google'));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS supabase_user_id TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_supabase_user_id
  ON users (supabase_user_id)
  WHERE supabase_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS listing_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_kind listing_kind,
  listing_id UUID,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'ownership_proof', 'address_proof')),
  storage_provider TEXT NOT NULL CHECK (storage_provider IN ('supabase', 'local')),
  bucket TEXT NOT NULL,
  object_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  original_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (listing_kind IS NULL AND listing_id IS NULL) OR
    (listing_kind IS NOT NULL AND listing_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_listing_media_listing
  ON listing_media (listing_kind, listing_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_listing_media_owner
  ON listing_media (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS verification_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_kind listing_kind NOT NULL,
  listing_id UUID NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('passed', 'needs_review', 'failed')),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  summary TEXT NOT NULL,
  checks JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_checks_listing
  ON verification_checks (listing_kind, listing_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (
    category IN (
      'listing_approved',
      'listing_rejected',
      'new_inquiry',
      'visit_scheduled',
      'inquiry_updated'
    )
  ),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  listing_kind listing_kind,
  listing_id UUID,
  inquiry_id UUID REFERENCES inquiries(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user
  ON refresh_tokens (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_action_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('password_reset', 'email_verify')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_action_tokens_user_purpose
  ON auth_action_tokens (user_id, purpose, created_at DESC);
