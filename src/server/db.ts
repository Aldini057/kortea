import { Pool, type QueryResultRow } from 'pg';

export interface QueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

export type DbQueryFn = <T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: unknown[]
) => Promise<QueryResult<T>>;

interface DbAdapter {
  mode: 'postgres' | 'pglite';
  query: DbQueryFn;
  withTransaction: <R>(fn: (txQuery: DbQueryFn) => Promise<R>) => Promise<R>;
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

function collectErrorText(err: unknown): { codes: string[]; message: string } {
  const codes: string[] = [];
  const messages: string[] = [];

  const inspect = (item: unknown) => {
    if (!item || typeof item !== 'object') {
      if (item) messages.push(String(item));
      return;
    }
    const obj = item as { code?: unknown; message?: unknown; errors?: unknown[] };
    if (typeof obj.code === 'string') codes.push(obj.code);
    if (typeof obj.message === 'string') messages.push(obj.message);
    if (Array.isArray(obj.errors)) {
      for (const nested of obj.errors) inspect(nested);
    }
  };

  inspect(err);
  return { codes, message: messages.join(' ') };
}

function isSslError(err: unknown): boolean {
  const { message } = collectErrorText(err);
  return message.includes('SSL') || message.includes('ssl') || message.includes('pg_hba');
}

function isTransientStartupError(err: unknown): boolean {
  const { codes, message } = collectErrorText(err);
  const transientCodes = ['ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', '57P03'];
  if (codes.some((c) => transientCodes.includes(c))) return true;
  return (
    message.includes('starting up') ||
    message.includes('Connection terminated') ||
    message.includes('ECONNREFUSED') ||
    message.includes('ETIMEDOUT')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createAdapter(): Promise<DbAdapter> {
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    let useSsl = shouldUseSsl(databaseUrl);
    const buildPool = (sslEnabled: boolean) =>
      new Pool({
        connectionString: databaseUrl,
        max: 5,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {})
      });

    let pool = buildPool(useSsl);
    const maxAttempts = 8;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await pool.query('SELECT 1');
        break;
      } catch (err) {
        if (!useSsl && isSslError(err)) {
          await pool.end().catch(() => undefined);
          useSsl = true;
          pool = buildPool(true);
          continue;
        }
        if (attempt < maxAttempts && isTransientStartupError(err)) {
          await sleep(750);
          continue;
        }
        await pool.end().catch(() => undefined);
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
      async withTransaction<R>(fn: (txQuery: DbQueryFn) => Promise<R>): Promise<R> {
        const client = await pool.connect();
        const txQuery: DbQueryFn = async <T extends QueryResultRow = QueryResultRow>(
          sql: string,
          params: unknown[] = []
        ) => {
          const res = await client.query<T>(sql, params);
          return {
            rows: res.rows,
            rowCount: res.rowCount ?? res.rows.length
          };
        };
        try {
          await client.query('BEGIN');
          const result = await fn(txQuery);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw err;
        } finally {
          client.release();
        }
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

  const pgliteQuery: DbQueryFn = async <T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ) => {
    const res = await client.query<T>(sql, params);
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length
    };
  };

  let txChain: Promise<unknown> = Promise.resolve();

  return {
    mode: 'pglite',
    query: pgliteQuery,
    withTransaction<R>(fn: (txQuery: DbQueryFn) => Promise<R>): Promise<R> {
      const run = txChain.then(async () => {
        await client.query('BEGIN');
        try {
          const result = await fn(pgliteQuery);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw err;
        }
      });
      txChain = run.catch(() => undefined);
      return run;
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

export async function withTransaction<R>(fn: (txQuery: DbQueryFn) => Promise<R>): Promise<R> {
  const db = await getDb();
  return db.withTransaction(fn);
}
