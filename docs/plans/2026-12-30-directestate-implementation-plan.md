# DirectEstate — Phased Implementation Plan

> **Execution:** All phases execute sequentially from scratch in strict order (Phase 1 → Phase 5), accompanied by a parallel opaque-box E2E Testing Track. Zero broker accounts or intermediaries are permitted anywhere in schema, APIs, or UI. Do NOT touch, overwrite, delete, or fail on `server\.pgdata\server.log`.

**Goal:** Build a complete, verified, broker-free real estate management web application connecting verified property/land owners directly with buyers and verified landlords directly with bachelor/student tenants.

**Architecture:** Modular full-stack TypeScript monorepo using React 19 + Vite 6 + Tailwind CSS v4 + Leaflet on the frontend (`src/`), Express 5 + Node.js 24 + `pg` + Zod on the backend (`server/src/`), shared pure-TypeScript domain types and calculator formulas (`shared/`), and PostgreSQL for persistence via environment variables (`.env` / `.env.example`). An internal admin verification gate keeps every newly submitted listing (`pending` or `rejected`) hidden from public search, detail views, and direct inquiries until approved.

**Tech Stack:** React 19, TypeScript 5.8+, Vite 6, Tailwind CSS v4, Lucide React, Leaflet, Node.js 24, Express 5, PostgreSQL (`pg`), Zod, `oxlint`, Node built-in `node:test`.

---

## 1. System Architecture & Anti-Broker / Anti-Fake Invariants

```
┌───────────────────────────────────────────────────────────────────────────┐
│                Frontend: React 19 + TypeScript + Vite 6                   │
│  /sales (Property & Land Sales + Rate Compare + EMI & Stamp Duty Tools)   │
│  /rentals (Bachelor & Student Rentals + Sharing Split Calculator)         │
│  /owner/* (Submit with Doc Proofs, Status Tracker, Direct Inquiries/Visits)│
│  /admin/* (Document Verification Queue + Reference Rate Management)       │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │ /api/* (JSON over HTTP, Port 4000)
┌───────────────────────────────────▼───────────────────────────────────────┐
│                Backend: Node.js 24 + TypeScript + Express 5               │
│  Auth/RBAC (No Broker) │ Verification Gate │ Search & Ref-Rate Comparison │
│  Owner Submissions     │ Admin Review      │ Direct Inquiries & Visits    │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │ pg Pool (DATABASE_URL / PG* env vars)
┌───────────────────────────────────▼───────────────────────────────────────┐
│                     PostgreSQL (Separate from server\.pgdata)             │
│  users │ property_sales │ rental_listings │ reference_rates │             │
│  inquiries │ admin_audit_logs │ schema_migrations                         │
└───────────────────────────────────────────────────────────────────────────┘
```

### Core Security & Integrity Rules
1. **Zero Broker Enforcement (3 Layers):**
   - **DB:** `user_role` enum (`'buyer' | 'tenant' | 'owner' | 'admin'`) + `users.is_broker BOOLEAN NOT NULL DEFAULT FALSE CHECK (is_broker = FALSE)` + `no_broker_attestation CHECK (no_broker_attestation = TRUE)` on listings.
   - **API:** `POST /api/auth/register` strictly accepts `'buyer' | 'tenant' | 'owner'` and explicitly rejects `'broker'`, `'agent'`, `'realtor'`, `'admin'`, or `isBroker: true` with HTTP `400`/`403`.
   - **UI:** Role selection excludes brokers and requires owner self-attestation.
2. **Pre-Listing Verification Gate:**
   - Every `POST /api/sales` or `POST /api/rentals` forces `verification_status = 'pending'` regardless of client payload.
   - Public `GET /api/sales` and `GET /api/rentals` filter `WHERE verification_status = 'approved' AND is_active = TRUE`.
   - Public `GET /api/sales/:id` and `GET /api/rentals/:id` return `404` when `verification_status !== 'approved'`, and **never** expose raw `document_number`, `ownership_proof_ref`, or `address_proof_ref` (only safe verification badge + `document_type` + `verified_at`).
   - `POST /api/inquiries` (inquiries & visit requests) verifies target listing has `verification_status = 'approved'` and rejects `pending`/`rejected` listings with `403`/`409`.
   - Owner edits to an `approved` or `rejected` listing automatically reset `verification_status = 'pending'` to prevent post-approval bait-and-switch.
3. **Workspace & Environment Safety (R5):**
   - `server\.pgdata\server.log` is externally locked and must never be opened, overwritten, deleted, or used as a Postgres data directory.
   - Port `3000` is occupied on this host; backend defaults to `PORT=4000` and Vite to `5173`.

---

## 2. PostgreSQL Schema Design (`001_init_schema.sql`)

