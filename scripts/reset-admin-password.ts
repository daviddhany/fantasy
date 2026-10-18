import { createClient } from "@supabase/supabase-js";

// Sets a new password for an existing admin:  ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:reset
try {
  process.loadEnvFile(".env.local");
} catch {}
const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 10 characters).");

(async () => {
  const sb = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const email = ADMIN_EMAIL.trim().toLowerCase();
  const list = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const id = list.data.users.find((u) => u.email?.toLowerCase() === email)?.id;
  if (!id) throw new Error(`No Auth user with the email ${email}.`);
  const r = await sb.auth.admin.updateUserById(id, { password: ADMIN_PASSWORD });
  if (r.error) throw new Error(r.error.message);
  console.log(`Password updated for ${email}.`);
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
