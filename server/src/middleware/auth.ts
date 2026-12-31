import type { NextFunction, Request, Response } from 'express';
import type { UserPublic, UserRole } from '../../../shared/types.ts';
import { query } from '../db/pool.ts';
import { mapUserPublic } from '../services/mappers.ts';
import { verifyAuthToken } from '../utils/jwt.ts';

export type AuthUser = UserPublic;

interface UserRow {
  [column: string]: unknown;
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_broker: boolean;
  city: string | null;
  auth_provider: string | null;
  avatar_url: string | null;
  email_verified: boolean | null;
  created_at: Date | string;
}

export const ACCESS_COOKIE_NAME = 'de_access_token';
export const REFRESH_COOKIE_NAME = 'de_refresh_token';

function extractCookieToken(req: Request): string | null {
  const raw = req.cookies?.[ACCESS_COOKIE_NAME];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractBearerToken(req: Request): string | null {
  const raw = req.headers.authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

async function loadUserFromToken(req: Request): Promise<AuthUser | null> {
  const token = extractCookieToken(req) ?? extractBearerToken(req);
  if (!token) return null;
  const payload = verifyAuthToken(token);
  if (!payload) return null;
  const res = await query<UserRow>(
    `SELECT id, full_name, email, phone, role, is_broker, city,
            auth_provider, avatar_url, email_verified, created_at
     FROM users WHERE id = $1`,
    [payload.sub],
  );
  const row = res.rows[0];
  if (!row || row.is_broker) return null;
  return mapUserPublic(row);
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await loadUserFromToken(req);
    if (user) {
      req.user = user;
    }
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await loadUserFromToken(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden: requires role ${allowed.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}
