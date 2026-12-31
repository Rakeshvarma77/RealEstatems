import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

function parseEnvLine(line: string): [string, string] | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }
  const withoutExport = trimmed.startsWith('export ')
    ? trimmed.slice('export '.length).trim()
    : trimmed;
  const eqIndex = withoutExport.indexOf('=');
  if (eqIndex <= 0) {
    return null;
  }
  const key = withoutExport.slice(0, eqIndex).trim();
  let val = withoutExport.slice(eqIndex + 1).trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1);
  }
  return [key, val];
}

function loadEnvFallback(filePath: string): void {
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const parsed = parseEnvLine(line);
    if (!parsed) continue;
    const [key, value] = parsed;
    if (!Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = value;
    }
  }
}

export function loadEnvSafely(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(currentDir, '../../../.env'),
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (!fs.existsSync(candidate)) continue;
    if (typeof process.loadEnvFile === 'function') {
      try {
        process.loadEnvFile(candidate);
      } catch (err) {
        const errno = err as NodeJS.ErrnoException;
        if (errno.code === 'ENOENT') {
          continue;
        }
        throw err;
      }
      return;
    }
    loadEnvFallback(candidate);
    return;
  }
}

loadEnvSafely();

function assertNoPgDataReference(label: string, value: string | undefined): void {
  if (value && value.toLowerCase().includes('.pgdata')) {
    throw new Error(
      `Unsafe PostgreSQL path detected in ${label}: must never reference .pgdata`,
    );
  }
}

const DEV_FALLBACK_AUTH_SECRET = 'directestate-dev-fallback-secret-change-me';
const KNOWN_PLACEHOLDER_SECRETS = new Set([
  DEV_FALLBACK_AUTH_SECRET,
  'replace-with-32-plus-char-random-secret',
  'change-me',
  'changeme',
  'secret',
]);

export function resolveAuthSecret(
  nodeEnv: string,
  rawSecret: string | undefined,
): string {
  const trimmed = rawSecret?.trim() || '';
  if (nodeEnv === 'production') {
    if (!trimmed) {
      throw new Error('AUTH_SECRET is required when NODE_ENV=production');
    }
    if (trimmed.length < 32) {
      throw new Error(
        'AUTH_SECRET must be at least 32 characters when NODE_ENV=production',
      );
    }
    const lower = trimmed.toLowerCase();
    if (
      KNOWN_PLACEHOLDER_SECRETS.has(lower) ||
      lower.includes('placeholder') ||
      lower.includes('replace-with') ||
      lower.includes('fallback')
    ) {
      throw new Error(
        'AUTH_SECRET must not use a default or placeholder value when NODE_ENV=production',
      );
    }
    return trimmed;
  }
  return trimmed || DEV_FALLBACK_AUTH_SECRET;
}

function buildUrlFromDiscreteEnv(defaultDb: string): string {
  const host = process.env.PGHOST || '127.0.0.1';
  const port = process.env.PGPORT || '5432';
  const user = encodeURIComponent(process.env.PGUSER || 'postgres');
  const password = encodeURIComponent(process.env.PGPASSWORD || 'postgres');
  const database = encodeURIComponent(defaultDb);
  return `postgresql://${user}:${password}@${host}:${port}/${database}`;
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`Invalid PORT value: ${raw}`);
  }
  return parsed;
}

function parseOptionalPositiveInt(raw: string | undefined): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function resolveCookieSecure(nodeEnv: string, rawCookieSecure: string | undefined): boolean {
  const normalized = rawCookieSecure?.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return nodeEnv === 'production';
}

function resolveLocalUploadDir(rawDir: string | undefined): string {
  const value = rawDir?.trim() || 'server/uploads';
  assertNoPgDataReference('LOCAL_UPLOAD_DIR', value);
  return path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
}

assertNoPgDataReference('PGDATA', process.env.PGDATA);
assertNoPgDataReference('DATABASE_URL', process.env.DATABASE_URL);
assertNoPgDataReference('TEST_DATABASE_URL', process.env.TEST_DATABASE_URL);

const nodeEnv = process.env.NODE_ENV || 'development';
const databaseUrl =
  process.env.DATABASE_URL ||
  buildUrlFromDiscreteEnv(process.env.PGDATABASE || 'directestate');
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  buildUrlFromDiscreteEnv(process.env.PGTESTDATABASE || 'directestate_test');

assertNoPgDataReference('resolved databaseUrl', databaseUrl);
assertNoPgDataReference('resolved testDatabaseUrl', testDatabaseUrl);

const localUploadDir = resolveLocalUploadDir(
  process.env.LOCAL_UPLOAD_DIR || process.env.UPLOAD_DIR,
);
assertNoPgDataReference('resolved localUploadDir', localUploadDir);

export const env = {
  port: parsePort(process.env.PORT, 4000),
  nodeEnv,
  databaseUrl,
  testDatabaseUrl,
  activeDatabaseUrl: nodeEnv === 'test' ? testDatabaseUrl : databaseUrl,
  authSecret: resolveAuthSecret(nodeEnv, process.env.AUTH_SECRET),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  appBaseUrl:
    process.env.APP_BASE_URL?.trim() ||
    process.env.CLIENT_ORIGIN?.trim() ||
    'http://localhost:5173',
  supabaseUrl: process.env.SUPABASE_URL?.trim() || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY?.trim() || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
  supabaseStorageBucket:
    process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'directestate-uploads',
  localUploadDir,
  cookieSecure: resolveCookieSecure(nodeEnv, process.env.COOKIE_SECURE),
  databaseSsl: process.env.DATABASE_SSL?.trim() || '',
  emailProvider: process.env.EMAIL_PROVIDER?.trim() || 'console',
  resendApiKey: process.env.RESEND_API_KEY?.trim() || '',
  smtpHost: process.env.SMTP_HOST?.trim() || '',
  smtpPort: parsePort(process.env.SMTP_PORT, 587),
  smtpUser: process.env.SMTP_USER?.trim() || '',
  smtpPass: process.env.SMTP_PASS?.trim() || '',
  emailFrom:
    process.env.EMAIL_FROM?.trim() || 'DirectEstate <no-reply@directestate.local>',
  smsProvider: process.env.SMS_PROVIDER?.trim() || 'console',
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID?.trim() || '',
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN?.trim() || '',
  twilioFrom: process.env.TWILIO_FROM?.trim() || '',
  verificationProvider:
    process.env.VERIFICATION_PROVIDER?.trim() ||
    process.env.GOVT_VERIFICATION_PROVIDER?.trim() ||
    'mock_sandbox',
  verificationApiKey:
    process.env.VERIFICATION_API_KEY?.trim() ||
    process.env.GOVT_VERIFICATION_API_KEY?.trim() ||
    '',
  verificationApiUrl:
    process.env.VERIFICATION_API_URL?.trim() ||
    process.env.GOVT_VERIFICATION_BASE_URL?.trim() ||
    '',
  allowProdSeed: process.env.ALLOW_PROD_SEED === 'true',
  authRateLimitMax: parseOptionalPositiveInt(process.env.AUTH_RATE_LIMIT_MAX),
} as const;
