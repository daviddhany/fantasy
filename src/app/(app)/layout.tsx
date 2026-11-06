import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HelpCircle, LogOut, ShieldCheck } from "lucide-react";
import { LanguageToggle, ThemeToggle } from "@/components/settings-toggles";
import { BottomNav } from "@/components/bottom-nav";
import { TeamBadge } from "@/components/team-badge";
import { requireViewer } from "@/lib/auth/session";
import { logoutAction } from "@/app/actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const v = await requireViewer();
  if (v.isAdmin && !v.activeChildId) redirect("/admin");
  const child = v.state.children.find((c) => c.id === v.activeChildId);
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2 pt-4">
        {v.team ? <TeamBadge badge={v.team.badge} /> : <TeamBadge badge="star" />}
        <div className="min-w-0 flex-1 basis-40">
          <p className="font-display truncate text-xl font-extrabold">{v.team?.name ?? t("دوري الأبطال")}</p>
          <p className="truncate text-sm font-bold text-white/70">{t("أهلاً يا")} {child?.displayName} <span className="wiggle" aria-hidden>{"👋"}</span></p>
        </div>
        <div className="ms-auto flex shrink-0 gap-2">
        <ThemeToggle />
        <LanguageToggle />
        <Link href="/help" aria-label={t("القواعد والمساعدة")} className="grid size-11 place-items-center rounded-full border-b-4 border-white/20 bg-white/15">
          <HelpCircle className="size-6" />
        </Link>
        {v.isAdmin && (
          <Link href="/admin" aria-label={t("لوحة الخادم")} className="grid size-11 place-items-center rounded-full border-b-4 border-white/20 bg-white/15">
            <ShieldCheck className="size-6" />
          </Link>
        )}
        <form action={logoutAction}>
          <button aria-label={t("تسجيل الخروج")} className="grid size-11 place-items-center rounded-full border-b-4 border-white/20 bg-white/15">
            <LogOut className="size-5" />
          </button>
        </form>
        </div>
      </header>
      <main id="main" className="flex-1 px-4 pb-28 pt-2">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
