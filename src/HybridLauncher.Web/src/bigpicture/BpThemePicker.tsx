// Big Picture's theme picker (3.0.0-rc.9): six themes that look clearly different, each a card with a small picture of
// the console in it (top bar, a row of games with the focused one ringed, the title and the Play button), its name and
// what it is for. The app's own themes (Hybrid, Windows, OLED) and three colour sets; the theme in use is marked with a
// tick and its ring. "Make your own" opens My colours (accent, glow, background, text) under the cards. Picking applies
// at once: the whole console takes the colours. Dark and Gray stay available on the desktop (Settings, Look) and show
// here only while one of them is in use.
import { useState } from "react";
import { fire } from "../bridge";
import { Glyph } from "../icons";
import { t, tx } from "../strings";
import type { SettingsState } from "../types";
import { playBpSound } from "./bpAudio";

const ACCENTS = ["#9A5CFF", "#6E7BFF", "#2F8CF0", "#00B8D4", "#2EA043", "#A3C93A", "#F2B82E", "#F07F2A", "#E8234A", "#E05CB8", "#ECECF0"];
const BACKGROUNDS = ["#0B0C10", "#0E1018", "#111624", "#181122", "#1F1217", "#0F1C19", "#1A1610", "#18181D", "#202127"];
const TEXTS = ["#FFFFFF", "#F2F4FA", "#E3ECFA", "#FFF4E5", "#DCF4E8", "#F4DCFA"];

const PRESETS: { name: string; desc: string; accent: string; tint: string; background: string }[] = [
  { name: "Midnight", desc: "Deep navy with a cool blue light", accent: "#3B82F6", tint: "#2563EB", background: "#0D1526" },
  { name: "Forest", desc: "Dark green with a fresh green light", accent: "#2EA043", tint: "#22C55E", background: "#0B1914" },
  { name: "Dusk", desc: "Plum and violet, warm in a dark room", accent: "#E05CB8", tint: "#9A5CFF", background: "#181022" },
];

/** The app's themes shown as cards, in this order, with the words the cards use. */
const APP_THEMES: { key: string; name?: string; desc: string }[] = [
  { key: "Hybrid", desc: "Night crimson, the logo's red" },
  { key: "Windows", desc: "Your Windows accent colour" },
  { key: "TotalDark", name: "OLED", desc: "Pure black, best on OLED screens" },
];

const up = (s: string) => (s || "").toUpperCase();

/** A card's picture: the theme's background with its glow, three tiles (the first focused), the Play pill. */
function Preview({ bg, accent, glow }: { bg: string; accent: string; glow: string }) {
  return (
    <span className="bp-tp-preview" style={{ background: `radial-gradient(120% 90% at 18% 0%, ${glow}55, transparent 60%), radial-gradient(90% 80% at 100% 100%, ${accent}2a, transparent 60%), ${bg}` }}>
      <span className="bp-tp-bar"><i style={{ background: accent }} /><i /><i /></span>
      <span className="bp-tp-tiles">
        <i style={{ boxShadow: `0 0 0 2px ${accent}`, background: `linear-gradient(160deg, ${accent}66, ${bg})` }} />
        <i />
        <i />
      </span>
      <span className="bp-tp-pill" style={{ background: accent }} />
      <span className="bp-tp-line" />
    </span>
  );
}

