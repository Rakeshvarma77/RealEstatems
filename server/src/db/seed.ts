import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { env } from '../config/env.ts';
import { hashPassword } from '../utils/password.ts';
import { closePool, pool, withTransaction } from './pool.ts';

const IDS = {
  admin: '10000000-0000-4000-8000-000000000001',
  owner1: '10000000-0000-4000-8000-000000000002',
  owner2: '10000000-0000-4000-8000-000000000003',
  buyer: '10000000-0000-4000-8000-000000000004',
  tenant: '10000000-0000-4000-8000-000000000005',
  saleApproved1: '20000000-0000-4000-8000-000000000001',
  saleApproved2: '20000000-0000-4000-8000-000000000002',
  saleApproved3: '20000000-0000-4000-8000-000000000003',
  salePending1: '20000000-0000-4000-8000-000000000004',
  saleRejected1: '20000000-0000-4000-8000-000000000005',
  rentalApproved1: '30000000-0000-4000-8000-000000000001',
  rentalApproved2: '30000000-0000-4000-8000-000000000002',
  rentalApproved3: '30000000-0000-4000-8000-000000000003',
  rentalPending1: '30000000-0000-4000-8000-000000000004',
  rentalRejected1: '30000000-0000-4000-8000-000000000005',
  audit1: '40000000-0000-4000-8000-000000000001',
  audit2: '40000000-0000-4000-8000-000000000002',
  audit3: '40000000-0000-4000-8000-000000000003',
  audit4: '40000000-0000-4000-8000-000000000004',
  inquirySale1: '50000000-0000-4000-8000-000000000001',
  inquiryRental1: '50000000-0000-4000-8000-000000000002',
} as const;

export const SEED_CREDENTIALS = {
  admin: { email: 'admin@directestate.local', password: 'Password123!' },
  owner1: { email: 'owner1@directestate.local', password: 'Password123!' },
  owner2: { email: 'owner2@directestate.local', password: 'Password123!' },
  buyer: { email: 'buyer@directestate.local', password: 'Password123!' },
  tenant: { email: 'tenant@directestate.local', password: 'Password123!' },
} as const;

interface SeedUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'admin' | 'owner' | 'buyer' | 'tenant';
  city: string;
  password: string;
}

const SEED_USERS: readonly SeedUser[] = [
  {
    id: IDS.admin,
    fullName: 'Ananya Deshmukh (Verification Admin)',
    email: SEED_CREDENTIALS.admin.email,
    phone: '+91-9800000001',
    role: 'admin',
    city: 'Bengaluru',
    password: SEED_CREDENTIALS.admin.password,
  },
  {
    id: IDS.owner1,
    fullName: 'Raghavendra Kulkarni',
    email: SEED_CREDENTIALS.owner1.email,
    phone: '+91-9800000002',
    role: 'owner',
    city: 'Bengaluru',
    password: SEED_CREDENTIALS.owner1.password,
  },
  {
    id: IDS.owner2,
    fullName: 'Meenakshi Iyer',
    email: SEED_CREDENTIALS.owner2.email,
    phone: '+91-9800000003',
    role: 'owner',
    city: 'Pune',
    password: SEED_CREDENTIALS.owner2.password,
  },
  {
    id: IDS.buyer,
    fullName: 'Siddharth Menon',
    email: SEED_CREDENTIALS.buyer.email,
    phone: '+91-9800000004',
    role: 'buyer',
    city: 'Bengaluru',
    password: SEED_CREDENTIALS.buyer.password,
  },
  {
    id: IDS.tenant,
    fullName: 'Kiran Verma (Student)',
    email: SEED_CREDENTIALS.tenant.email,
    phone: '+91-9800000005',
    role: 'tenant',
    city: 'Pune',
    password: SEED_CREDENTIALS.tenant.password,
  },
];

interface SeedReferenceRate {
  city: string;
  area: string;
  propertyCategory: 'residential' | 'land';
  marketRatePerSqft: number;
  govtCircleRatePerSqft: number;
  defaultStampDutyPct: number;
  defaultRegistrationPct: number;
  sourceLabel: string;
}

