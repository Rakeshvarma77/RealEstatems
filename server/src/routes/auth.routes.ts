import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { UserPublic } from '../../../shared/types.ts';
import { env } from '../config/env.ts';
import { query, withTransaction } from '../db/pool.ts';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  requireAuth,
} from '../middleware/auth.ts';
import { mapUserPublic } from '../services/mappers.ts';
import {
  isSupabaseConfigured,
  verifySupabaseAccessToken,
} from '../services/supabase.ts';
import { signAuthToken } from '../utils/jwt.ts';
import { hashPassword, verifyPassword } from '../utils/password.ts';

const router = Router();

const ALLOWED_ROLES = new Set(['buyer', 'tenant', 'owner']);
const FORBIDDEN_BROKER_ROLES = new Set(['broker', 'agent', 'realtor']);

const ACCESS_COOKIE_MAX_AGE_MS = 15 * 60 * 1000;
const REFRESH_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;

const USER_SELECT_COLUMNS =
  'id, full_name, email, phone, role, is_broker, city, auth_provider, avatar_url, email_verified, created_at';

function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function isEmailDeliveryConfigured(): boolean {
  if (env.emailProvider === 'resend' && env.resendApiKey) {
    return true;
  }
  if (env.emailProvider === 'smtp' && env.smtpHost) {
    return true;
  }
  return false;
}

function shouldExposeDebugToken(): boolean {
  if (env.nodeEnv === 'production') {
    return false;
  }
  return env.nodeEnv === 'test' || !isEmailDeliveryConfigured();
}

function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
): void {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: env.cookieSecure,
    maxAge: ACCESS_COOKIE_MAX_AGE_MS,
  });
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
    secure: env.cookieSecure,
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  });
}

function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: env.cookieSecure,
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
    secure: env.cookieSecure,
  });
}

async function issueSession(
  res: Response,
  user: UserPublic,
  client?: PoolClient,
): Promise<string> {
  const rawRefreshToken = generateOpaqueToken();
  const refreshHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE_MS);

  const sql = `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`;
  if (client) {
    await client.query(sql, [user.id, refreshHash, expiresAt]);
  } else {
    await query(sql, [user.id, refreshHash, expiresAt]);
  }

  const accessToken = signAuthToken(user);
  setAuthCookies(res, accessToken, rawRefreshToken);
  return accessToken;
}

function checkBrokerOrAdminRejection(
  raw: Record<string, unknown>,
  res: Response,
  options?: { allowExistingAdmin?: boolean },
): boolean {
  const rawRole =
    typeof raw.role === 'string' ? raw.role.trim().toLowerCase() : '';
  if (
    raw.isBroker === true ||
    raw.is_broker === true ||
    FORBIDDEN_BROKER_ROLES.has(rawRole)
  ) {
    res.status(403).json({
      error: 'Broker and agent accounts are not permitted on DirectEstate.',
    });
    return true;
  }
  if (rawRole === 'admin' && !options?.allowExistingAdmin) {
    res.status(403).json({
      error: 'Admin accounts cannot be self-registered.',
    });
    return true;
  }
  return false;
}

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(200),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(30),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.string().trim().min(1),
  city: z.string().trim().max(100).optional().nullable(),
  isBroker: z.boolean().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const supabaseSyncSchema = z.object({
  accessToken: z.string().trim().optional().default(''),
  role: z.enum(['buyer', 'tenant', 'owner']).optional(),
  phone: z.string().trim().min(7).max(30).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  devFallbackProfile: z
    .object({
      email: z.string().trim().email().max(200),
      fullName: z.string().trim().min(2).max(120),
      providerId: z.string().trim().min(1).max(200),
      avatarUrl: z.string().trim().url().optional().nullable(),
      emailVerified: z.boolean().optional(),
    })
    .optional(),
});

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(30).optional(),
  city: z.string().trim().max(100).optional().nullable(),
  role: z.enum(['buyer', 'tenant', 'owner']).optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(200),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, 'Valid reset token is required'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
});

const verifyEmailSchema = z.object({
  token: z.string().trim().min(10, 'Valid verification token is required'),
});

