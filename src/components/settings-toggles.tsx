"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { setLocaleAction } from "@/app/actions/locale";
import { useLocale, useT } from "@/lib/i18n/client";

type Theme = "light" | "dark";
const KEY = "theme";

export function applyTheme(t: Theme) {
  document.documentElement.setAttribute("data-theme", t);
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* private mode */
  }
}

/** Light / dark switch. The initial value is set before paint by the inline script in the root layout. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const t = useT();
  const [theme, setTheme] = React.useState<Theme | null>(null);
  React.useEffect(() => setTheme((document.documentElement.getAttribute("data-theme") as Theme) || "dark"), []);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      aria-label={theme === "dark" ? t("الوضع الفاتح") : t("الوضع الداكن")}
      title={theme === "dark" ? t("الوضع الفاتح") : t("الوضع الداكن")}
      onClick={() => {
        applyTheme(next);
        setTheme(next);
      }}
      className={`grid size-11 place-items-center rounded-full bg-white/10 ${className}`}
      data-testid="theme-toggle"
    >
      {theme === "dark" ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}

export function LanguageToggle({ className = "" }: { className?: string }) {
  const router = useRouter();
  const locale = useLocale();
  const [pending, start] = React.useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={locale === "ar" ? "English" : "العربية"}
      title={locale === "ar" ? "English" : "العربية"}
      onClick={() =>
        start(async () => {
          await setLocaleAction(locale === "ar" ? "en" : "ar");
          router.refresh();
        })
      }
      className={`inline-flex size-11 items-center justify-center gap-1 rounded-full bg-white/10 text-xs font-extrabold ${className}`}
      data-testid="lang-toggle"
    >
      <span aria-hidden>{locale === "ar" ? "EN" : "ع"}</span>
    </button>
  );
}
