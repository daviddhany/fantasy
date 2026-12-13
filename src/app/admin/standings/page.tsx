import Link from "next/link";
import { TeamBadge } from "@/components/team-badge";
import { requireAdmin } from "@/lib/auth/session";
import { adminScope } from "@/lib/domain";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";
import { publishedRounds, standingsRows } from "@/lib/views";

export const dynamic = "force-dynamic";

// The children's leaderboard, for servants: same numbers and ranks the kids see; a team opens as its manager sees it.
export default async function AdminStandings({ searchParams }: { searchParams: Promise<{ round?: string; grade?: string }> }) {
  const t = await getT();
  const { state: s, account } = await requireAdmin();
  const sp = await searchParams;
  const scope = adminScope(s, account);
  const scored = publishedRounds(s);
  const only = scored.find((r) => r.id === sp.round)?.id ?? null;
  const grade = s.grades.find((g) => g.id === sp.grade)?.id ?? null; // all teams unless a year is picked (some children have no class)
  const { rows, provisional, latestRound } = standingsRows(s, null, null, only, false, grade);
  const canOpen = (teamId: string) => {
    if (scope === null) return true;
    const manager = s.teams.find((x) => x.id === teamId)?.managerChildId;
    return scope.has(s.children.find((c) => c.id === manager)?.classId ?? "");
  };
  const href = (g: string | null, r: string | null) => `/admin/standings?${new URLSearchParams({ ...(g ? { grade: g } : {}), ...(r ? { round: r } : {}) })}`;
  const tab = (active: boolean) => cn("pill shrink-0 !min-h-11 !px-4", active ? "bg-gold-400 text-onaccent" : "bg-white/10");
  return (
    <section className="panel space-y-3">
      <div>
        <h2 className="text-xl font-black text-accent">{t("ترتيب الدوري")}</h2>
        {provisional && <p className="mt-1 text-sm text-white/70">{t("النتايج مؤقتة لحد ما الخادم يعتمد الجولة.")}</p>}
      </div>
      {s.grades.length > 1 && (
        <nav aria-label={t("السنة")} className="flex gap-2 overflow-x-auto pb-1">
          <Link href={href(null, only)} className={tab(!grade)}>{t("الكل")}</Link>
          {s.grades.map((g) => (
            <Link key={g.id} href={href(g.id, only)} className={tab(g.id === grade)}>{t.data(g.name)}</Link>
          ))}
        </nav>
      )}
      {scored.length > 0 && (
        <nav aria-label={t("الجولات")} className="flex gap-2 overflow-x-auto pb-1">
          <Link href={href(grade, null)} className={tab(!only)}>{t("الموسم كله")}</Link>
          {scored.map((r) => (
            <Link key={r.id} href={href(grade, r.id)} className={tab(only === r.id)}>{t.data(r.name)}</Link>
          ))}
        </nav>
      )}
      <ol className="space-y-2" data-testid="admin-standings">
        {rows.map(({ rank, tied, row }) => {
          const body = (
            <>
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10 text-xl font-black">{rank}</span>
              <TeamBadge badge={row.badge} className="size-10" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg font-extrabold">{row.name}</span>
                <span className="block truncate text-sm text-white/65">{row.manager}{tied && t(" · مركز مشترك")}</span>
              </span>
              <span className="text-end">
                <span className="block text-2xl font-black text-accent">{row.total}</span>
                <span className="block text-xs text-white/60">{latestRound ? `${t.data(latestRound.name)}: ${row.roundTotal}` : t("نقاط")}</span>
              </span>
            </>
          );
          const box = "flex min-h-[4.5rem] items-center gap-3 rounded-3xl border border-white/10 bg-navy-800/70 p-3";
          return (
            <li key={row.id}>
              {canOpen(row.id) ? <Link href={`/admin/teams/${row.id}`} className={box}>{body}</Link> : <div className={box}>{body}</div>}
            </li>
          );
        })}
      </ol>
      {rows.length === 0 && <p className="text-sm text-white/70">{t("لسه مفيش فرق.")}</p>}
    </section>
  );
}
