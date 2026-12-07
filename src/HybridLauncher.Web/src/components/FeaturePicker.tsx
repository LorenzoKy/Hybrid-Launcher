// The feature picker (MainWindow.Features): at the first start, before the welcome tour, a sheet over the window asks which
// tools to keep. The starting points as rows, then every feature in one list with its switch, and beside them a live preview
// of a game's page: the launch bar items and the tabs that stay. Leaving a feature out only hides it; Settings → Features opens
// the sheet again. The same layout and words as the XAML sheet it replaces.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closeFeatures, fire, useStore } from "../bridge";
import { Glyph, TabIcon, TrophyGlyph, playPath, Path16 } from "../icons";
import { fs } from "../scale";

export interface FeatureSpec {
  firstStart: boolean;
  on: string[];
  features: { id: string; name: string; description: string; glyph: string; tint: string; tabs: string[] }[];
  presets: { id: string; name: string; description: string; on: string[]; count: string; hero: { glyph: string; tint: string }[]; crossed: boolean; leadTint: string }[];
  tabs: { id: string; name: string; glyph: string; tint: string; feature: string | null }[];
  chips: { feature: string | null; glyph: string; label: string; value: string; tint: string }[];
  words: Record<string, string>;
}

function Icon({ glyph, size, color }: { glyph: string; size: number; color?: string }) {
  if (glyph === "trophy") return <TrophyGlyph size={size} />;
  return <Glyph code={glyph.codePointAt(0)!.toString(16)} size={size} style={{ color, fontSize: size }} />;
}

/** A rounded tile in the feature's colour with its glyph in white (Ui.Badge / IconTile), crossed out for "no achievements". */
function Badge({ glyph, tint, size, crossed }: { glyph: string; tint: string; size: number; crossed?: boolean }) {
  return (
    <span className={"fp-badge" + (crossed ? " crossed" : "")} style={{ width: size, height: size, ["--tile" as string]: tint }}>
      {glyph === "trophy" ? <TrophyGlyph size={size * 0.62} /> : <Glyph code={glyph.codePointAt(0)!.toString(16)} size={size * 0.56} style={{ color: "#fff", fontSize: size * 0.56 }} />}
    </span>
  );
}

const same = (a: Set<string>, b: string[]) => a.size === b.length && b.every((x) => a.has(x));

