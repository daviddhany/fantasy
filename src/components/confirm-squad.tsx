"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { Save } from "lucide-react";
import { confirmSquadAction, previewSquadAction } from "@/app/actions/team";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ErrorLine } from "@/components/ui/use-action";
import * as S from "@/lib/squad-slots";
import type { CardVM } from "@/lib/views";

interface Preview {
  issues: { code: string; message: string }[];
  out: string[];
  in: string[];
  initial: boolean;
  transfers: number;
  saleTotal: number;
  purchaseTotal: number;
  remainingBudget: number;
  freeAvailable: number;
  freeUsedNow: number;
  extraNow: number;
  deductionNow: number;
  exempt: boolean;
}

/** Preview -> explicit confirmation -> idempotent submit. Shared by "My Team" and the market. */
export function ConfirmSquadButton({ slots, players, disabled, onConfirmed }: { slots: S.Slots; players: Record<string, CardVM>; disabled?: boolean; onConfirmed: () => void }) {
  const t = useT();
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [idem, setIdem] = React.useState("");
  const [busy, start] = React.useTransition();
  const name = (id: string) => players[id]?.name ?? "";

  const open = () => {
    setError(null);
    start(async () => {
      const r = await previewSquadAction(S.toSquad(slots));
      if (!r.ok) return setError(r.error);
      setIdem(crypto.randomUUID());
      setPreview(r.data as Preview);
    });
  };
  const confirm = () =>
    start(async () => {
      const r = await confirmSquadAction({ ...S.toSquad(slots), idemKey: idem });
      setPreview(null);
      if (!r.ok) return setError(r.error);
      onConfirmed();
    });

  return (
    <>
      <Button size="lg" className="w-full" disabled={disabled || busy} onClick={open} data-testid="confirm-squad">
        <Save className="size-5" /> {busy && !preview ? "..." : t("راجع وأكد التغييرات")}
      </Button>
      <ErrorLine error={error} />
      <Modal open={!!preview} onClose={() => setPreview(null)} title={t("مراجعة التغييرات")}>
        {preview && (
          <div className="space-y-3" data-testid="confirm-dialog">
            {preview.initial ? (
              <p className="rounded-2xl bg-pitch-600/25 p-3 font-bold">{t("دي أول تشكيلة ليك: مجانية ومن غير أي خصم نقاط.")}</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <h3 className="mb-1 font-extrabold text-danger">{t("خارجين")}</h3>
                    {preview.out.length ? preview.out.map((id) => <p key={id}>{name(id)}</p>) : <p className="text-white/60">{t("مفيش")}</p>}
                  </div>
                  <div>
                    <h3 className="mb-1 font-extrabold text-success">{t("داخلين")}</h3>
                    {preview.in.length ? preview.in.map((id) => <p key={id}>{name(id)}</p>) : <p className="text-white/60">{t("مفيش")}</p>}
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-2xl bg-navy-900/70 p-3 text-sm">
                  <dt>{t("إجمالي البيع")}</dt><dd className="font-black">{preview.saleTotal}</dd>
                  <dt>{t("إجمالي الشراء")}</dt><dd className="font-black">{preview.purchaseTotal}</dd>
                  <dt>{t("الميزانية المتبقية")}</dt><dd className="font-black">{preview.remainingBudget}</dd>
                  <dt>{t("تحويلات جديدة")}</dt><dd className="font-black">{preview.transfers}</dd>
                  <dt>{t("مجانية مستخدمة")}</dt><dd className="font-black">{t("{a} من {b}", { a: preview.freeUsedNow, b: preview.freeAvailable })}</dd>
                  <dt>{t("تحويلات زيادة")}</dt><dd className="font-black">{preview.extraNow}</dd>
                  <dt>{t("خصم النقاط")}</dt><dd className="font-black text-danger" data-testid="deduction">{preview.deductionNow > 0 ? `-${preview.deductionNow}` : "0"}</dd>
                </dl>
                {preview.exempt && <p className="rounded-2xl bg-gold-400/15 p-3 text-sm font-bold">{t("الشيب الشغال بيعفيك من خصم النقاط في الجولة دي.")}</p>}
                {preview.transfers > 0 && (
                  <p className="text-sm text-white/75">
                    {t("مهم: التحويل المؤكد بيستهلك رصيد التحويلات بتاعك حتى لو رجّعت اللاعب بعد كده. التحويل = لاعب داخل مقابل لاعب خارج. التبديل بين الأساسي والدكة وتغيير القائد مش بيتحسبوا تحويلات.")}
                  </p>
                )}
              </>
            )}
            {preview.issues.length > 0 && (
              <ul className="space-y-1 rounded-2xl bg-red-500/15 p-3 text-sm font-bold text-danger">
                {preview.issues.map((i) => <li key={i.code}>{i.message}</li>)}
              </ul>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setPreview(null)}>{t("رجوع")}</Button>
              <Button onClick={confirm} disabled={busy || preview.issues.length > 0} data-testid="confirm-yes">{busy ? "..." : t("أكّد")}</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
