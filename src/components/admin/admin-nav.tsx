"use client";

import * as React from "react";
import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  ["/admin", "نظرة عامة"],
  ["/admin/standings", "ترتيب الدوري"],
  ["/admin/season", "الموسم والكارت"],
  ["/admin/children", "الأولاد والدخول"],
  ["/admin/activities", "الأنشطة"],
  ["/admin/participation", "الحضور والنقاط"],
  ["/admin/data", "الشيت والإكسل"],
  ["/admin/rounds", "الجولات"],
  ["/admin/teams", "الفرق والشيبات"],
  ["/admin/photos", "الصور"],
  ["/admin/audit", "السجل"],
] as const;
const SUPER_ITEM = ["/admin/admins", "المشرفين"] as const;

const CLASS_SERVANT_PAGES = new Set(["/admin", "/admin/standings", "/admin/children", "/admin/participation", "/admin/teams", "/admin/photos"]);

/** Side menu: always visible beside the content on wide screens, a slide-in drawer (menu button) on phones. */
export function AdminNav({ superAdmin = false, full = true }: { superAdmin?: boolean; full?: boolean }) {
  const t = useT();
  const path = usePathname();
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => setOpen(false), [path]);
  const items = (superAdmin ? [...ITEMS, SUPER_ITEM] : ITEMS).filter(([href]) => full || CLASS_SERVANT_PAGES.has(href));
  const current = items.find(([href]) => (href === "/admin" ? path === href : path.startsWith(href)));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("القائمة")}
        aria-expanded={open}
        className="font-display fixed bottom-4 end-4 z-30 inline-flex min-h-12 items-center gap-2 rounded-full border-b-4 border-gold-600 bg-gradient-to-b from-gold-200 to-gold-400 px-5 text-sm font-extrabold text-onaccent shadow-lg md:hidden"
      >
        <Menu className="size-5" />
        {current ? t(current[1]) : t("القائمة")}
      </button>
      {open && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <nav
        aria-label={t("لوحة الخادم")}
        className={cn(
          "z-50 w-64 shrink-0 overflow-y-auto bg-navy-900 p-3 md:sticky md:top-0 md:z-10 md:block md:h-dvh md:w-56 md:border-e-2 md:border-white/15 md:bg-navy-900/70",
          "fixed inset-y-0 start-0 border-e-2 border-white/20 shadow-2xl transition-transform duration-200 md:translate-x-0 md:shadow-none",
          open ? "translate-x-0" : "-translate-x-full rtl:translate-x-full md:translate-x-0 md:rtl:translate-x-0",
        )}
      >
        <div className="mb-3 flex items-center justify-between md:hidden">
          <span className="font-display text-lg font-extrabold text-accent">{t("لوحة الخادم")}</span>
          <button type="button" onClick={() => setOpen(false)} aria-label={t("إغلاق")} className="grid size-10 place-items-center rounded-full bg-white/15">
            <X className="size-5" />
          </button>
        </div>
        <ul className="flex flex-col gap-1">
          {items.map(([href, label]) => {
            const active = href === "/admin" ? path === href : path.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn("font-display flex min-h-11 items-center rounded-2xl px-4 text-sm font-extrabold transition", active ? "border-b-4 border-gold-600 bg-gold-400 text-onaccent" : "text-white/80 hover:bg-white/10")}
                >
                  {t(label)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
