"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useT } from "@/lib/i18n/client";

export interface Credentials {
  username: string;
  password: string;
}

/** Shows a freshly generated password ONCE. Nothing here is stored. */
export function CredentialsModal({ creds, onClose }: { creds: Credentials | null; onClose: () => void }) {
  const t = useT();
  return (
    <Modal open={!!creds} onClose={onClose} title={t("بيانات الدخول")}>
      {creds && (
        <div className="space-y-3" data-testid="credentials">
          <p className="text-sm text-white/80">{t("اكتب أو انسخ البيانات دي دلوقتي. كلمة السر مش هتظهر تاني، ولو ضاعت اعمل تصفير جديد.")}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-2xl bg-navy-900 p-4" dir="ltr">
            <dt className="text-white/60">{t("اسم المستخدم")}</dt>
            <dd className="font-mono text-lg font-black text-accent" data-testid="cred-username">
              {creds.username}
            </dd>
            <dt className="text-white/60">{t("كلمة السر")}</dt>
            <dd className="font-mono text-lg font-black text-accent" data-testid="cred-password">
              {creds.password}
            </dd>
          </dl>
          <Button className="w-full" variant="secondary" onClick={() => navigator.clipboard?.writeText(`${creds.username}\n${creds.password}`)}>
            {t("انسخ")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
