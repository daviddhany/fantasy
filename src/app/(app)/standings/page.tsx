import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { Crown, Medal } from "lucide-react";
import { TeamBadge } from "@/components/team-badge";
import { requireManager } from "@/lib/auth/session";
import { gradeIdOfChild } from "@/lib/domain";
import { publishedRounds, standingsRows } from "@/lib/views";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PODIUM = ["from-gold-300 to-gold-500 text-onaccent", "from-slate-200 to-slate-400 text-onaccent", "from-orange-300 to-orange-600 text-onaccent"];

export default async function Standings({ searchParams }: { searchParams: Promise<{ round?: string; board?: string; grade?: string }> }) {
  const t = await getT();
  const v = await requireManager();
  const sp = await searchParams;
  const scored = publishedRounds(v.state);
  const me = v.state.children.find((c) => c.id === v.activeChildId);
  // children and servants each have their own table; everyone can look at both
  const servants = sp.board ? sp.board === "servants" : !!me?.isServant;
  const only = scored.find((r) => r.id === sp.round)?.id ?? null; // one round on its own, or the whole season
  const myClass = v.state.children.find((c) => c.id === v.activeChildId)?.classId ?? null;
  // classes are an internal grouping: kids never see them. With class leagues on, they just see their own league.
  const filter = v.state.season.classLeagues && !servants ? myClass : null;
  // each school year has its own table: a child only ever sees their own year. Servants can pick a year.
  const isKid = !!me && !me.isServant;
  const grade = isKid ? gradeIdOfChild(v.state, me!.id) : v.state.grades.find((g) => g.id === sp.grade)?.id ?? v.state.grades[0]?.id ?? null;
  const gradeQs = !isKid && !servants && grade ? `&grade=${grade}` : "";
  const { rows, provisional, latestRound } = standingsRows(v.state, v.team?.id ?? null, filter, only, servants, servants ? null : grade);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-black text-accent">{t("ترتيب الدوري")}</h1>
        {provisional && <p className="mt-1 text-sm text-white/70">{t("النتايج مؤقتة لحد ما الخادم يعتمد الجولة.")}</p>}
      </div>
      <nav aria-label={t("الترتيب")} className="flex gap-2">
        {[
          { id: "kids", name: t("ترتيب الأولاد") },
          { id: "servants", name: t("ترتيب الخدام") },
        ].map((b) => (
          <Link key={b.id} href={`/standings?board=${b.id}${only ? `&round=${only}` : ""}`} className={cn("pill !min-h-11 flex-1 justify-center !px-4", (b.id === "servants") === servants ? "bg-gold-400 text-onaccent" : "bg-white/10")}>
            {b.name}
          </Link>
        ))}
      </nav>
      {!isKid && !servants && v.state.grades.length > 1 && (
        <nav aria-label={t("السنة")} className="flex gap-2">
          {v.state.grades.map((g) => (
            <Link key={g.id} href={`/standings?board=kids&grade=${g.id}${only ? `&round=${only}` : ""}`} className={cn("pill !min-h-11 flex-1 justify-center !px-4", g.id === grade ? "bg-gold-400 text-onaccent" : "bg-white/10")}>
              {t.data(g.name)}
            </Link>
          ))}
        </nav>
      )}
      {scored.length > 0 && (
        <nav aria-label={t("الجولات")} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {[{ id: "", name: t("الموسم كله") }, ...scored.map((r) => ({ id: r.id, name: t.data(r.name) }))].map((k) => (
            <Link key={k.id || "all"} href={`/standings?board=${servants ? "servants" : "kids"}${gradeQs}${k.id ? `&round=${k.id}` : ""}`} className={cn("pill shrink-0 !min-h-11 !px-4", (only ?? "") === k.id ? "bg-gold-400 text-onaccent" : "bg-white/10")}>
              {k.name}
            </Link>
          ))}
        </nav>
      )}
      <ol className="space-y-2" data-testid="standings">
        {rows.map(({ rank, tied, row }) => (
          <li key={row.id}>
            <Link
              href={latestRound ? `/standings/${row.id}${only ? `?round=${only}` : ""}` : "#"}
              aria-current={row.mine ? "true" : undefined}
              className={cn("flex min-h-[4.5rem] items-center gap-3 rounded-3xl border p-3 transition active:scale-[.99]", row.mine ? "border-gold-400 bg-gold-400/15 shadow-glow" : "border-white/10 bg-navy-800/70")}
              data-mine={row.mine ? "true" : "false"}
            >
              <span className={cn("grid size-12 shrink-0 place-items-center rounded-full text-xl font-black", rank <= 3 ? `bg-gradient-to-b ${PODIUM[rank - 1]}` : "bg-white/10")} aria-label={tied ? t("المركز {n} (مشترك)", { n: rank }) : t("المركز {n}", { n: rank })}>
                {rank === 1 ? <Crown className="size-6" /> : rank <= 3 ? <Medal className="size-6" /> : rank}
              </span>
              <TeamBadge badge={row.badge} className="size-10" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg font-extrabold">{row.name}{row.mine && t(" (فريقك)")}</span>
                <span className="block truncate text-sm text-white/65">{row.manager}{tied && t(" · مركز مشترك")}</span>
              </span>
              <span className="text-end">
                <span className="block text-2xl font-black text-accent" data-testid="season-total">{row.total}</span>
                <span className="block text-xs text-white/60">{latestRound ? `${latestRound.name}: ${row.roundTotal}` : t("نقاط")}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
      {rows.length > 0 && rows[0].rank === 1 && rows.filter((r) => r.rank <= 3).length > 0 && (
        <p className="text-center text-sm text-white/70">{t("برافو لكل الفرق! كل مشاركة بتفرق. 🌟")}</p>
      )}
    </div>
  );
}
