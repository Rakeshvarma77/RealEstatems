# DirectEstate — E2E & Browser UI Test Infrastructure (`TEST_INFRA.md`)

## 1. Test Philosophy
DirectEstate's E2E (`tests/e2e/`) and Playwright browser audit (`tests/ui/`) suites follow an **opaque-box, requirement-driven** verification methodology derived from `ORIGINAL_REQUEST.md` (`R1`–`R8`) and `PROJECT.md § Interface Contracts` (with zero coupling to internal server implementation details):

- **Tier 1 — Core Functional Paths (Category-Partition)**: At least `>= 5` independent tests per feature (`F-01`..`F-20`), exercising primary happy paths, HTTP-only cookie & Bearer auth modes, RBAC, and mathematical/state invariants.
- **Tier 2 — Boundary Value Analysis (BVA) & Negative/Adversarial Paths**: At least `>= 5` tests per feature covering invalid inputs, size/coordinate bounds, auth/token tampering and reuse, rate-limiting (`429`), production secret gating, zero-broker rejections (`403`), and private upload isolation.
- **Tier 3 — Cross-Feature Pairwise Interactions**: Pairwise combinations (`T3-01`..`T3-16`, `T3-U01`..`T3-U08`) testing multi-module contracts (e.g., cookie rotation + uploads + logout revocation, auto-verify + pre-approval gate + admin approval + notifications, coordinate PATCH + map bounding-box filtering).
- **Tier 4 — Real-World Application Scenarios**: Full end-to-end user journeys (`T4-01`..`T4-08`, `T4-U01`..`T4-U05`) modeling realistic buyer, student/bachelor tenant, owner/landlord, and admin workflows from onboarding through verification, discovery, financial calculation, and direct inquiry/visit scheduling.
- **Live Browser Visual & Functional Audit (`tests/ui/`)**: Real headless Chromium/Chrome/Edge Playwright click-through auditing responsive viewports (`1280x800`, `862x800`, `375x812`), forms, empty/error states, accessibility (`role="dialog"`, `aria-modal`, `Escape`), React 19 `StrictMode` double-fetch cleanliness, and zero runtime/console/5xx errors.
- **Zero-Broker Invariant Enforcement**: Enforced continuously across DB constraints, API registration/profile/listing endpoints (`is_broker = FALSE`, `no_broker_attestation = TRUE`), and UI role selectors & attestation checkboxes (`R8`).

---

## 2. Feature Inventory & Coverage Matrix
Mapping all **18 `PROJECT.md` Features**, **21 E2E Feature Groups (`F-01`..`F-20`, including `F-15B`)**, and **Requirements `R1`–`R8`** across Tiers 1–4 and `tests/ui/`:

