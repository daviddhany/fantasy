import { getT } from "@/lib/i18n/server";
import { ResetPanel } from "@/components/admin/reset-panel";
import { RoundsClient, type RoundRow } from "@/components/admin/rounds-client";
import { requireFullAdmin } from "@/lib/auth/session";
import { formatCairo, isoToCairoLocal, sortedRounds } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function RoundsPage() {
  const t = await getT();
  const { state: s } = await requireFullAdmin();
  const rounds = sortedRounds(s);
  const rows: RoundRow[] = rounds.map((r) => {
    const snaps = s.snapshots.filter((x) => x.roundId === r.id);
    return {
      id: r.id,
      number: r.number,
      name: r.name,
      status: r.status,
      startsAt: isoToCairoLocal(r.startsAt),
      endsAt: isoToCairoLocal(r.endsAt),
      deadlineAt: isoToCairoLocal(r.deadlineAt),
      deadlineLabel: formatCairo(r.deadlineAt, {}, t.locale),
      snapshots: snaps.length,
      ineligible: snaps.filter((x) => !x.eligible).length,
      teamsScored: s.teamResults.filter((x) => x.roundId === r.id && x.eligible).length,
    };
  });
  const last = rounds[rounds.length - 1];
  const nextStart = last ? new Date(new Date(last.endsAt).getTime()) : new Date();
  const defaults = {
    name: t("الجولة {n}", { n: rounds.length + 1 }),
    startsAt: isoToCairoLocal(nextStart.toISOString()),
    deadlineAt: isoToCairoLocal(new Date(nextStart.getTime() + 5 * 86400_000).toISOString()),
    endsAt: isoToCairoLocal(new Date(nextStart.getTime() + 6 * 86400_000).toISOString()),
  };
  return (
    <>
      <RoundsClient rounds={rows} defaults={defaults} />
      <ResetPanel />
    </>
  );
}
