// The icons of the pages: Windows' own icon font (Segoe Fluent Icons, the same glyphs as the XAML pages), GitHub's Octicons
// as the library's bar draws them (LibraryPage.Octicons), and the launchers' marks (sent by the app with its hello).
import { useId, type CSSProperties } from "react";
import { useStore } from "./bridge";
import type { IconRef } from "./types";
import { fsSnap } from "./scale";

/** A glyph of Segoe Fluent Icons by its hex code ("E896"), raw 1-char glyph ("\uE896"), or "trophy". */
export function Glyph({ code, size = 14, style, className }: { code: string; size?: number; style?: CSSProperties; className?: string }) {
  if (code === "trophy") return <TrophyGlyph size={size} color={style?.color as string | undefined} style={style} />;
  const ch = code.length === 1 ? code : String.fromCharCode(parseInt(code, 16));
  return (
    <span className={"glyph" + (className ? " " + className : "")} style={{ fontSize: fsSnap(size) + "px", ...style }} aria-hidden>
      {ch}
    </span>
  );
}

export const octicons: Record<string, string> = {
  typography: "M6.71 10H2.332l-.874 2.498a.75.75 0 0 1-1.415-.496l3.39-9.688a1.217 1.217 0 0 1 2.302.018l3.227 9.681a.75.75 0 0 1-1.423.474Zm3.13-4.358C10.53 4.374 11.87 4 13 4c1.5 0 3 .939 3 2.601v5.649a.75.75 0 0 1-1.448.275C13.995 12.82 13.3 13 12.5 13c-.77 0-1.514-.231-2.078-.709-.577-.488-.922-1.199-.922-2.041 0-.694.265-1.411.887-1.944C11 7.78 11.88 7.5 13 7.5h1.5v-.899c0-.54-.5-1.101-1.5-1.101-.869 0-1.528.282-1.84.858a.75.75 0 1 1-1.32-.716ZM6.21 8.5 4.574 3.594 2.857 8.5Zm8.29.5H13c-.881 0-1.375.22-1.637.444-.253.217-.363.5-.363.806 0 .408.155.697.39.896.249.21.63.354 1.11.354.732 0 1.26-.209 1.588-.449.35-.257.412-.495.412-.551Z",
  clock: "M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm7-3.25v2.992l2.028.812a.75.75 0 0 1-.557 1.392l-2.5-1A.751.751 0 0 1 7 8.25v-3.5a.75.75 0 0 1 1.5 0Z",
  calendar: "M4.75 0a.75.75 0 0 1 .75.75V2h5V.75a.75.75 0 0 1 1.5 0V2h1.25c.966 0 1.75.784 1.75 1.75v10.5A1.75 1.75 0 0 1 13.25 16H2.75A1.75 1.75 0 0 1 1 14.25V3.75C1 2.784 1.784 2 2.75 2H4V.75A.75.75 0 0 1 4.75 0ZM2.5 7.5v6.75c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25V7.5Zm10.75-4H2.75a.25.25 0 0 0-.25.25V6h11V3.75a.25.25 0 0 0-.25-.25Z",
  stopwatch: "M5.75.75A.75.75 0 0 1 6.5 0h3a.75.75 0 0 1 0 1.5h-.75v1l-.001.041a6.724 6.724 0 0 1 3.464 1.435l.007-.006.75-.75a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734l-.75.75-.006.007a6.75 6.75 0 1 1-10.548 0L2.72 5.03l-.75-.75a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018l.75.75.007.006A6.72 6.72 0 0 1 7.25 2.541V1.5H6.5a.75.75 0 0 1-.75-.75ZM8 14.5a5.25 5.25 0 1 0-.001-10.501A5.25 5.25 0 0 0 8 14.5Zm.389-6.7 1.33-1.33a.75.75 0 1 1 1.061 1.06L9.45 8.861A1.503 1.503 0 0 1 8 10.75a1.499 1.499 0 1 1 .389-2.95Z",
  trophy: "M3.217 6.962A3.75 3.75 0 0 1 0 3.25v-.5C0 1.784.784 1 1.75 1h1.356c.228-.585.796-1 1.462-1h6.864c.647 0 1.227.397 1.462 1h1.356c.966 0 1.75.784 1.75 1.75v.5a3.75 3.75 0 0 1-3.217 3.712 5.014 5.014 0 0 1-2.771 3.117l.144 1.446c.005.05.03.12.114.204.086.087.217.17.373.227.283.103.618.274.89.568.285.31.467.723.467 1.226v.75h1.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H4v-.75c0-.503.182-.916.468-1.226.27-.294.606-.465.889-.568.139-.048.266-.126.373-.227.084-.085.109-.153.114-.204l.144-1.446a5.015 5.015 0 0 1-2.77-3.117ZM4.5 1.568V5.5a3.5 3.5 0 1 0 7 0V1.568a.068.068 0 0 0-.068-.068H4.568a.068.068 0 0 0-.068.068Zm2.957 8.902-.12 1.204c-.093.925-.858 1.47-1.467 1.691a.766.766 0 0 0-.3.176c-.037.04-.07.093-.07.21v.75h5v-.75c0-.117-.033-.17-.07-.21a.766.766 0 0 0-.3-.176c-.609-.221-1.374-.766-1.466-1.69l-.12-1.204a5.064 5.064 0 0 1-1.087 0ZM13 2.5v2.872a2.25 2.25 0 0 0 1.5-2.122v-.5a.25.25 0 0 0-.25-.25H13Zm-10 0H1.75a.25.25 0 0 0-.25.25v.5c0 .98.626 1.813 1.5 2.122Z",
  cpu: "M6.5.75V2h3V.75a.75.75 0 0 1 1.5 0V2h1.25c.966 0 1.75.784 1.75 1.75V5h1.25a.75.75 0 0 1 0 1.5H14v3h1.25a.75.75 0 0 1 0 1.5H14v1.25A1.75 1.75 0 0 1 12.25 14H11v1.25a.75.75 0 0 1-1.5 0V14h-3v1.25a.75.75 0 0 1-1.5 0V14H3.75A1.75 1.75 0 0 1 2 12.25V11H.75a.75.75 0 0 1 0-1.5H2v-3H.75a.75.75 0 0 1 0-1.5H2V3.75C2 2.784 2.784 2 3.75 2H5V.75a.75.75 0 0 1 1.5 0Zm5.75 11.75a.25.25 0 0 0 .25-.25v-8.5a.25.25 0 0 0-.25-.25h-8.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25ZM5.75 5h4.5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-.75.75h-4.5a.75.75 0 0 1-.75-.75v-4.5A.75.75 0 0 1 5.75 5Zm.75 4.5h3v-3h-3Z",
  stack: "M7.122.392a1.75 1.75 0 0 1 1.756 0l5.003 2.902c.83.481.83 1.68 0 2.162L8.878 8.358a1.75 1.75 0 0 1-1.756 0L2.119 5.456a1.251 1.251 0 0 1 0-2.162ZM8.125 1.69a.248.248 0 0 0-.25 0l-4.63 2.685 4.63 2.685a.248.248 0 0 0 .25 0l4.63-2.685ZM1.601 7.789a.75.75 0 0 1 1.025-.273l5.249 3.044a.248.248 0 0 0 .25 0l5.249-3.044a.75.75 0 0 1 .752 1.298l-5.248 3.044a1.75 1.75 0 0 1-1.756 0L1.874 8.814A.75.75 0 0 1 1.6 7.789Zm0 3.5a.75.75 0 0 1 1.025-.273l5.249 3.044a.248.248 0 0 0 .25 0l5.249-3.044a.75.75 0 0 1 .752 1.298l-5.248 3.044a1.75 1.75 0 0 1-1.756 0l-5.248-3.044a.75.75 0 0 1-.273-1.025Z",
  sortdesc: "M0 4.25a.75.75 0 0 1 .75-.75h7.5a.75.75 0 0 1 0 1.5H.75A.75.75 0 0 1 0 4.25Zm0 4a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5H.75A.75.75 0 0 1 0 8.25Zm0 4a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1-.75-.75ZM13.5 10h2.25a.25.25 0 0 1 .177.427l-3 3a.25.25 0 0 1-.354 0l-3-3A.25.25 0 0 1 9.75 10H12V3.75a.75.75 0 0 1 1.5 0V10Z",
  chevron: "M12.78 5.22a.749.749 0 0 1 0 1.06l-4.25 4.25a.749.749 0 0 1-1.06 0L3.22 6.28a.749.749 0 1 1 1.06-1.06L8 8.939l3.72-3.719a.749.749 0 0 1 1.06 0Z",
  check: "M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z",
  heart: "M7.655 14.916v-.001h-.002l-.006-.003-.018-.01a22.066 22.066 0 0 1-3.744-2.584C2.045 10.731 0 8.35 0 5.5 0 2.836 2.086 1 4.25 1 5.797 1 7.153 1.802 8 3.02 8.847 1.802 10.203 1 11.75 1 13.914 1 16 2.836 16 5.5c0 2.85-2.044 5.231-3.886 6.818a22.094 22.094 0 0 1-3.433 2.414 7.152 7.152 0 0 1-.31.17l-.018.01-.008.004a.75.75 0 0 1-.69 0Z",
  folder: "M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1H1.75Z",
  filter: "M.75 3h14.5a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1 0-1.5ZM3 7.75A.75.75 0 0 1 3.75 7h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 3 7.75Zm3 4a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z",
};