| Project Feature # | E2E Feature ID | Requirement(s) | Milestone | Tier 1 (`>=5`) | Tier 2 (`>=5`) | Tier 3 (Pairwise) | Tier 4 (Scenarios) | `tests/ui/` |
|---|---|---|---|---|---|---|---|---|
| #1 Dependencies & Shared Types | F-01..F-20 | R1–R8 | M1 | `T1-F01..F20` | `T2-F01..F20` | `T3-01..16`, `T3-U01..08` | `T4-01..08`, `T4-U01..05` | `UI-01..UI-10` |
| #2 DB Migration `003` | F-15B, F-16, F-17, F-18, F-19 | R1–R4 | M1 | `T1-F15B..F19` | `T2-F15B..F19` | `T3-U01..U08` | `T4-U01..U05` | `UI-03`, `UI-06..09` |
| #3 Security Middleware & Prod Gating | F-15 | R4, R7, R8 | M1 | `T1-F15-01..05` | `T2-F15-01..05` | `T3-U01`, `T3-U08` | `T4-U05` | `UI-03`, `UI-10` |
| #4 Cookie/Refresh Auth, Reset & Verify | F-01, F-15B | R4, R8 | M1 | `T1-F01-01..05`, `T1-F15B-01..05` | `T2-F01-01..05`, `T2-F15B-01..05` | `T3-01..02`, `T3-U01`, `T3-U02` | `T4-08`, `T4-U01`, `T4-U05` | `UI-01`, `UI-03` |
| #5 Supabase Google OAuth Sync | F-16 | R1, R8 | M1 | `T1-F16-01..05` | `T2-F16-01..05` | `T3-U02` | `T4-U01`, `T4-U05` | `UI-03` |
| #6 Real File Storage & Uploads | F-17 | R1 | M2 | `T1-F17-01..05` | `T2-F17-01..05` | `T3-U01`, `T3-U03`, `T3-U04` | `T4-U02`, `T4-U03`, `T4-U05` | `UI-06`, `UI-07`, `UI-08` |
| #7 Automated Govt Verification | F-05, F-06, F-18 | R2 | M2 | `T1-F05/F06`, `T1-F18-01..05` | `T2-F05/F06`, `T2-F18-01..05` | `T3-03`, `T3-U03`, `T3-U04` | `T4-U02`, `T4-U03` | `UI-07` |
| #8 In-App, Email & SMS Notifications | F-19 | R3 | M2 | `T1-F19-01..05` | `T2-F19-01..05` | `T3-U05`, `T3-U06` | `T4-U02..U04` | `UI-09` |
| #9 Owner Coordinate PATCH & BBox API | F-07, F-12, F-20 | R5 | M2 | `T1-F07/F12`, `T1-F20-01..05` | `T2-F07/F12`, `T2-F20-01..05` | `T3-U07`, `T3-U08` | `T4-U03`, `T4-U04` | `UI-05`, `UI-06` |
| #10 Frontend Cookie Client & Auth UI | F-15B, F-16 | R1, R4, R8 | M3 | `T1-F15B`, `T1-F16` | `T2-F15B`, `T2-F16` | `T3-U01`, `T3-U02` | `T4-U01` | `UI-01`, `UI-03` |
| #11 App Shell, Hooks Fix, 862px Header & Bell | F-19 | R3, R6 | M3 | `T1-F19-01..05` | `T2-F19-01..05` | `T3-U05`, `T3-U06` | `T4-U04` | `UI-01`, `UI-02`, `UI-09`, `UI-10` |
| #12 Leaflet Browse Map & Pin Picker | F-07, F-12, F-20 | R5, R6 | M3 | `T1-F20-01..05` | `T2-F20-01..05` | `T3-U07`, `T3-U08` | `T4-U04` | `UI-05`, `UI-06` |
| #13 Owner Uploads, Pin Picker & Edit UI | F-02..F04, F-17, F-20 | R1, R5, R6 | M4 | `T1-F02..04`, `T1-F17`, `T1-F20` | `T2-F02..04`, `T2-F17`, `T2-F20` | `T3-01..05`, `T3-U03`, `T3-U07` | `T4-05`, `T4-07`, `T4-U02`, `T4-U03` | `UI-06` |
| #14 Admin Auto-Verify UI & Decision Controls | F-05, F-09, F-18 | R1, R2, R6 | M4 | `T1-F05`, `T1-F09`, `T1-F18` | `T2-F05`, `T2-F09`, `T2-F18` | `T3-03..05`, `T3-U04` | `T4-06`, `T4-U02`, `T4-U03` | `UI-07` |
| #15 Browse Photos, Modal A11y & StrictMode | F-06..F14, F-17 | R1, R6, R8 | M4 | `T1-F06..F14`, `T1-F17` | `T2-F06..F14`, `T2-F17` | `T3-06..16`, `T3-U06` | `T4-01..04`, `T4-U04` | `UI-01`, `UI-04`, `UI-08`, `UI-10` |
| #16 Dirty DB Cleanup, Docker, Proxy, CI & Docs | F-15 | R6, R7, R8 | M5 | `T1-F15-05` | `T2-F15-05`, `T2-F16-02` | `—` | `T4-U05` | `—` (verified via CI/Docker) |
| #17 Isolated E2E & Playwright Audit Suite | F-01..F-20 | R1–R8 | E2E_Track | All 105 `tier1_*` | All 105 `tier2_*` | All 24 `tier3_*` | All 13 `tier4_*` | `UI-01..UI-10` |
| #18 Final Gate & Tier 5 Adversarial Hardening | F-01..F-20 | R1–R8 | M6 | Full Suite | Full Suite | Full Suite | Full Suite | Full Audit |

