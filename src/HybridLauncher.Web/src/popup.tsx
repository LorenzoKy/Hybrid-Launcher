// The achievement pop-up's page (3.0), drawn in its own see-through window (Web/OverlayHost.cs). The app sends the toast to show
// ("show": AchievementPopup.Spec) and this draws it exactly as the XAML toast was built (AchievementPopup.Build*, same sizes in
// DIPs, same colours, same fonts), measures it ("size"), then on "go" waits for two frames, says "drawn" (the window is
// uncovered) and runs the toast's motion on the display's own frame clock, as a function of the time since then: the same
// eases, fades, pops, time bar, pill and ring as before. "dismiss" sends it away now, "leave" in a given time (a toast replacing
// it); at the end it says "done".
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PlatinumTrophy, Trophy } from "./icons";

type Spec = {
  look: string; placing: boolean; size: number; unit: number; scale: number; textScale?: number; left: boolean; opacity: number;
  accent: string; platinum: string; background: string | null; ink: string | null; tier: string; tierColour: string;
  toast: { name: string; description: string; game: string | null; percent: number | null; points: number | null; completion: boolean; progress: string | null; icon: string | null };
  words: { headline: string; psSub: string; xbox: string; minimal: string; foot: string; done: string };
  motion: {
    width: number; minHeight: number; dx: number; dy: number; in: number; out: number; outSlide: number; hold: number;
    inside: boolean; offsetX: number; offsetY: number;
    script: { in: number[]; out: number[]; fadeIn: number; fadeOutDelay: number; fadeOut: number; slider: boolean; nameFade: { before: number; ms: number; ease: number[] } | null; pulse: { peak: number; period: number } | null } | null;
  };
};

// ---------- colours ----------

type RGB = { r: number; g: number; b: number };
const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const rgba = (c: RGB, a = 1) => `rgba(${c.r},${c.g},${c.b},${+a.toFixed(4)})`;
const argb = (a: number, r: number, g: number, b: number) => `rgba(${r},${g},${b},${+(a / 255).toFixed(4)})`;
const mix = (a: RGB, b: RGB, t: number): RGB => ({ r: Math.round(a.r + (b.r - a.r) * t), g: Math.round(a.g + (b.g - a.g) * t), b: Math.round(a.b + (b.b - a.b) * t) });
const scaleC = (c: RGB, k: number): RGB => ({ r: Math.trunc(c.r * k), g: Math.trunc(c.g * k), b: Math.trunc(c.b * k) });
const WHITE: RGB = { r: 255, g: 255, b: 255 }, BLACK: RGB = { r: 0, g: 0, b: 0 };
const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
const luma = (c: RGB) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const isLight = (c: RGB) => luma(c) > 0.36;

/**
 * AchievementPopup.Ink: a text colour picked for a look. Every neutral text (white, black or grey; coloured labels keep their
 * colour) takes the ink, main text in full and secondary text a little faded; on a light background a coloured line takes a deep
 * shade of its colour. The PlayStation looks give every line the ink.
 */
type Inker = (base: { c: RGB; a: number }) => string;
function inker(ink: RGB | null, all: boolean, darkenColoured: boolean): Inker {
  return ({ c, a }) => {
    if (!ink) return darkenColoured && !neutral(c) ? rgba(scaleC(c, 0.45), 1) : argb(Math.round(a * 255), c.r, c.g, c.b);
    if (neutral(c) || all) {
      const l = luma(c);
      const secondary = a * 255 < 0xf0 || (l > 0.08 && l < 0.7);
      return argb(secondary ? 0xb4 : 0xff, ink.r, ink.g, ink.b);
    }
    if (darkenColoured) return rgba(scaleC(c, 0.45), 1);
    return argb(Math.round(a * 255), c.r, c.g, c.b);
  };
}
const neutral = (c: RGB) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 40;
const T = (c: RGB, a = 1) => ({ c, a });

const SEGOE = '"Segoe UI Variable Text", "Segoe UI Variable Display", "Segoe UI", sans-serif';
const CALIBRI_LIGHT = '"Calibri Light", Calibri, "Segoe UI Light", sans-serif';

// ---------- the pieces every look shares ----------

/** The flat trophy in one colour (Icons.Trophy(size, brush)), at exactly <size> px. */
function FlatTrophy({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden style={{ display: "block" }}>
      <path fillRule="nonzero" fill={color} d="M3.3,1.4 H12.7 V4.2 C12.7,7.4 10.8,9.4 8.85,9.8 V11.3 C8.85,11.7 9.4,12 10.4,12.2 L10.9,12.9 H5.1 L5.6,12.2 C6.6,12 7.15,11.7 7.15,11.3 V9.8 C5.2,9.4 3.3,7.4 3.3,4.2 Z M3.6,13.4 H12.4 C12.75,13.4 13,13.65 13,14 V15 H3 V14 C3,13.65 3.25,13.4 3.6,13.4 Z M3.4,2.4 H1.9 C1.6,2.4 1.4,2.6 1.4,2.9 V4.3 C1.4,6.1 2.6,7.5 4.4,7.8 L4.05,6.6 C3.15,6.3 2.6,5.4 2.6,4.4 V3.6 H3.4 Z M12.6,2.4 H14.1 C14.4,2.4 14.6,2.6 14.6,2.9 V4.3 C14.6,6.1 13.4,7.5 11.6,7.8 L11.95,6.6 C12.85,6.3 13.4,5.4 13.4,4.4 V3.6 H12.6 Z" />
    </svg>
  );
}

