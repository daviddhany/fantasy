import { getT } from "@/lib/i18n/server";
import { Pitch } from "@/components/pitch";
import { TeamBadge } from "@/components/team-badge";
import { CHIP_NAMES_AR } from "@/lib/domain/settings";
import type { historyVM } from "@/lib/views";

type H = NonNullable<ReturnType<typeof historyVM>>;

/** Read-only published squad for a locked/finalized round, with a child-safe score explanation. */
export async function HistoryView({ h, title }: { h: H; title?: string }) {
  const t = await getT();
  const b = h.breakdown;
  const slots = (ids: string[], roleOf: (id: string) => "C" | "VC" | null) => ids.map((id) => ({ id, badge: roleOf(id), points: h.players[id]?.roundPoints ?? 0 }));
  const sq = h.squad;
  const role = (id: string) => (sq?.captainId === id ? "C" : sq?.viceId === id ? "VC" : null);
  return (
    <div className="space-y-4" data-testid="history-view">
      <div className="flex items-center gap-3">
        <TeamBadge badge={h.team.badge} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-black">{title ?? h.team.name}</h2>
          <p className="text-sm text-white/70">
            {t.data(h.round.name)} {t("· المدير:")} {h.team.manager} {h.provisional && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-onaccent">{t("مؤقتة")}</span>}
          </p>
        </div>
        {h.chip && <span className="pill bg-gold-400 text-onaccent">{t(CHIP_NAMES_AR[h.chip])}</span>}
      </div>
      {!h.eligible || !sq ? (
        <p className="panel text-center font-bold">{t("الفريق ده ماكانش مكتمل في الجولة دي، فمدخلش الحساب. حاول تكمّله بدري المرة الجاية! 💪")}</p>
      ) : (
        <>
          <Pitch starters={slots(sq.starters, role)} subs={slots(sq.subs, role)} players={h.players} shared={h.card} benchBoost={h.chip === "BB"} />
          {b && (
            <section className="panel" aria-label={t("تفاصيل النقاط")}>
              <h3 className="mb-2 text-lg font-black text-accent">{t("إزاي اتحسبت النقاط")}</h3>
              <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-base">
                <dt>{t("نقاط الأساسيين")}</dt><dd className="font-black">{b.starterPoints}</dd>
                <dt>
                  {b.recipientName ? (b.recipientRole === "vice" ? t("مكافأة القائد (×{n}) - {name} (نائب القائد)", { n: b.multiplier, name: b.recipientName }) : t("مكافأة القائد (×{n}) - {name}", { n: b.multiplier, name: b.recipientName })) : t("مكافأة القائد (×{n}) - مفيش مضاعفة", { n: b.multiplier })}
                </dt>
                <dd className="font-black">+{b.captainBonus}</dd>
                {h.chip === "BB" && (<><dt>{t("نقاط الدكة (دعم الدكة)")}</dt><dd className="font-black">+{b.benchPoints}</dd></>)}
                <dt>{t("خصم التحويلات")}</dt><dd className="font-black">{b.deduction > 0 ? `-${b.deduction}` : "0"}</dd>
                <dt className="border-t border-white/15 pt-2 text-lg font-black">{t("المجموع")}</dt>
                <dd className="border-t border-white/15 pt-2 text-2xl font-black text-accent" data-testid="round-total">{b.total}</dd>
              </dl>
              <p className="mt-2 text-xs text-white/60">{t("التقييم 90 والإحصائيات على الكروت شكل بس. اللي بيتحسب هو نقاط الفانتازي.")}</p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
