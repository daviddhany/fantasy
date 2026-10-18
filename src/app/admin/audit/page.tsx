import { getT } from "@/lib/i18n/server";
import { requireFullAdmin } from "@/lib/auth/session";
import { formatCairo } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const t = await getT();
  const { state: s } = await requireFullAdmin();
  const who = (id: string | null) => (id ? s.accounts.find((a) => a.id === id)?.username ?? id : t("النظام"));
  const rows = [...s.audit].reverse().slice(0, 300);
  return (
    <section className="panel overflow-x-auto">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xl font-black text-accent">{t("سجل المراجعة")}</h2>
        <a href="/api/export/audit" className="pill bg-white/10">{t("تصدير CSV")}</a>
      </div>
      <table className="w-full min-w-[40rem]" data-testid="audit-table">
        <thead><tr><th className="th">{t("الوقت (القاهرة)")}</th><th className="th">{t("المنفّذ")}</th><th className="th">{t("الإجراء")}</th><th className="th">{t("الكيان")}</th><th className="th">{t("السبب")}</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id} className="border-t border-white/10">
              <td className="td whitespace-nowrap">{formatCairo(a.at, { weekday: undefined }, t.locale)}</td>
              <td className="td" dir="ltr">{who(a.actorAccountId)}</td>
              <td className="td font-mono text-xs" dir="ltr">{a.action}</td>
              <td className="td text-xs" dir="ltr">{a.entity}</td>
              <td className="td">{a.reason ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
