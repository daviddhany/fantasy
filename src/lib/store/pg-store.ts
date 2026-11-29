import { ConfigError } from "../config";
import { advanceRounds, roundsNeedAdvance, type Ctx, type State } from "../domain";
import { TABLES, fromRows, toRows, type Row, type Rows, type TableDef } from "./pg-mapping";

// Postgres-backed store (Supabase's Postgres or any Postgres). Every mutation is ONE transaction:
//   advisory lock -> load all rows -> engine runs on the in-memory State -> diff -> write -> commit.
// Concurrent requests are serialised by the advisory lock; an engine error rolls everything back.
// Authorization stays in the app (this connection bypasses RLS); RLS protects direct client access.

export interface Q {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export interface Db extends Q {
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
}

const LOCK_KEY = 727_001;

/**
 * Every table in ONE statement (one network round trip, one consistent snapshot). Loading ~40 tables one by one
 * made every page wait for ~40 round trips to the database.
 */
export async function loadRows(q: Q): Promise<Rows> {
  const parts: string[] = [];
  // jsonb_build_object takes at most 100 arguments (50 pairs): build in chunks and merge with ||
  for (let i = 0; i < TABLES.length; i += 40) {
    const pairs = TABLES.slice(i, i + 40).map((t) => `'${t.name}', coalesce((select jsonb_agg(to_jsonb(x)) from ${t.name} x), '[]'::jsonb)`);
    parts.push(`jsonb_build_object(${pairs.join(", ")})`);
  }
  const res = await q.query(`select ${parts.join(" || ")} as r`);
  const raw = res.rows[0].r;
  const all = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, Row[]>;
  const out: Rows = {};
  for (const t of TABLES) out[t.name] = all[t.name] ?? [];
  return out;
}

export async function loadState(q: Q, leagueId?: string): Promise<State> {
  return fromRows(await loadRows(q), leagueId);
}

export interface LeagueInfo {
  id: string;
  name: string;
}

const key = (t: TableDef, r: Row) => t.pk.map((k) => String(r[k])).join("|");
/** Deep, key-sorted JSON so jsonb key reordering never looks like a change. */
const stable = (v: unknown): unknown => (Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Row)[k])])) : v ?? null);
export const canon = (r: Row) => JSON.stringify(stable(r));

function insertSql(t: TableDef, r: Row) {
  const cols = Object.keys(r);
  const ph = cols.map((c, i) => `$${i + 1}${t.jsonb?.includes(c) ? "::jsonb" : ""}`);
  return { sql: `insert into ${t.name} (${cols.join(",")}) values (${ph.join(",")})`, params: cols.map((c) => (t.jsonb?.includes(c) ? JSON.stringify(r[c] ?? null) : r[c] ?? null)) };
}
function updateSql(t: TableDef, r: Row) {
  const cols = Object.keys(r).filter((c) => !t.pk.includes(c));
  const params: unknown[] = cols.map((c) => (t.jsonb?.includes(c) ? JSON.stringify(r[c] ?? null) : r[c] ?? null));
  const set = cols.map((c, i) => `${c}=$${i + 1}${t.jsonb?.includes(c) ? "::jsonb" : ""}`);
  const where = t.pk.map((k, i) => `${k}=$${cols.length + i + 1}`);
  params.push(...t.pk.map((k) => r[k]));
  return { sql: `update ${t.name} set ${set.join(",")} where ${where.join(" and ")}`, params };
}
function deleteSql(t: TableDef, r: Row) {
  return { sql: `delete from ${t.name} where ${t.pk.map((k, i) => `${k}=$${i + 1}`).join(" and ")}`, params: t.pk.map((k) => r[k]) };
}

