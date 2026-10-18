"use client";


import { useT } from "@/lib/i18n/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { saveSeasonAction, saveTemplateAction } from "@/app/actions/admin";
import { PlayerCard } from "@/components/player-card";
import { Button } from "@/components/ui/button";
import { Check, Input, Label, Select } from "@/components/ui/input";
import { ErrorLine } from "@/components/ui/use-action";
import { CHIP_NAMES_AR } from "@/lib/domain/settings";
import type { CardFrame, ChipType, SeasonSettings } from "@/lib/domain/types";

// Messages stay in Arabic here (module level); they are translated where they are displayed (t.msg).
const n = (min = 0, max = 1000) => z.number({ message: "اكتب رقم" }).int("رقم صحيح").min(min, `الحد الأدنى ${min}`).max(max, `الحد الأقصى ${max}`);

const seasonSchema = z
  .object({
    name: z.string().trim().min(2, "اكتب اسم الموسم"),
    startDate: z.string().min(10, "اختار تاريخ"),
    endDate: z.string().min(10, "اختار تاريخ"),
    budget: n(0, 100000),
    playerPrice: n(1, 1000),
    squadSize: n(2, 30),
    starters: n(2, 29),
    subs: n(0, 28),
    allowSelfSelect: z.boolean(),
    freeTransfersPerRound: n(0, 20),
    extraTransferPenalty: n(0, 100),
    maxBankedTransfers: n(0, 20),
    lateRegistration: z.boolean(),
    photoApproval: z.boolean(),
    maxUploadMb: n(1, 10),
    priceStep: n(0, 1000),
    maxPriceBonus: n(0, 50),
    classLeagues: z.boolean(),
    captainIsManager: z.boolean(),
    FH: z.object({ enabled: z.boolean(), usesPerSeason: n(0, 20) }),
    WC: z.object({ enabled: z.boolean(), usesPerSeason: n(0, 20) }),
    TC: z.object({ enabled: z.boolean(), usesPerSeason: n(0, 20) }),
    BB: z.object({ enabled: z.boolean(), usesPerSeason: n(0, 20) }),
  })
  .superRefine((v, ctx) => {
    if (v.starters + v.subs !== v.squadSize) ctx.addIssue({ code: "custom", path: ["squadSize"], message: "الأساسيين + البدلاء لازم يساوي حجم التشكيلة" });
    if (v.budget < v.squadSize * v.playerPrice) ctx.addIssue({ code: "custom", path: ["budget"], message: `الميزانية مش كفاية لتشكيلة كاملة (محتاج ${v.squadSize * v.playerPrice})` });
  });
type SeasonValues = z.infer<typeof seasonSchema>;

