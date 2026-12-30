import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { env, resolveAuthSecret } from '../../server/src/config/env.ts';
import { resolvePoolSsl } from '../../server/src/db/pool.ts';
import { assertDemoSeedAllowed } from '../../server/src/db/seed.ts';
import { mapUserPublic } from '../../server/src/services/mappers.ts';
import { signAuthToken, verifyAuthToken } from '../../server/src/utils/jwt.ts';
import { hashPassword, verifyPassword } from '../../server/src/utils/password.ts';

describe('M1 security & production configuration helpers', () => {
  it('resolveAuthSecret fails fast in production for missing, short, or placeholder secrets', () => {
    assert.throws(() => resolveAuthSecret('production', undefined), /AUTH_SECRET is required/);
    assert.throws(() => resolveAuthSecret('production', '   '), /AUTH_SECRET is required/);
    assert.throws(() => resolveAuthSecret('production', 'too-short-secret'), /at least 32/);
    assert.throws(
      () => resolveAuthSecret('production', 'directestate-dev-fallback-secret-change-me'),
      /default or placeholder/,
    );
    assert.throws(
      () => resolveAuthSecret('production', 'replace-with-32-plus-char-random-secret'),
      /default or placeholder/,
    );

    const validSecret = 'a-very-strong-production-secret-key-with-48-characters!';
    assert.equal(resolveAuthSecret('production', validSecret), validSecret);
  });

  it('resolveAuthSecret allows dev/test fallback when AUTH_SECRET is omitted', () => {
    const devFallback = resolveAuthSecret('development', undefined);
    assert.ok(devFallback.length >= 32);
    assert.equal(resolveAuthSecret('test', ''), devFallback);
    assert.equal(resolveAuthSecret('test', 'custom-test-secret'), 'custom-test-secret');
  });

  it('resolvePoolSsl enables SSL only for hosted/SSL-required connections unless disabled', () => {
    assert.equal(resolvePoolSsl('postgresql://postgres:postgres@127.0.0.1:5432/directestate', ''), undefined);
    assert.equal(resolvePoolSsl('postgresql://postgres:postgres@localhost:5432/directestate_test', ''), undefined);
    assert.deepEqual(
      resolvePoolSsl('postgresql://user:pass@db.example.supabase.co:5432/postgres', ''),
      { rejectUnauthorized: false },
    );
    assert.deepEqual(
      resolvePoolSsl('postgresql://user:pass@pg.internal:5432/app?sslmode=require', ''),
      { rejectUnauthorized: false },
    );
    assert.deepEqual(
      resolvePoolSsl('postgresql://postgres:postgres@127.0.0.1:5432/directestate', 'true'),
      { rejectUnauthorized: false },
    );
    assert.equal(
      resolvePoolSsl('postgresql://user:pass@db.example.supabase.co:5432/postgres', 'false'),
      undefined,
    );
  });

  it('assertDemoSeedAllowed blocks demo seeding in production unless explicitly allowed', () => {
    assert.throws(() => assertDemoSeedAllowed('production', false), /NODE_ENV=production/);
    assert.doesNotThrow(() => assertDemoSeedAllowed('production', true));
    assert.doesNotThrow(() => assertDemoSeedAllowed('development', false));
    assert.doesNotThrow(() => assertDemoSeedAllowed('test', false));
  });

  it('mapUserPublic preserves null phone and maps OAuth/verification fields safely', () => {
    const mapped = mapUserPublic({
      id: 'u-1',
      full_name: 'Google User',
      email: 'g@example.com',
      phone: null,
      role: 'buyer',
      is_broker: false,
      city: null,
      auth_provider: 'supabase_google',
      avatar_url: 'https://example.com/avatar.png',
      email_verified: true,
      created_at: '2026-12-30T10:00:00.000Z',
    });

    assert.equal(mapped.phone, null);
    assert.equal(mapped.authProvider, 'supabase_google');
    assert.equal(mapped.avatarUrl, 'https://example.com/avatar.png');
    assert.equal(mapped.emailVerified, true);
    assert.equal(mapped.isBroker, false);
  });

  it('signAuthToken and verifyAuthToken support round-trip and reject tampered, malformed, or expired tokens', () => {
    const token = signAuthToken({
      id: 'user-jwt-1',
      role: 'owner',
      email: 'owner-jwt@directestate.local',
    });
    const verified = verifyAuthToken(token);
    assert.ok(verified);
    assert.equal(verified.sub, 'user-jwt-1');
    assert.equal(verified.role, 'owner');
    assert.equal(verified.email, 'owner-jwt@directestate.local');
    assert.ok(verified.exp > verified.iat);

    // Tampered signature
    const parts = token.split('.');
    assert.equal(parts.length, 3);
    const lastChar = parts[2].slice(-1);
    const flippedLast = lastChar === 'a' ? 'b' : 'a';
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${flippedLast}`;
    assert.equal(verifyAuthToken(tampered), null);

    // Malformed tokens
    assert.equal(verifyAuthToken('not-a-jwt'), null);
    assert.equal(verifyAuthToken('only.two'), null);
    assert.equal(verifyAuthToken('a.b.c.d'), null);
    assert.equal(verifyAuthToken('..'), null);

    // Expired token signed with the real secret
    const expiredHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredPayload = Buffer.from(
      JSON.stringify({
        sub: 'user-jwt-1',
        role: 'owner',
        email: 'owner-jwt@directestate.local',
        iat: nowSec - 120,
        exp: nowSec - 10,
      }),
    ).toString('base64url');
    const expiredSig = crypto
      .createHmac('sha256', env.authSecret)
      .update(`${expiredHeader}.${expiredPayload}`)
      .digest('base64url');
    assert.equal(verifyAuthToken(`${expiredHeader}.${expiredPayload}.${expiredSig}`), null);
  });

  it('hashPassword and verifyPassword validate hashes, reject empty passwords, and handle malformed hashes', () => {
    assert.throws(() => hashPassword(''), /must not be empty/);

    const hash = hashPassword('DirectEstate#2026');
    assert.ok(hash.includes(':'));
    assert.equal(verifyPassword('DirectEstate#2026', hash), true);
    assert.equal(verifyPassword('WrongPassword#2026', hash), false);

    assert.equal(verifyPassword('DirectEstate#2026', 'malformed-without-colon'), false);
    assert.equal(verifyPassword('DirectEstate#2026', ':missing-salt'), false);
    assert.equal(verifyPassword('DirectEstate#2026', 'salt-only:'), false);
    assert.equal(verifyPassword('DirectEstate#2026', 'abcd:0011'), false);
  });
});