### Baseline & Upgrade E2E Feature Breakdown
- **Baseline Core (`F-01`..`F-14`, 142 tests)**:
  - `F-01`: Broker-Free Auth & Role Enforcement
  - `F-02`: Owner Sale Property & Land Submission
  - `F-03`: Owner Bachelor/Student Rental Submission
  - `F-04`: Owner Listing Management & Re-Verification
  - `F-05`: Admin Verification Queue & Approval Gate
  - `F-06`: Strict Anti-Fake Public Read & Inquiry Gate
  - `F-07`: Sales Multi-Criteria Search & Map
  - `F-08`: Direct Buyer–Owner Inquiry & Visit Workflow
  - `F-09`: Price/Sq.Ft vs Market & Govt Reference Rates
  - `F-10`: Client-Side EMI / Home Loan Calculator
  - `F-11`: Client-Side Stamp Duty & Registration Estimator
  - `F-12`: Dedicated Bachelor & Student Rentals Search
  - `F-13`: Rental Budget & Sharing Split Calculator
  - `F-14`: Direct Student/Tenant–Owner Inquiry & Visit
- **R1–R5 & R8 Upgrades (`F-15`..`F-20`, 105 tests)**:
  - `F-15`: Security Middleware & Production Gating
  - `F-15B`: HTTP-Only Cookie Auth, Refresh Rotation, Logout, Password Reset & Email Verify
  - `F-16`: Supabase Google OAuth Backend Sync & Profile Completion
  - `F-17`: Real File Storage & Upload Endpoints (`/api/uploads`)
  - `F-18`: Automated Govt Land-Registry Verification & Pre-Approval Gate
  - `F-19`: In-App, Email & SMS Notifications (`/api/notifications`)
  - `F-20`: Owner Coordinate PATCH & Map Bounding-Box (`minLat`/`maxLat`/`minLng`/`maxLng`) Filtering

---

## 3. Test Architecture & Isolation Guarantees

### 3.1 Isolated E2E Runner (`tests/e2e/run-e2e.ts`)
- **Pre-Import Environment Binding**: Sets `process.env.NODE_ENV = 'test'` and `delete process.env.PORT` **before** dynamically importing `server/src/config/env.ts`, `pool.ts`, `migrate.ts`, `seed.ts`, and `app.ts`, preventing ESM static hoisting from binding to the development database or port `4000`.
- **Upload & Provider Isolation**: Allocates an OS temp directory (`directestate-e2e-uploads-*`), sets both `UPLOAD_DIR` and `LOCAL_UPLOAD_DIR` to it, and explicitly forces deterministic fallback providers (`SUPABASE_URL=''`, `SUPABASE_ANON_KEY=''`, `SUPABASE_SERVICE_ROLE_KEY=''`, `EMAIL_PROVIDER='console'`, `RESEND_API_KEY=''`, `SMTP_HOST=''`, `SMS_PROVIDER='console'`, `TWILIO_ACCOUNT_SID=''`, `VERIFICATION_PROVIDER='mock_sandbox'`, `DATABASE_SSL='false'`) in both the parent runner and spawned child test process.
- **Strict `directestate_test` Guard + Advisory Lock**:
  - Asserts `env.nodeEnv === 'test'`, `env.activeDatabaseUrl === env.testDatabaseUrl`, zero `.pgdata` substrings in any DB URL or upload path, and `SELECT current_database()` ends with `_test`.
  - Acquires `SELECT pg_advisory_lock(987654321)` on a dedicated `PoolClient` before executing `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`, runs migrations `001`–`003`, and seeds `directestate_test`. Unlocks and releases the `PoolClient` before closing the pool.
- **Ephemeral Server**: Binds `app.listen(0, '127.0.0.1')` and asserts `addr.port !== 4000`. Spawns `node --experimental-strip-types --test --test-concurrency=1` with `E2E_API_URL`, `E2E_BASE_URL`, `E2E_ADMIN_EMAIL`, and `E2E_ADMIN_PASSWORD` (`Password123!`).
- **Signal & Cleanup Safety**: Registers `SIGINT` / `SIGTERM` handlers to terminate child processes, close HTTP connections, unlock/close the pool, and recursively delete `tempUploadDir`.

