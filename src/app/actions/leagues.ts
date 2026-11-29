"use server";

import { z } from "zod";
import { guard } from "@/lib/actions-util";
import { DomainError, addDefaultActivities, audit, newLeagueState } from "@/lib/domain";
import { getSessionAccountId, setLeagueCookie } from "@/lib/auth/session";
import { store } from "@/lib/store";

// Competitions (one per school year). A super admin can enter all of them; everybody else belongs to exactly one.

export async function chooseLeagueAction(leagueId: string) {
  return guard(async () => {
    const id = await getSessionAccountId();
    const mine = id ? await store.leaguesFor({ id }) : [];
    if (!mine.includes(leagueId)) throw new DomainError("forbidden", "مش مسموح.");
    await setLeagueCookie(leagueId);
    return true;
  });
}

const nameSchema = z.string().trim().min(2, "اكتب اسم المسابقة").max(60);

/** Creates the second, fully separate competition. Super admin only. */
export async function createLeagueAction(input: { name: string }) {
  return guard(async () => {
    const name = nameSchema.parse(input.name);
    const id = await getSessionAccountId();
    const mine = id ? await store.leaguesFor({ id }) : [];
    if (!id || !mine.length) throw new DomainError("forbidden", "مش مسموح.");
    const source = await store.read(mine[0]);
    const me = source.accounts.find((a) => a.id === id);
    if (me?.role !== "superadmin") throw new DomainError("forbidden", "مش مسموح.");
    const all = await store.listLeagues();
    if (all.some((l) => l.name === name)) throw new DomainError("league_exists", "في مسابقة بنفس الاسم.");
    const now = new Date();
    const fresh = newLeagueState(source, now, { name, frame: all.length % 2 ? "emerald" : "gold", gradeLevel: 6, codePrefix: `g${all.length + 5}` });
    const ctx = { now, actorAccountId: id };
    addDefaultActivities(fresh, ctx); // the weekly attendance activities every competition needs
    audit(fresh, ctx, "league.create", "league", fresh.league.id, { name });
    try {
      await store.createLeague(fresh);
    } catch (e) {
      // 42703 = undefined column: the database has not been migrated to the latest version yet
      if ((e as { code?: string }).code === "42703" || /code_prefix/.test(String((e as Error)?.message))) throw new DomainError("migrate_needed", "قاعدة البيانات محتاجة تحديث: شغّل الأمر npm run db:migrate مرة واحدة وبعدين جرّب تاني.");
      throw e;
    }
    await setLeagueCookie(fresh.league.id);
    return { id: fresh.league.id };
  });
}

/** Renames a competition the super admin belongs to. */
export async function renameLeagueAction(leagueId: string, name: string) {
  return guard(async () => {
    const clean = nameSchema.parse(name);
    const id = await getSessionAccountId();
    const mine = id ? await store.leaguesFor({ id }) : [];
    if (!id || !mine.includes(leagueId)) throw new DomainError("forbidden", "مش مسموح.");
    await store.mutate(id, (s, ctx) => {
      if (s.accounts.find((a) => a.id === id)?.role !== "superadmin") throw new DomainError("forbidden", "مش مسموح.");
      s.league.name = clean;
      audit(s, ctx, "league.rename", "league", s.league.id, { name: clean });
    }, undefined, leagueId);
    return true;
  });
}