- **Enums:**
  - `user_role`: `'buyer'`, `'tenant'`, `'owner'`, `'admin'`
  - `verification_status`: `'pending'`, `'approved'`, `'rejected'`
  - `sale_property_type`: `'1BHK'`, `'2BHK'`, `'3BHK'`, `'4BHK'`, `'villa'`, `'plot'`, `'land'`, `'commercial'`
  - `rental_sharing_option`: `'single'`, `'double'`, `'triple'`, `'quad_dorm'`, `'shared_flat'`
  - `listing_kind`: `'sale'`, `'rental'`
  - `inquiry_type`: `'inquiry'`, `'visit_request'`
  - `inquiry_status`: `'open'`, `'scheduled'`, `'responded'`, `'closed'`
- **Tables:**
  1. `schema_migrations(filename PRIMARY KEY, applied_at)`
  2. `users(id UUID PK, full_name, email UNIQUE, phone, password_hash, role user_role, is_broker BOOLEAN DEFAULT FALSE CHECK (is_broker = FALSE), city, created_at)`
  3. `property_sales(id UUID PK, owner_id FK, title, description, city, area, address_line, latitude, longitude, property_type sale_property_type, property_category CHECK IN ('property','land'), configuration, size_sqft CHECK > 0, asking_price CHECK > 0, price_per_sqft GENERATED ALWAYS AS (ROUND(asking_price / size_sqft, 2)) STORED, document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref, no_broker_attestation CHECK = TRUE, verification_status DEFAULT 'pending', verified_by FK, verified_at, rejection_reason, admin_notes, is_active DEFAULT TRUE, created_at, updated_at)`
  4. `rental_listings(id UUID PK, owner_id FK, title, description, city, area, address_line, nearby_hub, latitude, longitude, room_count CHECK >= 1, sharing_option rental_sharing_option, rent_basis CHECK IN ('per_room','per_bed'), max_occupants CHECK >= 1, monthly_rent CHECK > 0, security_deposit CHECK >= 0, utilities_monthly CHECK >= 0, mess_included BOOLEAN, mess_fee_monthly CHECK >= 0, gender_preference CHECK IN ('boys','girls','any'), bachelor_allowed DEFAULT TRUE, student_allowed DEFAULT TRUE, furnished_status, amenities TEXT[], document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref, no_broker_attestation CHECK = TRUE, verification_status DEFAULT 'pending', verified_by FK, verified_at, rejection_reason, admin_notes, is_active DEFAULT TRUE, created_at, updated_at)`
  5. `reference_rates(id UUID PK, city, area, property_category CHECK IN ('residential','land'), market_rate_per_sqft CHECK > 0, govt_circle_rate_per_sqft CHECK > 0, default_stamp_duty_pct, default_registration_pct, source_label, effective_date, updated_by FK, updated_at, UNIQUE(city, area, property_category))`
  6. `inquiries(id UUID PK, listing_kind, sale_id FK, rental_id FK, requester_id FK, owner_id FK, inquiry_type, preferred_visit_date, preferred_visit_slot, visit_mode, occupant_count, message, status, owner_reply, created_at, updated_at)` with `CHECK (requester_id <> owner_id)` and xor constraint on `sale_id`/`rental_id`.
  7. `admin_audit_logs(id UUID PK, admin_id FK, action, target_type, target_id, notes, created_at)`

---

## 3. Exact Mathematical Formulas (`shared/calculators.ts`)

1. **Price/Sq.Ft vs. Market & Government Reference Rates:**
   - `ppsf = askingPrice / areaSqft`
   - `marketDeltaPerSqft = ppsf - marketRate`, `marketDeltaPct = ((ppsf - marketRate) / marketRate) * 100` (`<= -5%`: Below, `-5%..+5%`: Near, `> +5%`: Above)
   - `govtDeltaPerSqft = ppsf - govtRate`, `govtDeltaPct = ((ppsf - govtRate) / govtRate) * 100`
   - Lookup order: exact `(city, area, category)` → `(city, 'ALL', category)` → `(city, 'ALL', 'residential')` → `null`.
2. **EMI / Home Loan Calculator:**
   - `L = max(0, propertyPrice - downPayment)`, `r = annualRatePct / 1200`, `n = round(tenureYears * 12)`
   - `L === 0` → `emi = 0`; `r === 0` → `emi = L / n`; else `emi = L * r * (1+r)^n / ((1+r)^n - 1)`
   - `totalPayment = emi * n`, `totalInterest = max(0, totalPayment - L)`
3. **Stamp Duty & Registration Estimate:**
   - `taxableValue = max(agreedPrice, govtGuidanceValue)`
   - `stampDuty = taxableValue * (stampDutyPct / 100)`
   - `rawReg = taxableValue * (registrationPct / 100)`, `registrationFee = regCap > 0 ? min(rawReg, regCap) : rawReg`
   - `totalStatutory = stampDuty + registrationFee`, `upfrontCash = downPayment + totalStatutory`
