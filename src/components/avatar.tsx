import { cn } from "@/lib/utils";

// 12 original preset avatars (generated SVG, no external assets). They carry no meaning:
// they are only colourful placeholders for kids who prefer not to upload a photo.
const BG = ["#6a38d2", "#1b7a3a", "#d1495b", "#2b7bd6", "#e08a1e", "#14867d"];
const SKIN = ["#f1c9a5", "#d9a273", "#b97a4a", "#8a5530", "#f6d9bf", "#c68b5c"];
const HAIR = ["#2b1b12", "#5a3a1e", "#111", "#7b4a22", "#3b2a1a", "#1c1c34"];
const SHIRT = ["#f5c542", "#ffffff", "#e8415b", "#38c264", "#8657ee", "#ff8a3d"];

export const AVATAR_COUNT = 12;

/** `bare`: no background, just the figure (used as a cut-out over the card artwork). */
export function AvatarArt({ preset, className, bare }: { preset: number; className?: string; bare?: boolean }) {
  const p = ((preset % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT;
  const bg = BG[p % 6];
  const skin = SKIN[(p * 5 + 1) % 6];
  const hair = HAIR[(p * 7 + 2) % 6];
  const shirt = SHIRT[(p * 3 + 1) % 6];
  const style = p % 4;
  return (
    <svg viewBox="0 22 120 107" className={cn("size-full", className)} role="img" aria-hidden="true" preserveAspectRatio={bare ? "xMidYMax meet" : "xMidYMid slice"}>
      <defs>
        <radialGradient id={`bg${p}`} cx="50%" cy="25%" r="80%">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset="1" stopColor={bg} />
        </radialGradient>
      </defs>
      {!bare && <rect width="120" height="160" fill={bg} />}
      {!bare && <rect width="120" height="160" fill={`url(#bg${p})`} />}
      {/* shoulders / shirt */}
      <path d="M8 160c2-34 22-48 52-48s50 14 52 48z" fill={shirt} />
      <path d="M48 112l12 14 12-14" fill="none" stroke="#0004" strokeWidth="3" strokeLinecap="round" />
      {/* neck + head */}
      <rect x="50" y="88" width="20" height="26" rx="8" fill={skin} />
      <ellipse cx="60" cy="68" rx="27" ry="31" fill={skin} />
      {/* hair */}
      {style === 0 && <path d="M32 66c-2-26 14-40 30-40s32 12 28 40c-6-12-14-18-30-18s-22 6-28 18z" fill={hair} />}
      {style === 1 && (
        <g fill={hair}>
          <circle cx="40" cy="42" r="14" />
          <circle cx="60" cy="34" r="15" />
          <circle cx="80" cy="42" r="14" />
          <path d="M33 62c0-12 9-18 27-18s27 6 27 18c-8-8-16-12-27-12s-19 4-27 12z" />
        </g>
      )}
      {style === 2 && (
        <g>
          <path d="M31 58c2-24 16-34 30-34s28 10 29 34z" fill={shirt === "#ffffff" ? "#2b7bd6" : "#fff"} />
          <rect x="26" y="54" width="68" height="8" rx="4" fill={shirt === "#ffffff" ? "#1d5aa3" : "#ddd"} />
        </g>
      )}
      {style === 3 && (
        <g fill={hair}>
          <circle cx="60" cy="24" r="11" />
          <path d="M32 64c0-22 12-32 28-32s28 10 28 32c-6-10-14-14-28-14s-22 4-28 14z" />
        </g>
      )}
      {/* face */}
      <circle cx="49" cy="70" r="3.2" fill="#1a1a2e" />
      <circle cx="71" cy="70" r="3.2" fill="#1a1a2e" />
      <path d="M49 82c4 6 18 6 22 0" fill="none" stroke="#7a3b2e" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
