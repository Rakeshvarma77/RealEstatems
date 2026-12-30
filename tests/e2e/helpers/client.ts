import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export type JsonRecord = Record<string, unknown>;

export type ApiResponse<T = unknown> = {
  status: number;
  ok: boolean;
  headers: Headers;
  data: T;
  rawText: string;
};

export type CookieJar = Map<string, string>;

export type AuthSession = {
  token: string;
  user: JsonRecord;
  id: string;
  email: string;
  password: string;
  role: string;
  cookies?: CookieJar;
};

export type CookieSession = {
  cookies: CookieJar;
  user: JsonRecord;
  id: string;
  email: string;
  password: string;
  role: string;
};

export type RawApiResponse = {
  status: number;
  ok: boolean;
  headers: Headers;
  buffer: Buffer;
  rawText: string;
  location: string | null;
};

export function getApiBaseUrl(): string {
  return (
    process.env.E2E_API_URL ??
    process.env.E2E_BASE_URL ??
    'http://127.0.0.1:4000'
  ).replace(/\/+$/, '');
}

export function getWebBaseUrl(): string {
  return (process.env.E2E_WEB_URL ?? 'http://127.0.0.1:5173').replace(/\/+$/, '');
}

export const API_BASE_URL: string = getApiBaseUrl();

export const WEB_BASE_URL: string = getWebBaseUrl();

let seqCounter = 0;

export function uniqueId(prefix = 'e2e'): string {
  seqCounter += 1;
  const rand = randomUUID().slice(0, 8);
  return `${prefix}_${Date.now().toString(36)}_${seqCounter}_${rand}`;
}

export function asRecord(val: unknown): JsonRecord {
  if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
    return val as JsonRecord;
  }
  return {};
}

export function readStr(obj: unknown, ...keys: string[]): string | undefined {
  const rec = asRecord(obj);
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'string') {
      return val;
    }
  }
  return undefined;
}

export function readNum(obj: unknown, ...keys: string[]): number | undefined {
  const rec = asRecord(obj);
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return undefined;
}

export function readBool(obj: unknown, ...keys: string[]): boolean | undefined {
  const rec = asRecord(obj);
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'boolean') {
      return val;
    }
  }
  return undefined;
}

export function readId(obj: unknown): string {
  const id = readStr(obj, 'id', '_id', 'listingId', 'listing_id');
  assert.ok(id && id.length > 0, `Expected non-empty entity id in ${JSON.stringify(obj)}`);
  return id;
}

export function readVerificationStatus(obj: unknown): string | undefined {
  return readStr(obj, 'verificationStatus', 'verification_status');
}

export function readIsActive(obj: unknown): boolean | undefined {
  return readBool(obj, 'isActive', 'is_active');
}

export function readRejectionReason(obj: unknown): string | undefined {
  return readStr(obj, 'rejectionReason', 'rejection_reason');
}

export function readPricePerSqft(obj: unknown): number | undefined {
  return readNum(obj, 'pricePerSqft', 'price_per_sqft');
}

export function readRateComparison(obj: unknown): JsonRecord | null {
  const rec = asRecord(obj);
  const rc = rec.rateComparison ?? rec.rate_comparison;
  if (rc !== null && typeof rc === 'object' && !Array.isArray(rc)) {
    return rc as JsonRecord;
  }
  return null;
}

const DEFAULT_ENTITY_KEYS = [
  'sale',
  'rental',
  'listing',
  'rate',
  'referenceRate',
  'reference_rate',
  'inquiry',
  'media',
  'verification',
  'notification',
  'user',
  'item',
  'data',
];

export function unwrapEntity(
  body: unknown,
  candidateKeys: string[] = DEFAULT_ENTITY_KEYS,
): JsonRecord {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }
  const rec = body as JsonRecord;
  for (const key of candidateKeys) {
    const nested = rec[key];
    if (nested !== null && typeof nested === 'object' && !Array.isArray(nested)) {
      const nestedRec = nested as JsonRecord;
      if (key === 'data') {
        for (const innerKey of candidateKeys) {
          if (innerKey !== 'data') {
            const inner = nestedRec[innerKey];
            if (inner !== null && typeof inner === 'object' && !Array.isArray(inner)) {
              return inner as JsonRecord;
            }
          }
        }
      }
      return nestedRec;
    }
  }
  return rec;
}

