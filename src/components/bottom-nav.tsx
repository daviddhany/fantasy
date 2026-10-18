"use client";


import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, IdCard, Shirt, Store, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/dashboard", label: "الرئيسية", Icon: Home },
  { href: "/team", label: "فريقي", Icon: Shirt },
  { href: "/market", label: "السوق", Icon: Store },
  { href: "/standings", label: "الترتيب", Icon: Trophy },
  { href: "/profile", label: "كارتي", Icon: IdCard },
];

export function BottomNav() {
  const t = useT();
  const path = usePathname();
  return (
    <nav aria-label={t("التنقل الرئيسي")} className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-navy-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-3xl">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = path === href || path.startsWith(href + "/");
          return (
            <li key={href} className="flex-1">
              <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-bold", active ? "text-accent" : "text-white/65")}>
                <span className={cn("grid h-8 w-14 place-items-center rounded-full transition", active && "bg-gold-400/20")}>
                  <Icon className="size-6" />
                </span>
                {t(label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
