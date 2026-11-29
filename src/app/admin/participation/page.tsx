import { getT } from "@/lib/i18n/server";
import { ParticipationClient } from "@/components/admin/participation-client";
import { requireAdmin } from "@/lib/auth/session";
import { adminScope, sortedRounds } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function ParticipationPage() {
  const t = await getT();
  const { state: s, account } = await requireAdmin();
  const scope = adminScope(s, account);
  const kids = s.children.filter((c) => !c.archived && (c.isServant ? scope === null : scope === null || (!!c.classId && scope.has(c.classId))));
  const kidIds = new Set(kids.map((c) => c.id));
  const rounds = sortedRounds(s);
  const rmap = new Map(rounds.map((r) => [r.id, r]));
  const acts = new Map(s.activities.map((a) => [a.id, a]));
  const occurrences = s.occurrences
    .filter((o) => acts.get(o.activityId) && rmap.get(o.roundId))
    .sort((a, b) => rmap.get(a.roundId)!.number - rmap.get(b.roundId)!.number || a.date.localeCompare(b.date))
    .map((o) => {
      const a = acts.get(o.activityId)!;
      const r = rmap.get(o.roundId)!;
      return { id: o.id, label: t.data(o.title), roundId: r.id, roundName: t.data(r.name), roundStatus: r.status, activityStatus: a.status, points: o.pointsOverride ?? a.points };
    });
  return (
    <ParticipationClient
      occurrences={occurrences}
      players={kids.map((c) => ({ id: c.id, name: c.displayName, className: s.classes.find((k) => k.id === c.classId)?.name }))}
      records={s.participation.filter((p) => kidIds.has(p.playerId)).map((p) => ({ id: p.id, occurrenceId: p.occurrenceId, playerId: p.playerId, points: p.points, version: p.activityVersion, counts: p.countsAsParticipation, voidedReason: p.voided?.reason ?? null }))}
      teams={Object.fromEntries(s.teams.map((tm) => [tm.id, tm.name]))}
      rounds={rounds.map((r) => ({ id: r.id, name: t.data(r.name), status: r.status }))}
    />
  );
}