const SEED_REFERENCE_RATES: readonly SeedReferenceRate[] = [
  // Bengaluru
  {
    city: 'Bengaluru',
    area: 'Whitefield',
    propertyCategory: 'residential',
    marketRatePerSqft: 8600,
    govtCircleRatePerSqft: 5800,
    defaultStampDutyPct: 5.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Platform Market Index & Karnataka IGRS Guidance Q4-2026',
  },
  {
    city: 'Bengaluru',
    area: 'Whitefield',
    propertyCategory: 'land',
    marketRatePerSqft: 6400,
    govtCircleRatePerSqft: 4200,
    defaultStampDutyPct: 5.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Platform Land Index & Karnataka IGRS Guidance Q4-2026',
  },
  {
    city: 'Bengaluru',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 8200,
    govtCircleRatePerSqft: 5400,
    defaultStampDutyPct: 5.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Bengaluru City-Wide Platform Benchmark & IGRS Q4-2026',
  },
  {
    city: 'Bengaluru',
    area: 'ALL',
    propertyCategory: 'land',
    marketRatePerSqft: 5900,
    govtCircleRatePerSqft: 3900,
    defaultStampDutyPct: 5.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Bengaluru City-Wide Land Benchmark & IGRS Q4-2026',
  },
  // Pune
  {
    city: 'Pune',
    area: 'Hinjewadi',
    propertyCategory: 'residential',
    marketRatePerSqft: 7200,
    govtCircleRatePerSqft: 4900,
    defaultStampDutyPct: 6.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Platform Market Index & Maharashtra Ready Reckoner Q4-2026',
  },
  {
    city: 'Pune',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 7000,
    govtCircleRatePerSqft: 4700,
    defaultStampDutyPct: 6.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Pune City-Wide Platform Benchmark & Ready Reckoner Q4-2026',
  },
  {
    city: 'Pune',
    area: 'ALL',
    propertyCategory: 'land',
    marketRatePerSqft: 4800,
    govtCircleRatePerSqft: 3100,
    defaultStampDutyPct: 6.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Pune City-Wide Land Benchmark & Ready Reckoner Q4-2026',
  },
  // Hyderabad
  {
    city: 'Hyderabad',
    area: 'Gachibowli',
    propertyCategory: 'residential',
    marketRatePerSqft: 8400,
    govtCircleRatePerSqft: 5100,
    defaultStampDutyPct: 5.5,
    defaultRegistrationPct: 0.5,
    sourceLabel: 'Platform Market Index & Telangana IGRS Circle Rate Q4-2026',
  },
  {
    city: 'Hyderabad',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 7600,
    govtCircleRatePerSqft: 4600,
    defaultStampDutyPct: 5.5,
    defaultRegistrationPct: 0.5,
    sourceLabel: 'Hyderabad City-Wide Platform Benchmark & Telangana IGRS Q4-2026',
  },
  {
    city: 'Hyderabad',
    area: 'ALL',
    propertyCategory: 'land',
    marketRatePerSqft: 5500,
    govtCircleRatePerSqft: 3400,
    defaultStampDutyPct: 5.5,
    defaultRegistrationPct: 0.5,
    sourceLabel: 'Hyderabad City-Wide Land Benchmark & Telangana IGRS Q4-2026',
  },
  // Chennai
  {
    city: 'Chennai',
    area: 'OMR',
    propertyCategory: 'residential',
    marketRatePerSqft: 6800,
    govtCircleRatePerSqft: 4400,
    defaultStampDutyPct: 7.0,
    defaultRegistrationPct: 2.0,
    sourceLabel: 'Platform Market Index & TNREGINET Guideline Value Q4-2026',
  },
  {
    city: 'Chennai',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 6900,
    govtCircleRatePerSqft: 4500,
    defaultStampDutyPct: 7.0,
    defaultRegistrationPct: 2.0,
    sourceLabel: 'Chennai City-Wide Platform Benchmark & TNREGINET Q4-2026',
  },
  {
    city: 'Chennai',
    area: 'ALL',
    propertyCategory: 'land',
    marketRatePerSqft: 5200,
    govtCircleRatePerSqft: 3300,
    defaultStampDutyPct: 7.0,
    defaultRegistrationPct: 2.0,
    sourceLabel: 'Chennai City-Wide Land Benchmark & TNREGINET Q4-2026',
  },
  // Noida
  {
    city: 'Noida',
    area: 'Sector 62',
    propertyCategory: 'residential',
    marketRatePerSqft: 7400,
    govtCircleRatePerSqft: 4800,
    defaultStampDutyPct: 7.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Platform Market Index & UP IGRS Circle Rate Q4-2026',
  },
  {
    city: 'Noida',
    area: 'ALL',
    propertyCategory: 'residential',
    marketRatePerSqft: 7100,
    govtCircleRatePerSqft: 4600,
    defaultStampDutyPct: 7.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Noida City-Wide Platform Benchmark & UP IGRS Q4-2026',
  },
  {
    city: 'Noida',
    area: 'ALL',
    propertyCategory: 'land',
    marketRatePerSqft: 5600,
    govtCircleRatePerSqft: 3700,
    defaultStampDutyPct: 7.0,
    defaultRegistrationPct: 1.0,
    sourceLabel: 'Noida City-Wide Land Benchmark & UP IGRS Q4-2026',
  },
];