/** Icons.PlatinumEmblem: a deep diamond-blue medallion, a burst of light behind the platinum trophy, a polished ring, sparkles. */
function PlatinumEmblem({ size }: { size: number }) {
  const r = size / 2;
  const id = useRef("e" + Math.random().toString(36).slice(2)).current;
  const rays: string[] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8, w = k % 2 === 0 ? 0.11 : 0.06, len = r * (k % 2 === 0 ? 0.9 : 0.72);
    rays.push(`M${r},${r} L${r + len * Math.cos(a - w)},${r + len * Math.sin(a - w)} L${r + len * Math.cos(a + w)},${r + len * Math.sin(a + w)} Z`);
  }
  const ringW = Math.max(1.5, size * 0.065), innerW = Math.max(0.75, size * 0.012);
  const star = (cx: number, cy: number, sr: number) => {
    const t = sr * 0.22;
    const pts = [[cx, cy - sr], [cx + t, cy - t], [cx + sr, cy], [cx + t, cy + t], [cx, cy + sr], [cx - t, cy + t], [cx - sr, cy], [cx - t, cy - t]];
    return pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ") + " Z";
  };
  const trophy = Math.round(size * 0.54);
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} style={{ position: "absolute", inset: 0 }} aria-hidden>
        <defs>
          <radialGradient id={id + "d"} cx="0.5" cy="0.42" r="0.6" fx="0.5" fy="0.38">
            <stop offset="0" stopColor="#3F78C0" /><stop offset="0.55" stopColor="#1A3466" /><stop offset="1" stopColor="#09111F" />
          </radialGradient>
          <radialGradient id={id + "r"} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="rgba(242,248,255,0.69)" /><stop offset="0.5" stopColor="rgba(158,214,255,0.31)" /><stop offset="0.95" stopColor="rgba(158,214,255,0)" />
          </radialGradient>
          <linearGradient id={id + "g"} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FFFFFF" /><stop offset="0.25" stopColor="#D2ECFF" /><stop offset="0.5" stopColor="#7AA7D6" /><stop offset="0.75" stopColor="#EAF6FF" /><stop offset="1" stopColor="#A9CBEB" />
          </linearGradient>
        </defs>
        <circle cx={r} cy={r} r={size * 0.47} fill={`url(#${id}d)`} />
        <path d={rays.join(" ")} fill={`url(#${id}r)`} />
        <circle cx={r} cy={r} r={size * 0.47 - ringW / 2} fill="none" stroke={`url(#${id}g)`} strokeWidth={ringW} />
        <circle cx={r} cy={r} r={size * 0.37 - innerW / 2} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={innerW} />
      </svg>
      <div style={{ position: "absolute", left: (size - trophy) / 2, top: (size - trophy) / 2 - size * 0.015 }}><PlatinumTrophy size={trophy} /></div>
      <svg width={size} height={size} style={{ position: "absolute", inset: 0 }} aria-hidden>
        <path d={star(size * 0.8, size * 0.2, size * 0.13)} fill="#FFFFFF" />
        <path d={star(size * 0.2, size * 0.32, size * 0.065)} fill="rgba(255,255,255,0.816)" />
        <path d={star(size * 0.76, size * 0.78, size * 0.055)} fill="rgba(255,255,255,0.69)" />
      </svg>
    </div>
  );
}

/** A picture filling its square (UniformToFill), or whole (Uniform). */
function Pic({ src, side, contain, radius }: { src: string; side: number; contain?: boolean; radius?: number }) {
  return <img src={src} alt="" draggable={false} style={{ width: side, height: side, objectFit: contain ? "contain" : "cover", display: "block", borderRadius: radius }} />;
}

/** AchievementPopup.IconPicture: the picture, the platinum emblem for a platinum without one, else the flat trophy in white. */
function IconPicture({ s, side }: { s: Spec; side: number }) {
  if (s.toast.completion && !s.toast.icon) return <PlatinumEmblem size={side} />;
  if (s.toast.icon) return <Pic src={s.toast.icon} side={side} />;
  return <div style={{ width: side, height: side, display: "grid", placeItems: "center" }}><FlatTrophy size={side * 0.6} color="#fff" /></div>;
}

