"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Camera, ImagePlus, Sparkles, Trash2 } from "lucide-react";
import { AvatarArt, AVATAR_COUNT } from "@/components/avatar";
import { setAvatarAction } from "@/app/actions/profile";
import { PlayerCard } from "@/components/player-card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ErrorLine } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";
import type { CardVM, SharedCard } from "@/lib/views";
import { cn } from "@/lib/utils";

// Output sizes match what the card shows (and what the server stores).
const PHOTO = { w: 675, h: 600 }; // rectangular photo kept as it is
const CUTOUT = { w: 600, h: 720 }; // background removed, transparent

/** Crops the selected region client-side and downsizes it (the server still re-validates and re-encodes). */
async function cropToBlob(src: string, area: Area, size: { w: number; h: number }, mime: string): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("load"));
    i.src = src;
  });
  const c = document.createElement("canvas");
  c.width = size.w;
  c.height = size.h;
  const ctx = c.getContext("2d")!; // not filled: transparency of a cut-out is kept
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, size.w, size.h);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("blob"))), mime, 0.88));
}

interface Props {
  childId: string;
  player: CardVM;
  shared: SharedCard;
  maxMb: number;
  photoApproval: boolean;
  hasPhoto: boolean;
}

type Stage = "choose" | "removing" | "crop";

