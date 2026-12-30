import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolClient } from 'pg';
import { env } from '../../server/src/config/env.ts';
import { runMigrations } from '../../server/src/db/migrate.ts';
import { closePool, createPool } from '../../server/src/db/pool.ts';
import { SEED_CREDENTIALS, seedDatabase, seedReferenceRatesOnly } from '../../server/src/db/seed.ts';

const TEST_DB_ADVISORY_LOCK_KEY = 987654321;

let testPool: Pool;
let lockClient: PoolClient | undefined;

async function getPgErrorCode(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
    return undefined;
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err) {
      return String((err as { code: unknown }).code);
    }
    throw err;
  }
}

describe('PostgreSQL schema, migrations, seed, and anti-broker DB invariants', () => {
  before(async () => {
    testPool = createPool(env.testDatabaseUrl);
    const dbCheck = await testPool.query<{ current_database: string }>(
      'SELECT current_database()',
    );
    const dbName = dbCheck.rows[0]?.current_database ?? '';
    assert.ok(
      dbName.endsWith('_test'),
      `Refusing to reset non-test database: ${dbName}`,
    );
    lockClient = await testPool.connect();
    await lockClient.query('SELECT pg_advisory_lock($1)', [TEST_DB_ADVISORY_LOCK_KEY]);
    await testPool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  });

  after(async () => {
    if (lockClient) {
      await lockClient
        .query('SELECT pg_advisory_unlock($1)', [TEST_DB_ADVISORY_LOCK_KEY])
        .catch(() => undefined);
      lockClient.release();
      lockClient = undefined;
    }
    if (testPool) {
      await testPool.end();
    }
    await closePool();
  });

  it('runs migrations idempotently and creates all 12 required tables', async () => {
    const first = await runMigrations(testPool);
    assert.deepEqual(first, [
      '001_init_schema.sql',
      '002_visit_mode_walkthrough.sql',
      '003_upgrade_schema.sql',
    ]);

    const second = await runMigrations(testPool);
    assert.deepEqual(second, []);

    const migRows = await testPool.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations ORDER BY filename',
    );
    assert.equal(migRows.rows.length, 3);
    assert.deepEqual(
      migRows.rows.map((r) => r.filename),
      [
        '001_init_schema.sql',
        '002_visit_mode_walkthrough.sql',
        '003_upgrade_schema.sql',
      ],
    );

    const tablesRes = await testPool.query<{ tablename: string }>(
      `
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename
      `,
    );
    const tableNames = tablesRes.rows.map((r) => r.tablename);
    assert.deepEqual(tableNames, [
      'admin_audit_logs',
      'auth_action_tokens',
      'inquiries',
      'listing_media',
      'notifications',
      'property_sales',
      'reference_rates',
      'refresh_tokens',
      'rental_listings',
      'schema_migrations',
      'users',
      'verification_checks',
    ]);
  });

  it('seeds database idempotently across all 5 cities and expected roles', async () => {
    await seedDatabase(testPool);
    const firstCounts = await testPool.query<{
      users_count: string;
      sales_count: string;
      rentals_count: string;
      rates_count: string;
      inquiries_count: string;
      audits_count: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM users) AS users_count,
        (SELECT COUNT(*) FROM property_sales) AS sales_count,
        (SELECT COUNT(*) FROM rental_listings) AS rentals_count,
        (SELECT COUNT(*) FROM reference_rates) AS rates_count,
        (SELECT COUNT(*) FROM inquiries) AS inquiries_count,
        (SELECT COUNT(*) FROM admin_audit_logs) AS audits_count
    `);

    await seedDatabase(testPool);
    const secondCounts = await testPool.query<{
      users_count: string;
      sales_count: string;
      rentals_count: string;
      rates_count: string;
      inquiries_count: string;
      audits_count: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM users) AS users_count,
        (SELECT COUNT(*) FROM property_sales) AS sales_count,
        (SELECT COUNT(*) FROM rental_listings) AS rentals_count,
        (SELECT COUNT(*) FROM reference_rates) AS rates_count,
        (SELECT COUNT(*) FROM inquiries) AS inquiries_count,
        (SELECT COUNT(*) FROM admin_audit_logs) AS audits_count
    `);

    assert.deepEqual(secondCounts.rows[0], firstCounts.rows[0]);

    const usersRes = await testPool.query<{
      email: string;
      role: string;
      is_broker: boolean;
    }>('SELECT email, role::text AS role, is_broker FROM users');
    assert.equal(usersRes.rows.length, 5);
    assert.ok(usersRes.rows.every((u) => u.is_broker === false));
    assert.ok(usersRes.rows.some((u) => u.email === SEED_CREDENTIALS.admin.email && u.role === 'admin'));
    assert.ok(usersRes.rows.some((u) => u.email === SEED_CREDENTIALS.owner1.email && u.role === 'owner'));
    assert.ok(usersRes.rows.some((u) => u.email === SEED_CREDENTIALS.buyer.email && u.role === 'buyer'));
    assert.ok(usersRes.rows.some((u) => u.email === SEED_CREDENTIALS.tenant.email && u.role === 'tenant'));

    const citiesRes = await testPool.query<{ city: string }>(
      'SELECT DISTINCT city FROM reference_rates ORDER BY city',
    );
    assert.deepEqual(
      citiesRes.rows.map((r) => r.city),
      ['Bengaluru', 'Chennai', 'Hyderabad', 'Noida', 'Pune'],
    );

    const allFallbackRes = await testPool.query<{ count: string }>(
      "SELECT COUNT(*) AS count FROM reference_rates WHERE area = 'ALL'",
    );
    assert.equal(Number(allFallbackRes.rows[0]?.count), 10);
  });

  it('enforces zero-broker constraints at database level', async () => {
    const isBrokerViolation = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO users (full_name, email, phone, password_hash, role, is_broker)
         VALUES ('Bad User', 'bad-broker-flag@directestate.local', '9999999999', 'hash', 'owner', TRUE)`,
      ),
    );
    assert.equal(isBrokerViolation, '23514');

    const brokerRoleViolation = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO users (full_name, email, phone, password_hash, role)
         VALUES ('Broker Role', 'broker-role@directestate.local', '9999999998', 'hash', 'broker')`,
      ),
    );
    assert.equal(brokerRoleViolation, '22P02');

    const ownerRow = await testPool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [SEED_CREDENTIALS.owner1.email],
    );
    const ownerId = ownerRow.rows[0]?.id;
    assert.ok(ownerId);

    const saleAttestationViolation = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO property_sales (
          owner_id, title, description, city, area, address_line,
          property_type, property_category, configuration, size_sqft, asking_price,
          document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref,
          no_broker_attestation
        ) VALUES (
          $1, 'Test', 'Desc', 'Bengaluru', 'Whitefield', 'Addr',
          '2BHK', 'property', '2BHK', 1000, 5000000,
          'DOC-1', 'Deed', 'REF-1', 'ADDR-1', FALSE
        )`,
        [ownerId],
      ),
    );
    assert.equal(saleAttestationViolation, '23514');

    const rentalAttestationViolation = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO rental_listings (
          owner_id, title, description, city, area, address_line,
          room_count, sharing_option, rent_basis, max_occupants, monthly_rent,
          document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref,
          no_broker_attestation
        ) VALUES (
          $1, 'Test Room', 'Desc', 'Pune', 'Hinjewadi', 'Addr',
          1, 'double', 'per_bed', 2, 6000,
          'DOC-2', 'Tax', 'REF-2', 'ADDR-2', FALSE
        )`,
        [ownerId],
      ),
    );
    assert.equal(rentalAttestationViolation, '23514');
  });

  it('defaults newly inserted sales & rentals to pending and computes price_per_sqft', async () => {
    const ownerRow = await testPool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [SEED_CREDENTIALS.owner1.email],
    );
    const ownerId = ownerRow.rows[0]?.id;
    assert.ok(ownerId);

    const insertedSale = await testPool.query<{
      verification_status: string;
      price_per_sqft: string;
    }>(
      `INSERT INTO property_sales (
        owner_id, title, description, city, area, address_line,
        property_type, property_category, configuration, size_sqft, asking_price,
        document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref,
        no_broker_attestation
      ) VALUES (
        $1, 'Fresh Pending Flat', 'Direct flat', 'Bengaluru', 'Yelahanka', 'Road 1',
        '2BHK', 'property', '2BHK', 1250, 10000000,
        'DOC-FRESH-1', 'Sale Deed', 'DEED-FRESH-1', 'ADDR-FRESH-1', TRUE
      ) RETURNING verification_status::text AS verification_status, price_per_sqft::text AS price_per_sqft`,
      [ownerId],
    );
    assert.equal(insertedSale.rows[0]?.verification_status, 'pending');
    assert.equal(Number(insertedSale.rows[0]?.price_per_sqft), 8000);

    const insertedRental = await testPool.query<{ verification_status: string }>(
      `INSERT INTO rental_listings (
        owner_id, title, description, city, area, address_line,
        room_count, sharing_option, rent_basis, max_occupants, monthly_rent,
        document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref,
        no_broker_attestation
      ) VALUES (
        $1, 'Fresh Pending Room', 'Student room', 'Pune', 'Wakad', 'Lane 5',
        1, 'single', 'per_room', 1, 9500,
        'DOC-FRESH-2', 'Tax Receipt', 'TAX-FRESH-2', 'ADDR-FRESH-2', TRUE
      ) RETURNING verification_status::text AS verification_status`,
      [ownerId],
    );
    assert.equal(insertedRental.rows[0]?.verification_status, 'pending');
  });

  it('enforces inquiry self-deal and XOR listing target constraints', async () => {
    const ownerRow = await testPool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [SEED_CREDENTIALS.owner1.email],
    );
    const buyerRow = await testPool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [SEED_CREDENTIALS.buyer.email],
    );
    const saleRow = await testPool.query<{ id: string }>(
      "SELECT id FROM property_sales WHERE verification_status = 'approved' LIMIT 1",
    );
    const rentalRow = await testPool.query<{ id: string }>(
      "SELECT id FROM rental_listings WHERE verification_status = 'approved' LIMIT 1",
    );

    const ownerId = ownerRow.rows[0]?.id;
    const buyerId = buyerRow.rows[0]?.id;
    const saleId = saleRow.rows[0]?.id;
    const rentalId = rentalRow.rows[0]?.id;
    assert.ok(ownerId && buyerId && saleId && rentalId);

    const selfDealCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO inquiries (listing_kind, sale_id, rental_id, requester_id, owner_id, message)
         VALUES ('sale', $1, NULL, $2, $2, 'Self inquiry')`,
        [saleId, ownerId],
      ),
    );
    assert.equal(selfDealCode, '23514');

    const bothSetCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO inquiries (listing_kind, sale_id, rental_id, requester_id, owner_id, message)
         VALUES ('sale', $1, $2, $3, $4, 'Invalid both IDs')`,
        [saleId, rentalId, buyerId, ownerId],
      ),
    );
    assert.equal(bothSetCode, '23514');

    const bothNullCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO inquiries (listing_kind, sale_id, rental_id, requester_id, owner_id, message)
         VALUES ('sale', NULL, NULL, $1, $2, 'Invalid null IDs')`,
        [buyerId, ownerId],
      ),
    );
    assert.equal(bothNullCode, '23514');
  });

  it('contains zero references to locked server.pgdata or server.log in runtime config and SQL/seed files', () => {
    assert.ok(!env.databaseUrl.toLowerCase().includes('.pgdata'));
    assert.ok(!env.testDatabaseUrl.toLowerCase().includes('.pgdata'));
    assert.ok(!env.activeDatabaseUrl.toLowerCase().includes('.pgdata'));

    const rootDir = path.resolve(import.meta.dirname, '../..');
    const filesToInspect = [
      'package.json',
      '.env.example',
      'tsconfig.json',
      'tsconfig.server.json',
      'vite.config.ts',
      'server/src/db/migrations/001_init_schema.sql',
      'server/src/db/migrations/002_visit_mode_walkthrough.sql',
      'server/src/db/migrations/003_upgrade_schema.sql',
      'server/src/db/migrate.ts',
      'server/src/db/seed.ts',
    ];

    for (const relPath of filesToInspect) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8').toLowerCase();
      assert.ok(
        !content.includes('server.log') && !content.includes('.pgdata'),
        `Unexpected reference to locked pgdata/server.log in ${relPath}`,
      );
    }
  });

  it('supports 003 schema features (nullable OAuth fields, new tables) and production seed gating', async () => {
    await assert.rejects(
      () => seedDatabase(testPool, { nodeEnv: 'production', allowProdSeed: false }),
      /NODE_ENV=production/,
    );
    await seedReferenceRatesOnly(testPool);

    const oauthUser = await testPool.query<{ id: string; phone: string | null }>(
      `INSERT INTO users (
         full_name, email, phone, password_hash, role, is_broker,
         auth_provider, supabase_user_id, email_verified
       ) VALUES (
         'OAuth DB Test User', 'oauth-db-test@directestate.local', NULL, NULL, 'buyer', FALSE,
         'supabase_google', 'sub-oauth-db-1', TRUE
       ) RETURNING id, phone`,
    );
    const oauthUserId = oauthUser.rows[0]?.id;
    assert.ok(oauthUserId);
    assert.equal(oauthUser.rows[0]?.phone, null);

    const oauthBrokerViolation = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO users (
           full_name, email, phone, password_hash, role, is_broker,
           auth_provider, supabase_user_id, email_verified
         ) VALUES (
           'OAuth Broker', 'oauth-broker@directestate.local', NULL, NULL, 'owner', TRUE,
           'supabase_google', 'sub-oauth-broker', TRUE
         )`,
      ),
    );
    assert.equal(oauthBrokerViolation, '23514');

    const preUpload = await testPool.query<{ id: string }>(
      `INSERT INTO listing_media (
         listing_kind, listing_id, owner_id, media_type, storage_provider,
         bucket, object_path, mime_type, size_bytes, original_name
       ) VALUES (
         NULL, NULL, $1, 'photo', 'local',
         'local', 'uploads/test.png', 'image/png', 1024, 'test.png'
       ) RETURNING id`,
      [oauthUserId],
    );
    assert.ok(preUpload.rows[0]?.id);

    const badMediaTarget = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO listing_media (
           listing_kind, listing_id, owner_id, media_type, storage_provider,
           bucket, object_path, mime_type, size_bytes, original_name
         ) VALUES (
           'sale', NULL, $1, 'photo', 'local',
           'local', 'uploads/bad.png', 'image/png', 512, 'bad.png'
         )`,
        [oauthUserId],
      ),
    );
    assert.equal(badMediaTarget, '23514');

    const badScoreCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO verification_checks (
           listing_kind, listing_id, provider, status, score, summary
         ) VALUES (
           'sale', $1, 'mock_sandbox', 'passed', 120, 'Out of range score'
         )`,
        [oauthUserId],
      ),
    );
    assert.equal(badScoreCode, '23514');

    const badCategoryCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO notifications (
           user_id, category, title, message
         ) VALUES (
           $1, 'invalid_category', 'Title', 'Body'
         )`,
        [oauthUserId],
      ),
    );
    assert.equal(badCategoryCode, '23514');
  });

  it('enforces uq_users_supabase_user_id partial uniqueness, token table constraints/cascades, and 002 visit_mode check', async () => {
    // Multiple local users with NULL supabase_user_id must be allowed
    const local1 = await testPool.query<{ id: string }>(
      `INSERT INTO users (
         full_name, email, phone, password_hash, role, is_broker,
         auth_provider, supabase_user_id, email_verified
       ) VALUES (
         'Null Sub 1', 'null-sub-1@directestate.local', '+91-9000000001', 'hash1', 'buyer', FALSE,
         'local', NULL, FALSE
       ) RETURNING id`,
    );
    const local2 = await testPool.query<{ id: string }>(
      `INSERT INTO users (
         full_name, email, phone, password_hash, role, is_broker,
         auth_provider, supabase_user_id, email_verified
       ) VALUES (
         'Null Sub 2', 'null-sub-2@directestate.local', '+91-9000000002', 'hash2', 'tenant', FALSE,
         'local', NULL, FALSE
       ) RETURNING id`,
    );
    const localUserId = local1.rows[0]?.id;
    assert.ok(localUserId && local2.rows[0]?.id);

    // Duplicate non-null supabase_user_id must be rejected with 23505
    const dupSupabaseSubCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO users (
           full_name, email, phone, password_hash, role, is_broker,
           auth_provider, supabase_user_id, email_verified
         ) VALUES (
           'Dup Sub', 'dup-sub@directestate.local', NULL, NULL, 'buyer', FALSE,
           'supabase_google', 'sub-oauth-db-1', TRUE
         )`,
      ),
    );
    assert.equal(dupSupabaseSubCode, '23505');

    // refresh_tokens: unique token_hash and ON DELETE CASCADE
    await testPool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, 'refresh-hash-unique-1', NOW() + INTERVAL '7 days')`,
      [localUserId],
    );
    const dupRefreshCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
         VALUES ($1, 'refresh-hash-unique-1', NOW() + INTERVAL '7 days')`,
        [localUserId],
      ),
    );
    assert.equal(dupRefreshCode, '23505');

    // auth_action_tokens: purpose CHECK, unique token_hash, and ON DELETE CASCADE
    await testPool.query(
      `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'password_reset', 'action-hash-unique-1', NOW() + INTERVAL '1 hour')`,
      [localUserId],
    );
    const dupActionCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ($1, 'email_verify', 'action-hash-unique-1', NOW() + INTERVAL '1 hour')`,
        [localUserId],
      ),
    );
    assert.equal(dupActionCode, '23505');

    const badPurposeCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ($1, 'magic_login', 'action-hash-bad-purpose', NOW() + INTERVAL '1 hour')`,
        [localUserId],
      ),
    );
    assert.equal(badPurposeCode, '23514');

    // Deleting user cascades to refresh_tokens and auth_action_tokens
    await testPool.query('DELETE FROM users WHERE id = $1', [localUserId]);
    const refreshRemaining = await testPool.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM refresh_tokens WHERE user_id = $1',
      [localUserId],
    );
    const actionRemaining = await testPool.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM auth_action_tokens WHERE user_id = $1',
      [localUserId],
    );
    assert.equal(Number(refreshRemaining.rows[0]?.count), 0);
    assert.equal(Number(actionRemaining.rows[0]?.count), 0);

    // 002_visit_mode_walkthrough.sql: video_walkthrough accepted, invalid visit_mode rejected
    const ownerRow = await testPool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [SEED_CREDENTIALS.owner1.email],
    );
    const buyerRow = await testPool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [SEED_CREDENTIALS.buyer.email],
    );
    const saleRow = await testPool.query<{ id: string }>(
      "SELECT id FROM property_sales WHERE verification_status = 'approved' LIMIT 1",
    );
    const ownerId = ownerRow.rows[0]?.id;
    const buyerId = buyerRow.rows[0]?.id;
    const saleId = saleRow.rows[0]?.id;
    assert.ok(ownerId && buyerId && saleId);

    const walkthroughRes = await testPool.query<{ id: string; visit_mode: string }>(
      `INSERT INTO inquiries (
         listing_kind, sale_id, rental_id, requester_id, owner_id,
         inquiry_type, visit_mode, message
       ) VALUES (
         'sale', $1, NULL, $2, $3,
         'visit_request', 'video_walkthrough', 'Requesting live video walkthrough'
       ) RETURNING id, visit_mode`,
      [saleId, buyerId, ownerId],
    );
    assert.equal(walkthroughRes.rows[0]?.visit_mode, 'video_walkthrough');

    const badVisitModeCode = await getPgErrorCode(() =>
      testPool.query(
        `INSERT INTO inquiries (
           listing_kind, sale_id, rental_id, requester_id, owner_id,
           inquiry_type, visit_mode, message
         ) VALUES (
           'sale', $1, NULL, $2, $3,
           'visit_request', 'drone_tour', 'Invalid mode'
         )`,
        [saleId, buyerId, ownerId],
      ),
    );
    assert.equal(badVisitModeCode, '23514');
  });
});
