-- DirectEstate initial PostgreSQL schema (Phase 1)

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE user_role AS ENUM ('buyer', 'tenant', 'owner', 'admin');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'verification_status') THEN
    CREATE TYPE verification_status AS ENUM ('pending', 'approved', 'rejected');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'sale_property_type') THEN
    CREATE TYPE sale_property_type AS ENUM (
      '1BHK',
      '2BHK',
      '3BHK',
      '4BHK',
      'villa',
      'plot',
      'land',
      'commercial'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'rental_sharing_option') THEN
    CREATE TYPE rental_sharing_option AS ENUM (
      'single',
      'double',
      'triple',
      'quad_dorm',
      'shared_flat'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'listing_kind') THEN
    CREATE TYPE listing_kind AS ENUM ('sale', 'rental');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'inquiry_type') THEN
    CREATE TYPE inquiry_type AS ENUM ('inquiry', 'visit_request');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'inquiry_status') THEN
    CREATE TYPE inquiry_status AS ENUM ('open', 'scheduled', 'responded', 'closed');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS schema_migrations (
  filename TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL,
  is_broker BOOLEAN NOT NULL DEFAULT FALSE CHECK (is_broker = FALSE),
  city TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS property_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  city TEXT NOT NULL,
  area TEXT NOT NULL,
  address_line TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  property_type sale_property_type NOT NULL,
  property_category TEXT NOT NULL CHECK (property_category IN ('property', 'land')),
  configuration TEXT NOT NULL,
  size_sqft NUMERIC(12, 2) NOT NULL CHECK (size_sqft > 0),
  asking_price NUMERIC(14, 2) NOT NULL CHECK (asking_price > 0),
  price_per_sqft NUMERIC(12, 2) GENERATED ALWAYS AS (ROUND(asking_price / size_sqft, 2)) STORED,
  document_number TEXT NOT NULL,
  ownership_proof_type TEXT NOT NULL,
  ownership_proof_ref TEXT NOT NULL,
  address_proof_ref TEXT NOT NULL,
  no_broker_attestation BOOLEAN NOT NULL CHECK (no_broker_attestation = TRUE),
  verification_status verification_status NOT NULL DEFAULT 'pending',
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  rejection_reason TEXT,
  admin_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_property_sales_public_search
  ON property_sales (verification_status, is_active, LOWER(city), LOWER(area), property_type, asking_price);
CREATE INDEX IF NOT EXISTS idx_property_sales_owner_status
  ON property_sales (owner_id, verification_status, created_at DESC);

CREATE TABLE IF NOT EXISTS rental_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  city TEXT NOT NULL,
  area TEXT NOT NULL,
  address_line TEXT NOT NULL,
  nearby_hub TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  room_count INTEGER NOT NULL CHECK (room_count >= 1),
  sharing_option rental_sharing_option NOT NULL,
  rent_basis TEXT NOT NULL CHECK (rent_basis IN ('per_room', 'per_bed')),
  max_occupants INTEGER NOT NULL CHECK (max_occupants >= 1),
  monthly_rent NUMERIC(12, 2) NOT NULL CHECK (monthly_rent > 0),
  security_deposit NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  utilities_monthly NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (utilities_monthly >= 0),
  mess_included BOOLEAN NOT NULL DEFAULT FALSE,
  mess_fee_monthly NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (mess_fee_monthly >= 0),
  gender_preference TEXT NOT NULL DEFAULT 'any' CHECK (gender_preference IN ('boys', 'girls', 'any')),
  bachelor_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  student_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  furnished_status TEXT NOT NULL DEFAULT 'semi_furnished'
    CHECK (furnished_status IN ('unfurnished', 'semi_furnished', 'fully_furnished')),
  amenities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  document_number TEXT NOT NULL,
  ownership_proof_type TEXT NOT NULL,
  ownership_proof_ref TEXT NOT NULL,
  address_proof_ref TEXT NOT NULL,
  no_broker_attestation BOOLEAN NOT NULL CHECK (no_broker_attestation = TRUE),
  verification_status verification_status NOT NULL DEFAULT 'pending',
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  rejection_reason TEXT,
  admin_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rental_listings_public_search
  ON rental_listings (verification_status, is_active, LOWER(city), LOWER(area), sharing_option, monthly_rent);
CREATE INDEX IF NOT EXISTS idx_rental_listings_owner_status
  ON rental_listings (owner_id, verification_status, created_at DESC);

CREATE TABLE IF NOT EXISTS reference_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city TEXT NOT NULL,
  area TEXT NOT NULL,
  property_category TEXT NOT NULL CHECK (property_category IN ('residential', 'land')),
  market_rate_per_sqft NUMERIC(12, 2) NOT NULL CHECK (market_rate_per_sqft > 0),
  govt_circle_rate_per_sqft NUMERIC(12, 2) NOT NULL CHECK (govt_circle_rate_per_sqft > 0),
  default_stamp_duty_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00 CHECK (default_stamp_duty_pct >= 0),
  default_registration_pct NUMERIC(5, 2) NOT NULL DEFAULT 1.00 CHECK (default_registration_pct >= 0),
  source_label TEXT NOT NULL,
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (city, area, property_category)
);

CREATE INDEX IF NOT EXISTS idx_reference_rates_lookup
  ON reference_rates (LOWER(city), LOWER(area), property_category);

CREATE TABLE IF NOT EXISTS inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_kind listing_kind NOT NULL,
  sale_id UUID REFERENCES property_sales(id) ON DELETE CASCADE,
  rental_id UUID REFERENCES rental_listings(id) ON DELETE CASCADE,
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  inquiry_type inquiry_type NOT NULL DEFAULT 'inquiry',
  preferred_visit_date DATE,
  preferred_visit_slot TEXT,
  visit_mode TEXT CHECK (visit_mode IN ('in_person', 'video')),
  occupant_count INTEGER CHECK (occupant_count IS NULL OR occupant_count >= 1),
  message TEXT NOT NULL,
  status inquiry_status NOT NULL DEFAULT 'open',
  owner_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (requester_id <> owner_id),
  CHECK (
    (listing_kind = 'sale' AND sale_id IS NOT NULL AND rental_id IS NULL) OR
    (listing_kind = 'rental' AND rental_id IS NOT NULL AND sale_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_inquiries_requester
  ON inquiries (requester_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inquiries_owner
  ON inquiries (owner_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id UUID NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target
  ON admin_audit_logs (target_type, target_id, created_at DESC);