### 3.2 Helpers (`tests/e2e/helpers/`)
- `client.ts`: HTTP + `CookieJar` request wrappers (`apiRequest`, `apiRequestWithCookies`, `apiRequestRaw`, `apiUploadFile` with `FormData`/`Blob`), `loginWithCookies`, `registerAndLoginWithCookies`, `getAdminToken()` (supporting seeded `admin@directestate.local` / `Password123!`), and defensive JSON unwrapping (`unwrapEntity`, `unwrapList`, `unwrapCombinedListings`).
- `fixtures.ts`: Deterministic entity/payload builders (`buildUserPayload`, `buildBrokerProbePayload`, `buildProofBundle`, `buildSalePayload`, `buildRentalPayload`, `buildInquiryPayload`, `buildVisitRequestPayload`, `buildSupabaseFallbackBody`), binary fixtures (`createTinyPng`, `createTinyJpeg`, `createTinyPdf`, `createInvalidHtml`, `createInvalidSvg`, `createOversizedJpeg`), and `uploadTestMedia`.
- `assertions.ts`: `assertStatus`, `assertNoServerError`, `assertProofsRedacted` / `assertProofsPresent`, `assertSetCookie`, `assertHelmetHeaders`, and independent mathematical oracles (`oracleRateComparison`, `oracleEmi`, `oracleStampDuty`, `oracleRentalSplit`) paired with `shared/calculators.ts`.

### 3.3 Playwright Live Browser Audit (`tests/ui/browser-audit.test.ts`)
- **Dual Ephemeral Servers**: Starts an isolated Express API server (`127.0.0.1:0`, asserted `!== 4000`) and a programmatic Vite dev server (`getFreeEphemeralPort([4000, 5173, apiPort])`, proxying `/api` with `changeOrigin: true` so HTTP-only cookies work cleanly in the browser).
- **Strict DB & Provider Isolation**: Mirrors `run-e2e.ts` (`NODE_ENV=test`, `delete process.env.PORT`, `UPLOAD_DIR` + `LOCAL_UPLOAD_DIR`, cleared external provider keys, `pg_advisory_lock(987654321)`, schema reset + migrations + seed on `directestate_test` only, `SIGINT`/`SIGTERM` cleanup).
- **Browser Launch Strategy**: Checks `PLAYWRIGHT_EXECUTABLE_PATH` first, then `playwright.chromium.launch({ headless: true })`, with automatic fallback to installed Windows Chrome/Edge (`C:\Program Files\Google\Chrome\Application\chrome.exe`, `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`, `C:\Program Files\Microsoft\Edge\Application\msedge.exe`).
- **Runtime Tracker**: Monitors `pageerror`, HTTP `>= 500` responses, React/StrictMode hook/AbortError warnings (`rendered more hooks`, `rendered fewer hooks`, `invalid hook call`, `aborterror`, `unmounted component`), and unexpected `console.error` logs (ignoring only offline `tile.openstreetmap.org` tile requests and explicitly gated negative-form 4xx tests).
- **Sequential Execution Rule**: Both `npm run test:e2e` and `npm run test:ui` reset and seed `directestate_test`; although `pg_advisory_lock(987654321)` prevents concurrent corruption, always run `test:e2e` and `test:ui` **sequentially** (never in parallel).

### 3.4 Directory Layout & Test Case Format
```text
tests/
├── unit/                                      # Pure unit tests (calculators, validators, formatters)
├── integration/                               # DB schema, migrations, auth security integration tests
├── e2e/
│   ├── run-e2e.ts                             # Isolated E2E orchestrator (ephemeral server + directestate_test)
│   ├── helpers/
│   │   ├── client.ts                          # HTTP, CookieJar, multipart upload & admin auth helpers
│   │   ├── fixtures.ts                        # Builders & binary/negative file fixtures
│   │   └── assertions.ts                      # Proof redaction, cookies, Helmet, & math oracles
│   ├── tier1_auth_listings.test.ts            # 30 tests (F-01..F-06)
│   ├── tier1_sales_rentals_calc.test.ts       # 40 tests (F-07..F-14)
│   ├── tier1_r1_r5_r8_upgrades.test.ts        # 35 tests (F-15..F-20)
│   ├── tier2_boundaries_auth_listings.test.ts # 30 tests (F-01..F-06)
│   ├── tier2_boundaries_sales_rentals.test.ts # 40 tests (F-07..F-14)
│   ├── tier2_boundaries_r1_r5_r8_upgrades.test.ts # 35 tests (F-15..F-20)
│   ├── tier3_cross_feature.test.ts            # 16 tests (T3-01..T3-16)
│   ├── tier3_cross_feature_upgrades.test.ts   #  8 tests (T3-U01..T3-U08)
│   ├── tier4_scenarios.test.ts                #  8 tests (T4-01..T4-08)
│   └── tier4_scenarios_upgrades.test.ts       #  5 tests (T4-U01..T4-U05)
└── ui/
    └── browser-audit.test.ts                  # 10 Playwright real-browser audit suites (UI-01..UI-10)
```

