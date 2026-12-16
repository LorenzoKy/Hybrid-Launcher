// Small parts shared by the pages: the progress bar (DownloadsPage.Meter), the upscaler tags (TechTags), a section heading.
import type { ReactNode } from "react";
import { Glyph } from "../icons";
import type { Tone } from "../types";
import { fs, fsSnap, snap } from "../scale";

export const toneVar = (tone: Tone) => (tone === "accent" ? "var(--accent)" : `var(--${tone})`);

/** A thick rounded bar: a soft track and a fill in the state's colour with a light sheen on top; moving while unknown. */
export function Meter({ value, tone, height, busy }: { value: number; tone: Tone; height: number; busy?: boolean }) {
  const c = toneVar(tone);
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div className={"meter" + (busy ? " busy" : "")} style={{ height, borderRadius: height / 2 }}>
      <div
        className="fill"
        style={{
          width: busy ? undefined : value <= 0 ? 0 : `max(${Math.min(height, 6)}px, ${pct.toFixed(2)}%)`,
          background: `linear-gradient(color-mix(in srgb, ${c} 65%, white), ${c} 55%, color-mix(in srgb, ${c} 85%, black))`,
        }}
      />
    </div>
  );
}

// The makers' colours, darker than their brands so white text reads on them (TechTags.VendorColors).
function vendor(text: string): [string, string] {
  const s = text.toUpperCase();
  if (s.includes("DLSS") || s.includes("NVIDIA")) return ["#4A8C00", "#008674"];
  if (s.includes("FSR") || s.includes("AMD") || s.includes("FIDELITYFX")) return ["#C4122E", "#D85A14"];
  if (s.includes("XESS") || s.includes("XEFG") || s.includes("INTEL")) return ["#0066B8", "#5E3CD0"];
  if (s.includes("TSR")) return ["#4A505C", "#4A505C"];
  if (s.includes("PSSR")) return ["#1F3F9A", "#1F3F9A"];
  return ["#3A3648", "#3A3648"];
}

export const isFrameGen = (s: string) => / FG/i.test(s) || /MFG/i.test(s);

/** The size of a banner or cover chip: pixel-snapped slim height, tight line box and crisp padding (WinUI TechTags). */
export function chipMetrics(font: number, padV: number, padX: number) {
  const fsz = fsSnap(font);
  const h = snap(Math.round(fsz) + padV * 2);
  return {
    fontSize: fsz + "px",
    lineHeight: "1",
    height: h + "px",
    padding: `0 ${snap(padX)}px`,
    borderRadius: snap(4) + "px",
  };
}

export function TechTag({ text, font = 10, padX = 7, frameGen, title }: { text: string; font?: number; padX?: number; frameGen?: boolean; title?: string }) {
  const fg = frameGen ?? isFrameGen(text);
  const [main, blend] = vendor(text);
  const v = Math.max(2, Math.round(font * 0.22));
  return (
    <span
      className="tech"
      title={title}
      style={{
        ...chipMetrics(font, v, padX),
        // Solid: the art behind never shows through and dirties the text (the tags read as see-through at e0).
        background: fg ? `linear-gradient(135deg, ${main} 20%, ${blend} 100%)` : main,
      }}
    >
      {text}
    </span>
  );
}

/**
 * Upscaler tags as the app shows them everywhere: one chip per maker, its upscaler and its frame generation together
 * ("DLSS 4 · MFG", "FSR 4 · FG"), so a cover, the game page and Big Picture read the same. The full names are in the tooltip.
 */
export function groupTech(tags: string[]): { text: string; frameGen: boolean; title: string }[] {
  const groups = new Map<string, string[]>();
  for (const s of tags) {
    const k = s.split(" ")[0].toUpperCase();
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return [...groups.values()].map((parts) => {
    const up = parts.find((p) => !isFrameGen(p));
    const fg = parts.filter(isFrameGen).map((p) => p.slice(p.indexOf(" ") + 1));
    const text = !up ? parts.join(" · ") : fg.length === 0 ? up : `${up} · ${fg.join(" · ")}`;
    return { text, frameGen: fg.length > 0, title: parts.join(", ") };
  });
}

/** A cover's upscaler tags (LibraryPage.Grouped): one chip per maker, wrapping onto more rows when the cover is narrow. */
export function TechTags({ tags, width }: { tags: string[]; width: number }) {
  const font = width >= 240 ? 10 : 9;
  return (
    <div className="tech-row">
      {groupTech(tags).map((g) => <TechTag key={g.text} text={g.text} font={font} padX={5} frameGen={g.frameGen} title={g.title} />)}
    </div>
  );
}

/** A section's heading: its glyph in the accent, the words, a count. */
export function SectionLabel({ glyph, text, count, right }: { glyph: string; text: string; count?: string | number; right?: ReactNode }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <Glyph code={glyph} size={13} style={{ color: "var(--accentText)" }} />
      <span className="group-header">{text}</span>
      {count !== undefined && <span style={{ fontSize: fs(11), opacity: 0.6 }}>{count}</span>}
      {right && <span className="grow" />}
      {right}
    </div>
  );
}

/** The hairline beside a group's heading: the accent fading to nothing (LibraryPage.Divider). */
export function Divider() {
  return (
    <div
      className="grow"
      style={{
        height: 1,
        marginLeft: 6,
        background: "linear-gradient(90deg, color-mix(in srgb, var(--palette, var(--accent)) 44%, transparent), rgba(255,255,255,0.094) 35%, transparent)",
      }}
    />
  );
}
