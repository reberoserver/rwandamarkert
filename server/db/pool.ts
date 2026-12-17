import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';

let poolInstance: Pool | null = null;

export function isPostgresConfigured(): boolean {
  if (process.env.DATABASE_URL?.trim()) return true;
  if (process.env.PGHOST?.trim() && process.env.PGDATABASE?.trim() && process.env.PGUSER?.trim()) {
    return true;
  }
  return false;
}

export function isProductionMode(): boolean {
  return process.env.NODE_ENV === 'production';
}

function buildPoolConfig() {
  const max = Math.max(2, Math.min(50, Number(process.env.PGPOOL_MAX) || 15));
  const sslMode = (process.env.PGSSLMODE || 'disable').toLowerCase();
  const ssl =
    sslMode === 'require' || sslMode === 'verify-full'
      ? { rejectUnauthorized: sslMode === 'verify-full' }
      : false;

  if (process.env.DATABASE_URL?.trim()) {
    return {
      connectionString: process.env.DATABASE_URL.trim(),
      max,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl,
    };
  }

  return {
    host: process.env.PGHOST?.trim() || '127.0.0.1',
    port: Number(process.env.PGPORT) || 5432,
    user: process.env.PGUSER?.trim() || 'markethub',
    password: process.env.PGPASSWORD ?? '',
    database: process.env.PGDATABASE?.trim() || 'rwandamarkethub',
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl,
  };
}

export function getPool(): Pool {
  if (!poolInstance) {
    try {
      poolInstance = new Pool(buildPoolConfig());
      poolInstance.on('error', (err) => {
        console.error('[PostgresPool] Unexpected idle client error:', err.message);
      });
    } catch (err) {
      console.warn('[AI Studio] PostgreSQL not connected — mock pool active:', err instanceof Error ? err.message : err);
      poolInstance = {
        query: async () => ({ rows: [], rowCount: 0 }),
        connect: async () => ({
          query: async () => ({ rows: [], rowCount: 0 }),
          release: () => undefined,
        }),
        end: async () => undefined,
        on: () => undefined,
      } as unknown as Pool;
    }
  }
  return poolInstance;
}

export async function pgQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  try {
    return await getPool().query<T>(text, params);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database query failure';
    throw new Error(`Database error: ${message}`, { cause: err });
  }
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[PostgresPool] Rollback failed:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function pingPostgres(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  if (!isPostgresConfigured()) {
    return { ok: false, error: 'PostgreSQL connection parameters are not configured.' };
  }
  const start = Date.now();
  try {
    await getPool().query('SELECT 1 AS ok');
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'PostgreSQL connection failed',
    };
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

export function setPoolForTest(mockPool: Pool | null): void {
  poolInstance = mockPool;
}