---

## 4. Real-World Application Scenarios (Tier 4 & Live UI Journeys)
All **13 Tier 4 workload scenarios** (plus browser-level UI scenario equivalents):

### Baseline Scenarios (`tests/e2e/tier4_scenarios.test.ts`)
1. **`T4-01` — 2BHK Bengaluru Buyer Journey**: Owner submits 2BHK -> pending gate (`404` publicly) -> admin inspects unredacted proofs & approves -> buyer filters, checks `pricePerSqft` + `rateComparison` vs Bengaluru rate, verifies EMI + Stamp Duty calculators, requests visit -> owner schedules -> buyer observes `scheduled` status.
2. **`T4-02` — Agricultural / Residential Plot Buyer Journey**: Land rate seeded -> plot submitted with `patta_khata` at below-circle-rate price -> Stamp Duty verifies `max(agreedPrice, govtGuidanceValue)` floor -> direct inquiry & owner reply.
3. **`T4-03` — College Freshman Triple-Sharing PG Journey**: `per_bed` triple PG with `messIncluded=true` near `RV College` -> student filters by `nearHub`/`messIncluded`, verifies `RentalSplit` does not divide `per_bed` rent by sharers, requests `video_walkthrough` visit -> landlord schedules.
4. **`T4-04` — 3 Bachelors Splitting a 2BHK Rental Journey**: `per_room` shared flat split across `3` sharers (rent + utilities + deposit + budget delta) -> inquiry with `occupantCount=3` -> landlord replies.
5. **`T4-05` — Dual Sale + Rental Landlord Portfolio Journey**: Single landlord manages both an approved sale and an approved rental, sees combined portfolio via `/api/owner/listings`, receives both buyer & tenant inquiries, and replies to each.
6. **`T4-06` — Admin Auditing Suspicious Listings, Updating Circle Rates & Revoking Approved Listing**: Admin rejects suspicious listing -> updates reference rate and verifies live `rateComparison` recalculation -> revokes previously approved listing -> immediate `404` and inquiry block (`403`/`409`).
7. **`T4-07` — Rejected-Then-Resubmitted Property Owner Journey**: Admin rejects sale -> owner sees `rejectionReason`, updates `documentNumber` (resets to `pending`), admin approves -> buyer runs EMI calculator & requests visit.
8. **`T4-08` — Broker Infiltration Attempt Across All Surfaces**: Rejects `broker`/`agent`/`realtor` and `isBroker=true` registrations, enforces `noBrokerAttestation=true`, ignores/blocks spoofed `verificationStatus='approved'`, blocks pre-approval inquiries, and re-gates post-approval price bait-and-switch edits to `pending`.

### Upgrade Scenarios (`tests/e2e/tier4_scenarios_upgrades.test.ts`)
9. **`T4-U01` — Google OAuth Owner Onboarding -> Profile Completion -> Email Verify -> Password Reset -> Refresh -> Logout Revocation**: Full cookie-only identity lifecycle via `/api/auth/supabase`, `/profile`, `/resend-verification`, `/verify-email`, `/forgot-password`, `/reset-password`, `/refresh`, and `/logout`.
10. **`T4-U02` — Owner Real Media Upload -> Auto Registry Check -> Admin Re-Verify & Approval -> Photo/Proof Isolation -> Notification**: Multipart uploads (`photo`, `ownership_proof`, `address_proof`), pre-approval gate check, admin approval, public photo access vs private proof isolation (`403`/`404` for buyer, `200` for admin/owner), and `listing_approved` notification.
11. **`T4-U03` — Failed Auto-Check -> Admin Rejection -> Notification -> Owner Re-Upload & Coordinate Fix -> Pass -> Approval**: Placeholder proof triggers `needs_review`/`failed` -> admin rejects -> `listing_rejected` notification -> owner uploads real PDF + fixes deed & coordinates -> auto-check passes -> approved & public.
12. **`T4-U04` — Map-Driven Buyer & Student Discovery -> BBox Filter -> Rate Benchmark & Calculators -> Visit -> Bidirectional Notifs**: Bounding-box queries (`minLat`/`maxLat`/`minLng`/`maxLng`) on sales & rentals, rate/EMI/split consistency, and owner + buyer notifications on visit scheduling.
13. **`T4-U05` — Production Hardening & Zero-Broker Adversarial End-to-End Audit**: Helmet headers, `HttpOnly` cookie flags, refresh replay detection (`401`), `NODE_ENV=production` weak/empty `AUTH_SECRET` boot failure, Supabase/profile broker rejection (`403`), and private upload/proof redaction.

