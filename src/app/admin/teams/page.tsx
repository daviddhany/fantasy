import Link from "next/link";
import { includeLateSquadsAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/use-action";
import { getT } from "@/lib/i18n/server";
import { ClearChipButton, DeleteTeamButton } from "@/components/admin/small-actions";
import { requireAdmin } from "@/lib/auth/session";
import { adminScope } from "@/lib/domain";
import { CHIP_NAMES_AR, chipAvailability, lastClosedRound, lateSquadTeams, seasonTotals, squadIds, type ChipType } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function TeamsPage() {
  const t = await getT();
  const { state: s, account } = await requireAdmin();
  const scope = adminScope(s, account);
  const inScope = (managerId: string) => scope === null || scope.has(s.children.find((c) => c.id === managerId)?.classId ?? "");
  const totals = seasonTotals(s);
  const open = s.rounds.find((r) => r.status === "open");
  const name = (id: string) => s.children.find((c) => c.id === id)?.displayName ?? id;
  const closed = lastClosedRound(s);
  const late = closed && scope === null ? lateSquadTeams(s, closed.id) : [];
  return (
    <>
    {closed && late.length > 0 && (
      <section className="panel space-y-2" data-testid="late-squads">
        <h2 className="text-lg font-black text-accent">{t("فرق ما اتحسبتش في")} {t.data(closed.name)}</h2>
        <p className="text-sm">{t("تشكيلتهم ما كانتش جاهزة وقت القفل وبقت كاملة دلوقتي:")} <b>{late.map((x) => x.name).join(t("، "))}</b></p>
        <ActionButton action={includeLateSquadsAction.bind(null, closed.id)} confirmText={t("تحسب الفرق دي في الجولة بتشكيلتها الحالية؟ الترتيب هيتغير.")}>
          {t("احسبهم في الجولة")}
        </ActionButton>
      </section>
    )}
    <section className="panel overflow-x-auto">
      <h2 className="mb-2 text-xl font-black text-accent">{t("الفرق والشيبات")}</h2>
      <table className="w-full min-w-[60rem]" data-testid="teams-table">
        <thead>
          <tr><th className="th">{t("الفريق")}</th><th className="th">{t("المدير")}</th><th className="th">{t("التشكيلة")}</th><th className="th">{t("اللاعبين")}</th><th className="th">{t("تحويلات مجانية")}</th><th className="th">{t("شيب الجولة المفتوحة")}</th><th className="th">{t("شيبات مستهلكة")}</th><th className="th">{t("نقاط الموسم")}</th><th className="th">{t("إجراءات")}</th></tr>
        </thead>
        <tbody>
          {s.teams.filter((tm) => !tm.archived && inScope(tm.managerChildId)).map((tm) => {
            const act = open ? s.chipActivations.find((a) => a.teamId === tm.id && a.roundId === open.id && a.status === "active") : null;
            const left = chipAvailability(s, tm.id);
            const used = (Object.keys(left) as ChipType[]).filter((c) => left[c].left < s.season.chips[c].usesPerSeason);
            return (
              <tr key={tm.id} className="border-t border-white/10">
                <td className="td font-bold"><Link href={`/admin/teams/${tm.id}`} className="text-accent underline" data-testid="view-team">{tm.name}</Link></td>
                <td className="td">{name(tm.managerChildId)}</td>
                <td className="td">{squadIds(tm.squad).length}/{s.season.squadSize}{!tm.squad && <span className="ms-2 text-warn">{t("ناقصة")}</span>}</td>
                <td className="td min-w-[18rem] text-sm" data-testid="team-members">
                  {tm.squad ? (
                    <>
                      {tm.squad.starters.map((id) => (
                        <span key={id} className="me-2 inline-block font-bold">
                          {name(id)}
                          {id === tm.squad!.captainId && <b className="ms-1 text-accent">(C)</b>}
                          {id === tm.squad!.viceId && <b className="ms-1 text-accent">(V)</b>}
                        </span>
                      ))}
                      {tm.squad.subs.length > 0 && (
                        <span className="block text-white/60">
                          {t("احتياط")}: {tm.squad.subs.map(name).join(t("، "))}
                        </span>
                      )}
                    </>
                  ) : (
                    "-"
                  )}
                </td>
                <td className="td">{tm.allowance}</td>
                <td className="td">
                  {act ? (
                    <span className="inline-flex items-center gap-2">
                      <b className="text-accent">{t(CHIP_NAMES_AR[act.chip])}</b>
                      <ClearChipButton teamId={tm.id} />
                    </span>
                  ) : "-"}
                </td>
                <td className="td">{used.length ? used.map((c) => t(CHIP_NAMES_AR[c])).join(t("، ")) : "-"}</td>
                <td className="td font-black">{totals.get(tm.id)?.total ?? 0}</td>
                <td className="td"><Link href={`/admin/teams/${tm.id}`} className="pill me-2 inline-flex bg-white/10">{t("شوفه زي الولد")}</Link><DeleteTeamButton teamId={tm.id} name={tm.name} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
    </>
  );
}