export const playPath = "M4,2.3 C4,1.5 4.9,1 5.6,1.5 L14.1,7.2 C14.7,7.6 14.7,8.4 14.1,8.8 L5.6,14.5 C4.9,15 4,14.5 4,13.7 Z";
export const stopPath = "M2.5,3.5 C2.5,2.9 2.9,2.5 3.5,2.5 L12.5,2.5 C13.1,2.5 13.5,2.9 13.5,3.5 L13.5,12.5 C13.5,13.1 13.1,13.5 12.5,13.5 L3.5,13.5 C2.9,13.5 2.5,13.1 2.5,12.5 Z";
export const downloadPath = "M8,1.5 C8.4,1.5 8.75,1.85 8.75,2.25 L8.75,9.2 L11,6.95 C11.3,6.65 11.75,6.65 12.05,6.95 C12.35,7.25 12.35,7.7 12.05,8 L8.53,11.53 C8.24,11.82 7.76,11.82 7.47,11.53 L3.95,8 C3.65,7.7 3.65,7.25 3.95,6.95 C4.25,6.65 4.7,6.65 5,6.95 L7.25,9.2 L7.25,2.25 C7.25,1.85 7.6,1.5 8,1.5 Z M2.75,13 L13.25,13 C13.65,13 14,13.35 14,13.75 C14,14.15 13.65,14.5 13.25,14.5 L2.75,14.5 C2.35,14.5 2,14.15 2,13.75 C2,13.35 2.35,13 2.75,13 Z";

