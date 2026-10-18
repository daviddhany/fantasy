"use client";


import { useT } from "@/lib/i18n/client";
import { useRouter } from "next/navigation";
import * as React from "react";
import { joinAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine } from "@/components/ui/use-action";

export function JoinForm() {
  const t = useT();
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setError(null);
        start(async () => {
          const r = await joinAction({ code: String(f.get("code")), username: String(f.get("username")), password: String(f.get("password")), confirm: String(f.get("confirm")) });
          if (!r.ok) setError(r.error);
          else {
            router.replace("/dashboard");
            router.refresh();
          }
        });
      }}
    >
      <div>
        <Label htmlFor="code">{t("كود الدعوة")}</Label>
        <Input id="code" name="code" dir="ltr" autoCapitalize="characters" autoComplete="off" placeholder="XXXX-XXXX-XXXX" required />
      </div>
      <div>
        <Label htmlFor="username">{t("اسم المستخدم (إنجليزي)")}</Label>
        <Input id="username" name="username" dir="ltr" autoCapitalize="none" autoComplete="username" required />
      </div>
      <div>
        <Label htmlFor="password">{t("كلمة السر (8 حروف على الأقل)")}</Label>
        <Input id="password" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
      </div>
      <div>
        <Label htmlFor="confirm">{t("أعد كتابة كلمة السر")}</Label>
        <Input id="confirm" name="confirm" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
      </div>
      <ErrorLine error={error} />
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? t("ثانية واحدة...") : t("فعّل حسابي")}
      </Button>
    </form>
  );
}
