"use client";


import { useT } from "@/lib/i18n/client";
import { motion } from "motion/react";
import { EmptySlot, PlayerCard } from "@/components/player-card";
import { pitchRows } from "@/lib/domain/squad";
import type { CardVM, SharedCard } from "@/lib/views";
import { cn } from "@/lib/utils";

export interface PitchSlot {
  id: string | null;
  badge?: "C" | "VC" | null;
  points?: number | null;
}

export type Zone = "starters" | "subs";

interface Props {
  starters: PitchSlot[];
  subs: PitchSlot[];
  players: Record<string, CardVM>;
  shared: SharedCard;
  selected?: { zone: Zone; index: number } | null;
  onSlot?: (zone: Zone, index: number) => void;
  /** label printed on the points pill (e.g. "نقاط") */
  pointsLabel?: string;
  benchBoost?: boolean;
}

function Slot({ slot, zone, index, p }: { slot: PitchSlot; zone: Zone; index: number; p: Props }) {
  const t = useT();
  const player = slot.id ? p.players[slot.id] : null;
  const isSel = p.selected?.zone === zone && p.selected.index === index;
  const interactive = !!p.onSlot;
  if (!player) return interactive ? <EmptySlot onClick={() => p.onSlot?.(zone, index)} label={zone === "starters" ? t("ضيف أساسي") : t("ضيف بديل")} /> : <div className="aspect-[3/4] w-full rounded-3xl border-2 border-dashed border-white/30" />;
  const card = <PlayerCard player={player} shared={p.shared} badge={slot.badge ?? null} points={slot.points ?? null} pointsLabel={p.pointsLabel} variant="compact" selected={isSel} />;
  return (
    <motion.div layout layoutId={`card-${player.id}`} transition={{ type: "spring", stiffness: 380, damping: 32 }} className="w-full">
      {interactive ? (
        <button type="button" onClick={() => p.onSlot?.(zone, index)} className="block w-full rounded-[22px] text-start" aria-pressed={isSel} aria-label={slot.badge === "C" ? t("{name} - القائد", { name: player.name }) : slot.badge ? t("{name} - نائب القائد", { name: player.name }) : player.name}>
          {card}
        </button>
      ) : (
        card
      )}
    </motion.div>
  );
}

export function Pitch(p: Props) {
  const t = useT();
  const rows = pitchRows(p.starters.length);
  let cursor = 0;
  return (
    <div>
      <div className="pitch px-3 py-5" data-testid="pitch">
        <div className="relative z-10 flex flex-col gap-4">
          {rows.map((n, r) => {
            const start = cursor;
            cursor += n;
            return (
              <div key={r} className="flex justify-center gap-3">
                {p.starters.slice(start, start + n).map((slot, i) => (
                  <div key={start + i} className="w-[29%] max-w-[118px]">
                    <Slot slot={slot} zone="starters" index={start + i} p={p} />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <section aria-label={t("الدكة")} className={cn("mt-3 rounded-3xl border border-white/10 bg-navy-800/80 px-3 py-3", p.benchBoost && "border-gold-400 shadow-glow")}>
        <h3 className="mb-2 text-sm font-extrabold text-white/80">
          {t("الدكة")} {p.benchBoost && <span className="ms-2 rounded-full bg-gold-400 px-2 py-0.5 text-xs text-onaccent">{t("دعم الدكة شغال: نقاطهم بتتحسب")}</span>}
        </h3>
        <div className="flex justify-center gap-3">
          {p.subs.map((slot, i) => (
            <div key={i} className="w-[29%] max-w-[118px]">
              <Slot slot={slot} zone="subs" index={i} p={p} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