const DEFAULT_LIST_KEYS = [
  'items',
  'listings',
  'sales',
  'rentals',
  'rates',
  'referenceRates',
  'reference_rates',
  'inquiries',
  'notifications',
  'media',
  'checks',
  'results',
  'data',
];

export function unwrapList(
  body: unknown,
  candidateKeys: string[] = DEFAULT_LIST_KEYS,
): JsonRecord[] {
  if (Array.isArray(body)) {
    return body.map((item) => asRecord(item));
  }
  if (body === null || typeof body !== 'object') {
    return [];
  }
  const rec = body as JsonRecord;
  for (const key of candidateKeys) {
    const val = rec[key];
    if (Array.isArray(val)) {
      return val.map((item) => asRecord(item));
    }
  }
  if (rec.data !== null && typeof rec.data === 'object' && !Array.isArray(rec.data)) {
    const dataRec = rec.data as JsonRecord;
    for (const key of candidateKeys) {
      if (key !== 'data' && Array.isArray(dataRec[key])) {
        return (dataRec[key] as unknown[]).map((item) => asRecord(item));
      }
    }
  }
  return [];
}

export function unwrapCombinedListings(body: unknown): JsonRecord[] {
  const flat = unwrapList(body, ['items', 'listings', 'results', 'data']);
  if (flat.length > 0 || Array.isArray(body)) {
    return flat;
  }
  const rec = asRecord(body);
  const sales = Array.isArray(rec.sales)
    ? rec.sales.map((s) => ({ kind: 'sale', ...asRecord(s) }))
    : [];
  const rentals = Array.isArray(rec.rentals)
    ? rec.rentals.map((r) => ({ kind: 'rental', ...asRecord(r) }))
    : [];
  if (sales.length > 0 || rentals.length > 0) {
    return [...sales, ...rentals];
  }
  if (rec.data !== null && typeof rec.data === 'object' && !Array.isArray(rec.data)) {
    return unwrapCombinedListings(rec.data);
  }
  return [];
}

export function extractPaginationTotal(body: unknown): number | undefined {
  const direct = readNum(body, 'total', 'totalCount', 'total_count', 'count');
  if (direct !== undefined) {
    return direct;
  }
  const rec = asRecord(body);
  const meta = rec.pagination ?? rec.meta;
  if (meta !== null && typeof meta === 'object') {
    return readNum(meta, 'total', 'totalCount', 'total_count', 'count');
  }
  return undefined;
}

export function createCookieJar(): CookieJar {
  return new Map<string, string>();
}

export function getSetCookies(headers: Headers): string[] {
  const maybeGetSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof maybeGetSetCookie === 'function') {
    return maybeGetSetCookie.call(headers);
  }
  const combined = headers.get('set-cookie');
  if (!combined) {
    return [];
  }
  return combined.split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/);
}

export function parseCookies(
  headers: Headers,
  jar: CookieJar = new Map<string, string>(),
): CookieJar {
  for (const rawCookie of getSetCookies(headers)) {
    const parts = rawCookie.split(';').map((p) => p.trim());
    const nameVal = parts[0] ?? '';
    const eqIndex = nameVal.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = nameVal.slice(0, eqIndex).trim();
    const value = nameVal.slice(eqIndex + 1).trim();
    const attrs = parts.slice(1).map((a) => a.toLowerCase());
    const isExpired =
      value === '' ||
      attrs.some((a) => a === 'max-age=0' || a.startsWith('expires=thu, 01 jan 1970'));
    if (isExpired) {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
  return jar;
}

export function formatCookieHeader(
  cookies: CookieJar | Record<string, string> | string,
): string {
  if (typeof cookies === 'string') {
    return cookies;
  }
  const entries =
    cookies instanceof Map ? Array.from(cookies.entries()) : Object.entries(cookies);
  return entries
    .filter(([k, v]) => k.trim().length > 0 && v !== undefined)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export type ApiRequestOptions = {
  token?: string;
  cookies?: CookieJar | Record<string, string> | string;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  redirect?: RequestRedirect;
};

function buildRequestUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>,
): URL {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${getApiBaseUrl()}${normalizedPath}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) {
        url.searchParams.set(k, String(v));
      }
    }
  }
  return url;
}