export function BpThemePicker({ settings, compact = false }: { settings: SettingsState | null | undefined; compact?: boolean }) {
  const [ownOpen, setOwnOpen] = useState(false);
  if (!settings) return null;
  const a = settings.appearance;
  const mc = a.myColours;
  const custom = a.palette === "Custom";
  const setColour = (value: string | boolean, sub: string) => {
    playBpSound("select");
    fire("settings.set", { key: "customColor", value, sub });
  };
  const usePreset = (p: (typeof PRESETS)[number]) => {
    playBpSound("select");
    fire("settings.set", { key: "customColor", value: p.accent, sub: "accent" });
    fire("settings.set", { key: "customColor", value: p.tint, sub: "tint" });
    fire("settings.set", { key: "customColor", value: true, sub: "backdropOn" });
    fire("settings.set", { key: "customColor", value: p.background, sub: "background" });
  };
  const presetOn = (p: (typeof PRESETS)[number]) => custom && up(mc.accent) === up(p.accent) && mc.backdropOn && up(mc.background) === up(p.background);

  const shown = [
    ...APP_THEMES.map((x) => ({ x, p: a.palettes.find((p) => p.key === x.key) })).filter((v) => !!v.p),
    // A theme no longer offered here but still in use stays visible, so the tick is never missing.
    ...a.palettes.filter((p) => p.key === a.palette && p.key !== "Custom" && !APP_THEMES.some((x) => x.key === p.key)).map((p) => ({ x: { key: p.key, name: undefined as string | undefined, desc: p.description }, p })),
  ];
  const anyPresetOn = PRESETS.some(presetOn);

  return (
    <div className={"bp-tp" + (compact ? " compact" : "")} data-bp-flow="grid">
      <div className="bp-tp-grid">
        {shown.map(({ x, p }) => {
          const on = a.palette === p!.key;
          return (
            <button key={p!.key} type="button" className={"bp-tp-card" + (on ? " on" : "")} aria-pressed={on} onClick={() => { playBpSound("select"); fire("settings.set", { key: "palette", value: p!.key }); }}>
              <Preview bg={p!.bg} accent={p!.accent} glow={p!.accent} />
              <span className="bp-tp-name">{x.name ?? p!.name}{on && <span className="bp-tp-tick"><Glyph code="E73E" size={11} /></span>}</span>
              {!compact && <span className="bp-tp-desc">{tx(x.desc)}</span>}
            </button>
          );
        })}
        {PRESETS.map((p) => {
          const on = presetOn(p);
          return (
            <button key={p.name} type="button" className={"bp-tp-card" + (on ? " on" : "")} aria-pressed={on} onClick={() => usePreset(p)}>
              <Preview bg={p.background} accent={p.accent} glow={p.tint} />
              <span className="bp-tp-name">{p.name}{on && <span className="bp-tp-tick"><Glyph code="E73E" size={11} /></span>}</span>
              {!compact && <span className="bp-tp-desc">{tx(p.desc)}</span>}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className={"bp-tp-own" + (ownOpen ? " open" : "") + (custom && !anyPresetOn ? " on" : "")}
        aria-expanded={ownOpen}
        onClick={() => { playBpSound("select"); setOwnOpen(!ownOpen); }}
      >
        <span className="bp-tp-own-dots" aria-hidden>
          <i style={{ background: mc.accent }} />
          <i style={{ background: mc.tint }} />
          <i style={{ background: mc.backdropOn ? mc.background : "#15161c" }} />
        </span>
        <span className="bp-tp-own-copy">
          <b>{tx("Make your own")}</b>
          <span>{custom && !anyPresetOn ? tx("Your colours are in use") : tx("Pick the accent, glow, background and text colours")}</span>
        </span>
        <Glyph code={ownOpen ? "E70E" : "E70D"} size={14} />
      </button>

      {ownOpen && <div className="bp-tp-sec">
        <div className="bp-tp-sec-head">
          <span>{t("myColours")}</span>
          {custom && <span className="bp-tp-badge">{t("onLabel")}</span>}
        </div>
        <SwatchRow label={t("accent")} colours={ACCENTS} current={custom ? mc.accent : null} onPick={(c) => setColour(c, "accent")} />
        <SwatchRow label={t("xGlow")} colours={ACCENTS} current={custom ? mc.tint : null} onPick={(c) => setColour(c, "tint")} />
        <SwitchRow label={t("backdropOn")} on={custom && mc.backdropOn} onToggle={() => setColour(!mc.backdropOn, "backdropOn")} />
        {custom && mc.backdropOn && <SwatchRow label={t("background")} colours={BACKGROUNDS} current={mc.background} onPick={(c) => setColour(c, "background")} dark />}
        <SwitchRow label={t("textOn")} on={custom && mc.textOn} onToggle={() => setColour(!mc.textOn, "textOn")} />
        {custom && mc.textOn && <SwatchRow label={t("textColour")} colours={TEXTS} current={mc.text} onPick={(c) => setColour(c, "text")} />}
      </div>}
    </div>
  );
}

function SwatchRow({ label, colours, current, onPick, dark }: { label: string; colours: string[]; current: string | null; onPick: (c: string) => void; dark?: boolean }) {
  return (
    <div className="bp-tp-row">
      <span className="bp-tp-row-label">{label}</span>
      <div className="bp-tp-swatches">
        {colours.map((c) => {
          const on = current !== null && up(current) === up(c);
          return (
            <button key={c} type="button" className={"bp-tp-swatch" + (on ? " on" : "") + (dark ? " dark" : "")} style={{ background: c }} aria-pressed={on} aria-label={c} title={c} onClick={() => onPick(c)}>
              {on && <Glyph code="E73E" size={13} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SwitchRow({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={"bp-qam-toggle bp-tp-switch" + (on ? " on" : "")} aria-pressed={on} onClick={onToggle}>
      <span>{label}</span>
      <span className="bp-switch" aria-hidden />
    </button>
  );
}
