"use client";


import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  ["/admin", "نظرة عامة"],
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

const CLASS_SERVANT_PAGES = new Set(["/admin", "/admin/children", "/admin/participation", "/admin/teams", "/admin/photos"]);

export function AdminNav({ superAdmin = false, full = true }: { superAdmin?: boolean; full?: boolean }) {
  const t = useT();
  const path = usePathname();
  return (
    <nav aria-label={t("لوحة الخادم")} className="sticky top-0 z-30 mt-3 overflow-x-auto border-y border-white/10 bg-navy-900/95 px-4 backdrop-blur">
      <ul className="flex min-w-max gap-1 py-2">
        {(superAdmin ? [...ITEMS, SUPER_ITEM] : ITEMS).filter(([href]) => full || CLASS_SERVANT_PAGES.has(href)).map(([href, label]) => {
          const active = href === "/admin" ? path === href : path.startsWith(href);
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex min-h-11 items-center rounded-full px-4 text-sm font-bold", active ? "bg-gold-400 text-onaccent" : "text-white/75 hover:bg-white/10")}>
                {t(label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
