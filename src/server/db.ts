export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  MEDIA_BUCKET?: R2Bucket;
  MEDIA_KV?: KVNamespace;
  JWT_SECRET?: string;
  ADMIN_PASSWORD?: string;
  TZ?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_API_BASE?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
}

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export function nowIso(): string {
  return new Date().toISOString();
}

function bindParams(stmt: D1PreparedStatement, params: unknown[] = []): D1PreparedStatement {
  if (!params.length) return stmt;
  const normalized = params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
  return stmt.bind(...normalized);
}

export async function query<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const trimmed = sql.trim();
  const stmt = bindParams(db.prepare(trimmed), params);
  const returnsRows =
    /^(SELECT|PRAGMA|WITH)\b/i.test(trimmed) || /\bRETURNING\b/i.test(trimmed);

  if (returnsRows) {
    const res = await stmt.all<T>();
    const rows = res.results ?? [];
    return {
      rows,
      rowCount: rows.length
    };
  }

  const res = await stmt.run();
  return {
    rows: [],
    rowCount: Number(res.meta?.changes ?? 0)
  };
}

export async function batch(
  db: D1Database,
  statements: Array<{ sql: string; params?: unknown[] }>
): Promise<void> {
  if (!statements.length) return;
  const stmts = statements.map((s) => bindParams(db.prepare(s.sql.trim()), s.params ?? []));
  await db.batch(stmts);
}
