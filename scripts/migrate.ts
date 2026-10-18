import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createPgDb } from "../src/lib/store/pg-store";

// Applies supabase/migrations/*.sql through DATABASE_URL (alternative to `supabase db push`).
// Each file runs once, in a transaction, and is recorded in app_migrations.
try {
  process.loadEnvFile(".env.local");
} catch {}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL (Supabase → Project Settings → Database → Connection string).");

(async () => {
  const db = await createPgDb(url);
  await db.query("create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from app_migrations")).rows.map((r) => r.name as string));
  const dir = path.join(process.cwd(), "supabase", "migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) {
      console.log(`skip   ${f}`);
      continue;
    }
    await db.tx(async (q) => {
      await q.query(readFileSync(path.join(dir, f), "utf8"));
      await q.query("insert into app_migrations (name) values ($1)", [f]);
    });
    console.log(`applied ${f}`);
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
