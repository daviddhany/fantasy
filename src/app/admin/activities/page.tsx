import { getT } from "@/lib/i18n/server";
import { ActivitiesClient, type ActivityRow } from "@/components/admin/activities-client";
import { requireFullAdmin } from "@/lib/auth/session";
import { sortedRounds } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function ActivitiesPage() {
  const t = await getT();
  const { state: s } = await requireFullAdmin();
  const rn = new Map(s.rounds.map((r) => [r.id, r]));
  const rows: ActivityRow[] = s.activities.map((a) => ({
    id: a.id,
    name: a.name,
    points: a.points,
    recurrence: a.recurrence,
    countsAsParticipation: a.countsAsParticipation,
    childVisible: a.childVisible,
    status: a.status,
    version: a.version,
    occurrences: s.occurrences
      .filter((o) => o.activityId === a.id)
      .sort((x, y) => (rn.get(x.roundId)?.number ?? 0) - (rn.get(y.roundId)?.number ?? 0))
      .map((o) => ({ id: o.id, roundName: t.data(rn.get(o.roundId)?.name ?? ""), date: o.date, title: o.title })),
  }));
  return <ActivitiesClient activities={rows} rounds={sortedRounds(s).map((r) => ({ id: r.id, name: t.data(r.name) }))} />;
}