export function Oct({ name, size = 16, color, style, className }: { name: string; size?: number; color?: string | null; style?: CSSProperties; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={className} style={{ flex: "none", ...style }} aria-hidden>
      <path d={octicons[name] ?? octicons.stack} fill={color ?? "currentColor"} />
    </svg>
  );
}

/** The favourite heart: one shape and one box in both states (filled when a favourite, an outline when not), so the button does not change size. */
export function Heart({ on, size = 19 }: { on: boolean; size?: number }) {
  return (
    <svg width={Math.round(size * 1.125)} height={size} viewBox="-1 -0.5 18 17" style={{ flex: "none", display: "block" }} aria-hidden>
      <path d={octicons.heart} fill={on ? "#FF5A6E" : "none"} stroke={on ? "none" : "currentColor"} strokeWidth={1.75} strokeLinejoin="round" />
    </svg>
  );
}

export function Path16({ d, size, color, style }: { d: string; size: number; color?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flex: "none", ...style }} aria-hidden>
      <path d={d} fill={color ?? "currentColor"} />
    </svg>
  );
}

/** A launcher's mark (24 x 24 paths), in the text colour; a folder glyph for games added by hand. */
export function StoreMark({ store, size = 16, color, folder }: { store: string; size?: number; color?: string; folder?: boolean }) {
  const marks = useStore((s) => s.marks);
  const d = folder ? undefined : marks[store];
  if (!d) return <Glyph code="E8B7" size={size} style={{ color }} />;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ flex: "none" }} aria-hidden>
      <path d={d} fill={color ?? "currentColor"} />
    </svg>
  );
}

