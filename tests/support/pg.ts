import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Db } from "@/lib/store/pg-store";

// An in-process Postgres with the REAL migrations (Supabase's auth/storage schemas stubbed).
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated, service_role;`;

export async function makeTestDb(): Promise<{ pg: PGlite; db: Db }> {
  const pg = new PGlite();
  await pg.exec(STUB);
  const dir = path.join(__dirname, "..", "..", "supabase", "migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await pg.exec(readFileSync(path.join(dir, f), "utf8"));
  const db: Db = {
    query: (s, p) => pg.query(s, p as never) as never,
    tx: (fn) => pg.transaction((tx) => fn({ query: (s, p) => tx.query(s, p as never) as never })),
  };
  return { pg, db };
}