router.post('/register', async (req, res, next) => {
  try {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    if (checkBrokerOrAdminRejection(raw, res)) {
      return;
    }

    const rawRole =
      typeof raw.role === 'string' ? raw.role.trim().toLowerCase() : '';
    const parsed = registerSchema.safeParse({
      fullName: raw.fullName ?? raw.full_name ?? raw.name,
      email: raw.email,
      phone: raw.phone,
      password: raw.password,
      role: rawRole,
      city: raw.city ?? null,
      isBroker: raw.isBroker ?? raw.is_broker,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid registration details.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { fullName, email, phone, password, role, city } = parsed.data;
    if (!ALLOWED_ROLES.has(role)) {
      res.status(400).json({ error: 'Role must be buyer, tenant, or owner.' });
      return;
    }

    const normalizedEmail = email.toLowerCase();
    const existing = await query('SELECT id FROM users WHERE LOWER(email) = $1', [
      normalizedEmail,
    ]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const rawVerifyToken = generateOpaqueToken();
    const verifyHash = hashToken(rawVerifyToken);
    const verifyExpiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_MS);

    const { user, token } = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO users (
           full_name, email, phone, password_hash, role, is_broker, city,
           auth_provider, email_verified
         )
         VALUES ($1, $2, $3, $4, $5::user_role, FALSE, $6, 'local', FALSE)
         RETURNING ${USER_SELECT_COLUMNS}`,
        [fullName, normalizedEmail, phone, passwordHash, role, city || null],
      );
      const createdUser = mapUserPublic(inserted.rows[0]);

      await client.query(
        `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ($1, 'email_verify', $2, $3)`,
        [createdUser.id, verifyHash, verifyExpiresAt],
      );

      const accessToken = await issueSession(res, createdUser, client);
      return { user: createdUser, token: accessToken };
    });

    if (!isEmailDeliveryConfigured() && env.nodeEnv !== 'production' && env.nodeEnv !== 'test') {
      console.log(
        `[DirectEstate Email Fallback] Verify ${user.email}: ${env.appBaseUrl}/auth?verifyToken=${rawVerifyToken}`,
      );
    }

    res.status(201).json({
      token,
      user,
      ...(shouldExposeDebugToken() ? { debugVerifyToken: rawVerifyToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const found = await query(
      `SELECT ${USER_SELECT_COLUMNS}, password_hash
       FROM users WHERE LOWER(email) = $1`,
      [email],
    );
    const row = found.rows[0];
    if (!row) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (row.is_broker) {
      res.status(403).json({
        error: 'Broker and agent accounts are not permitted on DirectEstate.',
      });
      return;
    }
    if (
      !row.password_hash ||
      !verifyPassword(parsed.data.password, String(row.password_hash))
    ) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = mapUserPublic(row);
    const token = await issueSession(res, user);
    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawRefresh !== 'string' || !rawRefresh.trim()) {
      clearAuthCookies(res);
      res.status(401).json({ error: 'Refresh token is missing.' });
      return;
    }

    const tokenHash = hashToken(rawRefresh.trim());
    const found = await query<{
      id: string;
      user_id: string;
      expires_at: Date | string;
      revoked_at: Date | string | null;
    }>(
      `SELECT id, user_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1`,
      [tokenHash],
    );
    const tokenRow = found.rows[0];
    if (!tokenRow) {
      clearAuthCookies(res);
      res.status(401).json({ error: 'Invalid refresh token.' });
      return;
    }

    if (tokenRow.revoked_at !== null) {
      await query(
        `UPDATE refresh_tokens
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [tokenRow.user_id],
      );
      clearAuthCookies(res);
      res.status(401).json({
        error: 'Refresh token reuse detected. Please sign in again.',
      });
      return;
    }

    if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
      clearAuthCookies(res);
      res.status(401).json({ error: 'Refresh token expired. Please sign in again.' });
      return;
    }

    const rotatedUser = await withTransaction(async (client) => {
      const revoked = await client.query<{ id: string }>(
        `UPDATE refresh_tokens
         SET revoked_at = NOW()
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING id`,
        [tokenRow.id],
      );
      if (revoked.rowCount !== 1) {
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = NOW()
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [tokenRow.user_id],
        );
        return null;
      }

      const userRes = await client.query(
        `SELECT ${USER_SELECT_COLUMNS} FROM users WHERE id = $1`,
        [tokenRow.user_id],
      );
      const userRow = userRes.rows[0];
      if (!userRow || userRow.is_broker) {
        return null;
      }
      const user = mapUserPublic(userRow);
      await issueSession(res, user, client);
      return user;
    });

    if (!rotatedUser) {
      clearAuthCookies(res);
      res.status(401).json({ error: 'Session is no longer valid. Please sign in again.' });
      return;
    }

    res.json({ user: rotatedUser });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawRefresh === 'string' && rawRefresh.trim()) {
      const tokenHash = hashToken(rawRefresh.trim());
      await query(
        `UPDATE refresh_tokens
         SET revoked_at = NOW()
         WHERE token_hash = $1 AND revoked_at IS NULL`,
        [tokenHash],
      );
    }
    clearAuthCookies(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/supabase', async (req, res, next) => {
  try {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    if (checkBrokerOrAdminRejection(raw, res)) {
      return;
    }

    const parsed = supabaseSyncSchema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid Google sign-in payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { accessToken, role, phone, city, devFallbackProfile } = parsed.data;
    const supabaseConfigured = isSupabaseConfigured();

    if (devFallbackProfile && (supabaseConfigured || env.nodeEnv === 'production')) {
      res.status(403).json({
        error: 'Development OAuth fallback is not permitted in this environment.',
      });
      return;
    }

    let identity: {
      supabaseUserId: string;
      email: string;
      fullName: string;
      avatarUrl: string | null;
      emailVerified: boolean;
    } | null = null;

    if (supabaseConfigured) {
      if (!accessToken) {
        res.status(401).json({ error: 'Supabase access token is required.' });
        return;
      }
      identity = await verifySupabaseAccessToken(accessToken);
      if (!identity) {
        res.status(401).json({ error: 'Invalid or expired Supabase access token.' });
        return;
      }
    } else if (env.nodeEnv === 'production') {
      res.status(503).json({
        error: 'Google sign-in is not configured on this server.',
      });
      return;
    } else if (devFallbackProfile) {
      identity = {
        supabaseUserId: devFallbackProfile.providerId,
        email: devFallbackProfile.email.toLowerCase(),
        fullName: devFallbackProfile.fullName,
        avatarUrl: devFallbackProfile.avatarUrl ?? null,
        emailVerified: devFallbackProfile.emailVerified ?? true,
      };
    } else {
      res.status(400).json({
        error: 'Supabase access token or development profile is required.',
      });
      return;
    }

    const verifiedIdentity = identity;

    const synced = await withTransaction(async (client) => {
      const existingRes = await client.query(
        `SELECT ${USER_SELECT_COLUMNS}, supabase_user_id
         FROM users
         WHERE supabase_user_id = $1 OR LOWER(email) = $2
         ORDER BY CASE WHEN supabase_user_id = $1 THEN 0 ELSE 1 END
         LIMIT 1
         FOR UPDATE`,
        [verifiedIdentity.supabaseUserId, verifiedIdentity.email],
      );
      const existingRow = existingRes.rows[0];
      if (existingRow) {
        if (existingRow.is_broker) {
          return { status: 'forbidden_broker' as const };
        }
        const existingProviderId =
          typeof existingRow.supabase_user_id === 'string'
            ? existingRow.supabase_user_id
            : null;
        if (
          existingProviderId !== verifiedIdentity.supabaseUserId &&
          !verifiedIdentity.emailVerified
        ) {
          return { status: 'unverified_link' as const };
        }
        const nextRole =
          existingRow.role === 'admin' ? null : (role ?? null);
        const updated = await client.query(
          `UPDATE users
           SET supabase_user_id = COALESCE(supabase_user_id, $1),
               auth_provider = 'supabase_google',
               avatar_url = COALESCE($2, avatar_url),
               email_verified = $3,
               phone = COALESCE(phone, $4),
               city = COALESCE(city, $5),
               role = COALESCE($7::user_role, role)
           WHERE id = $6
           RETURNING ${USER_SELECT_COLUMNS}`,
          [
            verifiedIdentity.supabaseUserId,
            verifiedIdentity.avatarUrl,
            verifiedIdentity.emailVerified,
            phone || null,
            city || null,
            existingRow.id,
            nextRole,
          ],
        );
        const user = mapUserPublic(updated.rows[0]);
        await issueSession(res, user, client);
        return { status: 'ok' as const, user };
      }

      const assignedRole = role ?? 'buyer';
      const inserted = await client.query(
        `INSERT INTO users (
           full_name, email, phone, password_hash, role, is_broker, city,
           auth_provider, supabase_user_id, avatar_url, email_verified
         )
         VALUES ($1, $2, $3, NULL, $4::user_role, FALSE, $5, 'supabase_google', $6, $7, $8)
         RETURNING ${USER_SELECT_COLUMNS}`,
        [
          verifiedIdentity.fullName,
          verifiedIdentity.email,
          phone || null,
          assignedRole,
          city || null,
          verifiedIdentity.supabaseUserId,
          verifiedIdentity.avatarUrl,
          verifiedIdentity.emailVerified,
        ],
      );
      const user = mapUserPublic(inserted.rows[0]);
      await issueSession(res, user, client);
      return { status: 'ok' as const, user };
    });

    if (synced.status === 'forbidden_broker') {
      res.status(403).json({
        error: 'Broker and agent accounts are not permitted on DirectEstate.',
      });
      return;
    }
    if (synced.status === 'unverified_link') {
      res.status(403).json({
        error: 'A verified email address is required to link an existing account.',
      });
      return;
    }

    const needsProfileCompletion =
      !synced.user.phone || synced.user.phone.trim().length < 7;
    res.json({
      user: synced.user,
      needsProfileCompletion,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    if (
      checkBrokerOrAdminRejection(raw, res, {
        allowExistingAdmin: req.user!.role === 'admin',
      })
    ) {
      return;
    }

    const rawRole =
      typeof raw.role === 'string' ? raw.role.trim().toLowerCase() : undefined;
    if (rawRole === 'admin' && req.user!.role === 'admin') {
      // Allow admin updating own non-role fields when passing current role
      delete raw.role;
    } else if (req.user!.role === 'admin' && rawRole && rawRole !== 'admin') {
      res.status(403).json({
        error: 'Admin role cannot be reassigned through profile updates.',
      });
      return;
    }

    const parsed = profileUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid profile update.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { fullName, phone, city, role } = parsed.data;
    const updated = await query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           phone = COALESCE($2, phone),
           city = CASE WHEN $3::boolean THEN $4 ELSE city END,
           role = COALESCE($5::user_role, role)
       WHERE id = $6 AND is_broker = FALSE
       RETURNING ${USER_SELECT_COLUMNS}`,
      [
        fullName ?? null,
        phone ?? null,
        city !== undefined,
        city ?? null,
        role ?? null,
        req.user!.id,
      ],
    );
    const row = updated.rows[0];
    if (!row) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }

    res.json({ user: mapUserPublic(row) });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const userRes = await query<{ id: string; email: string }>(
      `SELECT id, email FROM users WHERE LOWER(email) = $1 AND is_broker = FALSE`,
      [email],
    );
    const foundUser = userRes.rows[0];

    let rawResetToken: string | undefined;
    if (foundUser) {
      rawResetToken = generateOpaqueToken();
      const tokenHash = hashToken(rawResetToken);
      const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE auth_action_tokens
           SET used_at = NOW()
           WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL`,
          [foundUser.id],
        );
        await client.query(
          `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
           VALUES ($1, 'password_reset', $2, $3)`,
          [foundUser.id, tokenHash, expiresAt],
        );
      });

      if (!isEmailDeliveryConfigured() && env.nodeEnv !== 'production' && env.nodeEnv !== 'test') {
        console.log(
          `[DirectEstate Email Fallback] Reset password for ${foundUser.email}: ${env.appBaseUrl}/auth?resetToken=${rawResetToken}`,
        );
      }
    }

    res.json({
      ok: true,
      message:
        'If an account exists for that email address, a password reset link has been sent.',
      ...(shouldExposeDebugToken() && rawResetToken
        ? { debugResetToken: rawResetToken }
        : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid password reset request.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const tokenHash = hashToken(parsed.data.token);
    const newHash = hashPassword(parsed.data.newPassword);

    const updated = await withTransaction(async (client) => {
      const tokenRes = await client.query<{ id: string; user_id: string }>(
        `SELECT id, user_id
         FROM auth_action_tokens
         WHERE purpose = 'password_reset'
           AND token_hash = $1
           AND used_at IS NULL
           AND expires_at > NOW()
         FOR UPDATE`,
        [tokenHash],
      );
      const tokenRow = tokenRes.rows[0];
      if (!tokenRow) {
        return false;
      }

      const userUpd = await client.query(
        `UPDATE users SET password_hash = $1 WHERE id = $2 AND is_broker = FALSE`,
        [newHash, tokenRow.user_id],
      );
      if (userUpd.rowCount !== 1) {
        return false;
      }

      await client.query(
        `UPDATE auth_action_tokens SET used_at = NOW() WHERE id = $1`,
        [tokenRow.id],
      );
      await client.query(
        `UPDATE refresh_tokens
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [tokenRow.user_id],
      );
      return true;
    });

    if (!updated) {
      res.status(400).json({ error: 'Invalid or expired password reset token.' });
      return;
    }

    res.json({ ok: true, message: 'Password has been reset successfully.' });
  } catch (err) {
    next(err);
  }
});

router.post('/resend-verification', requireAuth, async (req, res, next) => {
  try {
    if (req.user!.emailVerified) {
      res.json({
        ok: true,
        alreadyVerified: true,
        message: 'Email address is already verified.',
      });
      return;
    }

    const rawVerifyToken = generateOpaqueToken();
    const tokenHash = hashToken(rawVerifyToken);
    const expiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_MS);

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE auth_action_tokens
         SET used_at = NOW()
         WHERE user_id = $1 AND purpose = 'email_verify' AND used_at IS NULL`,
        [req.user!.id],
      );
      await client.query(
        `INSERT INTO auth_action_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ($1, 'email_verify', $2, $3)`,
        [req.user!.id, tokenHash, expiresAt],
      );
    });

    if (!isEmailDeliveryConfigured() && env.nodeEnv !== 'production' && env.nodeEnv !== 'test') {
      console.log(
        `[DirectEstate Email Fallback] Verify ${req.user!.email}: ${env.appBaseUrl}/auth?verifyToken=${rawVerifyToken}`,
      );
    }

    res.json({
      ok: true,
      message: 'Verification email sent.',
      ...(shouldExposeDebugToken() ? { debugVerifyToken: rawVerifyToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/verify-email', async (req, res, next) => {
  try {
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid verification token is required.' });
      return;
    }

    const tokenHash = hashToken(parsed.data.token);
    const verified = await withTransaction(async (client) => {
      const tokenRes = await client.query<{ id: string; user_id: string }>(
        `SELECT id, user_id
         FROM auth_action_tokens
         WHERE purpose = 'email_verify'
           AND token_hash = $1
           AND used_at IS NULL
           AND expires_at > NOW()
         FOR UPDATE`,
        [tokenHash],
      );
      const tokenRow = tokenRes.rows[0];
      if (!tokenRow) {
        return false;
      }

      await client.query(
        `UPDATE users SET email_verified = TRUE WHERE id = $1 AND is_broker = FALSE`,
        [tokenRow.user_id],
      );
      await client.query(
        `UPDATE auth_action_tokens SET used_at = NOW() WHERE id = $1`,
        [tokenRow.id],
      );
      return true;
    });

    if (!verified) {
      res.status(400).json({ error: 'Invalid or expired verification token.' });
      return;
    }

    res.json({ ok: true, message: 'Email verified successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
