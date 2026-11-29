"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { guard, loginLimiter, throttled } from "@/lib/actions-util";
import { appMode } from "@/lib/config";
import { DomainError } from "@/lib/domain";
import { hashInviteCode, hashPassword, verifyPassword } from "@/lib/auth/password";
import { discardAccount, provisionAccount } from "@/lib/auth/accounts";
import { endSession, getViewer, setActiveChildCookie, setLeagueCookie, startSession } from "@/lib/auth/session";
import { sbCreateUser, sbDeleteUser, sbSignIn, sbSignOut } from "@/lib/auth/supabase-auth";
import { store } from "@/lib/store";

const DUMMY_HASH = hashPassword("not-a-real-password");
const supabase = () => appMode() === "supabase";

async function clientKey(extra: string) {
  const h = await headers();
  return `${h.get("x-forwarded-for") ?? "local"}:${extra}`;
}

const loginSchema = z.object({ username: z.string().trim().toLowerCase().min(1, "اكتب اسم المستخدم"), password: z.string().min(1, "اكتب كلمة السر") });

export async function loginAction(input: z.input<typeof loginSchema>) {
  return guard(async () => {
    const { username, password } = loginSchema.parse(input);
    const key = await clientKey(username);
    if (loginLimiter.blocked(key)) throw new DomainError("throttled", "محاولات كتير، استنى شوية وجرّب تاني.");
    const bad = () => {
      loginLimiter.fail(key);
      return new DomainError("bad_login", "اسم المستخدم أو كلمة السر غلط.");
    };
    if (supabase()) {
      const id = await sbSignIn(username, password);
      if (!id) throw bad();
      const leagues = await store.leaguesFor({ id });
      if (!leagues.length) {
        await sbSignOut(); // authenticated in Auth, but not an active member of any competition
        throw bad();
      }
      const acc = (await store.read(leagues[0])).accounts.find((a) => a.id === id && !a.disabled);
      if (!acc) {
        await sbSignOut();
        throw bad();
      }
      loginLimiter.reset(key);
      await setLeagueCookie(leagues[0]);
      return { admin: acc.role !== "guardian", choose: leagues.length > 1 || acc.role === "superadmin" };
    }
    // test mode: find the competition(s) this username belongs to
    const leagues = await store.leaguesFor({ username });
    const state = await store.read(leagues[0]);
    const acc = state.accounts.find((a) => a.username === username && !a.disabled);
    const okPw = verifyPassword(password, acc?.passwordHash ?? DUMMY_HASH);
    if (!acc || !okPw) throw bad();
    loginLimiter.reset(key);
    await startSession(acc.id);
    await setLeagueCookie(leagues[0]);
    return { admin: acc.role !== "guardian", choose: leagues.length > 1 || acc.role === "superadmin" };
  });
}

export async function logoutAction() {
  await endSession();
}

const joinSchema = z
  .object({
    code: z.string().trim().min(8, "اكتب كود الدعوة"),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,20}$/, "اسم المستخدم حروف إنجليزي صغيرة وأرقام فقط (3 لـ 20)"),
    password: z.string().min(8, "كلمة السر لازم تكون 8 حروف على الأقل").max(100),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "كلمتين السر مش متطابقين", path: ["confirm"] });

const BAD_INVITE = () => new DomainError("bad_invite", "كود الدعوة مش صحيح أو خلص وقته. اطلب كود جديد من الخادم.");

/** Servant-assisted onboarding: a one-time invitation code linked to ONE authorised child profile. */
export async function joinAction(input: z.input<typeof joinSchema>) {
  return guard(async () => {
    const v = joinSchema.parse(input);
    if (throttled(await clientKey("join"), 8)) throw new DomainError("throttled", "محاولات كتير، استنى شوية وجرّب تاني.");
    const codeHash = hashInviteCode(v.code);

    // Validate first, so we never create an Auth user for a bad code.
    const s0 = await store.read();
    const inv0 = s0.invites.find((i) => i.codeHash === codeHash);
    if (!inv0 || inv0.usedAt || new Date(inv0.expiresAt) < new Date()) throw BAD_INVITE();
    if (s0.accounts.some((a) => a.username === v.username)) throw new DomainError("username_taken", "اسم المستخدم ده مستخدم، اختار اسم تاني.");

    const { id: accountId, passwordHash } = await provisionAccount(v.username, v.password);
    try {
      await store.mutate(null, (s, ctx) => {
        const inv = s.invites.find((i) => i.codeHash === codeHash);
        if (!inv || inv.usedAt || new Date(inv.expiresAt) < ctx.now) throw BAD_INVITE();
        if (s.accounts.some((a) => a.username === v.username)) throw new DomainError("username_taken", "اسم المستخدم ده مستخدم، اختار اسم تاني.");
        s.accounts.push({ id: accountId, username: v.username, passwordHash, role: "guardian", childIds: [inv.childId], staffTeamId: null, classIds: [], disabled: false, createdAt: ctx.now.toISOString() });
        inv.usedAt = ctx.now.toISOString();
        s.audit.push({ id: randomUUID(), at: ctx.now.toISOString(), actorAccountId: accountId, action: "invite.redeem", entity: "child", entityId: inv.childId, reason: null, details: {} });
      });
    } catch (e) {
      await discardAccount(accountId); // no orphaned Auth users
      throw e;
    }
    if (supabase()) {
      if (!(await sbSignIn(v.username, v.password))) throw new DomainError("auth_failed", "اتعمل الحساب. ادخل من صفحة الدخول.");
    } else await startSession(accountId);
    return true;
  });
}

/** Switch between child profiles - only ones linked to this account are accepted. */
export async function switchChildAction(childId: string) {
  return guard(async () => {
    const v = await getViewer();
    if (!v || !v.account.childIds.includes(childId)) throw new DomainError("forbidden", "مش مسموح.");
    await setActiveChildCookie(childId);
    return true;
  });
}