function buildRequestInit(
  method: string,
  options: ApiRequestOptions,
  defaultAccept = 'application/json',
): RequestInit {
  const headers: Record<string, string> = {
    Accept: defaultAccept,
    ...options.headers,
  };

  let bodyPayload: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      bodyPayload = options.body;
      delete headers['Content-Type'];
      delete headers['content-type'];
    } else {
      headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
      bodyPayload =
        typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  if (options.cookies) {
    const cookieHeader = formatCookieHeader(options.cookies);
    if (cookieHeader.length > 0) {
      headers.Cookie = cookieHeader;
    }
  }

  const requestInit: RequestInit = {
    method: method.toUpperCase(),
    headers,
  };
  if (bodyPayload !== undefined) {
    requestInit.body = bodyPayload;
  }
  if (options.redirect) {
    requestInit.redirect = options.redirect;
  }
  return requestInit;
}

export async function apiRequest<T = JsonRecord>(
  method: string,
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  const url = buildRequestUrl(path, options.query);
  const requestInit = buildRequestInit(method, options, 'application/json');
  const res = await fetch(url, requestInit);

  const rawText = await res.text();
  let parsed: unknown = {};
  if (rawText.length > 0) {
    const contentType = res.headers.get('content-type') ?? '';
    const trimmed = rawText.trim();
    if (
      contentType.includes('application/json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[')
    ) {
      try {
        parsed = JSON.parse(rawText) as unknown;
      } catch {
        parsed = { rawText };
      }
    } else {
      parsed = { rawText };
    }
  }

  return {
    status: res.status,
    ok: res.ok,
    headers: res.headers,
    data: parsed as T,
    rawText,
  };
}

export async function apiRequestWithCookies<T = JsonRecord>(
  method: string,
  path: string,
  jar: CookieJar,
  options: Omit<ApiRequestOptions, 'cookies'> & {
    cookies?: CookieJar | Record<string, string> | string;
  } = {},
): Promise<ApiResponse<T>> {
  const res = await apiRequest<T>(method, path, {
    ...options,
    cookies: options.cookies ?? jar,
  });
  parseCookies(res.headers, jar);
  return res;
}

export async function apiRequestRaw(
  method: string,
  path: string,
  options: ApiRequestOptions = {},
): Promise<RawApiResponse> {
  const url = buildRequestUrl(path, options.query);
  const requestInit = buildRequestInit(method, options, '*/*');
  const res = await fetch(url, requestInit);
  const buffer = Buffer.from(await res.arrayBuffer());
  return {
    status: res.status,
    ok: res.ok,
    headers: res.headers,
    buffer,
    rawText: buffer.toString('utf8'),
    location: res.headers.get('location'),
  };
}

export async function apiUploadFile<T = JsonRecord>(
  path: string,
  options: {
    token?: string;
    cookies?: CookieJar;
    fieldName?: string;
    filename: string;
    mimeType: string;
    buffer: Buffer | Uint8Array;
    fields?: Record<string, string>;
    headers?: Record<string, string>;
  },
): Promise<ApiResponse<T>> {
  const form = new FormData();
  const bytes = Uint8Array.from(options.buffer);
  const blob = new Blob([bytes], { type: options.mimeType });
  form.append(options.fieldName ?? 'file', blob, options.filename);
  if (options.fields) {
    for (const [key, val] of Object.entries(options.fields)) {
      form.append(key, val);
    }
  }
  if (options.cookies) {
    return apiRequestWithCookies<T>('POST', path, options.cookies, {
      token: options.token,
      body: form,
      headers: options.headers,
    });
  }
  return apiRequest<T>('POST', path, {
    token: options.token,
    body: form,
    headers: options.headers,
  });
}

export async function registerUser(payload: JsonRecord): Promise<ApiResponse<JsonRecord>> {
  return apiRequest<JsonRecord>('POST', '/api/auth/register', { body: payload });
}

export async function loginUser(
  email: string,
  password: string,
): Promise<ApiResponse<JsonRecord>> {
  return apiRequest<JsonRecord>('POST', '/api/auth/login', {
    body: { email, password },
  });
}

export async function loginWithCookies(
  email: string,
  password: string,
  jar: CookieJar = createCookieJar(),
): Promise<{ res: ApiResponse<JsonRecord>; cookies: CookieJar; user: JsonRecord }> {
  const res = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/login', jar, {
    body: { email, password },
  });
  const user = unwrapEntity(res.data, ['user', 'data']);
  return { res, cookies: jar, user };
}

