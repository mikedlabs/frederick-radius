import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { isPromotedDataBuild } from "@/lib/data-release-mode";

type DB = ReturnType<typeof drizzle<typeof schema>>;
export type Database = DB;

let _db: DB | null = null;
let _sql: ReturnType<typeof postgres> | null = null;

function resolveUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.SUPABASE_DB_URL;
}

export function getDb(): DB | null {
  // Static generation must never depend on an optional live database. Pages
  // use their existing committed/empty fallbacks while runtime requests keep
  // the normal connection path.
  if (isPromotedDataBuild()) return null;
  if (_db) return _db;
  const url = resolveUrl();
  if (!url) return null;
  // Supabase's pooled connection (Supavisor transaction mode, port 6543 /
  // ?pgbouncer=true) requires prepare:false and max:1 per serverless instance.
  // Direct connection (port 5432) doesn't care, but max:10 per instance can
  // exhaust Postgres under cron + SSR concurrency. Detect the pooler from the
  // explicit flag/port OR the Supavisor host (pooler.supabase.*) so a URL that
  // relies on the host alone is still caught.
  const usesPgBouncer = /pgbouncer=true|:6543|pooler\.supabase\./.test(url);
  _sql = postgres(url, {
    prepare: !usesPgBouncer,
    max: usesPgBouncer ? 1 : 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  protectSharedConnection(_sql);
  _db = drizzle(_sql, { schema });
  return _db;
}

/** The parts of the driver's query class that the repairs below rely on. */
type DriverQuery = {
  forEachFn?: (row: unknown, answer: unknown[]) => void;
  cancel: () => void;
  canceller: ((query: DriverQuery) => void) | null;
  cancelled: unknown;
  strings: string[];
  args: unknown[];
};
const HARMLESS_STATEMENT = ["select 1"];

/**
 * In postgres 3.x, a query that stops early can damage the shared connection
 * for the queries after it, which often belong to another visitor. Every query,
 * tagged or drizzle, inherits the two repairs below. The library fixed both
 * faults only in 4.0, so remove this when the app moves to postgres 4.
 */
function protectSharedConnection(sql: ReturnType<typeof postgres>): void {
  // Building a query does not send it.
  const query = Object.getPrototypeOf(sql``) as DriverQuery;

  // The driver numbers rows with one counter per connection and resets it only
  // when a query completes. After a cancel or a server time limit in the middle
  // of an answer, the next answer starts with that many empty slots: a crash
  // for a reader that loops over rows, and a false "not found" for one that
  // takes the first row. Append each row to its own answer instead.
  // (porsager/postgres issues 1181, 1253, 1358)
  query.forEachFn = (row, answer) => {
    answer.push(row);
  };

  // The driver skips a query that is cancelled before it is sent, and then
  // never uses the connection that was opening for it again. With one
  // connection, every later read on this server waits until that connection
  // closes, up to an hour later. Send a harmless statement in place of the
  // cancelled one, so the connection moves on. (issues 1266, 1387)
  query.cancel = function (this: DriverQuery) {
    this.canceller?.(this);
    this.canceller = null;
    if (this.cancelled !== true) return;
    this.cancelled = null;
    this.strings = HARMLESS_STATEMENT;
    this.args = [];
  };
}

/** Raw postgres-js instance for tagged-template SQL (ingest pipeline). */
export function getSql(): ReturnType<typeof postgres> | null {
  if (_sql) return _sql;
  getDb(); // initializes _sql as a side effect
  return _sql;
}

export function dbAvailable(): boolean {
  return !isPromotedDataBuild() && Boolean(resolveUrl());
}

export async function closeDb(): Promise<void> {
  if (_sql) {
    await _sql.end();
    _sql = null;
    _db = null;
  }
}

export { schema };
