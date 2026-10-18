import { createClient } from "@supabase/supabase-js";
import { createPgDb } from "../src/lib/store/pg-store";

// Pre-flight check before going live:  npm run check:env
try {
  process.loadEnvFile(".env.local");
} catch {}
const e = process.env;
const results: [string, boolean, string][] = [];
const ok = (name: string, pass: boolean, hint = "") => results.push([name, pass, hint]);

ok("NEXT_PUBLIC_SUPABASE_URL", !!e.NEXT_PUBLIC_SUPABASE_URL);
ok("NEXT_PUBLIC_SUPABASE_ANON_KEY", !!e.NEXT_PUBLIC_SUPABASE_ANON_KEY);
ok("SUPABASE_SERVICE_ROLE_KEY", !!e.SUPABASE_SERVICE_ROLE_KEY);
ok("DATABASE_URL", !!e.DATABASE_URL);
ok("CRON_SECRET (>= 16 chars)", (e.CRON_SECRET?.length ?? 0) >= 16, "openssl rand -hex 32");
ok("APP_MODE is not 'test'", e.APP_MODE !== "test");

(async () => {
  if (e.DATABASE_URL) {
    try {
      const db = await createPgDb(e.DATABASE_URL);
      const t = await db.query("select to_regclass('public.leagues') as t, to_regclass('public.team_drafts') as d");
      ok("database reachable", true);
      ok("migrations applied (npm run db:migrate)", !!t.rows[0].t && !!t.rows[0].d);
      const n = (await db.query("select count(*)::int n from leagues")).rows[0]?.n as number | undefined;
      ok("league created (npm run db:init)", (n ?? 0) > 0);
    } catch (err) {
      ok("database reachable", false, err instanceof Error ? err.message : String(err));
    }
  }
  if (e.NEXT_PUBLIC_SUPABASE_URL && e.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const s = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
      const { data, error } = await s.storage.listBuckets();
      const b = data?.find((x) => x.name === "player-photos");
      ok("supabase API reachable", !error, error?.message);
      ok("private bucket 'player-photos' exists and is not public", !!b && !b.public);
    } catch (err) {
      ok("supabase API reachable", false, err instanceof Error ? err.message : String(err));
    }
  }
  for (const [n, pass, hint] of results) console.log(`${pass ? "OK  " : "FAIL"}  ${n}${!pass && hint ? `  (${hint})` : ""}`);
  process.exit(results.every((r) => r[1]) ? 0 : 1);
})();