export function PhotoUploader({ childId, player, shared, maxMb, photoApproval, hasPhoto }: Props) {
  const t = useT();
  const router = useRouter();
  const [file, setFile] = React.useState<File | null>(null);
  const [rawUrl, setRawUrl] = React.useState<string | null>(null);
  const [stage, setStage] = React.useState<Stage>("choose");
  const [cutout, setCutout] = React.useState(false);
  const [src, setSrc] = React.useState<string | null>(null);
  const [crop, setCrop] = React.useState({ x: 0, y: 0 });
  const [zoom, setZoom] = React.useState(1);
  const [area, setArea] = React.useState<Area | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const [avatar, setAvatar] = React.useState(player.avatarPreset);
  const urls = React.useRef<string[]>([]);
  const track = (u: string) => (urls.current.push(u), u);
  const open = !!file;
  const size = cutout ? CUTOUT : PHOTO;

  const choose = (f: File | undefined) => {
    setError(null);
    setDone(null);
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return setError(t("اختار صورة JPEG أو PNG أو WebP."));
    if (f.size > maxMb * 1024 * 1024) return setError(t("الصورة كبيرة، الحد الأقصى {n} ميجا.", { n: maxMb }));
    setFile(f);
    setRawUrl(track(URL.createObjectURL(f)));
    setStage("choose");
    setCutout(false);
    setSrc(null);
    setPreview(null);
  };
  const close = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
    setFile(null);
    setRawUrl(null);
    setSrc(null);
    setPreview(null);
    setArea(null);
    setCutout(false);
    setStage("choose");
  };
  const startCrop = (url: string, asCutout: boolean) => {
    setCutout(asCutout);
    setSrc(url);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setArea(null);
    setPreview(null);
    setStage("crop");
  };
  const removeBg = async () => {
    if (!file) return;
    setError(null);
    setStage("removing");
    try {
      const { removeBackground } = await import("@/lib/photos/cutout");
      const png = await removeBackground(file);
      startCrop(track(URL.createObjectURL(png)), true);
    } catch {
      setStage("choose");
      setError(t("مش قادرين نشيل الخلفية. جرّب صورة أوضح لوشك، أو استخدمها كما هي."));
    }
  };

  // live preview of the cropped result INSIDE the real player-card layout
  React.useEffect(() => {
    if (!src || !area || stage !== "crop") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const b = await cropToBlob(src, area, size, cutout ? "image/png" : "image/jpeg");
        if (!cancelled)
          setPreview((old) => {
            if (old) URL.revokeObjectURL(old);
            return URL.createObjectURL(b);
          });
      } catch {
        /* preview is best-effort */
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [src, area, stage, cutout, size]);

  const upload = async () => {
    if (!src || !area) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await cropToBlob(src, area, size, "image/webp"); // browsers without WebP encoding fall back to PNG
      const fd = new FormData();
      fd.set("childId", childId);
      if (cutout) fd.set("cutout", "1");
      fd.set("file", new File([blob], cutout ? "cutout" : "photo", { type: blob.type }));
      const res = await fetch("/api/photos", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? t("الرفع فشل، جرّب تاني."));
      close();
      setDone(body.pending ? t("اترفعت الصورة! هتظهر للباقي بعد موافقة الخادم، لكن إنت شايفها دلوقتي.") : t("اتحدّث كارتك بالصورة الجديدة! 🎉"));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("الرفع فشل، جرّب تاني."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(t("متأكد إنك عايز تمسح صورتك؟ كارتك هيرجع للأفاتار."))) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/photos?childId=${encodeURIComponent(childId)}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setError(t("المسح فشل، جرّب تاني."));
    setDone(t("اتمسحت الصورة."));
    router.refresh();
  };

  const previewPlayer = { ...player, photoUrl: preview ?? player.photoUrl, photoPending: false, photoCutout: preview ? cutout : player.photoCutout };
  const inputCls = "sr-only";
  const title = stage === "crop" ? t("قصّ صورتك على شكل الكارت") : stage === "removing" ? t("بنشيل الخلفية...") : t("عايز تشيل الخلفية؟");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-gold-300 to-gold-500 px-3 text-center font-bold text-onaccent focus-within:outline focus-within:outline-4 focus-within:outline-white">
          <ImagePlus className="size-5" /> {t("اختار صورة")}
          <input type="file" accept="image/jpeg,image/png,image/webp" className={inputCls} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} data-testid="photo-input" />
        </label>
        <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-3 text-center font-bold focus-within:outline focus-within:outline-4 focus-within:outline-gold-400">
          <Camera className="size-5" /> {t("صوّر بالكاميرا")}
          <input type="file" accept="image/*" capture="user" className={inputCls} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      {hasPhoto && (
        <Button variant="secondary" className="w-full" onClick={remove} disabled={busy}>
          <Trash2 className="size-5" /> {t("امسح صورتي")}
        </Button>
      )}
      <p className="text-xs text-white/60">{t("JPEG أو PNG أو WebP، لحد {n} ميجا. بنشيل بيانات الموقع من الصورة تلقائياً.", { n: maxMb })} {photoApproval && t("الصور بتتراجع من الخادم قبل ما باقي الأصحاب يشوفوها.")}</p>
      {done && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 font-bold">{done}</p>}
      <ErrorLine error={error} />

      <section aria-label={t("اختار أفاتار")} className="panel">
        <h3 className="mb-2 font-extrabold">{t("أو اختار أفاتار جاهز")}</h3>
        <ul className="grid grid-cols-6 gap-2">
          {Array.from({ length: AVATAR_COUNT }, (_, i) => (
            <li key={i}>
              <button
                type="button"
                aria-label={t("أفاتار {n}", { n: i + 1 })}
                aria-pressed={avatar === i}
                onClick={async () => {
                  setAvatar(i);
                  const r = await setAvatarAction(childId, i);
                  if (!r.ok) setError(r.error);
                  else router.refresh();
                }}
                className={cn("block aspect-[3/4] w-full overflow-hidden rounded-xl border-2", avatar === i ? "border-gold-400" : "border-white/10")}
              >
                <AvatarArt preset={i} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <Modal open={open} onClose={close} title={title} className="w-[min(96vw,44rem)]">
        {open && stage === "choose" && (
          <div className="space-y-4" data-testid="bg-choice">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {rawUrl && <img src={rawUrl} alt="" className="mx-auto max-h-64 rounded-2xl object-contain" />}
            <p className="text-sm text-white/80">{t("لو شلنا الخلفية، هتفضل إنت بس على الكارت زي لاعبين الكورة. الخطوة دي بتتم على موبايلك ومبتتبعتش لحد.")}</p>
            <ErrorLine error={error} />
            <div className="grid gap-3">
              <Button size="lg" onClick={removeBg} data-testid="remove-bg">
                <Sparkles className="size-5" /> {t("شيل الخلفية")}
              </Button>
              <Button size="lg" variant="secondary" onClick={() => rawUrl && startCrop(rawUrl, false)} data-testid="keep-photo">
                {t("استخدم الصورة كما هي")}
              </Button>
              <Button variant="ghost" onClick={close}>{t("إلغاء")}</Button>
            </div>
          </div>
        )}
        {open && stage === "removing" && (
          <div className="space-y-4 py-6 text-center" role="status" aria-live="polite">
            <div className="mx-auto size-14 animate-spin rounded-full border-4 border-white/20 border-t-gold-400 motion-reduce:animate-none" aria-hidden />
            <p className="font-bold">{t("ثواني... بنفصل صورتك عن الخلفية")}</p>
            <p className="text-sm text-white/70">{t("أول مرة ممكن تاخد وقت أطول شوية.")}</p>
          </div>
        )}
        {open && stage === "crop" && src && (
          <div className="space-y-4">
            <div className="grid grid-cols-[1fr_9.5rem] items-start gap-3">
              <div className={cn("relative overflow-hidden rounded-3xl bg-black", cutout ? "aspect-[5/6] checker" : "aspect-[9/8]")} data-testid="crop-frame">
                <Cropper image={src} crop={crop} zoom={zoom} aspect={size.w / size.h} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={(_, px) => setArea(px)} showGrid={false} restrictPosition={!cutout} minZoom={cutout ? 0.5 : 1} maxZoom={3} />
              </div>
              <div aria-label={t("معاينة الكارت")}>
                <PlayerCard player={previewPlayer} shared={shared} points={player.seasonPoints} variant="full" />
                <p className="mt-1 text-center text-xs text-white/60">{t("معاينة")}</p>
              </div>
            </div>
            <div>
              <label htmlFor="zoom" className="mb-1 block text-sm font-bold">{t("تكبير")}</label>
              <input id="zoom" type="range" min={cutout ? 0.5 : 1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="h-10 w-full accent-gold-400" />
              <p className="text-xs text-white/60">{t("اسحب الصورة علشان تظبط مكان وشّك.")}</p>
            </div>
            <ErrorLine error={error} />
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setStage("choose")}>{t("رجوع")}</Button>
              <Button onClick={upload} disabled={busy || !area} data-testid="photo-save">{busy ? t("بنرفع...") : t("احفظ الصورة")}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
