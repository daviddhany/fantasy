import type { Metadata, Viewport } from "next";
import { Cairo, Changa } from "next/font/google";
import "./globals.css";
import { MotionProvider } from "@/components/motion-provider";
import { dirOf } from "@/lib/i18n/core";
import { I18nProvider } from "@/lib/i18n/client";
import { getLocale, getT } from "@/lib/i18n/server";

const changa = Changa({ subsets: ["arabic", "latin"], weight: ["600", "700", "800"], variable: "--font-display", display: "swap" });
const cairo = Cairo({ subsets: ["arabic", "latin"], variable: "--font-cairo", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("دوري الأبطال"), description: t("دوري فانتازي خاص لأولاد خامسة ابتدائي"), robots: { index: false, follow: false } };
}

export const viewport: Viewport = { themeColor: "#2a0f6e", width: "device-width", initialScale: 1 };

// Sets data-theme before first paint (saved choice, otherwise the device preference) to avoid a flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","dark")}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getT();
  return (
    <html lang={locale} dir={dirOf(locale)} className={`${cairo.variable} ${changa.variable}`} data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-xl focus:bg-gold-400 focus:px-4 focus:py-2 focus:text-onaccent">
          {t("تخطي للمحتوى")}
        </a>
        <I18nProvider locale={locale}>
          <MotionProvider>{children}</MotionProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
