import { LanguageToggle, ThemeToggle } from "@/components/settings-toggles";
import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Trophy } from "lucide-react";
import { getViewer } from "@/lib/auth/session";
import { ConfigError } from "@/lib/config";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  const t = await getT();
  let v = null;
  try {
    v = await getViewer();
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    return (
      <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-5">
        <h1 className="text-2xl font-black text-accent">{t("إعدادات Supabase ناقصة")}</h1>
        <p className="panel text-sm leading-7" dir="ltr">{e.message}</p>
      </main>
    );
  }
  if (v) redirect("/");
  return (
    <>
      <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5 py-10">
        <div className="flex justify-end gap-2">
          <ThemeToggle />
          <LanguageToggle />
        </div>
        <div className="text-center">
          <div className="mx-auto mb-4 grid size-24 animate-floaty place-items-center rounded-[28px] bg-gradient-to-b from-gold-300 to-gold-600 text-onaccent shadow-glow">
            <Trophy className="size-14" strokeWidth={2.4} />
          </div>
          <h1 className="text-4xl font-black text-accent">{t("دوري الأبطال")}</h1>
          <p className="mt-2 text-white/70">{t("دوري خاص لأولاد خامسة ابتدائي. ادخل واعمل فريقك!")}</p>
        </div>
        <div className="panel">
          <LoginForm />
        </div>
        <p className="text-center text-sm text-white/70">
          {t("معاك كود دعوة من الخادم؟")}{" "}
          <Link href="/join" className="font-extrabold text-accent underline">
            {t("فعّل حسابك")}
          </Link>
        </p>
      </main>
    </>
  );
}
