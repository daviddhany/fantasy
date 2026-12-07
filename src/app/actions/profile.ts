"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard } from "@/lib/actions-util";
import { DomainError, TEAM_BADGES, canManageChildIn, canManageTeam, setAvatarPreset, updateChild, updateTeamIdentity } from "@/lib/domain";
import { requireViewer } from "@/lib/auth/session";
import { store } from "@/lib/store";

// A child's own data (avatar, team name/badge, photo) can be edited by the child's authorised manager account
// OR by a servant (admin). The display name is changed by servants only. Ownership is always re-checked on the server.

async function actor(childId?: string, teamId?: string) {
  const v = await requireViewer();
  const ok = childId ? canManageChildIn(v.state, v.account, childId) : teamId ? canManageTeam(v.state, v.account, teamId) : false;
  if (!ok) throw new DomainError("forbidden", "مش مسموح.");
  return v;
}

export async function renameChildAction(childId: string, displayName: string) {
  return guard(async () => {
    const v = await actor(childId);
    if (!v.isAdmin) throw new DomainError("forbidden", "تغيير الاسم من صلاحيات الخادم بس.");
    const name = z.string().trim().min(2, "الاسم قصير").max(24, "الاسم طويل").parse(displayName);
    await store.mutate(v.account.id, (s, ctx) => updateChild(s, ctx, { childId, displayName: name }));
    revalidatePath("/", "layout");
    return true;
  });
}

export async function setAvatarAction(childId: string, preset: number) {
  return guard(async () => {
    const v = await actor(childId);
    const n = z.number().int().min(0).max(11).parse(preset);
    await store.mutate(v.account.id, (s, ctx) => setAvatarPreset(s, ctx, childId, n));
    revalidatePath("/", "layout");
    return true;
  });
}

const teamSchema = z.object({
  name: z.string().trim().min(2, "اسم الفريق لازم يكون حرفين على الأقل").max(24, "اسم الفريق طويل (24 حرف كحد أقصى)"),
  badge: z.enum(TEAM_BADGES, { message: "اختار شعار" }),
});

export async function updateTeamIdentityAction(teamId: string, input: z.input<typeof teamSchema>) {
  return guard(async () => {
    const v = await actor(undefined, teamId);
    const p = teamSchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) => updateTeamIdentity(s, ctx, { teamId, ...p }));
    revalidatePath("/", "layout");
    return true;
  });
}
