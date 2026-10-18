import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { CreateTeamForm } from "@/components/create-team-form";
import { HistoryView } from "@/components/history-view";
import { SquadEditor } from "@/components/squad-editor";
import { requireManager } from "@/lib/auth/session";
import { sortedRounds } from "@/lib/domain";
import { historyVM, teamVM, type Viewer } from "@/lib/views";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ round?: string }> }) {
  const t = await getT();
  const v = await requireManager();
  if (!v.team) return <CreateTeamForm />;
  const { round } = await searchParams;
  const viewer: Viewer = { accountId: v.account.id, isAdmin: v.isAdmin, childIds: v.account.childIds, activeChildId: v.activeChildId };
  const published = sortedRounds(v.state).filter((r) => r.status === "locked" || r.status === "finalized");

  const tabs = (
    <nav aria-label={t("الجولات")} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
      <Link href="/team" className={cn("pill shrink-0 !min-h-11 !px-4", !round ? "bg-gold-400 text-onaccent" : "bg-white/10")}>{t("الحالية")}</Link>
      {[...published].reverse().map((r) => (
        <Link key={r.id} href={`/team?round=${r.id}`} className={cn("pill shrink-0 !min-h-11 !px-4", round === r.id ? "bg-gold-400 text-onaccent" : "bg-white/10")}>{t.data(r.name)}</Link>
      ))}
    </nav>
  );

  if (round) {
    const h = historyVM(v.state, viewer, v.team.id, round);
    return (
      <div>
        {tabs}
        {h ? <HistoryView h={h} /> : <p className="panel">{t("الجولة دي لسه ما اتقفلتش.")}</p>}
      </div>
    );
  }

  const tv = teamVM(v.state, viewer, v.team.id, new Date())!;
  const canEdit = tv.editable || tv.lateRegistration;
  const initial = tv.draft ?? tv.squad;
  return (
    <div>
      {tabs}
      <SquadEditor
        key={tv.chip ?? "none"}
        teamName={tv.team.name}
        initial={initial}
        saved={tv.squad}
        players={tv.players}
        shared={tv.card}
        settings={tv.settings}
        managerChildId={tv.team.managerChildId}
        managerClassId={tv.classId}
        bank={tv.bank}
        allowance={tv.allowance}
        canEdit={canEdit}
        lockedReason={tv.round && tv.round.status !== "open" ? t("الجولة اتقفلت") : tv.round && !tv.editable ? t("الموعد النهائي خلص") : undefined}
        chip={tv.chip}
        chips={tv.chips}
        chipsEditable={tv.editable}
        scoredRoundName={tv.scoredRoundName ? t.data(tv.scoredRoundName) : null}
      />
    </div>
  );
}