/** One line of text that ends in "…". */
const one: CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const lines = (n: number): CSSProperties => ({ display: "-webkit-box", WebkitLineClamp: n, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" });

// ---------- the card (Hybrid, Steam, GOG, Epic) ----------

const txt = (s: Spec, px: number) => px * (1 + Math.max(0, (s.textScale ?? 1) - 1) * Math.min(1, Math.pow(16.7 / px, 1.7))) * s.size;

function Card({ s, accentHex, background, radius, badgeAndBar, refs, ink }: { s: Spec; accentHex: string; background: RGB | null; radius: number; badgeAndBar: boolean; refs: Refs; ink: Inker }) {
  const size = s.size;
  const accent = hex(accentHex);
  const light = { r: accent.r + Math.trunc((255 - accent.r) / 2), g: accent.g + Math.trunc((255 - accent.g) / 2), b: accent.b + Math.trunc((255 - accent.b) / 2) };
  const a = Math.round(255 * s.opacity);
  const back = background
    ? `linear-gradient(to bottom right, ${argb(a, background.r, background.g, background.b)} 0%, ${argb(a, Math.trunc(background.r * 0.7), Math.trunc(background.g * 0.7), Math.trunc(background.b * 0.7))} 100%)`
    : `linear-gradient(to bottom right, ${argb(a, 0x18 + Math.trunc(accent.r / 12), 0x16 + Math.trunc(accent.g / 12), 0x20 + Math.trunc(accent.b / 12))} 0%, ${argb(a, 0x0e, 0x0d, 0x12)} 65%)`;
  const outlineId = useRef("o" + Math.random().toString(36).slice(2)).current;
  const iconSide = 64 * size;
  const platinum = s.toast.completion && !s.toast.icon;
  const minH = Math.max(s.motion.minHeight || 96, 108) * size;
  const badgeInk = isLight(accent) ? "#121018" : "#fff";
  return (
    <div style={{ position: "relative", width: s.motion.width * s.unit, minHeight: minH, borderRadius: radius, background: back, overflow: "hidden", fontFamily: SEGOE, fontSynthesis: "none" }}>
      <div style={{ position: "relative", display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 16 * size, alignItems: "center", minHeight: minH, padding: `${15 * size}px ${18 * size}px ${18 * size}px ${16 * size}px`, boxSizing: "border-box" }}>
        <div ref={refs.icon} style={{ position: "relative", width: iconSide, height: iconSide, transformOrigin: "50% 50%" }}>
          <div style={{
            width: iconSide, height: iconSide, borderRadius: Math.min(radius, 8) * size, overflow: "hidden", boxSizing: "border-box",
            background: platinum ? "none" : argb(0x40, accent.r, accent.g, accent.b),
            border: platinum || !badgeAndBar ? "none" : `1.5px solid ${argb(0xc0, accent.r, accent.g, accent.b)}`,
            display: "grid", placeItems: "center",
          }}>
            {platinum ? <PlatinumEmblem size={iconSide} />
              : s.toast.icon ? <Pic src={s.toast.icon} side={iconSide} />
              : <span style={{ fontFamily: "Segoe Fluent Icons, Segoe MDL2 Assets", fontSize: 28 * size, color: rgba(light) }}>{String.fromCodePoint(0xe734)}</span>}
          </div>
          {badgeAndBar && (
            <div style={{ position: "absolute", right: -6 * size, bottom: -6 * size, width: 22 * size, height: 22 * size, borderRadius: 11 * size, background: accentHex, border: `${Math.max(1.5, 2 * size)}px solid #121018`, boxSizing: "border-box", display: "grid", placeItems: "center" }}>
              <svg width={11 * size} height={11 * size} viewBox="0 0 12 12" fill="none" stroke={badgeInk} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m2.4 6.2 2.4 2.4 4.8-5.2" />
              </svg>
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 * size, minWidth: 0 }}>
          <div style={{ fontSize: txt(s, 10.5), fontWeight: 700, letterSpacing: "0.09em", lineHeight: 1.25, color: ink(T(light)), ...one }}>{s.words.headline}</div>
          <div style={{ fontSize: txt(s, 16), fontWeight: 600, lineHeight: 1.22, color: ink(T(WHITE)), ...one }}>{s.toast.name}</div>
          {s.toast.description.length > 0 && <div style={{ fontSize: txt(s, 12.5), color: ink(T(WHITE, 0xc8 / 255)), lineHeight: 1.33, ...lines(2) }}>{s.toast.description}</div>}
          {s.words.foot.length > 0 && <div style={{ fontSize: txt(s, 11), lineHeight: 1.3, marginTop: 2 * size, color: ink(T(WHITE, 0x99 / 255)), ...one }}>{s.words.foot}</div>}
        </div>
      </div>
      {badgeAndBar && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3 * size, overflow: "hidden", pointerEvents: "none" }}>
          <div ref={refs.bar} style={{ width: "100%", height: "100%", background: accentHex, opacity: 0.92 }} />
        </div>
      )}
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden>
        <defs>
          <linearGradient id={outlineId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={`rgba(${accent.r},${accent.g},${accent.b},0.69)`} />
            <stop offset="0.6" stopColor={`rgba(${accent.r},${accent.g},${accent.b},0.19)`} />
            <stop offset="1" stopColor="rgba(255,255,255,0.094)" />
          </linearGradient>
        </defs>
        <rect x={0.5} y={0.5} rx={Math.max(0, radius - 0.5)} ry={Math.max(0, radius - 0.5)} fill="none" stroke={`url(#${outlineId})`} strokeWidth={1} style={{ width: "calc(100% - 1px)", height: "calc(100% - 1px)" }} />
      </svg>
    </div>
  );
}

// ---------- Minimal ----------

function Minimal({ s, accentHex, background, refs, ink }: { s: Spec; accentHex: string; background: RGB | null; refs: Refs; ink: Inker }) {
  const size = s.size, accent = hex(accentHex);
  const fill = background ? scaleC(background, 0.8) : { r: 0x17, g: 0x16, b: 0x1c };
  return (
    <div style={{ width: s.motion.width * s.unit, minHeight: 52 * size, borderRadius: 10 * size, background: rgba(fill, s.opacity), boxShadow: `inset 0 0 0 1px ${rgba(accent, 128 / 255)}`, fontFamily: SEGOE, fontSynthesis: "none", display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 12 * size, alignItems: "center", padding: `${9 * size}px ${16 * size}px ${9 * size}px ${10 * size}px`, boxSizing: "border-box" }}>
      <div ref={refs.icon} style={{ width: 34 * size, height: 34 * size, borderRadius: 6 * size, background: rgba(accent, 64 / 255), overflow: "hidden", transformOrigin: "50% 50%" }}>
        <IconPicture s={s} side={34 * size} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: txt(s, 14), fontWeight: 600, color: ink(T(WHITE)), ...one }}>{s.toast.name}</div>
        <div style={{ fontSize: txt(s, 11), color: ink(T(WHITE, 0xaa / 255)), ...one }}>{s.words.minimal}</div>
      </div>
    </div>
  );
}

