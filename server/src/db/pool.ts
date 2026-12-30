import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env.ts';

export function resolvePoolSsl(
  connectionString: string,
  databaseSsl: string = env.databaseSsl,
): { rejectUnauthorized: boolean } | undefined {
  const normalizedFlag = databaseSsl.trim().toLowerCase();
  if (normalizedFlag === 'false' || normalizedFlag === 'disable') {
    return undefined;
  }
  if (
    normalizedFlag === 'true' ||
    normalizedFlag === 'require' ||
    normalizedFlag === 'no-verify'
  ) {
    return { rejectUnauthorized: false };
  }
  const lowerUrl = connectionString.toLowerCase();
  if (
    lowerUrl.includes('sslmode=require') ||
    lowerUrl.includes('sslmode=no-verify') ||
    lowerUrl.includes('.supabase.co') ||
    lowerUrl.includes('.supabase.com')
  ) {
    return { rejectUnauthorized: false };
  }
  return undefined;
}

export function createPool(connectionString: string = env.activeDatabaseUrl): Pool {
  if (connectionString.toLowerCase().includes('.pgdata')) {
    throw new Error('Refusing to connect to a .pgdata-derived connection string');
  }
  const ssl = resolvePoolSsl(connectionString, env.databaseSsl);
  const created = new Pool({
    connectionString,
    ...(ssl ? { ssl } : {}),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  created.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err.message);
  });
  return created;
}

export const pool = createPool(env.activeDatabaseUrl);

export async function query<R extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: readonly unknown[],
  targetPool: Pool = pool,
): Promise<QueryResult<R>> {
  return targetPool.query<R>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  targetPool: Pool = pool,
): Promise<T> {
  const client = await targetPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(targetPool: Pool = pool): Promise<void> {
  await targetPool.end();
}
