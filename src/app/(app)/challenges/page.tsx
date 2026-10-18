import { getT } from "@/lib/i18n/server";
import { CalendarDays, Gift } from "lucide-react";
import { requireManager } from "@/lib/auth/session";
import { formatCairo } from "@/lib/domain/time";
import { challengesVM } from "@/lib/views";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { upcoming: "جاية", open: "شغالة دلوقتي", locked: "اتقفلت", finalized: "خلصت" };

export default async function Challenges() {
  const t = await getT();
  const v = await requireManager();
  const { items, rounds } = challengesVM(v.state);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-accent">{t("التحديات والجولات")}</h1>
      <section aria-label={t("التحديات المنشورة")} className="space-y-3">
        {items.length === 0 && <p className="panel">{t("مفيش تحديات منشورة دلوقتي. استنى الخادم ينشر تحدي جديد!")}</p>}
        {items.map((c) => (
          <article key={c.id} className="panel">
            <h2 className="flex items-center gap-2 text-xl font-extrabold"><Gift className="size-5 text-accent" /> {c.title}</h2>
            <p className="mt-1 text-white/85">{c.instructions}</p>
            <p className="mt-2 text-sm text-white/65">{t.data(c.roundName)} · {c.date} · {t("لحد {n} نقطة", { n: c.points })}</p>
          </article>
        ))}
      </section>
      <section aria-label={t("الجولات")}>
        <h2 className="mb-2 flex items-center gap-2 text-lg font-black"><CalendarDays className="size-5 text-accent" /> {t("مواعيد الجولات")}</h2>
        <ul className="space-y-2">
          {rounds.map((r) => (
            <li key={r.id} className="panel flex items-center justify-between gap-3">
              <div>
                <p className="font-extrabold">{t.data(r.name)}</p>
                <p className="text-sm text-white/65">{t("آخر موعد للتعديل:")} {formatCairo(r.deadlineAt, {}, t.locale)}</p>
              </div>
              <span className="pill bg-white/10">{t(STATUS[r.status])}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-white/50">{t("المواعيد بتوقيت القاهرة.")}</p>
      </section>
    </div>
  );
}