/** The launcher's mark on its own tile, its colour deepening top to bottom (StoreLogos.Tile). */
const tileColors: Record<string, [string, string]> = {
  Steam: ["#2A5A80", "#171D2A"], Epic: ["#3A3A42", "#121216"], Gog: ["#B04CD8", "#561878"], Xbox: ["#3CB83C", "#0E6B0E"],
  Ubisoft: ["#2A86F5", "#0A3A9C"], Ea: ["#FF4F4F", "#A0162A"], Rockstar: ["#F28A12", "#8E3A04"],
};

export function StoreTile({ store, size = 22, folder }: { store: string; size?: number; folder?: boolean }) {
  const [top, bottom] = folder ? ["#F5C03C", "#C27E0C"] : tileColors[store] ?? ["#767E94", "#3A4052"];
  return (
    <span className="store-tile" style={{ width: size, height: size, borderRadius: size * 0.3, background: `linear-gradient(${top}, ${bottom})` }}>
      <StoreMark store={store} size={Math.round(size * (store === "Steam" ? 0.7 : 0.62))} color="#fff" folder={folder} />
    </span>
  );
}

/** The icon a pill of the library's bar shows (LibraryFeed.Icon). */
export function PillIcon({ icon }: { icon: IconRef }) {
  switch (icon.k) {
    case "heart":
      return <Oct name="heart" color="#FF5A6E" />;
    case "folder":
      return <Oct name="folder" color={icon.c} />;
    case "store":
      return <StoreTile store={icon.v ?? ""} size={18} folder={icon.folder} />;
    default:
      return <Oct name={icon.v ?? "stack"} />;
  }
}

// ---------- the trophy (Icons.TrophyPath / TierTrophy / PlatinumTrophy, the same shapes and shading) ----------

const TROPHY =
  "M3.3,1.4 H12.7 V4.2 C12.7,7.4 10.8,9.4 8.85,9.8 V11.3 C8.85,11.7 9.4,12 10.4,12.2 L10.9,12.9 H5.1 L5.6,12.2 C6.6,12 7.15,11.7 7.15,11.3 V9.8 C5.2,9.4 3.3,7.4 3.3,4.2 Z " +
  "M3.6,13.4 H12.4 C12.75,13.4 13,13.65 13,14 V15 H3 V14 C3,13.65 3.25,13.4 3.6,13.4 Z " +
  "M3.4,2.4 H1.9 C1.6,2.4 1.4,2.6 1.4,2.9 V4.3 C1.4,6.1 2.6,7.5 4.4,7.8 L4.05,6.6 C3.15,6.3 2.6,5.4 2.6,4.4 V3.6 H3.4 Z " +
  "M12.6,2.4 H14.1 C14.4,2.4 14.6,2.6 14.6,2.9 V4.3 C14.6,6.1 13.4,7.5 11.6,7.8 L11.95,6.6 C12.85,6.3 13.4,5.4 13.4,4.4 V3.6 H12.6 Z";
const CUP = "M3.3,1.4 H12.7 V4.2 C12.7,7.4 10.8,9.4 8.85,9.8 V11.3 C8.85,11.7 9.4,12 10.4,12.2 L10.9,12.9 H5.1 L5.6,12.2 C6.6,12 7.15,11.7 7.15,11.3 V9.8 C5.2,9.4 3.3,7.4 3.3,4.2 Z";
const PLINTH = "M3.6,13.4 H12.4 C12.75,13.4 13,13.65 13,14 V15 H3 V14 C3,13.65 3.25,13.4 3.6,13.4 Z";
const RIM = "M3.3,1.4 H12.7 V2.25 H3.3 Z";
const SHINE = "M4.5,2.7 H5.6 C5.6,5.1 5.9,6.9 6.7,8.3 C5.3,7.5 4.5,5.6 4.5,2.7 Z";
const SPARKLE = "M13.6,0 L14.15,1.45 L15.6,2 L14.15,2.55 L13.6,4 L13.05,2.55 L11.6,2 L13.05,1.45 Z";