// ---------- Xbox ----------

function Xbox({ s, background, refs, ink }: { s: Spec; background: RGB | null; refs: Refs; ink: Inker }) {
  const size = s.size, ring = 60 * size, pad = 10 * size, full = 390 * size;
  const a = s.opacity;
  const back = background
    ? `linear-gradient(to bottom right, ${rgba(background, a)}, ${rgba({ r: Math.trunc(background.r * 0.65), g: Math.trunc(background.g * 0.65), b: Math.trunc(background.b * 0.65) }, a)})`
    : `linear-gradient(to bottom right, ${rgba({ r: 0x2a, g: 0x2c, b: 0x2e }, a)}, ${rgba({ r: 0x1a, g: 0x1b, b: 0x1d }, a)})`;
  const inner = ring - 8 * size;
  return (
    <div style={{ fontFamily: SEGOE, fontSynthesis: "none", width: full }}>
      <div ref={refs.pill} style={{ width: full, borderRadius: 40 * size, background: back, boxShadow: `inset 0 0 0 1px ${argb(0x60, 0x10, 0x9c, 0x10)}`, overflow: "hidden" }}>
        <div style={{ width: full - 2, display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 16 * size, alignItems: "center", padding: `${pad}px ${26 * size}px ${pad}px ${pad}px`, boxSizing: "border-box" }}>
          <div ref={refs.icon} style={{ width: ring, height: ring, borderRadius: ring / 2, background: "linear-gradient(to bottom right, #1BB11B, #0B6A0B)", display: "grid", placeItems: "center", transformOrigin: "50% 50%" }}>
            <div style={{ width: inner, height: inner, borderRadius: inner / 2, background: "#101010", overflow: "hidden" }}>
              <IconPicture s={s} side={inner} />
            </div>
          </div>
          <div ref={refs.text} style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, opacity: 0 }}>
            <div style={{ fontSize: txt(s, 12.5), fontWeight: 600, color: ink(T({ r: 0x7c, g: 0xe0, b: 0x7c })), ...one }}>{s.words.xbox}</div>
            <div style={{ fontSize: txt(s, 17), fontWeight: 600, color: ink(T(WHITE)), lineHeight: 1.25, ...lines(2) }}>{s.toast.name}</div>
            {s.toast.game && <div style={{ fontSize: txt(s, 11.5), color: ink(T(WHITE, 0xaa / 255)), ...one }}>{s.toast.game}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- PlayStation ----------
// Every number below is read from the two After Effects projects the looks are rebuilt from (PS5 AC.aep, ps4au.aep: layer
// positions and scales with their parents applied, text sizes, gradient, drop shadow, keyframes; see docs/ui-calibration.md,
// "PlayStation pop-ups", and Tools\media\inspect-aep.py). Lengths are pixels of the 1080p frames the projects are drawn in; the
// toast's unit (<s.unit>) turns them into DIPs. Text is set by its baseline, as After Effects places it.

/** A length or position in DIPs on whole device pixels (edges between two pixels are drawn soft). */
let PX = 1;
const snap = (dip: number) => Math.round(dip * PX) / PX;
const snapEven = (dip: number) => (Math.round((dip * PX) / 2) * 2) / PX;

/** The width of <text> in <family> at <size> px. */
function textWidth(family: string, size: number, text: string): number {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return 0;
  ctx.font = `${size}px ${family}`;
  return ctx.measureText(text).width;
}

/**
 * A line of PlayStation text vertically centred in a horizontal slot (left, centerY, slotH).
 * Shrinks down to <fit> when wider than <maxWidth>; if <clamp> is 2 and it still overflows at the minimum size,
 * wraps cleanly into 2 vertically centred lines instead of truncating early.
 */
function PsText({ text, size, color, maxWidth, left, centerY, slotH, fit, clamp }: { text: string; size: number; color: string; maxWidth: number; left: number; centerY: number; slotH: number; fit?: number; clamp?: number }) {
  const family = CALIBRI_LIGHT;
  let twoLines = false;
  if (fit && fit < 1) {
    const w = textWidth(family, size, text);
    if (w > maxWidth) {
      const ratio = maxWidth / w;
      if (ratio >= fit) size = size * ratio;
      else {
        size = size * fit;
        if (clamp && clamp > 1) {
          twoLines = true;
          size = Math.min(size, slotH * 0.44);
        }
      }
    }
  }
  size = Math.round(size * PX * 2) / (PX * 2);
  const top = snap(centerY - slotH / 2);
  return (
    <div style={{
      position: "absolute",
      left: snap(left),
      top,
      width: snap(maxWidth),
      height: snap(slotH),
      display: "flex",
      alignItems: "center",
      fontFamily: family,
      fontWeight: 400,
      fontSize: size,
      color,
      fontSynthesis: "none",
      WebkitFontSmoothing: "antialiased",
    }}>
      <div style={twoLines
        ? { width: "100%", lineHeight: 1.12, display: "-webkit-box", WebkitLineClamp: clamp, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" } as CSSProperties
        : { width: "100%", lineHeight: 1.12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }
      }>{text}</div>
    </div>
  );
}

/** Hybrid Launcher's own custom trophy for a tier (no Sony / PlayStation trademarks). */
function CustomTierTrophy({ tier, side, left, top }: { tier: string; side: number; left: number; top: number }) {
  side = snap(side);
  return (
    <div style={{ position: "absolute", left: snap(left), top: snap(top), width: side, height: side, display: "grid", placeItems: "center" }}>
      <Trophy size={side} tier={tier} />
    </div>
  );
}

/** The game's picture for the trophy (PsPicture), or <empty> with Hybrid Launcher's tier trophy on it. <free>: whole and unframed (PS5). */
function PsPicture({ s, side, empty, free, left, top, shadow }: { s: Spec; side: number; empty: string; free?: boolean; left: number; top: number; shadow?: string }) {
  side = snap(side);
  const box: CSSProperties = { position: "absolute", left: snap(left), top: snap(top), width: side, height: side, boxShadow: shadow };
  if (s.toast.completion && !s.toast.icon) return <div style={box}><PlatinumEmblem size={side} /></div>;
  if (s.toast.icon) return <div style={{ ...box, background: free ? "none" : empty }}><Pic src={s.toast.icon} side={side} contain={free} /></div>;
  const inner = snap(side * 0.65);
  return <div style={{ ...box, background: empty }}><CustomTierTrophy tier={s.tier} side={inner} left={(side - inner) / 2} top={(side - inner) / 2} /></div>;
}

/** The PlayStation looks' background other than the original's (PsBack): its gradient, whether it is light, the second line's and an empty picture's colour. */
function psBack(chosen: RGB | null) {
  if (!chosen) return null;
  const light = isLight(chosen);
  return light
    ? { from: chosen, to: mix(chosen, BLACK, 0.12), light, sub: mix(chosen, BLACK, 0.55), empty: mix(chosen, BLACK, 0.22) }
    : { from: chosen, to: mix(chosen, BLACK, 0.45), light, sub: mix(chosen, WHITE, 0.45), empty: mix(chosen, BLACK, 0.5) };
}

/** PS5: the plate is the "Base" shape (438.5 x 76 at 99.55 % wide, the layer at 150 %), the notice's own window. PS4: the white bar (486 x 156 at 148.4 x 82.05 %), flush with the screen edge, and room for its shadow. */
const PS5W = 654.75, PS5H = 114, PS4W = 723.63, PS4H = 128, PS4PAD = 56;

/**
 * The PlayStation 5 style trophy notice ("achievement base" in PS5 AC.aep): the 654.75 x 114 plate with its gradient (#40383F at 10.14 %
 * to #242123 at 71.09 %, middle at 25.75 % of the way), the 67.5 px picture, Hybrid Launcher's tier trophy, the name in Calibri Light 33
 * (white) and "Trophy earned!" in Calibri Light 27 (#7D777B).
 */
function Ps5({ s, background, ink }: { s: Spec; background: RGB | null; ink: Inker }) {
  const u = s.unit, back = psBack(background);
  const from = back?.from ?? { r: 0x40, g: 0x38, b: 0x3f }, to = back?.to ?? { r: 0x24, g: 0x21, b: 0x23 };
  const nameInk = back?.light ? { r: 0x1a, g: 0x1a, b: 0x1c } : WHITE;
  const subInk = back?.sub ?? { r: 0x7d, g: 0x77, b: 0x7b };
  const tierSide = 36;
  return (
    <div style={{ position: "relative", width: PS5W * u, height: PS5H * u }}>
      <div style={{ position: "absolute", inset: 0, borderRadius: 19.5 * u, background: `linear-gradient(90deg, ${rgba(from, s.opacity)} 10.14%, 25.83%, ${rgba(to, s.opacity)} 71.09%)` }} />
      <PsPicture s={s} side={67.5 * u} empty={rgba(back?.empty ?? { r: 0x14, g: 0x13, b: 0x15 })} free left={25.625 * u} top={23.25 * u} />
      <CustomTierTrophy tier={s.tier} side={tierSide * u} left={(122.875 - tierSide / 2) * u} top={(37.25 - tierSide / 2) * u} />
      <PsText text={s.toast.name} size={33 * u} color={ink(T(nameInk))} maxWidth={(PS5W - 146 - 28) * u} left={146 * u} centerY={37.25 * u} slotH={44 * u} fit={0.52} clamp={2} />
      <PsText text={s.words.psSub} size={27 * u} color={ink(T(subInk))} maxWidth={(PS5W - 108.63 - 28) * u} left={108.625 * u} centerY={80 * u} slotH={36 * u} fit={0.65} />
    </div>
  );
}

/** Hybrid Launcher's mark (the controller H) in one colour, centred in a <side> square, its D-pad and buttons cut through. */
function HlMark({ side, color }: { side: number; color: string }) {
  return (
    <svg width={side} height={side} viewBox="0 0 256 256" aria-hidden style={{ display: "block" }}>
      <g transform="translate(0 -6)" fill={color}>
        <path fillRule="evenodd" d="M56.2,76.7 L42.2,184.7 A26,26 0 0 0 93.8,191.3 L107.8,83.3 A26,26 0 0 0 56.2,76.7 Z M75.2,71.5 H86.2 V84.5 H99.2 V95.5 H86.2 V108.5 H75.2 V95.5 H62.2 V84.5 H75.2 Z" />
        <path fillRule="evenodd" d="M148.2,83.3 L162.2,191.3 A26,26 0 0 0 213.8,184.7 L199.8,76.7 A26,26 0 0 0 148.2,83.3 Z M167.9,76.5 A7.4,7.4 0 1 0 182.7,76.5 A7.4,7.4 0 1 0 167.9,76.5 Z M181.4,90 A7.4,7.4 0 1 0 196.2,90 A7.4,7.4 0 1 0 181.4,90 Z M167.9,103.5 A7.4,7.4 0 1 0 182.7,103.5 A7.4,7.4 0 1 0 167.9,103.5 Z M154.4,90 A7.4,7.4 0 1 0 169.2,90 A7.4,7.4 0 1 0 154.4,90 Z" />
        <path d="M98,99 H158 V137 H98 Z" />
      </g>
    </svg>
  );
}

/**
 * The PlayStation 4 style trophy notice ("main" in ps4au.aep): the white bar 723.63 x 128 flush with the screen edge (the project's
 * rectangle starts 2.4 px in; it is taken to the edge), its drop shadow (black, 45.7 %, 135 degrees, 14 px, softness 44), the 92 px
 * picture with its own (59 %, 5.2 px, softness 11), "Trophy earned!" and the name in Calibri Light 41 (black, #333333),
 * Hybrid Launcher's tier trophy at 46 px, the disc (66 px, 6 px black outline, a gradient from black up to white) in its pulsing blue ring
 * (90 px, 6 px, #0089FD). The bar slides inside the window; "black" is the console's dark theme.
 */
function Ps4({ s, background, refs, ink }: { s: Spec; background: RGB | null; refs: Refs; ink: Inker }) {
  const u = s.unit, back = psBack(background);
  let black = s.look === "PlayStation4Black";
  if (back) black = !back.light;
  const face = back?.from ?? (black ? { r: 0x16, g: 0x16, b: 0x18 } : WHITE);
  const empty = back?.empty ?? (black ? { r: 0x33, g: 0x33, b: 0x36 } : { r: 0xbc, g: 0xbc, b: 0xbc });
  const W = PS4W * u, H = PS4H * u;
  const ring = snapEven(96 * u), disc = snapEven(72 * u), cx = snap(639 * u), cy = snap(63 * u);
  const line1 = black ? WHITE : BLACK, line2 = black ? { r: 0xc8, g: 0xc8, b: 0xcc } : { r: 0x33, g: 0x33, b: 0x33 };
  return (
    <div style={{ position: "relative", width: (PS4W + PS4PAD) * u, height: (PS4H + PS4PAD) * u, overflow: "hidden" }}>
      <div ref={refs.slider} style={{ position: "absolute", top: 0, [s.left ? "left" : "right"]: 0, width: W, height: H }}>
        <div style={{ position: "absolute", inset: 0, background: rgba(face, s.opacity), boxShadow: `${9.9 * u}px ${9.9 * u}px ${44 * u}px rgba(0,0,0,${black ? 0.7 : 0.457})` }} />
        <PsPicture s={s} side={92 * u} empty={rgba(empty)} left={130 * u} top={18 * u} shadow={`${3.65 * u}px ${3.65 * u}px ${11.08 * u}px rgba(0,0,0,0.59)`} />
        <PsText text={s.words.psSub} size={41 * u} color={ink(T(line1))} maxWidth={(588 - 246) * u} left={246 * u} centerY={39 * u} slotH={44 * u} fit={0.65} />
        <CustomTierTrophy tier={s.tier} side={36 * u} left={246 * u} top={69 * u} />
        <div ref={refs.name} style={{ position: "absolute", inset: 0 }}>
          <PsText text={s.toast.name} size={41 * u} color={ink(T(line2))} maxWidth={(588 - 290) * u} left={290 * u} centerY={87 * u} slotH={44 * u} fit={0.52} clamp={2} />
        </div>
        <div ref={refs.halo} style={{ position: "absolute", left: snap(cx - ring / 2), top: snap(cy - ring / 2), width: ring, height: ring, borderRadius: "50%", boxShadow: `inset 0 0 0 ${6 * u}px #0089FD`, opacity: 0 }} />
        <div style={{
          position: "absolute", left: snap(cx - disc / 2), top: snap(cy - disc / 2), width: disc, height: disc, borderRadius: "50%", display: "grid", placeItems: "center",
          // The project's gradient: black at the disc's centre, white 39.7 px above it (a line leaning 1.9 degrees), seen through the 6 px black outline.
          background: "linear-gradient(1.88deg, #000000 50%, #FFFFFF 103.3%)",
          boxShadow: `inset 0 0 0 ${6 * u}px #000`,
        }}>
          <HlMark side={snapEven(60 * u)} color="#fff" />
        </div>
      </div>
    </div>
  );
}

// ---------- the motion ----------

type Refs = {
  root: React.RefObject<HTMLDivElement | null>; icon: React.RefObject<HTMLDivElement | null>; bar: React.RefObject<HTMLDivElement | null>;
  pill: React.RefObject<HTMLDivElement | null>; text: React.RefObject<HTMLDivElement | null>; slider: React.RefObject<HTMLDivElement | null>;
  halo: React.RefObject<HTMLDivElement | null>; name: React.RefObject<HTMLDivElement | null>;
};

const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);
const easeOutBack = (t: number) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** A CSS-style cubic-bezier ease (the curves After Effects keyframes make), as AchievementPopup.Bezier. */
function bezier([x1, y1, x2, y2]: number[], t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0, hi = 1, s = t;
  for (let i = 0; i < 24; i++) {
    s = (lo + hi) / 2;
    const x = 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
    if (x < t) lo = s; else hi = s;
  }
  return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}

function post(name: string, data: Record<string, unknown> = {}) {
  window.chrome?.webview?.postMessage({ name, data });
}

/** One toast's motion (AchievementPopup.Run): in, hold with the time line running, then out from wherever it is. */
class Run {
  start = 0; outAt = 0; out: number; done = false; raf = 0;
  fromSlide = 1; fromOpacity = 0; fromReveal = 0;
  constructor(public s: Spec, public refs: Refs) { this.out = s.motion.out; }

  apply(slide: number, opacity: number) {
    const { root, slider } = this.refs;
    const m = this.s.motion;
    const settled = Math.abs(slide) < 0.0005 && opacity > 0.999;
    if (root.current) {
      root.current.style.opacity = String(opacity);
      root.current.style.willChange = settled ? "auto" : "transform, opacity";
    }
    const target = m.script?.slider ? slider.current : root.current;
    if (target) target.style.transform = settled ? "none" : `translate3d(${m.dx * slide}px, ${m.dy * slide}px, 0)`;
  }

  reveal(p: number) {
    const { pill, text } = this.refs;
    if (!pill.current) return;
    const size = this.s.size, ring = 60 * size, pad = 10 * size, full = 390 * size, closed = ring + 2 * pad;
    let grow = clamp((p - 0.3) / 0.6);
    grow = 1 - Math.pow(1 - grow, 3);
    pill.current.style.width = `${closed + (full - closed) * grow}px`;
    if (text.current) text.current.style.opacity = String(clamp((p - 0.62) / 0.3));
  }

  begin() {
    // The icon starts small and pops in; the Xbox pill starts closed.
    if (this.refs.icon.current && !this.s.motion.script) this.refs.icon.current.style.transform = "scale(0.7)";
    if (this.s.look === "Xbox") this.reveal(0);
    this.apply(1, 0);
    // Two frames drawn first: the window is on screen (cloaked) and laid out; then it is uncovered and the clock starts.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      this.start = performance.now();
      post("drawn");
      const tick = (now: number) => { if (this.step(now)) this.raf = requestAnimationFrame(tick); };
      this.raf = requestAnimationFrame(tick);
    }));
  }

  dismiss() { if (!this.done && this.start && !this.outAt) this.outAt = performance.now(); }

  /** Replaced by a new toast: leaves now, in <ms>; already leaving, it finishes from where it is, no slower than asked. */
  leave(ms: number) {
    if (this.done || !this.start) return;
    const now = performance.now();
    if (!this.outAt) { this.out = ms; this.outAt = now; return; }
    const gone = (now - this.outAt) / this.out;
    if ((1 - gone) * this.out > ms) { this.out = ms; this.outAt = now - gone * ms; }
  }

  step(now: number): boolean {
    if (this.done) return false;
    const m = this.s.motion;
    const ms = now - this.start;
    if (!this.outAt && ms >= m.in + m.hold) this.outAt = now;
    const sc = m.script;
    let opacity: number, slide: number;
    if (sc) {
      if (!this.outAt) {
        slide = 1 - bezier(sc.in, ms / m.in);
        opacity = sc.fadeIn > 0 ? clamp(ms / sc.fadeIn) : 1;
        this.fromSlide = slide; this.fromOpacity = opacity;
      } else {
        const outMs = now - this.outAt, t = clamp(outMs / this.out);
        slide = this.fromSlide + (m.outSlide - this.fromSlide) * bezier(sc.out, t);
        const squeeze = this.out / m.out;
        opacity = sc.fadeOut > 0 ? this.fromOpacity * (1 - clamp((outMs - sc.fadeOutDelay * squeeze) / (sc.fadeOut * squeeze))) : this.fromOpacity;
        if (t >= 1) return this.end();
      }
      // The PS4 ring pulses as the project keys it: opacity 0 -> 62 % -> 0 on straight lines, 2 s each way, from the start.
      if (this.refs.halo.current && sc.pulse) {
        const p = (ms / sc.pulse.period) % 1;
        this.refs.halo.current.style.opacity = String(sc.pulse.peak * (p < 0.5 ? p * 2 : (1 - p) * 2));
      }
      // The name fades out 1.45 s before the bar starts to leave (3.0 s to 3.54 s of the project's 4.45 s), on its own ease.
      if (this.refs.name.current && sc.nameFade) {
        const at = m.in + m.hold - sc.nameFade.before;
        this.refs.name.current.style.opacity = String(1 - bezier(sc.nameFade.ease, clamp((ms - at) / sc.nameFade.ms)));
      }
    } else if (!this.outAt) {
      const t = clamp(ms / m.in);
      slide = 1 - easeOutQuint(t);
      opacity = clamp(ms / (m.in * 0.55));
      opacity = opacity * opacity * (3 - 2 * opacity);
      if (this.refs.icon.current) {
        const pt = clamp((ms - 70) / (m.in + 160));
        this.refs.icon.current.style.transform = `scale(${0.7 + 0.3 * easeOutBack(pt)})`;
      }
      if (this.refs.bar.current) this.refs.bar.current.style.width = `${(ms <= m.in ? 1 : clamp(1 - (ms - m.in) / m.hold)) * 100}%`;
      if (this.s.look === "Xbox") this.reveal(t);
      this.fromSlide = slide; this.fromOpacity = opacity; this.fromReveal = t;
    } else {
      const t = clamp((now - this.outAt) / this.out);
      const q = t * t * t;
      slide = this.fromSlide + (Math.max(this.fromSlide, m.outSlide) - this.fromSlide) * q;
      opacity = this.fromOpacity * (1 - t * t * (3 - 2 * t));
      if (this.s.look === "Xbox") this.reveal(this.fromReveal * (1 - Math.min(1, t * 1.6)));
      if (t >= 1) return this.end();
    }
    this.apply(slide, opacity);
    return true;
  }

  end() {
    this.done = true;
    if (this.refs.root.current) this.refs.root.current.style.opacity = "0";
    const total = performance.now() - this.start;
    post("done", { ms: Math.round(total) });
    return false;
  }

  stop() { this.done = true; cancelAnimationFrame(this.raf); }
}

