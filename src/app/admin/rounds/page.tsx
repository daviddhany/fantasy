import { getT } from "@/lib/i18n/server";
import { ResetPanel } from "@/components/admin/reset-panel";
import { RoundsClient, type RoundRow } from "@/components/admin/rounds-client";
import { requireFullAdmin } from "@/lib/auth/session";
import { addDaysLocal, cairoDate, formatCairo, isoToCairoLocal, sortedRounds } from "@/lib/domain";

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
  // the usual week: squads open Monday 00:00 and close Thursday 23:59, points count Friday to Saturday night, results are seen on Sunday
  const today = cairoDate(new Date());
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const nextMonday = addDaysLocal(`${today}T00:00`, dow === 1 ? 7 : (8 - dow) % 7 || 7);
  const series = { startsAt: nextMonday, deadlineAt: `${addDaysLocal(nextMonday, 3).slice(0, 10)}T23:59` };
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
      <RoundsClient rounds={rows} defaults={defaults} series={series} />
      <ResetPanel />
    </>
  );
}