/** Fluent 2 Home / Dashboard hub mark (clean, crisp solid geometry with rounded apex, eaves and door arch). */
export function HomeGlyph({ size = 20, color, style }: { size?: number; color?: string; style?: CSSProperties }) {
  // The game's home tab: a house drawn as the tab strip's other glyphs are (Segoe Fluent's outline weight, rounded joins), a
  // soft fill inside so it still reads first in the strip, and an arched door. Strokes on whole and half pixels at 20 px.
  const c = color ?? "currentColor";
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" style={{ flex: "none", ...style }} aria-hidden>
      <path d="M3.25 8.4 9.06 3.53a1.45 1.45 0 0 1 1.88 0l5.81 4.87v7.35a1.75 1.75 0 0 1-1.75 1.75H5a1.75 1.75 0 0 1-1.75-1.75z" fill={c} fillOpacity={0.16} stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <path d="M7.75 17.5v-3.75a2.25 2.25 0 0 1 4.5 0v3.75" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
    </svg>
  );
}

/** The flat trophy in one colour (Icons.Make for the "trophy" glyph): where a font glyph would be, e.g. a tab or a heading. */
export function TrophyGlyph({ size = 14, color, style }: { size?: number; color?: string; style?: CSSProperties }) {
  const s = Math.round(size * 1.15);
  return (
    <svg width={s} height={s} viewBox="0 0 16 16" style={{ flex: "none", ...style }} aria-hidden>
      <path d={TROPHY} fill={color ?? "currentColor"} />
    </svg>
  );
}

type Stops = [string, number][];
const lin = (id: string, x1: number, y1: number, x2: number, y2: number, stops: Stops) => (
  <linearGradient id={id} x1={x1} y1={y1} x2={x2} y2={y2}>
    {stops.map(([c, at], i) => <stop key={i} offset={at} stopColor={c} />)}
  </linearGradient>
);
const a = (hex: string, alpha: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${(alpha / 255).toFixed(3)})`;

const TIERS: Record<string, [string, string, string, string]> = {
  Silver: ["#FFFFFF", "#C6CBD2", "#8C939C", "#50555C"],
  Bronze: ["#F6CDB4", "#CC8664", "#8E4F36", "#5A2E1E"],
  Gold: ["#FFF2B0", "#F5C242", "#C08414", "#7C5008"],
};

/**
 * The shaded trophy in a tier's metal (Icons.TierTrophy): lit from the left like a cylinder, a lit rim, a shine down the bowl,
 * the bowl darkening towards the stem, the plinth shaded top to bottom, a thin dark outline. "Platinum" is its own trophy.
 */
export function Trophy({ size = 14, tier = "Gold" }: { size?: number; tier?: string }) {
  const id = "t" + useId().replace(/:/g, "");
  if (tier === "Platinum") return <PlatinumTrophy size={size} />;
  const [light, mid, dark, deep] = TIERS[tier] ?? TIERS.Gold;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flex: "none" }} aria-hidden>
      <defs>
        {lin(id + "m", 0, 0, 1, 0, [[dark, 0], [light, 0.3], [mid, 0.55], [dark, 0.85], [deep, 1]])}
        {lin(id + "c", 0, 0, 0, 1, [["rgba(0,0,0,0)", 0], ["rgba(0,0,0,0)", 0.45], [a("#000000", 0x60), 1]])}
        {lin(id + "p", 0, 0, 0, 1, [[a("#FFFFFF", 0x50), 0], [a("#000000", 0x55), 1]])}
        {lin(id + "r", 0, 0, 1, 0, [[a(light, 0xb0), 0], [a("#FFFFFF", 0xf0), 0.35], [a(light, 0x40), 1]])}
        {lin(id + "s", 0, 0, 0, 1, [[a("#FFFFFF", 0xd0), 0], [a("#FFFFFF", 0), 1]])}
      </defs>
      <path d={TROPHY} fill={`url(#${id}m)`} stroke={a(deep, 0xc0)} strokeWidth={0.45} />
      <path d={CUP} fill={`url(#${id}c)`} />
      <path d={PLINTH} fill={`url(#${id}p)`} />
      <path d={RIM} fill={`url(#${id}r)`} />
      <path d={SHINE} fill={`url(#${id}s)`} />
    </svg>
  );
}

