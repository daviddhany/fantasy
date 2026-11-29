import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/app/actions/auth";
import { LanguageToggle, ThemeToggle } from "@/components/settings-toggles";
import { AdminNav } from "@/components/admin/admin-nav";
import { requireAdmin } from "@/lib/auth/session";
import { isFullAdmin } from "@/lib/domain";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const v = await requireAdmin();
  return (
    <div className="mx-auto flex min-h-dvh max-w-7xl">
      <AdminNav superAdmin={v.account.role === "superadmin"} full={isFullAdmin(v.state, v.account)} />
      <div className="min-w-0 flex-1">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4">
        <h1 className="min-w-0 flex-1 basis-52 text-xl font-black text-accent">{t("لوحة الخادم")} <span className="text-sm font-semibold text-white/60">· {v.state.league.name}</span></h1>
        <div className="ms-auto flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <LanguageToggle />
        {v.account.role === "superadmin" && <Link href="/choose" className="pill bg-white/15">{t("تغيير المسابقة")}</Link>}
        {v.activeChildId && <Link href="/dashboard" className="pill bg-white/10">{t("شاشة الأولاد")}</Link>}
        <form action={logoutAction}>
          <button aria-label={t("تسجيل الخروج")} className="grid size-11 place-items-center rounded-full bg-white/10"><LogOut className="size-5" /></button>
        </form>
        </div>
      </header>
      <main id="main" className="space-y-5 px-4 pb-24 pt-4 md:pb-16">{children}</main>
      </div>
    </div>
  );
}
