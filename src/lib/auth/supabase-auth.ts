import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { ConfigError } from "../config";
import { DomainError } from "../domain/errors";

// Supabase Auth (APP_MODE=supabase). Children have no email, so each account gets a synthetic address
// username@AUTH_EMAIL_DOMAIN (never emailed: accounts are created pre-confirmed by the server).
// A real email (anything containing "@") is used as-is, e.g. for the admin.

function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new ConfigError("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required when APP_MODE=supabase.");
  return { url, anon };
}

export const emailFor = (username: string) =>
  username.includes("@") ? username.trim().toLowerCase() : `${username.trim().toLowerCase()}@${process.env.AUTH_EMAIL_DOMAIN ?? "league.example.com"}`;

async function serverClient() {
  const { url, anon } = env();
  const jar = await cookies();
  return createServerClient(url, anon, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) jar.set(name, value, options);
        } catch {
          /* called from a Server Component: proxy.ts refreshes cookies instead */
        }
      },
    },
  });
}

/** SERVER ONLY. Uses the service-role key to create pre-confirmed users. */
function adminClient() {
  const { url } = env();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new ConfigError("SUPABASE_SERVICE_ROLE_KEY is required when APP_MODE=supabase.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function sbSignIn(username: string, password: string): Promise<string | null> {
  const { data, error } = await (await serverClient()).auth.signInWithPassword({ email: emailFor(username), password });
  return error || !data.user ? null : data.user.id;
}

/** Validated with the Auth server (getUser), not just by decoding the cookie. */
export async function sbCurrentUserId(): Promise<string | null> {
  const { data } = await (await serverClient()).auth.getUser();
  return data.user?.id ?? null;
}

export async function sbSignOut() {
  await (await serverClient()).auth.signOut();
}

export async function sbCreateUser(username: string, password: string): Promise<string> {
  const { data, error } = await adminClient().auth.admin.createUser({ email: emailFor(username), password, email_confirm: true });
  if (error || !data.user) {
    if (/already|registered|exists/i.test(error?.message ?? "")) throw new DomainError("username_taken", "اسم المستخدم ده مستخدم، اختار اسم تاني.");
    throw new DomainError("auth_create_failed", "مش قادرين نعمل الحساب دلوقتي، جرّب تاني.");
  }
  return data.user.id;
}

export async function sbDeleteUser(id: string) {
  await adminClient().auth.admin.deleteUser(id).catch(() => undefined);
}

export async function sbSetPassword(id: string, password: string) {
  const { error } = await adminClient().auth.admin.updateUserById(id, { password });
  if (error) throw new DomainError("auth_update_failed", "مش قادرين نغيّر كلمة السر.");
}