// ---------- the page ----------

function Toast({ s, refs }: { s: Spec; refs: Refs }) {
  PX = s.scale || 1;
  const look = s.look;
  const ps = look === "PlayStation" || look === "PlayStation4" || look === "PlayStation4Black";
  const background = s.background ? hex(s.background) : null;
  // A light background with no text colour picked gets dark text (the PlayStation looks do it themselves).
  const light = !!background && isLight(background);
  let ink = s.ink ? hex(s.ink) : null;
  if (!ink && light && !ps) ink = { r: 0x1a, g: 0x1a, b: 0x1c };
  const inkFn = inker(ink, ps, light && !ps);
  let body: ReactNode;
  switch (look) {
    case "PlayStation": body = <Ps5 s={s} background={background} ink={inkFn} />; break;
    case "PlayStation4": case "PlayStation4Black": body = <Ps4 s={s} background={background} refs={refs} ink={inkFn} />; break;
    case "Xbox": body = <Xbox s={s} background={background} refs={refs} ink={inkFn} />; break;
    case "Minimal": body = <Minimal s={s} accentHex={s.accent} background={background} refs={refs} ink={inkFn} />; break;
    case "Steam": body = <Card s={s} accentHex="#66C0F4" background={background ?? { r: 0x1b, g: 0x28, b: 0x38 }} radius={8} badgeAndBar refs={refs} ink={inkFn} />; break;
    case "Gog": body = <Card s={s} accentHex="#C06CD0" background={background ?? { r: 0x24, g: 0x1a, b: 0x2b }} radius={10} badgeAndBar refs={refs} ink={inkFn} />; break;
    case "Epic": body = <Card s={s} accentHex="#FFFFFF" background={background ?? { r: 0x1d, g: 0x1e, b: 0x22 }} radius={4} badgeAndBar={false} refs={refs} ink={inkFn} />; break;
    default: body = <Card s={s} accentHex={s.toast.completion ? s.platinum : s.accent} background={background} radius={8} badgeAndBar refs={refs} ink={inkFn} />;
  }
  return body;
}

