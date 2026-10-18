import { createClient } from "@supabase/supabase-js";
import { addDefaultActivities, emptyState } from "../src/lib/domain/bootstrap";
import { createPgDb, persist } from "../src/lib/store/pg-store";
import { toRows } from "../src/lib/store/pg-mapping";

// One-time production setup: creates the league (default season settings, the shared card template and the
// six standard activities - all editable later in the dashboard) and the first admin account.
// Refuses to run if a league already exists. No children, no rounds, no sample data are created.
//
//   ADMIN_EMAIL=you@church.org ADMIN_PASSWORD='a-long-password' LEAGUE_NAME='دوري الأبطال' npm run db:init
try {
  process.loadEnvFile(".env.local");
} catch {}
const { DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, LEAGUE_NAME } = process.env;
if (!DATABASE_URL || !NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("Set DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 10 characters).");

(async () => {
  const db = await createPgDb(DATABASE_URL);
  const existing = (await db.query("select count(*)::int n from leagues")).rows[0].n as number;
  if (existing > 0) throw new Error("A league already exists; nothing to do.");
  const admin = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const email = ADMIN_EMAIL.trim().toLowerCase();
  let id: string | undefined;
  const created = await admin.auth.admin.createUser({ email, password: ADMIN_PASSWORD, email_confirm: true });
  if (created.data.user) id = created.data.user.id;
  else {
    // user already exists in Auth: reuse it and reset its password to the given one
    const list = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    id = list.data.users.find((u) => u.email?.toLowerCase() === email)?.id;
    if (!id) throw new Error(`Could not create the Auth user: ${created.error?.message}`);
    await admin.auth.admin.updateUserById(id, { password: ADMIN_PASSWORD });
  }
  const now = new Date();
  const state = emptyState(now, { leagueName: LEAGUE_NAME ?? "دوري الأبطال" });
  const ctx = { now, actorAccountId: id };
  addDefaultActivities(state, ctx);
  state.accounts.push({ id, username: email, passwordHash: "", role: "superadmin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: now.toISOString() });
  await db.tx((q) => persist(q, {}, toRows(state)));
  console.log(`League "${state.league.name}" created. Sign in at /login with ${email}.`);
  process.exit(0);
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
