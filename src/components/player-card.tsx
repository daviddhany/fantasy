"use client";

import { Coins } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";
import { DEFAULT_STATS, DEFAULT_TEMPLATE } from "@/lib/domain/settings";
import { AvatarArt } from "./avatar";
import type { CardVM, SharedCard } from "@/lib/views";

type Badge = "C" | "VC" | null;

export interface PlayerCardProps {
  player: Pick<CardVM, "name" | "avatarPreset" | "photoUrl" | "photoPending" | "photoCutout" | "price">;
  /** the ONE shared template/price (same object for every child) */
  shared: SharedCard;
  /** earned fantasy points. Visually separate from the decorative rating. */
  points?: number | null;
  pointsLabel?: string;
  badge?: Badge;
  variant?: "full" | "compact";
  selected?: boolean;
  dim?: boolean;
  className?: string;
}

const STAT_LABELS: [keyof SharedCard["stats"], string][] = [
  ["pac", "PAC"],
  ["sho", "SHO"],
  ["pas", "PAS"],
  ["dri", "DRI"],
  ["def", "DEF"],
  ["phy", "PHY"],
];

/** The supplied artwork already prints the default rating/stats (all 90). */
const isDefaultTemplate = (s: SharedCard) => s.overall === DEFAULT_TEMPLATE.overall && STAT_LABELS.every(([k]) => s.stats[k] === DEFAULT_STATS[k]);

/**
 * The single reusable player card (market, squad, profile, round results).
 *
 * - With the default shared template the supplied card artwork is used exactly as it is (its printed 90s are the
 *   shared rating and stats). If an admin edits the shared values, a variant of the artwork without the printed
 *   numbers is used and the live values are drawn instead - still the same values for every child.
 * - The player is drawn on top of the artwork: a background-removed cut-out (PNG/WebP with alpha), a cartoon
 *   avatar, or - for photos kept as they are - a photo window.
 * - Name, price, earned points and the C/VC badge are always live text.
 */
export function PlayerCard({ player, shared, points, pointsLabel, badge = null, variant = "full", selected, dim, className }: PlayerCardProps) {
  const t = useT();
  const labels = { rating: t("التقييم"), price: t("السعر"), captain: t("القائد"), vice: t("نائب القائد"), pending: t("بانتظار الموافقة") };
  const pts = pointsLabel ?? t("نقاط");
  const compact = variant === "compact";
  const std = isDefaultTemplate(shared);
  const plainPhoto = !!player.photoUrl && !player.photoCutout; // rectangular photo: covers the printed rating
  const cleanArt = !std || compact;
  const showRating = !std || plainPhoto;
  const showStats = !std && !compact;
  const shadow = { textShadow: "0 0.4cqw 1.6cqw rgba(0,0,0,.85)" };
  return (
    <div className={cn("fcard select-none", dim && "opacity-60 grayscale", className)} data-frame={shared.frame} data-selected={selected ? "true" : "false"} data-art={cleanArt ? "custom" : "original"} data-testid="player-card">
      <div className="fcard-bg" aria-hidden />

      {plainPhoto ? (
        <div className="fcard-art">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={player.photoUrl!} alt="" className="size-full object-cover object-top" draggable={false} />
        </div>
      ) : player.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={player.photoUrl} alt="" className="fcard-cutout" data-cutout="true" draggable={false} />
      ) : (
        <div className="fcard-cutout">
          <AvatarArt preset={player.avatarPreset} bare />
        </div>
      )}

      {showRating && (
        <div className="fc text-center font-black leading-none text-pure" dir="ltr" style={{ left: "13%", top: "18.5%", ...shadow }} aria-label={`${labels.rating} ${shared.overall}`}>
          <div style={{ fontSize: compact ? "17cqw" : "19cqw" }}>{shared.overall}</div>
          {!compact && (
            <div className="mt-[1cqw] font-bold tracking-wide opacity-90" style={{ fontSize: "5cqw" }}>
              {labels.rating}
            </div>
          )}
        </div>
      )}

      {badge && (
        <div
          className={cn("fc grid place-items-center rounded-full font-black shadow-lg ring-2 ring-pure", badge === "C" ? "bg-gold-400 text-onaccent" : "bg-pure text-onaccent")}
          style={{ right: "10%", top: "17%", width: "15cqw", height: "15cqw", fontSize: badge === "C" ? "9cqw" : "6.5cqw" }}
          aria-label={badge === "C" ? labels.captain : labels.vice}
        >
          {badge}
        </div>
      )}
      {player.photoPending && !compact && (
        <div className="fc rounded-full bg-black/65 px-[3cqw] py-[1cqw] font-bold text-pure" style={{ right: "11%", top: "36%", fontSize: "4.6cqw" }}>
          {labels.pending}
        </div>
      )}

      {/* name */}
      <div className="fc inset-x-[12%] text-center font-black text-pure" style={{ top: compact ? "64.8%" : "64.6%", fontSize: compact ? "9.5cqw" : "8.6cqw", lineHeight: 1.15, ...shadow }}>
        <span className="block truncate">{player.name}</span>
      </div>

      {/* shared stats: drawn live only when an admin changed them (otherwise they are printed on the artwork) */}
      {showStats && (
        <div className="fc grid grid-cols-6 text-center text-pure" style={{ left: "10%", right: "10%", top: "71.2%", ...shadow }} dir="ltr">
          {STAT_LABELS.map(([k, label]) => (
            <div key={k} className="leading-none">
              <div className="font-semibold opacity-90" style={{ fontSize: "4.3cqw" }}>
                {label}
              </div>
              <div className="mt-[1cqw] font-black" style={{ fontSize: "7cqw" }}>
                {shared.stats[k]}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* shared price (left of the flag) and earned fantasy points (right) */}
      {!compact && (
        <span className="fc inline-flex items-center gap-[1cqw] rounded-full bg-black/55 px-[2.6cqw] py-[0.9cqw] font-bold text-gold-200" style={{ left: "17%", top: "81.4%", fontSize: "5.4cqw" }} dir="ltr" aria-label={`${labels.price} ${player.price}`}>
          <Coins style={{ width: "5.4cqw", height: "5.4cqw" }} aria-hidden /> {player.price}
        </span>
      )}
      {points !== undefined && points !== null && (
        <span
          className="fc rounded-full bg-gradient-to-b from-pitch-500 to-pitch-700 font-black text-pure ring-1 ring-white/60"
          style={compact ? { left: "50%", transform: "translateX(-50%)", top: "73%", fontSize: "10.5cqw", padding: "1cqw 4.5cqw" } : { right: "17%", top: "81.2%", fontSize: "5.6cqw", padding: "0.8cqw 2.6cqw" }}
          aria-label={`${pts} ${points}`}
          dir="ltr"
        >
          {points > 0 ? `+${points}` : points}
          {!compact && <span className="ms-[1cqw] font-bold">{pts}</span>}
        </span>
      )}
    </div>
  );
}

/** A visually empty squad slot (used on the pitch / bench while building a team). */
export function EmptySlot({ label, onClick }: { label?: string; onClick?: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className="grid aspect-[601/894] w-full place-items-center rounded-2xl border-2 border-dashed border-pure/60 bg-pure/10 p-1 text-center text-sm font-bold text-pure hover:bg-pure/20"
    >
      <span>
        <span className="block text-3xl leading-none">+</span>
        {label ?? t("ضيف لاعب")}
      </span>
    </button>
  );
}
