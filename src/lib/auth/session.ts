import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { appMode } from "../config";
import { LEAGUE_COOKIE, store } from "../store";
import { sbCurrentUserId, sbSignOut } from "./supabase-auth";
import { isAdmin, isFullAdmin, type Account, type FantasyTeam, type State } from "../domain";

// Demo-mode sessions: HMAC-signed, HttpOnly, SameSite=Lax cookies. In Supabase mode this module is
// replaced by Supabase Auth (@supabase/ssr) - see README. No passwords or PINs are ever stored in plaintext.

const COOKIE = "cl_session";
const CHILD_COOKIE = "cl_child";
const TTL_MS = 7 * 24 * 3600 * 1000;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET (>= 32 chars) is required");
  return "dev-only-insecure-session-secret-do-not-use-in-production";
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (p: string) => createHmac("sha256", secret()).update(p).digest("base64url");

export function makeToken(accountId: string, now = Date.now()): string {
  const payload = b64(JSON.stringify({ a: accountId, exp: now + TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

export function readToken(token: string | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const { a: id, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { a: string; exp: number };
    return exp > now ? id : null;
  } catch {
    return null;
  }
}

export async function startSession(accountId: string) {
  const jar = await cookies();
  jar.set(COOKIE, makeToken(accountId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TTL_MS / 1000,
  });
}

export async function endSession() {
  const jar = await cookies();
  if (appMode() === "supabase") await sbSignOut();
  jar.delete(COOKIE);
  jar.delete(CHILD_COOKIE);
  jar.delete(LEAGUE_COOKIE);
}

/** Remembers which competition this browser is working in (always re-validated against the account's memberships). */
export async function setLeagueCookie(leagueId: string) {
  const jar = await cookies();
  jar.set(LEAGUE_COOKIE, leagueId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TTL_MS / 1000 });
}

/** The signed-in account id, whatever competition the cookie points at (null when not signed in). */
export async function getSessionAccountId(): Promise<string | null> {
  const jar = await cookies();
  return appMode() === "supabase" ? await sbCurrentUserId() : readToken(jar.get(COOKIE)?.value);
}

/**
 * No viewer in the current competition: either not signed in, or the cookie points at a competition this account does not
 * belong to (cleared cookie, second competition). In the second case sync the cookie through a route handler.
 */
export async function redirectNoViewer(): Promise<never> {
  const id = await getSessionAccountId();
  if (id) {
    const leagues = await store.leaguesFor({ id });
    if (leagues.length) redirect(`/api/league/switch?to=${leagues[0]}`);
  }
  redirect("/login");
}

export async function setActiveChildCookie(childId: string) {
  const jar = await cookies();
  jar.set(CHILD_COOKIE, childId, { httpOnly: true, sameSite: "lax", path: "/" });
}

export interface ViewerCtx {
  state: State;
  account: Account;
  isAdmin: boolean;
  /** child profile currently acted for - always validated against account.childIds */
  activeChildId: string | null;
  team: FantasyTeam | null;
}

export async function getViewer(): Promise<ViewerCtx | null> {
  const jar = await cookies();
  const id = appMode() === "supabase" ? await sbCurrentUserId() : readToken(jar.get(COOKIE)?.value);
  if (!id) return null;
  const state = await store.read();
  const account = state.accounts.find((a) => a.id === id && !a.disabled);
  if (!account) return null;
  // Never trust the cookie alone: the active child must be one of the profiles linked to this account.
  const wanted = jar.get(CHILD_COOKIE)?.value;
  const activeChildId = account.childIds.includes(wanted ?? "") ? wanted! : account.childIds[0] ?? null;
  const team = state.teams.find((t) => t.managerChildId === activeChildId && !t.archived) ?? null;
  return { state, account, isAdmin: isAdmin(account), activeChildId, team };
}

export async function requireViewer(): Promise<ViewerCtx> {
  const v = await getViewer();
  if (!v) return redirectNoViewer();
  return v;
}

export async function requireSuperAdmin(): Promise<ViewerCtx> {
  const v = await requireViewer();
  if (v.account.role !== "superadmin") redirect(v.isAdmin ? "/admin" : "/dashboard");
  return v;
}

/** An admin that is not limited to some classes (settings, rounds, activities, sheets, exports). */
export async function requireFullAdmin(): Promise<ViewerCtx> {
  const v = await requireAdmin();
  if (!isFullAdmin(v.state, v.account)) redirect("/admin");
  return v;
}

export async function requireAdmin(): Promise<ViewerCtx> {
  const v = await requireViewer();
  if (!v.isAdmin) redirect("/dashboard");
  return v;
}

/** A guardian/child manager acting for a linked child profile. */
export async function requireManager(): Promise<ViewerCtx & { activeChildId: string }> {
  const v = await requireViewer();
  if (v.isAdmin && !v.activeChildId) redirect("/admin");
  if (!v.activeChildId) redirect("/login");
  return v as ViewerCtx & { activeChildId: string };
}