export function PopupApp() {
  const [spec, setSpec] = useState<Spec | null>(null);
  const [key, setKey] = useState(0);
  const refs: Refs = {
    root: useRef(null), icon: useRef(null), bar: useRef(null), pill: useRef(null), text: useRef(null), slider: useRef(null), halo: useRef(null), name: useRef(null),
  };
  const run = useRef<Run | null>(null);
  const done = useRef<HTMLButtonElement>(null);
  const specRef = useRef<Spec | null>(null);
  specRef.current = spec;

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = e.data;
      if (!m || m.t !== "event") return;
      switch (m.name) {
        case "show":
          run.current?.stop();
          run.current = null;
          setSpec(m.data as Spec);
          setKey((k) => k + 1);
          break;
        case "go": {
          const s = specRef.current;
          if (!s) return;
          if (s.placing) {
            if (refs.root.current) refs.root.current.style.opacity = "1";
            requestAnimationFrame(() => requestAnimationFrame(() => post("drawn")));
            return;
          }
          run.current = new Run(s, refs);
          run.current.begin();
          break;
        }
        case "dismiss": run.current?.dismiss(); break;
        case "leave": run.current?.leave(Number(m.data?.ms) || 160); break;
        case "clear":
          run.current?.stop();
          run.current = null;
          setSpec(null);
          break;
      }
    };
    window.chrome?.webview?.addEventListener("message", onMessage);
    post("ready");
    return () => window.chrome?.webview?.removeEventListener?.("message", onMessage);
  }, []);

  // Laid out: its size goes to the app, which places the window; the placed sample's Done button is told too.
  useLayoutEffect(() => {
    if (!spec || !refs.root.current) return;
    const el = refs.root.current.firstElementChild as HTMLElement | null;
    const r = (el ?? refs.root.current).getBoundingClientRect();
    if (spec.placing && done.current) {
      const b = done.current.getBoundingClientRect();
      post("doneRect", { x: b.left, y: b.top, w: b.width, h: b.height });
    }
    post("size", { w: r.width, h: r.height });
  }, [key]);

  if (!spec) return null;
  const m = spec.motion;
  return (
    <div style={{ position: "absolute", left: 0, top: 0 }}>
      <div
        ref={refs.root}
        key={key}
        onClick={() => { if (!spec.placing) post("click"); }}
        style={{
          position: "absolute", left: m.inside ? m.offsetX : 0, top: m.inside ? m.offsetY : 0, opacity: 0, willChange: "transform, opacity",
          cursor: spec.placing ? "move" : "pointer",
          ...(spec.placing ? { WebkitAppRegion: "drag" } as CSSProperties : {}),
        }}
      >
        <Toast s={spec} refs={refs} />
        {spec.placing && (
          <button ref={done} onClick={() => post("done-button")} style={{
            position: "absolute", right: 8, top: 8, padding: "4px 14px 5px", borderRadius: 4, border: "none", fontFamily: SEGOE, fontSize: 14,
            background: spec.accent, color: isLight(hex(spec.accent)) ? "#000" : "#fff", cursor: "pointer", WebkitAppRegion: "no-drag",
          } as CSSProperties}>{spec.words.done}</button>
        )}
      </div>
    </div>
  );
}