export function assertDemoSeedAllowed(
  nodeEnv: string = env.nodeEnv,
  allowProdSeed: boolean = env.allowProdSeed,
): void {
  if (nodeEnv === 'production' && !allowProdSeed) {
    throw new Error(
      'Refusing to seed demo credentials when NODE_ENV=production unless ALLOW_PROD_SEED=true.',
    );
  }
}

async function upsertReferenceRates(
  executor: Pool | PoolClient,
  updatedBy: string | null,
): Promise<void> {
  for (const rate of SEED_REFERENCE_RATES) {
    await executor.query(
      `
      INSERT INTO reference_rates (
        city, area, property_category,
        market_rate_per_sqft, govt_circle_rate_per_sqft,
        default_stamp_duty_pct, default_registration_pct,
        source_label, updated_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (city, area, property_category) DO UPDATE SET
        market_rate_per_sqft = EXCLUDED.market_rate_per_sqft,
        govt_circle_rate_per_sqft = EXCLUDED.govt_circle_rate_per_sqft,
        default_stamp_duty_pct = EXCLUDED.default_stamp_duty_pct,
        default_registration_pct = EXCLUDED.default_registration_pct,
        source_label = EXCLUDED.source_label,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()
      `,
      [
        rate.city,
        rate.area,
        rate.propertyCategory,
        rate.marketRatePerSqft,
        rate.govtCircleRatePerSqft,
        rate.defaultStampDutyPct,
        rate.defaultRegistrationPct,
        rate.sourceLabel,
        updatedBy,
      ],
    );
  }
}

export async function seedReferenceRatesOnly(
  targetPool: Pool = pool,
): Promise<void> {
  await withTransaction(async (client) => {
    await upsertReferenceRates(client, null);
  }, targetPool);
}

export interface SeedOptions {
  nodeEnv?: string;
  allowProdSeed?: boolean;
}

