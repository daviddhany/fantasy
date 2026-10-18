"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { Timer } from "lucide-react";

export function Countdown({ to, label }: { to: string; label?: string }) {
  const t = useT();
  const text = label ?? t("الموعد النهائي بعد");
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return <span className="inline-block h-6" />;
  const ms = new Date(to).getTime() - now;
  if (ms <= 0) return <span className="font-bold text-accent">{t("الموعد النهائي خلص")}</span>;
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [d > 0 ? t("{n} يوم", { n: d }) : null, t("{n} ساعة", { n: h }), t("{n} دقيقة", { n: m }), d === 0 ? t("{n} ثانية", { n: s % 60 }) : null].filter(Boolean);
  return (
    <span className="inline-flex items-center gap-2 font-bold" data-testid="countdown">
      <Timer className="size-5 text-accent" aria-hidden />
      <span className="text-white/70">{text}</span> <span className="text-accent">{parts.join(t(" و "))}</span>
    </span>
  );
}
