import { getT } from "@/lib/i18n/server";
import { ChildrenClient, type ChildRow } from "@/components/admin/children-client";
import { requireAdmin } from "@/lib/auth/session";
import { adminScope } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function ChildrenPage() {
  const t = await getT();
  const { state: s, account } = await requireAdmin();
  const scope = adminScope(s, account);
  const mine = (classId: string | null) => scope === null || (!!classId && scope.has(classId));
  const now = Date.now();
  const rows: ChildRow[] = s.children.filter((c) => (c.isServant ? scope === null : mine(c.classId))).map((c) => {
    const acc = s.accounts.find((a) => a.role === "guardian" && a.childIds.includes(c.id));
    const team = s.teams.find((t) => t.managerChildId === c.id && !t.archived);
    return {
      id: c.id,
      code: c.code,
      classId: c.classId,
      gradeId: c.isServant ? null : s.classes.find((k) => k.id === c.classId)?.gradeId ?? null,
      isServant: c.isServant,
      name: c.displayName,
      available: c.available,
      archived: c.archived,
      hasTeam: !!team,
      teamName: team?.name ?? null,
      account: acc ? { id: acc.id, username: acc.username, disabled: acc.disabled } : null,
      inviteLive: s.invites.some((i) => i.childId === c.id && !i.usedAt && new Date(i.expiresAt).getTime() > now),
    };
  });
  return (
    <>
      <p className="text-sm text-white/70">{t("الدخول بدعوة فقط: اعمل كود لكل طفل، والطفل أو ولي الأمر يفعّل حسابه باسم مستخدم وكلمة سر (مش محتاج إيميل). كل حساب مربوط بطفل واحد بس ومينفعش يتحوّل لحد تاني.")}</p>
      <ChildrenClient rows={rows} grades={s.grades.map((g) => ({ id: g.id, name: g.name, level: g.level }))} classes={s.classes.filter((k) => mine(k.id)).map((k) => ({ id: k.id, name: k.name, gradeId: k.gradeId, kids: s.children.filter((c) => c.classId === k.id).length }))} canEditClasses={scope === null} />
    </>
  );
}
