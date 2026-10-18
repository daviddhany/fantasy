import { LanguageToggle, ThemeToggle } from "@/components/settings-toggles";
import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { JoinForm } from "./join-form";

export default async function JoinPage() {
  const t = await getT();
  return (
    <>
      <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5 py-10">
        <div className="flex justify-end gap-2">
          <ThemeToggle />
          <LanguageToggle />
        </div>
        <div className="text-center">
          <h1 className="text-3xl font-black text-accent">{t("تفعيل حسابك")}</h1>
          <p className="mt-2 text-white/70">
            {t("الخادم أو ولي الأمر هيدّيك كود دعوة لمرة واحدة مربوط ببروفايلك. اكتب الكود واختار اسم مستخدم وكلمة سر. مش محتاج إيميل.")}
          </p>
        </div>
        <div className="panel">
          <JoinForm />
        </div>
        <p className="text-center text-sm">
          <Link href="/login" className="font-extrabold text-accent underline">
            {t("عندي حساب بالفعل")}
          </Link>
        </p>
      </main>
    </>
  );
}