/** The platinum trophy (Icons.PlatinumTrophy): platinum and diamond blue, a diamond sheen, a cut star gem and sparkles. */
export function PlatinumTrophy({ size = 14 }: { size?: number }) {
  const id = "p" + useId().replace(/:/g, "");
  const cx = 8, cy = 5.15, r = 2.05, t = 0.55;
  const gem = [[cx, cy - r], [cx + t, cy - t], [cx + r, cy], [cx + t, cy + t], [cx, cy + r], [cx - t, cy + t], [cx - r, cy], [cx - t, cy - t]]
    .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(3)},${y.toFixed(3)}`).join(" ") + " Z";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flex: "none", overflow: "visible" }} aria-hidden>
      <defs>
        <radialGradient id={id + "a"} cx={0.5} cy={0.42} r={0.5} fx={0.5} fy={0.42}>
          <stop offset={0} stopColor={a("#8FD0FF", 0x55)} />
          <stop offset={1} stopColor={a("#8FD0FF", 0)} />
        </radialGradient>
        {lin(id + "m", 0.05, 0, 0.95, 1, [["#FFFFFF", 0], ["#EAF4FC", 0.2], ["#BCD8F0", 0.42], ["#6E9DD0", 0.66], ["#34609A", 0.88], ["#1F3A66", 1]])}
        {lin(id + "d", 0, 0.2, 1, 0.8, [[a("#7FDBFF", 0), 0.1], [a("#7FDBFF", 0x60), 0.4], [a("#FFFFFF", 0x48), 0.62], [a("#FFFFFF", 0), 0.9]])}
        {lin(id + "c", 0, 0, 0, 1, [["rgba(0,0,0,0)", 0], ["rgba(0,0,0,0)", 0.5], [a("#0F1E3A", 0x80), 1]])}
        {lin(id + "p", 0, 0, 0, 1, [[a("#F0F7FF", 0x70), 0], [a("#0F1E3A", 0x70), 1]])}
        {lin(id + "r", 0, 0, 1, 0, [[a("#FFFFFF", 0xf0), 0], [a("#D9EEFF", 0xe0), 0.5], [a("#7FB4E8", 0x80), 1]])}
        {lin(id + "s", 0, 0, 0, 1, [[a("#FFFFFF", 0xe0), 0], [a("#FFFFFF", 0), 1]])}
        <radialGradient id={id + "g"} cx={0.5} cy={0.5} r={0.55} fx={0.4} fy={0.38}>
          <stop offset={0} stopColor="#FFFFFF" />
          <stop offset={0.35} stopColor="#C8ECFF" />
          <stop offset={1} stopColor="#3D8FE0" />
        </radialGradient>
        {lin(id + "k", 0, 0, 1, 1, [["#FFFFFF", 0], ["#A8E2FF", 1]])}
      </defs>
      {size >= 24 && <ellipse cx={8} cy={8} rx={8.8} ry={8.8} fill={`url(#${id}a)`} />}
      <path d={TROPHY} fill={`url(#${id}m)`} stroke={a("#14264A", 0xd0)} strokeWidth={0.45} />
      <path d={CUP} fill={`url(#${id}d)`} />
      <path d={CUP} fill={`url(#${id}c)`} />
      <path d={PLINTH} fill={`url(#${id}p)`} />
      <path d={RIM} fill={`url(#${id}r)`} />
      <path d={SHINE} fill={`url(#${id}s)`} />
      {size >= 14 && <path d={gem} fill={`url(#${id}g)`} stroke={a("#123366", 0x90)} strokeWidth={0.22} />}
      <path d={SPARKLE} fill={`url(#${id}k)`} />
      {size >= 20 && <path d={SPARKLE} transform="translate(-4.6 6.2) scale(0.5)" fill={a("#CDEBFF", 0xe0)} />}
    </svg>
  );
}

/** Shared tab icon used by Game pages, CustomizeModal, and FeaturePicker. */
export function TabIcon({ glyph, size }: { glyph: string; size: number }) {
  if (glyph === "trophy") return <TrophyGlyph size={size} />;
  if (glyph === "\uE80F") return <HomeGlyph size={size} />;
  return <Glyph code={glyph.codePointAt(0)!.toString(16)} size={size} style={{ fontSize: size }} />;
}