4. **Rental Budget & Sharing Split Calculator:**
   - `perPersonRent = rentBasis === 'per_room' ? monthlyRent / sharers : monthlyRent`
   - `perPersonUtilities = utilitiesIsTotal ? utilities / sharers : utilities`
   - `perPersonMonthlyTotal = perPersonRent + perPersonUtilities + messFeePerPerson`
   - `perPersonDeposit = depositIsTotal ? securityDeposit / sharers : securityDeposit`
   - `perPersonMoveInTotal = perPersonDeposit + perPersonMonthlyTotal`
   - `budgetDelta = userBudget - perPersonMonthlyTotal` (Within Budget vs Over Budget)

---

## 4. Sequential Execution Phases

### Phase 1 — Project Scaffold, Shared Calculators, PostgreSQL Provisioning, Migrations & Seed
- **Goal:** Establish build/lint/typecheck tooling, `.env.example`, pure `shared/` types & calculators, working PostgreSQL instance (isolated from `server\.pgdata\server.log`), SQL migrations, and idempotent seed data.
- **Files:** `package.json`, `tsconfig.json`, `tsconfig.server.json`, `vite.config.ts`, `index.html`, `.env.example`, `.gitignore`, `shared/types.ts`, `shared/calculators.ts`, `server/src/config/env.ts`, `server/src/db/pool.ts`, `server/src/db/migrations/001_init_schema.sql`, `server/src/db/migrate.ts`, `server/src/db/seed.ts`, `tests/unit/calculators.test.ts`, `tests/integration/db.test.ts`.
- **Verification:** `tsc --noEmit` (client + server), `oxlint`, unit tests for all 4 calculators, PostgreSQL migration + seed execution, DB integration tests (`is_broker = FALSE`, `pending` defaults), and confirmation that `server\.pgdata\server.log` is untouched.

### Phase 2 — Backend REST API, Zero-Broker Auth & Pre-Listing Verification Gate
- **Goal:** Implement all Express 5 routes, middleware, validation schemas, anti-fake gating, reference rate lookup/CRUD, and direct inquiry/visit workflows.
- **Files:** `server/src/app.ts`, `server/src/index.ts`, `server/src/middleware/auth.ts`, `server/src/services/listing.service.ts`, `server/src/services/verification.service.ts`, `server/src/routes/{auth,sales,rentals,owner,admin,referenceRates,inquiries}.routes.ts`, `tests/api/api.test.ts`.
- **Verification:** Full HTTP API integration tests against PostgreSQL verifying: broker registration rejection, pending default & exclusion from public search/detail, admin approve/reject transitions + audit logs, document number redaction from public responses, multi-criteria filtering for sales and rentals, reference rate management, and direct inquiry/visit gating.

### Phase 3 — Frontend Core, Sales Portal + Calculators & Bachelor/Student Rentals Portal
- **Goal:** Build the React 19 + Tailwind CSS v4 frontend with clear visual separation between Sales and Bachelor/Student Rentals, interactive calculators, Leaflet map integration, and direct owner contact.
- **Files:** `src/main.tsx`, `src/App.tsx`, `src/index.css`, `src/api/client.ts`, `src/context/AuthContext.tsx`, `src/components/{Navbar,ListingBadges,PropertyMap,Calculators,InquiryVisitModal}.tsx`, `src/pages/{HomePage,LoginPage,RegisterPage,SalesPage,SaleDetailPage,SalesToolsPage,RentalsPage,RentalDetailPage,RentalCalculatorPage}.tsx`.
- **Verification:** `tsc --noEmit`, `oxlint`, `vite build`, and automated frontend component/state checks.

### Phase 4 — Owner Submission Portal, Admin Verification Console & Reference Rate Manager UI
- **Goal:** Deliver owner submission/resubmission with document proof fields, admin verification queue with approve/reject & rate sanity check, admin reference rate CRUD UI, and buyer/tenant/owner inquiry dashboards.
- **Files:** `src/pages/{OwnerSubmitPage,OwnerDashboardPage,AdminVerificationsPage,AdminReferenceRatesPage,MyInquiriesPage}.tsx`, `tests/ui/ui.test.ts`.
- **Verification:** `tsc --noEmit`, `oxlint`, `vite build`, UI workflow tests, and live API + frontend verification.

### Phase 5 — Full End-to-End Verification (Tiers 1–4) & Tier 5 Adversarial Hardening
- **Goal:** Run the independent opaque-box E2E test suite (`TEST_READY.md`) across all 4 tiers, perform Tier 5 white-box adversarial coverage hardening, run full static + DB + API + UI checks, and confirm all Acceptance Criteria pass without touching `server\.pgdata\server.log`.