/** Writes only what changed: deletes (children first), updates, inserts (parents first). */
export async function persist(q: Q, before: Rows, after: Rows): Promise<number> {
  const del: { t: TableDef; r: Row }[] = [];
  const upd: { t: TableDef; r: Row }[] = [];
  const ins: { t: TableDef; r: Row }[] = [];
  for (const t of TABLES) {
    const b = new Map((before[t.name] ?? []).map((r) => [key(t, r), r]));
    const a = new Map((after[t.name] ?? []).map((r) => [key(t, r), r]));
    for (const [k, r] of b) if (!a.has(k)) del.push({ t, r });
    for (const [k, r] of a) {
      const old = b.get(k);
      if (!old) ins.push({ t, r });
      else if (canon(old) !== canon(r)) {
        if (t.replace) {
          del.push({ t, r: old });
          ins.push({ t, r });
        } else upd.push({ t, r });
      }
    }
  }
  const order = (t: TableDef) => TABLES.indexOf(t);
  del.sort((x, y) => order(y.t) - order(x.t));
  ins.sort((x, y) => order(x.t) - order(y.t));
  // one_open_round (partial unique index): close the old round before opening the next one
  upd.sort((x, y) => order(x.t) - order(y.t) || Number(x.r.status === "open") - Number(y.r.status === "open"));
  // snapshots are immutable; deleting a team / resetting the competition removes them on purpose (see migration 0010)
  if (del.some((d) => d.t.name.includes("snapshot"))) await q.query("select set_config('app.allow_snapshot_delete', 'on', true)");
  for (const { t, r } of del) {
    const s = deleteSql(t, r);
    await q.query(s.sql, s.params);
  }
  for (const { t, r } of upd) {
    const s = updateSql(t, r);
    await q.query(s.sql, s.params);
  }
  for (const { t, r } of ins) {
    const s = insertSql(t, r);
    await q.query(s.sql, s.params);
  }
  return del.length + upd.length + ins.length;
}

export function createPgStore(db: Db) {
  return {
    async ping() {
      await db.query("select 1");
    },

    /** Lock-free read; if a deadline has passed it falls back to a locking transaction (lazy scheduler). */
    async read(now = new Date(), leagueId?: string): Promise<State> {
      const s = await loadState(db, leagueId); // a single statement: no transaction needed
      if (!roundsNeedAdvance(s, now)) return s;
      return this.mutate(null, (st) => st, now, s.league.id);
    },

    /** All competitions (oldest first = the default one). */
    async listLeagues(): Promise<LeagueInfo[]> {
      const res = await db.query("select id, name from leagues order by created_at, id");
      return res.rows.map((x) => ({ id: x.id as string, name: x.name as string }));
    },

    /** The competitions an account is an active member of (oldest first). */
    async leaguesFor(userId: string): Promise<string[]> {
      const res = await db.query("select m.league_id from league_memberships m join leagues l on l.id = m.league_id where m.user_id = $1 and not m.disabled order by l.created_at, l.id", [userId]);
      return res.rows.map((x) => x.league_id as string);
    },

    /** Adds a brand-new competition (with the memberships of its accounts) in one transaction. */
    async createLeague(state: State): Promise<void> {
      await db.tx(async (q) => {
        await q.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
        const after = toRows(state);
        // profiles that already exist (a super admin shared by both competitions) must not be inserted twice
        const existing = await q.query("select id from profiles where id = any($1::uuid[])", [state.accounts.map((a) => a.id)]);
        const have = new Set(existing.rows.map((x) => x.id as string));
        const before: Rows = Object.fromEntries(TABLES.map((t) => [t.name, [] as Row[]]));
        before.profiles = after.profiles.filter((p) => have.has(p.id as string));
        await persist(q, before, after);
      });
    },

    async mutate<T>(actorAccountId: string | null, fn: (state: State, ctx: Ctx) => T, now = new Date(), leagueId?: string): Promise<T> {
      return db.tx(async (q) => {
        await q.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
        const state = await loadState(q, leagueId);
        const before = toRows(state);
        const ctx: Ctx = { now, actorAccountId };
        advanceRounds(state, ctx);
        const result = fn(state, ctx);
        await persist(q, before, toRows(state));
        return result;
      });
    },

    /** For `read()` callers that need the post-lock state. */
    async load(leagueId?: string): Promise<State> {
      return loadState(db, leagueId);
    },
  };
}

// ---------------------------------------------------------------- node-postgres adapter

export async function createPgDb(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url, max: 5, ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false } });
  return {
    query: (sql, params) => pool.query(sql, params as never) as never,
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const out = await fn({ query: (sql, params) => c.query(sql, params as never) as never });
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
  };
}

let singleton: ReturnType<typeof createPgStore> | null = null;

export async function getPgStore() {
  if (singleton) return singleton;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ConfigError("DATABASE_URL is required when APP_MODE=supabase (Supabase → Project Settings → Database → Connection string).");
  singleton = createPgStore(await createPgDb(url));
  return singleton;
}