export function SeasonForm({ season, frozen }: { season: SeasonSettings; frozen: boolean }) {
  const t = useT();
  const router = useRouter();
  const [msg, setMsg] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const form = useForm<SeasonValues>({
    resolver: zodResolver(seasonSchema),
    defaultValues: {
      name: season.name,
      startDate: season.startDate,
      endDate: season.endDate,
      budget: season.budget,
      playerPrice: season.playerPrice,
      squadSize: season.squadSize,
      starters: season.starters,
      subs: season.subs,
      allowSelfSelect: season.allowSelfSelect,
      freeTransfersPerRound: season.freeTransfersPerRound,
      extraTransferPenalty: season.extraTransferPenalty,
      maxBankedTransfers: season.maxBankedTransfers,
      lateRegistration: season.lateRegistration,
      photoApproval: season.photoApproval,
      maxUploadMb: season.maxUploadMb,
      priceStep: season.priceStep,
      maxPriceBonus: season.maxPriceBonus,
      classLeagues: season.classLeagues,
      captainIsManager: season.captainIsManager,
      FH: season.chips.FH,
      WC: season.chips.WC,
      TC: season.chips.TC,
      BB: season.chips.BB,
    },
  });
  const { register, handleSubmit, formState } = form;
  const e = formState.errors;
  const num = (name: keyof SeasonValues, label: string, disabled = false) => (
    <div>
      <Label htmlFor={`s-${name}`}>{label}</Label>
      <Input id={`s-${name}`} type="number" inputMode="numeric" disabled={disabled} {...register(name as never, { valueAsNumber: true })} />
      {e[name] && <p role="alert" className="mt-1 text-sm font-bold text-danger">{t.msg((e[name] as { message?: string }).message ?? "")}</p>}
    </div>
  );

  return (
    <form
      className="panel space-y-5"
      onSubmit={handleSubmit(async (v) => {
        setMsg(null);
        setErr(null);
        const { FH, WC, TC, BB, ...rest } = v;
        const r = await saveSeasonAction({ ...rest, chips: { FH, WC, TC, BB } });
        if (!r.ok) return setErr(r.error);
        setMsg(t("اتحفظت إعدادات الموسم ✔"));
        router.refresh();
      })}
    >
      <h2 className="text-xl font-black text-accent">{t("إعدادات الموسم")}</h2>
      {frozen && <p className="rounded-2xl bg-amber-400/15 p-3 text-sm font-bold">{t("الموسم بدأ: الميزانية وسعر اللاعب وحجم التشكيلة مقفولين. التغيير ده بيتطبق في الموسم الجاي.")}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="md:col-span-3"><Label htmlFor="s-name">{t("اسم الموسم")}</Label><Input id="s-name" {...register("name")} /></div>
        <div><Label htmlFor="s-start">{t("بداية الموسم")}</Label><Input id="s-start" type="date" {...register("startDate")} /></div>
        <div><Label htmlFor="s-end">{t("نهاية الموسم")}</Label><Input id="s-end" type="date" {...register("endDate")} /></div>
        <div />
        {num("budget", t("الميزانية الابتدائية"), frozen)}
        {num("playerPrice", t("سعر اللاعب (ثابت للكل)"), frozen)}
        {num("squadSize", t("حجم التشكيلة"), frozen)}
        {num("starters", t("عدد الأساسيين"), frozen)}
        {num("subs", t("عدد البدلاء"), frozen)}
        {num("maxUploadMb", t("أقصى حجم للصورة (ميجا)"))}
        {num("freeTransfersPerRound", t("تحويلات مجانية كل جولة"))}
        {num("extraTransferPenalty", t("خصم كل تحويل زيادة"))}
        {num("maxBankedTransfers", t("أقصى تحويلات محفوظة"))}
        {num("priceStep", t("كل كام نقطة يزيد السعر 1 (0 = أسعار ثابتة)"))}
        {num("maxPriceBonus", t("أقصى زيادة في السعر"))}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Check label={t("مسموح الطفل يختار نفسه")} {...register("allowSelfSelect")} />
        <Check label={t("السماح بتسجيل فريق متأخر")} {...register("lateRegistration")} />
        <Check label={t("كل فصل دوري لوحده (السوق والترتيب)")} {...register("classLeagues")} />
        <Check label={t("صاحب الفريق لازم يكون هو القائد (C)")} {...register("captainIsManager")} />
        <Check label={t("مراجعة الصور قبل ما تظهر للباقي")} {...register("photoApproval")} />
      </div>
      <fieldset>
        <legend className="mb-2 font-extrabold">{t("الشيبات")}</legend>
        <div className="grid gap-3 md:grid-cols-2">
          {(["FH", "WC", "TC", "BB"] as ChipType[]).map((c) => (
            <div key={c} className="flex items-center gap-3 rounded-2xl border border-white/10 p-3">
              <Check className="flex-1" label={`${t(CHIP_NAMES_AR[c])} (${c})`} {...register(`${c}.enabled` as never)} />
              <div className="w-28">
                <Label htmlFor={`uses-${c}`}>{t("مرات/موسم")}</Label>
                <Input id={`uses-${c}`} type="number" {...register(`${c}.usesPerSeason` as never, { valueAsNumber: true })} />
              </div>
            </div>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-white/65">{t("الجولات ومواعيدها ومواعيد الإغلاق من صفحة \"الجولات\".")}</p>
      <ErrorLine error={err} />
      {msg && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 font-bold">{msg}</p>}
      <Button type="submit" size="lg" disabled={formState.isSubmitting}>{formState.isSubmitting ? "..." : t("احفظ إعدادات الموسم")}</Button>
    </form>
  );
}

const tplSchema = z.object({
  overall: n(1, 99),
  pac: n(1, 99),
  sho: n(1, 99),
  pas: n(1, 99),
  dri: n(1, 99),
  def: n(1, 99),
  phy: n(1, 99),
  frame: z.enum(["gold", "emerald", "royal"]),
});
type TplValues = z.infer<typeof tplSchema>;
const FRAME_LABEL: Record<CardFrame, string> = { royal: "بنفسجي (الأصلي)", gold: "ذهبي", emerald: "زمردي" };

/** ONE template for everybody. There is deliberately no per-child control anywhere. */
export function TemplateForm({ tpl, price }: { tpl: { overall: number; stats: Record<string, number>; frame: CardFrame; version: number }; price: number }) {
  const t = useT();
  const router = useRouter();
  const [msg, setMsg] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const form = useForm<TplValues>({ resolver: zodResolver(tplSchema), defaultValues: { overall: tpl.overall, ...(tpl.stats as Record<"pac" | "sho" | "pas" | "dri" | "def" | "phy", number>), frame: tpl.frame } });
  const v = form.watch();
  const stats = { pac: v.pac || 0, sho: v.sho || 0, pas: v.pas || 0, dri: v.dri || 0, def: v.def || 0, phy: v.phy || 0 };
  return (
    <form
      className="panel grid gap-5 md:grid-cols-[1fr_14rem]"
      onSubmit={form.handleSubmit(async (x) => {
        setMsg(null);
        setErr(null);
        const r = await saveTemplateAction({ overall: x.overall, stats: { pac: x.pac, sho: x.sho, pas: x.pas, dri: x.dri, def: x.def, phy: x.phy }, frame: x.frame });
        if (!r.ok) return setErr(r.error);
        setMsg(t("اتطبق التعديل على كل الكروت بالتساوي ✔"));
        router.refresh();
      })}
    >
      <div className="space-y-4">
        <h2 className="text-xl font-black text-accent">{t("كارت اللاعب (واحد للكل)")}</h2>
        <p className="text-sm text-white/70">{t("التقييم والإحصائيات والإطار شكل بس ومتساوية لكل الأولاد. أي تعديل بيتطبق على الكل (النسخة الحالية: {n}). نقاط الفانتازي منفصلة تماماً.", { n: tpl.version })}</p>
        <div className="grid grid-cols-3 gap-3">
          {(["overall", "pac", "sho", "pas", "dri", "def", "phy"] as const).map((k) => (
            <div key={k}>
              <Label htmlFor={`t-${k}`}>{k === "overall" ? t("التقييم") : k.toUpperCase()}</Label>
              <Input id={`t-${k}`} type="number" {...form.register(k, { valueAsNumber: true })} />
              {form.formState.errors[k] && <p role="alert" className="mt-1 text-xs font-bold text-danger">{t.msg(form.formState.errors[k]?.message ?? "")}</p>}
            </div>
          ))}
          <div>
            <Label htmlFor="t-frame">{t("الإطار")}</Label>
            <Select id="t-frame" {...form.register("frame")}>
              {(Object.keys(FRAME_LABEL) as CardFrame[]).map((f) => <option key={f} value={f}>{t(FRAME_LABEL[f])}</option>)}
            </Select>
          </div>
        </div>
        <p className="text-sm text-white/70">{t("سعر اللاعب ({n}) من إعدادات الموسم وثابت طول الموسم.", { n: price })}</p>
        <ErrorLine error={err} />
        {msg && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 font-bold">{msg}</p>}
        <Button type="submit" disabled={form.formState.isSubmitting}>{t("احفظ الكارت المشترك")}</Button>
      </div>
      <div aria-label={t("معاينة")} className="mx-auto w-48 self-start">
        <PlayerCard player={{ name: t("اسم اللاعب"), avatarPreset: 0, photoUrl: null, photoPending: false, photoCutout: false, price }} shared={{ overall: v.overall || 0, stats, frame: v.frame, price, version: tpl.version }} points={7} />
      </div>
    </form>
  );
}
