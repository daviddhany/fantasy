"use client";


import { useT } from "@/lib/i18n/client";
import { useRouter } from "next/navigation";
import * as React from "react";
import { loginAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine } from "@/components/ui/use-action";

export function LoginForm() {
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
          const r = await loginAction({ username: String(f.get("username")), password: String(f.get("password")) });
          if (!r.ok) setError(r.error);
          else {
            router.replace(r.data.choose ? "/choose" : r.data.admin ? "/admin" : "/dashboard");
            router.refresh();
          }
        });
      }}
    >
      <div>
        <Label htmlFor="username">{t("اسم المستخدم")}</Label>
        <Input id="username" name="username" autoComplete="username" dir="ltr" autoCapitalize="none" required />
      </div>
      <div>
        <Label htmlFor="password">{t("كلمة السر")}</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" dir="ltr" required />
      </div>
      <ErrorLine error={error} />
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? t("ثانية واحدة...") : t("ادخل")}
      </Button>
    </form>
  );
}
