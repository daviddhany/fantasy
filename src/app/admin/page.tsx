import { getT } from "@/lib/i18n/server";
import { ResetPanel } from "@/components/admin/reset-panel";
import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdmin } from "@/lib/auth/session";
import { formatCairo } from "@/lib/domain/time";
import { adminScope, sortedRounds } from "@/lib/domain";

export const dynamic = "force-dynamic";
const STATUS: Record<string, string> = { upcoming: "جاية", open: "مفتوحة", locked: "مقفولة (مؤقتة)", finalized: "معتمدة" };

export default async function AdminHome() {
  const t = await getT();
  const { state: s, account } = await requireAdmin();
  const scope = adminScope(s, account);
  const kids = s.children.filter((c) => scope === null || (!!c.classId && scope.has(c.classId)));
  const rounds = sortedRounds(s);
  const kidIds = new Set(kids.map((c) => c.id));
  const myTeams = s.teams.filter((t) => !t.archived && kidIds.has(t.managerChildId));
  const pendingPhotos = kids.filter((c) => c.photo.pendingPath).length;
  const incomplete = myTeams.filter((t) => !t.squad).length;
  const open = rounds.find((r) => r.status === "open");
  return (
    <>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          [t("الأولاد"), kids.filter((c) => !c.archived).length],
          [t("الفرق"), myTeams.length],
          [t("فرق ناقصة"), incomplete],
          [t("صور منتظرة"), pendingPhotos],
        ].map(([l, n]) => (
          <div key={l as string} className="panel"><p className="text-sm text-white/65">{l}</p><p className="text-4xl font-black text-accent">{n}</p></div>
        ))}
      </section>
      {open && (
        <section className="panel">
          <h2 className="text-lg font-black">{t("الجولة المفتوحة:")} {open.name}</h2>
          <p className="text-white/75">{t("آخر موعد:")} {formatCairo(open.deadlineAt, {}, t.locale)} {t("(توقيت القاهرة). بعدها بيتقفل تلقائياً بالـ cron أو أول طلب.")}</p>
        </section>
      )}
      <section className="panel overflow-x-auto">
        <h2 className="mb-2 text-lg font-black">{t("الجولات")}</h2>
        <table className="w-full min-w-[32rem]">
          <thead><tr><th className="th">{t("الجولة")}</th><th className="th">{t("الحالة")}</th><th className="th">{t("الموعد النهائي")}</th></tr></thead>
          <tbody>
            {rounds.map((r) => (
              <tr key={r.id} className="border-t border-white/10"><td className="td font-bold">{t.data(r.name)}</td><td className="td">{t(STATUS[r.status])}</td><td className="td">{formatCairo(r.deadlineAt, {}, t.locale)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="panel">
        <h2 className="mb-2 text-lg font-black">{t("تصدير CSV (للخدام بس)")}</h2>
        <div className="flex flex-wrap gap-2">
          {[["children", t("الأولاد")], ["standings", t("الترتيب")], ["team-results", t("نتايج الفرق")], ["transfers", t("التحويلات")], ["participation", t("الحضور (خاص)")], ["audit", t("السجل")]].map(([k, l]) => (
            <a key={k} href={`/api/export/${k}`} className="pill min-h-11 bg-white/10 px-4"><Download className="size-4" /> {l}</a>
          ))}
        </div>
      </section>
      {scope === null && <ResetPanel />}
    </>
  );
}
