"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard } from "@/lib/actions-util";
import { appMode } from "@/lib/config";
import { DomainError, audit, canAdminChild, createStaffTeam, deleteAdmin, deleteStaffTeam, isAdmin, setAdminAssignment, updateStaffTeam } from "@/lib/domain";
import { discardAccount, provisionAccount, setPassword } from "@/lib/auth/accounts";
import { generatePassword, verifyPassword } from "@/lib/auth/password";
import { requireAdmin, requireSuperAdmin, requireViewer } from "@/lib/auth/session";
import { sbSignIn } from "@/lib/auth/supabase-auth";
import { store } from "@/lib/store";

// People management. Only the super admin creates / disables admins; any admin may reset a child's password.
// Passwords are random and shown ONCE to the servant who asked for them; they are never stored in readable form.

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.@-]{3,60}$/, "اسم المستخدم حروف إنجليزي صغيرة وأرقام فقط (3 لـ 60)");

export async function createAdminAction(input: { username: string; password?: string; staffTeamId?: string | null; classIds?: string[]; gradeIds?: string[] }) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    const username = usernameSchema.parse(input.username);
    const password = input.password?.trim() ? z.string().min(10, "كلمة السر لازم تكون 10 حروف على الأقل").parse(input.password.trim()) : generatePassword();
    if ((await store.read()).accounts.some((a) => a.username === username)) throw new DomainError("username_taken", "اسم المستخدم ده مستخدم، اختار اسم تاني.");
    const { id, passwordHash } = await provisionAccount(username, password);
    try {
      await store.mutate(v.account.id, (s, ctx) => {
        if (s.accounts.some((a) => a.username === username)) throw new DomainError("username_taken", "اسم المستخدم ده مستخدم، اختار اسم تاني.");
        s.accounts.push({ id, username, passwordHash, role: "admin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: ctx.now.toISOString() });
        setAdminAssignment(s, ctx, { accountId: id, staffTeamId: input.staffTeamId ?? null, classIds: input.classIds ?? [], gradeIds: input.gradeIds ?? [] });
        audit(s, ctx, "admin.create", "account", id, { username });
      });
    } catch (e) {
      await discardAccount(id);
      throw e;
    }
    revalidatePath("/admin/admins");
    return { username, password };
  });
}

export async function setAdminDisabledAction(accountId: string, disabled: boolean) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    await store.mutate(v.account.id, (s, ctx) => {
      const a = s.accounts.find((x) => x.id === accountId);
      if (!a || a.role !== "admin") throw new DomainError("forbidden", "مش ممكن تعدّل الحساب ده.");
      a.disabled = disabled;
      audit(s, ctx, disabled ? "admin.disable" : "admin.enable", "account", a.id, { username: a.username });
    });
    revalidatePath("/admin/admins");
    return true;
  });
}

/** New random password for a child's account (any admin) or for an admin's account (super admin only). */
export async function resetPasswordAction(accountId: string) {
  return guard(async () => {
    const v = await requireAdmin();
    const s0 = await store.read();
    const target = s0.accounts.find((a) => a.id === accountId);
    if (!target || target.role === "superadmin") throw new DomainError("forbidden", "مش ممكن تعدّل الحساب ده.");
    if (target.role === "admin" && v.account.role !== "superadmin") throw new DomainError("forbidden", "مش ممكن تعدّل الحساب ده.");
    if (target.role === "guardian" && !target.childIds.every((c) => canAdminChild(s0, v.account, c))) throw new DomainError("forbidden", "الطفل ده مش من الفصول اللي إنت مسؤول عنها.");
    const password = generatePassword();
    const hash = await setPassword(target.id, password);
    await store.mutate(v.account.id, (s, ctx) => {
      const a = s.accounts.find((x) => x.id === accountId)!;
      if (appMode() === "test") a.passwordHash = hash;
      audit(s, ctx, "account.password_reset", "account", a.id, { username: a.username });
    });
    return { username: target.username, password };
  });
}

const changeSchema = z.object({
  current: z.string().min(1, "اكتب كلمة السر الحالية"),
  next: z.string().min(8, "كلمة السر لازم تكون 8 حروف على الأقل").max(100),
});

export async function changeMyPasswordAction(input: z.input<typeof changeSchema>) {
  return guard(async () => {
    const v = await requireViewer();
    const { current, next } = changeSchema.parse(input);
    const wrong = new DomainError("bad_login", "كلمة السر الحالية غلط.");
    if (appMode() === "supabase") {
      if (!(await sbSignIn(v.account.username, current))) throw wrong;
    } else if (!verifyPassword(current, v.account.passwordHash)) throw wrong;
    const hash = await setPassword(v.account.id, next);
    await store.mutate(v.account.id, (s, ctx) => {
      const a = s.accounts.find((x) => x.id === v.account.id)!;
      if (appMode() === "test") a.passwordHash = hash;
      audit(s, ctx, "account.password_change", "account", a.id);
    });
    return true;
  });
}

void randomUUID;
void isAdmin;

// ------------------------------------------------------------------ servant groups and class responsibility (super admin)

export async function createStaffTeamAction(input: { name: string; classIds: string[]; gradeIds?: string[] }) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    await store.mutate(v.account.id, (s, ctx) => createStaffTeam(s, ctx, input));
    revalidatePath("/admin/admins");
    return true;
  });
}

export async function updateStaffTeamAction(input: { teamId: string; name?: string; classIds?: string[]; gradeIds?: string[] }) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    await store.mutate(v.account.id, (s, ctx) => updateStaffTeam(s, ctx, input));
    revalidatePath("/admin/admins");
    return true;
  });
}

export async function deleteStaffTeamAction(teamId: string) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    await store.mutate(v.account.id, (s, ctx) => deleteStaffTeam(s, ctx, teamId));
    revalidatePath("/admin/admins");
    return true;
  });
}

/** Puts an admin in a group and/or makes them responsible for classes. Empty = all classes. */
export async function assignAdminAction(input: { accountId: string; staffTeamId: string | null; classIds: string[]; gradeIds?: string[] }) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    await store.mutate(v.account.id, (s, ctx) => setAdminAssignment(s, ctx, input));
    revalidatePath("/", "layout");
    return true;
  });
}

/** Removes an admin completely: from the league and from the login provider (super admin only). */
export async function deleteAdminAction(accountId: string) {
  return guard(async () => {
    const v = await requireSuperAdmin();
    if (accountId === v.account.id) throw new DomainError("forbidden", "مش ممكن تمسح حسابك إنت.");
    await store.mutate(v.account.id, (s, ctx) => deleteAdmin(s, ctx, accountId));
    await discardAccount(accountId);
    revalidatePath("/admin/admins");
    return true;
  });
}