export async function seedDatabase(
  targetPool: Pool = pool,
  options?: SeedOptions,
): Promise<void> {
  assertDemoSeedAllowed(
    options?.nodeEnv ?? env.nodeEnv,
    options?.allowProdSeed ?? env.allowProdSeed,
  );

  await withTransaction(async (client) => {
    const userIdByRoleKey: Record<string, string> = {};

    for (const u of SEED_USERS) {
      const passwordHash = hashPassword(u.password);
      const res = await client.query<{ id: string }>(
        `
        INSERT INTO users (
          id, full_name, email, phone, password_hash, role, is_broker, city,
          auth_provider, email_verified
        )
        VALUES ($1, $2, $3, $4, $5, $6::user_role, FALSE, $7, 'local', TRUE)
        ON CONFLICT (email) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          phone = EXCLUDED.phone,
          city = EXCLUDED.city,
          auth_provider = 'local',
          email_verified = TRUE
        RETURNING id
        `,
        [u.id, u.fullName, u.email, u.phone, passwordHash, u.role, u.city],
      );
      userIdByRoleKey[u.email] = res.rows[0].id;
    }

    const adminId = userIdByRoleKey[SEED_CREDENTIALS.admin.email];
    const owner1Id = userIdByRoleKey[SEED_CREDENTIALS.owner1.email];
    const owner2Id = userIdByRoleKey[SEED_CREDENTIALS.owner2.email];
    const buyerId = userIdByRoleKey[SEED_CREDENTIALS.buyer.email];
    const tenantId = userIdByRoleKey[SEED_CREDENTIALS.tenant.email];

    await upsertReferenceRates(client, adminId);

    // Seed property_sales (approved, pending, rejected)
    await client.query(
      `
      INSERT INTO property_sales (
        id, owner_id, title, description, city, area, address_line,
        latitude, longitude, property_type, property_category, configuration,
        size_sqft, asking_price, document_number, ownership_proof_type,
        ownership_proof_ref, address_proof_ref, no_broker_attestation,
        verification_status, verified_by, verified_at, rejection_reason, admin_notes
      )
      VALUES
        (
          $1, $6, 'Sunlit 2BHK Apartment in Whitefield',
          'Direct owner sale with clear Khata A title, covered parking, and solar water heater.',
          'Bengaluru', 'Whitefield', 'Plot 14, ITPL Main Road, Whitefield',
          12.9698, 77.7499, '2BHK', 'property', '2BHK',
          1200, 9600000, 'KA-BLR-SALE-2026-001', 'Sale Deed & Khata Extract',
          'KAVERI-DEED-88412', 'BESCOM-ADDR-9912', TRUE,
          'approved', $8, NOW(), NULL, 'Verified against Khata extract.'
        ),
        (
          $2, $7, 'Gated Community 3BHK near Hinjewadi Phase 2',
          'East-facing 3BHK with clear Index II record and zero brokerage.',
          'Pune', 'Hinjewadi', 'Tower C, Megapolis Circle, Hinjewadi',
          18.5913, 73.7389, '3BHK', 'property', '3BHK',
          1550, 11470000, 'MH-PUN-SALE-2026-002', 'Registered Sale Deed (Index II)',
          'IGRMH-IDX2-44319', 'MSEDCL-ADDR-7102', TRUE,
          'approved', $8, NOW(), NULL, 'Approved after Index II check.'
        ),
        (
          $3, $6, 'Corner Residential Plot in Whitefield Extension',
          'BMRDA-approved clear-title residential land ready for construction.',
          'Bengaluru', 'Whitefield', 'Survey 42/3, Whitefield Extension',
          12.9765, 77.7562, 'land', 'land', '2400 sq.ft Residential Plot',
          2400, 13920000, 'KA-BLR-LAND-2026-003', 'EC & Mutation Register (RTC)',
          'BHOOMI-RTC-11092', 'TAX-RECEIPT-3021', TRUE,
          'approved', $8, NOW(), NULL, 'EC verified with zero encumbrance.'
        ),
        (
          $4, $7, '2BHK Ready Flat in Gachibowli (Pending Review)',
          'Owner-listed 2BHK awaiting admin document verification.',
          'Hyderabad', 'Gachibowli', 'Lane 4, Financial District Road, Gachibowli',
          17.4401, 78.3489, '2BHK', 'property', '2BHK',
          1150, 9430000, 'TG-HYD-SALE-2026-004', 'Link Document & Sale Deed',
          'TSIGRS-DEED-55210', 'TSSPDCL-ADDR-4410', TRUE,
          'pending', NULL, NULL, NULL, NULL
        ),
        (
          $5, $6, '1BHK Compact Flat in OMR (Rejected Sample)',
          'Sample rejected listing due to mismatched tax receipt address.',
          'Chennai', 'OMR', 'Block B, Sholinganallur, OMR',
          12.9010, 80.2279, '1BHK', 'property', '1BHK',
          680, 4800000, 'TN-CHN-SALE-2026-005', 'Patta & Chitta',
          'TNREG-PATTA-00912', 'TNEB-ADDR-1188', TRUE,
          'rejected', $8, NOW(), 'Address proof reference does not match owner Patta details.',
          'Please upload updated TNEB bill matching Patta survey number.'
        )
      ON CONFLICT (id) DO NOTHING
      `,
      [
        IDS.saleApproved1,
        IDS.saleApproved2,
        IDS.saleApproved3,
        IDS.salePending1,
        IDS.saleRejected1,
        owner1Id,
        owner2Id,
        adminId,
      ],
    );

    // Seed rental_listings (approved, pending, rejected)
    await client.query(
      `
      INSERT INTO rental_listings (
        id, owner_id, title, description, city, area, address_line, nearby_hub,
        latitude, longitude, room_count, sharing_option, rent_basis, max_occupants,
        monthly_rent, security_deposit, utilities_monthly, mess_included, mess_fee_monthly,
        gender_preference, bachelor_allowed, student_allowed, furnished_status, amenities,
        document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref,
        no_broker_attestation, verification_status, verified_by, verified_at,
        rejection_reason, admin_notes
      )
      VALUES
        (
          $1, $7, 'Budget Double-Sharing Student Room near Hinjewadi IT & Symbiosis',
          'Verified owner-managed 2-bed room with high-speed Wi-Fi, study desks, and zero brokerage.',
          'Pune', 'Hinjewadi', 'Building 7, Phase 1 Road, Hinjewadi', 'Symbiosis & Hinjewadi Phase 1',
          18.5919, 73.7380, 1, 'double', 'per_bed', 2,
          6500, 12000, 1200, FALSE, 3000,
          'boys', TRUE, TRUE, 'fully_furnished',
          ARRAY['Wi-Fi', 'Study Desk', 'RO Water', '24x7 Power Backup'],
          'MH-PUN-RENT-2026-101', 'Property Tax Receipt & Electricity Bill',
          'PMC-TAX-77812', 'MSEDCL-RENT-7781', TRUE,
          'approved', $8, NOW(), NULL, 'Verified owner residence & tax receipt.'
        ),
        (
          $2, $6, '2-Room Shared Bachelor Flat near Whitefield Tech Corridor',
          'Calm 2-room apartment ideal for 2 or 3 working bachelors/students sharing equally.',
          'Bengaluru', 'Whitefield', '2nd Cross, Brookefield, Whitefield', 'ITPL & CMRIT',
          12.9660, 77.7160, 2, 'shared_flat', 'per_room', 3,
          18000, 36000, 2400, FALSE, 0,
          'any', TRUE, TRUE, 'semi_furnished',
          ARRAY['Wi-Fi', 'Geyser', 'Washing Machine', 'Two-Wheeler Parking'],
          'KA-BLR-RENT-2026-102', 'Khata Extract & BESCOM Bill',
          'BBMP-KHATA-33910', 'BESCOM-RENT-2214', TRUE,
          'approved', $8, NOW(), NULL, 'Ownership & utility bill verified.'
        ),
        (
          $3, $7, 'Girls Triple-Sharing PG-Style Room with Mess near Noida Sector 62',
          'Includes homely tiffin/mess, CCTV, and walking distance to JIIT & Metro.',
          'Noida', 'Sector 62', 'C-48, Institutional Area, Sector 62', 'JIIT & Sector 62 Metro',
          28.6279, 77.3649, 1, 'triple', 'per_bed', 3,
          7500, 7500, 500, TRUE, 0,
          'girls', TRUE, TRUE, 'fully_furnished',
          ARRAY['Mess Included', 'Wi-Fi', 'AC', 'CCTV', 'Laundry'],
          'UP-NOI-RENT-2026-103', 'Allotment Deed & UPPCL Bill',
          'NOIDA-ALLOT-62041', 'UPPCL-RENT-6204', TRUE,
          'approved', $8, NOW(), NULL, 'Verified allotment deed.'
        ),
        (
          $4, $6, 'Single Studio Room near Gachibowli IIIT (Pending Review)',
          'Newly listed single room for students awaiting admin approval.',
          'Hyderabad', 'Gachibowli', 'Indira Nagar Lane 2, Gachibowli', 'IIIT Hyderabad',
          17.4450, 78.3498, 1, 'single', 'per_room', 1,
          11500, 20000, 1000, FALSE, 2800,
          'any', TRUE, TRUE, 'semi_furnished',
          ARRAY['Wi-Fi', 'Study Table', 'RO Water'],
          'TG-HYD-RENT-2026-104', 'GHMC Property Tax Receipt',
          'GHMC-TAX-91204', 'TSSPDCL-RENT-9120', TRUE,
          'pending', NULL, NULL, NULL, NULL
        ),
        (
          $5, $7, 'Unverified Shared Room in OMR (Rejected Sample)',
          'Rejected sample missing clear ownership document reference.',
          'Chennai', 'OMR', 'Navalur Main Road, OMR', 'Sathyabama University',
          12.8456, 80.2265, 2, 'double', 'per_bed', 2,
          5500, 10000, 800, FALSE, 2500,
          'boys', TRUE, TRUE, 'unfurnished',
          ARRAY['Fan', 'Cupboard'],
          'TN-CHN-RENT-2026-105', 'Rental Agreement',
          'UNVERIFIED-DOC-001', 'TNEB-RENT-0001', TRUE,
          'rejected', $8, NOW(), 'Sub-lease rental agreement is not accepted; direct ownership proof required.',
          'Owner proof required.'
        )
      ON CONFLICT (id) DO NOTHING
      `,
      [
        IDS.rentalApproved1,
        IDS.rentalApproved2,
        IDS.rentalApproved3,
        IDS.rentalPending1,
        IDS.rentalRejected1,
        owner1Id,
        owner2Id,
        adminId,
      ],
    );

    // Seed admin_audit_logs
    await client.query(
      `
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, notes)
      VALUES
        ($1, $5, 'approve_sale', 'property_sale', $6, 'Verified Khata & Sale Deed'),
        ($2, $5, 'approve_sale', 'property_sale', $7, 'Verified Index II record'),
        ($3, $5, 'reject_sale', 'property_sale', $8, 'Address proof mismatch'),
        ($4, $5, 'approve_rental', 'rental_listing', $9, 'Verified ownership & tax receipt')
      ON CONFLICT (id) DO NOTHING
      `,
      [
        IDS.audit1,
        IDS.audit2,
        IDS.audit3,
        IDS.audit4,
        adminId,
        IDS.saleApproved1,
        IDS.saleApproved2,
        IDS.saleRejected1,
        IDS.rentalApproved1,
      ],
    );

    // Seed sample direct inquiries on approved listings
    await client.query(
      `
      INSERT INTO inquiries (
        id, listing_kind, sale_id, rental_id, requester_id, owner_id,
        inquiry_type, preferred_visit_date, preferred_visit_slot, visit_mode,
        occupant_count, message, status
      )
      VALUES
        (
          $1, 'sale', $3, NULL, $5, $7,
          'visit_request', CURRENT_DATE + INTERVAL '3 days', '11:00 AM - 12:00 PM', 'in_person',
          NULL, 'Interested in inspecting the Whitefield 2BHK and reviewing Khata papers directly.', 'scheduled'
        ),
        (
          $2, 'rental', NULL, $4, $6, $8,
          'inquiry', NULL, NULL, NULL,
          2, 'Hello, my classmate and I are joining Symbiosis next month. Are two beds available?', 'open'
        )
      ON CONFLICT (id) DO NOTHING
      `,
      [
        IDS.inquirySale1,
        IDS.inquiryRental1,
        IDS.saleApproved1,
        IDS.rentalApproved1,
        buyerId,
        tenantId,
        owner1Id,
        owner2Id,
      ],
    );
  }, targetPool);
}

const isCliEntrypoint =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCliEntrypoint) {
  seedDatabase(pool)
    .then(async () => {
      console.log('Database seeded successfully.');
      await closePool(pool);
    })
    .catch(async (err) => {
      console.error('Database seed failed:', err);
      await closePool(pool).catch(() => undefined);
      process.exit(1);
    });
}
