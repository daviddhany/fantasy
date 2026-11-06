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
    <nav aria-label={t("التنقل الرئيسي")} className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <ul className="mx-auto flex max-w-3xl rounded-[28px] border-2 border-white/25 bg-navy-800/95 p-1 shadow-[0_6px_0_rgba(0,0,0,.3)] backdrop-blur">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = path === href || path.startsWith(href + "/");
          return (
            <li key={href} className="flex-1">
              <Link href={href} aria-current={active ? "page" : undefined} className={cn("font-display flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-extrabold", active ? "text-accent" : "text-white/70")}>
                <span className={cn("grid h-9 w-14 place-items-center rounded-full transition", active && "bounce-in bg-gold-400/25 ring-2 ring-gold-400/70")}>
                  <Icon className="size-6" strokeWidth={2.6} />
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