### Live Browser UI Audit Scenarios (`tests/ui/browser-audit.test.ts`)
- **`UI-01`**: Pan-India landing (`IntroPage`) & signed-out/signed-in transitions without React hook errors.
- **`UI-02`**: Responsive layout audit (`1280x800`, `862x800`, `375x812` + mobile drawer) across `#/`, `#/sales`, `#/sales/tools`, `#/rentals`, `#/owner`, `#/inquiries`, `#/admin` with zero horizontal overflow, clipping, or multi-row nav wrapping.
- **`UI-03`**: Auth UI (cookie sessions with 0 client-storage JWTs, reload persistence, zero-broker role select, Forgot Password feedback, Google fallback/profile completion, reset & email verify flows).
- **`UI-04`**: Sales & Rentals empty/error states, Reset filters, and EMI / Stamp Duty / Rental Split calculators.
- **`UI-05`**: Interactive Leaflet Browse Map (`Fit Pins`, pan-India presets including `Bengaluru`, `Clear pin`, map click radius).
- **`UI-06`**: Owner Portal (capitalized `propertyType`, label-matched file uploads, `LocationPinPicker` coordinate update/clear, no-broker attestation, Edit Listing, Rental form validation, Direct Inquiries visit details).
- **`UI-07`**: Admin Console (`Patta / Khata` label formatting, file links/previews, `Run Auto-Check`, empty-reason `Reject` validation + reject flow, hidden/disabled `Approve`/`Reject` on decided items).
- **`UI-08`**: Browse Photos, Sale Detail Modal (`Patta / Khata` & calculators), `InquiryModal` (`role="dialog"`, `aria-modal`, `Escape`, local/UTC-safe `min=today` visit date, empty date block, Rental `occupantCount`), and `MyInquiriesPage` (`#/inquiries`) persistence.
- **`UI-09`**: `NotificationBell` unread count badge, dropdown listing item, and `Mark all read` reset to `0`.
- **`UI-10`**: React `StrictMode` rapid navigation stress test (`0` `AbortError`, `0` `pageerror`, `0` `>=500`, `0` React warnings).

---

## 5. Coverage Thresholds & Execution Commands

### Thresholds
- **E2E Suite**: **247 tests** across 10 files (`105` Tier 1 + `105` Tier 2 + `24` Tier 3 + `13` Tier 4) — **100% pass rate required**.
- **UI Browser Audit**: **10 Playwright test suites (`UI-01`..`UI-10`)** — **100% pass rate required**, with `0` uncaught `pageerror`, `0` HTTP `>= 500` responses, `0` React/StrictMode hook/AbortError warnings, and `0` unexpected `console.error` logs.
- **Static Quality Gates**: `npm run typecheck` and `npm run lint` must both exit `0` with `0` errors and `0` warnings.

### Execution Commands
```bash
# Static checks (safe anytime, no database access)
npm run typecheck
npm run lint

# Isolated E2E suite (runs against directestate_test on ephemeral port !== 4000)
npm run test:e2e

# Single E2E test file via isolated runner
npm run test:e2e -- tests/e2e/tier1_r1_r5_r8_upgrades.test.ts

# Live browser Playwright UI audit (runs against directestate_test + ephemeral Vite & API servers)
# IMPORTANT: Run sequentially after test:e2e completes (never concurrently).
npm run test:ui
```

> **Note on `package.json` `"test"` script**: In `package.json`, `"test"` is defined as `npm run test:unit && npm run test:integration && npm run test:api && npm run test:ui`. The `tests/api/` directory does not exist in this repository, and `"test"` does **not** invoke `npm run test:e2e`. Always run `npm run test:e2e` and `npm run test:ui` explicitly and sequentially.
