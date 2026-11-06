import { Bird, Cat, Crown, Flame, Plus, Shield, Star, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = { lion: Cat, eagle: Bird, star: Star, shield: Shield, flame: Flame, crown: Crown, bolt: Zap, cross: Plus } as const;
const LABELS: Record<string, string> = { lion: "أسد", eagle: "نسر", star: "نجمة", shield: "درع", flame: "شعلة", crown: "تاج", bolt: "برق", cross: "صليب" };
export const BADGE_KEYS = Object.keys(ICONS) as (keyof typeof ICONS)[];
export const badgeLabel = (k: string) => LABELS[k] ?? k;

export function TeamBadge({ badge, className }: { badge: string; className?: string }) {
  const Icon = ICONS[badge as keyof typeof ICONS] ?? Star;
  return (
    <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl border-b-4 border-gold-600 bg-gradient-to-b from-gold-200 to-gold-400 text-onaccent", className)} aria-hidden>
      <Icon className="size-6" strokeWidth={2.6} />
    </span>
  );
}
