import { Pool, type QueryResultRow } from 'pg';

export interface QueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

interface DbAdapter {
  mode: 'postgres' | 'pglite';
  query: <T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[]
  ) => Promise<QueryResult<T>>;
  close: () => Promise<void>;
}

let adapterPromise: Promise<DbAdapter> | null = null;

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('railway.internal')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

async function createAdapter(): Promise<DbAdapter> {
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    let useSsl = shouldUseSsl(databaseUrl);
    let pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {})
    });

    try {
      await pool.query('SELECT 1');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!useSsl && (msg.includes('SSL') || msg.includes('ssl') || msg.includes('pg_hba'))) {
        await pool.end().catch(() => undefined);
        useSsl = true;
        pool = new Pool({
          connectionString: databaseUrl,
          max: 5,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
          ssl: { rejectUnauthorized: false }
        });
        await pool.query('SELECT 1');
      } else {
        throw err;
      }
    }

    return {
      mode: 'postgres',
      async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
        const res = await pool.query<T>(sql, params);
        return {
          rows: res.rows,
          rowCount: res.rowCount ?? res.rows.length
        };
      },
      async close() {
        await pool.end();
      }
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  const dataDir = process.env.PGLITE_DATA_DIR || './.pglite-data';
  const client = new PGlite(dataDir);
  await client.waitReady;

  return {
    mode: 'pglite',
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
      const res = await client.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length
      };
    },
    async close() {
      await client.close();
    }
  };
}

export async function getDb(): Promise<DbAdapter> {
  if (!adapterPromise) {
    adapterPromise = createAdapter();
  }
  return adapterPromise;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const db = await getDb();
  return db.query<T>(sql, params);
}
