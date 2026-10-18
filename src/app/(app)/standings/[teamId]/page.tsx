import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HistoryView } from "@/components/history-view";
import { requireManager } from "@/lib/auth/session";
import { sortedRounds } from "@/lib/domain";
import { historyVM, latestScoredRound, type Viewer } from "@/lib/views";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PublishedSquad({ params, searchParams }: { params: Promise<{ teamId: string }>; searchParams: Promise<{ round?: string }> }) {
  const t = await getT();
  const v = await requireManager();
  const { teamId } = await params;
  const sp = await searchParams;
  const viewer: Viewer = { accountId: v.account.id, isAdmin: v.isAdmin, childIds: v.account.childIds, activeChildId: v.activeChildId };
  const published = sortedRounds(v.state).filter((r) => r.status === "locked" || r.status === "finalized");
  const roundId = sp.round ?? latestScoredRound(v.state)?.id;
  if (!roundId) notFound();
  const h = historyVM(v.state, viewer, teamId, roundId);
  if (!h) notFound(); // pending / unpublished squads are never shown
  return (
    <div className="space-y-3">
      <Link href="/standings" className="text-sm font-bold text-accent underline">{t("رجوع للترتيب")}</Link>
      <nav aria-label={t("الجولات")} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {[...published].reverse().map((r) => (
          <Link key={r.id} href={`/standings/${teamId}?round=${r.id}`} className={cn("pill shrink-0 !min-h-11 !px-4", roundId === r.id ? "bg-gold-400 text-onaccent" : "bg-white/10")}>{t.data(r.name)}</Link>
        ))}
      </nav>
      <HistoryView h={h} />
    </div>
  );
}
