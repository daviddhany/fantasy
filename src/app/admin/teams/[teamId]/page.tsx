import Link from "next/link";
import { notFound } from "next/navigation";
import { HistoryView } from "@/components/history-view";
import { SquadEditor } from "@/components/squad-editor";
import { requireAdmin } from "@/lib/auth/session";
import { adminScope, sortedRounds } from "@/lib/domain";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";
import { historyVM, teamVM, type Viewer } from "@/lib/views";

export const dynamic = "force-dynamic";

// The servant sees a team exactly as its manager sees it (read-only: nothing can be changed from here).
export default async function ViewTeamAsChild({ params, searchParams }: { params: Promise<{ teamId: string }>; searchParams: Promise<{ round?: string }> }) {
  const t = await getT();
  const { state: s, account, isAdmin, activeChildId } = await requireAdmin();
  const { teamId } = await params;
  const { round } = await searchParams;
  const team = s.teams.find((x) => x.id === teamId && !x.archived);
  if (!team) notFound();
  const scope = adminScope(s, account);
  const classId = s.children.find((c) => c.id === team.managerChildId)?.classId ?? "";
  if (scope !== null && !scope.has(classId)) notFound();

  const viewer: Viewer = { accountId: account.id, isAdmin, childIds: account.childIds, activeChildId };
  const published = sortedRounds(s).filter((r) => r.status === "locked" || r.status === "finalized");
  const manager = s.children.find((c) => c.id === team.managerChildId)?.displayName ?? "";
  const tabs = (
    <nav aria-label={t("الجولات")} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
      <Link href={`/admin/teams/${teamId}`} className={cn("pill shrink-0 !min-h-11 !px-4", !round ? "bg-gold-400 text-onaccent" : "bg-white/10")}>{t("الحالية")}</Link>
      {[...published].reverse().map((r) => (
        <Link key={r.id} href={`/admin/teams/${teamId}?round=${r.id}`} className={cn("pill shrink-0 !min-h-11 !px-4", round === r.id ? "bg-gold-400 text-onaccent" : "bg-white/10")}>{t.data(r.name)}</Link>
      ))}
    </nav>
  );
  const header = (
    <div className="mb-3 space-y-1">
      <Link href="/admin/teams" className="text-sm font-bold text-accent underline">{t("رجوع للفرق")}</Link>
      <p className="rounded-2xl bg-amber-400/15 p-3 text-sm font-bold">{t("عرض فقط: ده شكل الفريق عند")} {manager}</p>
    </div>
  );

  if (round) {
    const h = historyVM(s, viewer, teamId, round);
    return (
      <div>
        {header}
        {tabs}
        {h ? <HistoryView h={h} /> : <p className="panel">{t("الجولة دي لسه ما اتقفلتش.")}</p>}
      </div>
    );
  }

  const tv = teamVM(s, viewer, teamId, new Date())!;
  return (
    <div>
      {header}
      {tabs}
      <SquadEditor
        teamName={tv.team.name}
        initial={tv.squad}
        saved={tv.squad}
        players={tv.players}
        shared={tv.card}
        settings={tv.settings}
        managerChildId={tv.team.managerChildId}
        managerClassId={tv.classId}
        bank={tv.bank}
        allowance={tv.allowance}
        canEdit={false}
        lockedReason={t("عرض فقط")}
        chip={tv.chip}
        chips={tv.chips}
        chipsEditable={false}
        scoredRoundName={tv.scoredRoundName ? t.data(tv.scoredRoundName) : null}
      />
    </div>
  );
}