export function FeaturePicker() {
  const spec = useStore((s) => s.features);
  const [on, setOn] = useState<Set<string>>(new Set());
  useEffect(() => { if (spec) setOn(new Set(spec.on)); }, [spec]);
  // Self-test: a preset picked by the app (MainWindow.SelfTestFeaturePicker).
  useEffect(() => {
    const onTest = (e: Event) => {
      const id = (e as CustomEvent).detail?.preset;
      const p = spec?.presets.find((x) => x.id === id);
      if (p) setOn(new Set(p.on));
    };
    window.addEventListener("hl-features-test", onTest);
    return () => window.removeEventListener("hl-features-test", onTest);
  }, [spec]);
  const onRef = useRef(on);
  onRef.current = on;
  useEffect(() => {
    if (!spec) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !spec.firstStart) {
        e.preventDefault();
        fire("features.done", { apply: false, on: Array.from(onRef.current) });
        closeFeatures();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spec]);
  const match = useMemo(() => spec?.presets.find((p) => same(on, p.on)) ?? null, [spec, on]);
  if (!spec) return null;
  const w = spec.words;

  function done(apply: boolean) {
    fire("features.done", { apply, on: Array.from(on) });
    closeFeatures();
  }
  const toggle = (id: string) => setOn((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const mix = match ? w.matchFormat.replace("{name}", match.name).replace("{count}", String(on.size)) : w.mix;

  return createPortal(
    <div className="feature-sheet" role="dialog" aria-modal="true" aria-label={w.title}>
      <div className="fp-scroll">
        <div className="fp-card">
          <div className="fp-head">
            <div className="fp-eyebrow">{w.eyebrow}</div>
            <div className="fp-title">{w.title}</div>
            <div className="fp-lead">{w.lead}</div>
          </div>
          <div className="fp-columns">
            <div className="fp-choices">
              <div className="group-header">{w.starting.toUpperCase()}</div>
              <div className="fp-presets">
                {spec.presets.map((p) => {
                  const picked = match?.id === p.id;
                  return (
                    <button key={p.id} className={"fp-preset" + (picked ? " picked" : "")} style={{ ["--lead" as string]: p.leadTint }} onClick={() => setOn(new Set(p.on))}>
                      <span className="fp-preset-icons">{p.hero.map((h, i) => <Badge key={i} glyph={h.glyph} tint={h.tint} size={34} crossed={p.crossed} />)}</span>
                      <span className="fp-preset-text">
                        <span className="fp-preset-name">{p.name}<span className="fp-preset-count">{p.count}</span></span>
                        <span className="fp-preset-desc">{p.description}</span>
                        <span className="fp-minis">
                          {spec.features.map((f) => (
                            <span key={f.id} className={"fp-mini" + (p.on.includes(f.id) ? "" : " off")} title={f.name}><Icon glyph={f.glyph} size={12} color={f.tint} /></span>
                          ))}
                        </span>
                      </span>
                      <span className={"fp-check" + (picked ? " on" : "")}><Glyph code="E73E" size={11} /></span>
                    </button>
                  );
                })}
              </div>
              <div className="group-header" style={{ marginTop: 26 }}>{w.each.toUpperCase()}</div>
              <div className="fp-list">
                {spec.features.map((f) => (
                  <button key={f.id} className="fp-tile" role="switch" aria-checked={on.has(f.id)} onClick={() => toggle(f.id)}>
                    <Badge glyph={f.glyph} tint={f.tint} size={30} />
                    <span className="fp-tile-text">
                      <span className="fp-tile-name">{f.name}</span>
                      <span className="fp-tile-desc">{f.description}</span>
                    </span>
                    <span className={"win-toggle" + (on.has(f.id) ? " on" : "")}><span className="win-toggle-knob" /></span>
                  </button>
                ))}
              </div>
            </div>
            <div className="fp-preview-col">
              <div className="group-header">{w.preview.toUpperCase()}</div>
              <div className="fp-preview">
                <div className="fp-banner">
                  <div className="fp-banner-glow" />
                  <span className="fp-banner-badge">{mix}</span>
                  <div className="fp-game">{w.game}</div>
                </div>
                <div className="fp-bar">
                  <span className="fp-play"><Path16 d={playPath} size={14} /> {w.play}</span>
                  {spec.chips.map((c) => (
                    <span key={c.label} className={"fp-chip" + (c.feature && !on.has(c.feature) ? " gone" : "")}>
                      <Icon glyph={c.glyph} size={16} color={c.tint} />
                      <span><span className="fp-chip-label">{c.label}</span><span className="fp-chip-value">{c.value}</span></span>
                    </span>
                  ))}
                </div>
                <div className="fp-tabs">
                  {spec.tabs.map((t) => (
                    <span key={t.id} className={"fp-tab" + (t.feature && !on.has(t.feature) ? " gone" : "")}>
                      <span style={{ color: t.tint }}><TabIcon glyph={t.glyph} size={13} /></span>{t.name}
                    </span>
                  ))}
                </div>
                <div className="fp-cards">
                  <span className="fp-ghost" style={{ height: 62, ["--tile" as string]: "rgba(255,211,77,1)" }} />
                  <span className="fp-ghost" style={{ height: 44, ["--tile" as string]: "rgba(124,108,255,1)" }} />
                </div>
              </div>
              <div className="fp-note-small" style={{ fontSize: fs(12.5) }}>{w.previewNote}</div>
            </div>
          </div>
        </div>
      </div>
      <div className="fp-footer">
        <div className="fp-footer-row">
          <span className="fp-mix">{mix}</span>
          <span className="fp-hint"><Glyph code="E946" size={13} /> {w.note}</span>
          {!spec.firstStart && <button className="btn" style={{ minWidth: 110, height: 40 }} onClick={() => done(false)}>{w.cancel}</button>}
          <button className="btn accent" style={{ minWidth: 180, height: 40 }} onClick={() => done(true)}>{w.go}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
