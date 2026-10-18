import { createClient } from "@supabase/supabase-js";
import { createPgDb } from "../src/lib/store/pg-store";

// Changes an admin's login email:  OLD_EMAIL=... NEW_EMAIL=... npm run admin:email
try {
  process.loadEnvFile(".env.local");
} catch {}
const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, OLD_EMAIL, NEW_EMAIL } = process.env;
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !DATABASE_URL) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and DATABASE_URL.");
if (!OLD_EMAIL || !NEW_EMAIL || !/^\S+@\S+\.\S+$/.test(NEW_EMAIL)) throw new Error("Set OLD_EMAIL and NEW_EMAIL (a valid email).");

(async () => {
  const oldEmail = OLD_EMAIL.trim().toLowerCase();
  const email = NEW_EMAIL.trim().toLowerCase();
  const sb = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const list = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const id = list.data.users.find((u) => u.email?.toLowerCase() === oldEmail)?.id;
  if (!id) throw new Error(`No Auth user with the email ${oldEmail}.`);
  if (list.data.users.some((u) => u.email?.toLowerCase() === email)) throw new Error(`${email} is already used by another account.`);
  const db = await createPgDb(DATABASE_URL);
  const isAdmin = (await db.query("select 1 from league_memberships where user_id = $1 and role in ('admin','superadmin')", [id])).rows.length > 0;
  if (!isAdmin) throw new Error("That account is not an admin (children keep their own username).");
  const r = await sb.auth.admin.updateUserById(id, { email, email_confirm: true });
  if (r.error) throw new Error(r.error.message);
  await db.query("update profiles set username = $2, display_name = $2 where id = $1", [id, email]);
  console.log(`Login email changed: ${oldEmail} -> ${email}. The password stays the same.`);
  process.exit(0);
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