export async function registerAndLogin(payload: JsonRecord): Promise<AuthSession> {
  const email = String(payload.email ?? '');
  const password = String(payload.password ?? '');
  const role = String(payload.role ?? '');

  const cookies = createCookieJar();
  const regRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/register', cookies, {
    body: payload,
  });
  assert.equal(
    regRes.status,
    201,
    `Expected 201 on register for ${email}, got ${regRes.status}: ${regRes.rawText}`,
  );

  let token = readStr(regRes.data, 'token', 'accessToken', 'access_token');
  let user = unwrapEntity(regRes.data, ['user', 'data']);

  if (!token) {
    const loginRes = await apiRequestWithCookies<JsonRecord>('POST', '/api/auth/login', cookies, {
      body: { email, password },
    });
    assert.equal(
      loginRes.status,
      200,
      `Expected 200 on login fallback for ${email}, got ${loginRes.status}: ${loginRes.rawText}`,
    );
    token = readStr(loginRes.data, 'token', 'accessToken', 'access_token');
    user = unwrapEntity(loginRes.data, ['user', 'data']);
  }

  assert.ok(token && token.length > 0, `Expected JWT/Bearer token for ${email}`);
  const id = readId(user);
  return { token, user, id, email, password, role, cookies };
}

export async function registerAndLoginWithCookies(
  payload: JsonRecord,
): Promise<CookieSession> {
  const email = String(payload.email ?? '');
  const password = String(payload.password ?? '');
  const role = String(payload.role ?? '');
  const cookies = createCookieJar();

  const regRes = await apiRequestWithCookies<JsonRecord>(
    'POST',
    '/api/auth/register',
    cookies,
    { body: payload },
  );
  assert.equal(
    regRes.status,
    201,
    `Expected 201 on register for ${email}, got ${regRes.status}: ${regRes.rawText}`,
  );
  let user = unwrapEntity(regRes.data, ['user', 'data']);

  if (cookies.size === 0) {
    const loginRes = await apiRequestWithCookies<JsonRecord>(
      'POST',
      '/api/auth/login',
      cookies,
      { body: { email, password } },
    );
    assert.equal(
      loginRes.status,
      200,
      `Expected 200 on cookie login fallback for ${email}, got ${loginRes.status}: ${loginRes.rawText}`,
    );
    user = unwrapEntity(loginRes.data, ['user', 'data']);
  }

  const id = readId(user);
  return { cookies, user, id, email, password, role };
}

let cachedAdminSession: { token: string; user: JsonRecord } | null = null;

export function resetAdminTokenCache(): void {
  cachedAdminSession = null;
}

export async function getAdminToken(): Promise<{ token: string; user: JsonRecord }> {
  if (cachedAdminSession) {
    return cachedAdminSession;
  }

  const candidates: Array<{ email: string; password: string }> = [];
  if (process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD) {
    candidates.push({
      email: process.env.E2E_ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD,
    });
  }

  candidates.push(
    { email: 'admin@directestate.local', password: 'Password123!' },
    { email: 'admin@directestate.local', password: 'Admin@12345' },
    { email: 'admin@directestate.test', password: 'Admin@12345' },
    { email: 'admin@directestate.in', password: 'Admin@12345' },
    { email: 'admin@directestate.in', password: 'Admin@123' },
    { email: 'admin@directestate.com', password: 'Admin@12345' },
    { email: 'admin@directestate.com', password: 'Admin@123' },
    { email: 'admin@directestate.local', password: 'admin123' },
    { email: 'admin@example.com', password: 'Admin@12345' },
  );

  const tried: string[] = [];
  for (const cred of candidates) {
    const res = await loginUser(cred.email, cred.password);
    tried.push(`${cred.email}->${res.status}`);
    if (res.status === 200) {
      const token = readStr(res.data, 'token', 'accessToken', 'access_token');
      const user = unwrapEntity(res.data, ['user', 'data']);
      const role = readStr(user, 'role');
      if (token && role === 'admin') {
        cachedAdminSession = { token, user };
        return cachedAdminSession;
      }
    }
  }

  throw new Error(
    `Unable to authenticate seeded admin account against ${getApiBaseUrl()} (tried: ${tried.join(', ')}). Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD.`,
  );
}

export async function verifyListingAsAdmin(
  adminToken: string,
  kind: 'sale' | 'rental',
  id: string,
  decision: 'approved' | 'rejected',
  extras: { rejectionReason?: string; adminNotes?: string } = {},
): Promise<ApiResponse<JsonRecord>> {
  return apiRequest<JsonRecord>(
    'PATCH',
    `/api/admin/listings/${kind}/${id}/verify`,
    {
      token: adminToken,
      body: {
        decision,
        ...extras,
      },
    },
  );
}
