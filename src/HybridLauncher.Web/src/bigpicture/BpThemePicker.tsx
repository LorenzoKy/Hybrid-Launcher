// Big Picture's theme picker: one grid of cards, each a small picture of the console with that theme (its background, its
// glow, a row of tiles with the focused one ringed in the accent, the Play pill), the app's themes first and the colour
// presets after them; then My colours as rows of big swatches. Everything is a plain button in a grid, so the stick moves
// across it the way it moves across the games, and A picks. Picking applies at once: the whole console takes the colours.
import { fire } from "../bridge";
import { Glyph } from "../icons";
import { t } from "../strings";
import type { SettingsState } from "../types";
import { playBpSound } from "./bpAudio";

const ACCENTS = ["#9A5CFF", "#6E7BFF", "#2F8CF0", "#00B8D4", "#2EA043", "#A3C93A", "#F2B82E", "#F07F2A", "#E8234A", "#E05CB8", "#ECECF0"];
const BACKGROUNDS = ["#0B0C10", "#0E1018", "#111624", "#181122", "#1F1217", "#0F1C19", "#1A1610", "#18181D", "#202127"];
const TEXTS = ["#FFFFFF", "#F2F4FA", "#E3ECFA", "#FFF4E5", "#DCF4E8", "#F4DCFA"];

const PRESETS: { name: string; accent: string; tint: string; background: string }[] = [
  { name: "Cobalt", accent: "#3B82F6", tint: "#2563EB", background: "#0D1526" },
  { name: "Emerald", accent: "#2EA043", tint: "#22C55E", background: "#0B1914" },
  { name: "Crimson", accent: "#E8234A", tint: "#FF4F6D", background: "#1B0E14" },
  { name: "OLED", accent: "#A78BFA", tint: "#7C3AED", background: "#07080C" },
  { name: "Sunset", accent: "#F07F2A", tint: "#F59E0B", background: "#1B130B" },
  { name: "Orchid", accent: "#E05CB8", tint: "#9A5CFF", background: "#181022" },
  { name: "Arctic", accent: "#00B8D4", tint: "#38BDF8", background: "#0B161C" },
  { name: "Graphite", accent: "#94A3B8", tint: "#64748B", background: "#14161B" },
];

const up = (s: string) => (s || "").toUpperCase();

/** A card's picture: the theme's background with its glow, three tiles (the first focused), the Play pill. */
function Preview({ bg, accent, glow }: { bg: string; accent: string; glow: string }) {
  return (
    <span className="bp-tp-preview" style={{ background: `radial-gradient(120% 90% at 18% 0%, ${glow}55, transparent 60%), radial-gradient(90% 80% at 100% 100%, ${accent}2a, transparent 60%), ${bg}` }}>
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

  return (
    <div className={"bp-tp" + (compact ? " compact" : "")} data-bp-flow="grid">
      <div className="bp-tp-grid">
        {a.palettes.filter((p) => p.key !== "Custom").map((p) => {
          const on = a.palette === p.key;
          return (
            <button key={p.key} type="button" className={"bp-tp-card" + (on ? " on" : "")} aria-pressed={on} onClick={() => { playBpSound("select"); fire("settings.set", { key: "palette", value: p.key }); }}>
              <Preview bg={p.bg} accent={p.accent} glow={p.accent} />
              <span className="bp-tp-name">{p.name}{on && <Glyph code="E73E" size={12} />}</span>
              {!compact && <span className="bp-tp-desc">{p.description}</span>}
            </button>
          );
        })}
        {PRESETS.map((p) => {
          const on = presetOn(p);
          return (
            <button key={p.name} type="button" className={"bp-tp-card" + (on ? " on" : "")} aria-pressed={on} onClick={() => usePreset(p)}>
              <Preview bg={p.background} accent={p.accent} glow={p.tint} />
              <span className="bp-tp-name">{p.name}{on && <Glyph code="E73E" size={12} />}</span>
              {!compact && <span className="bp-tp-desc">{t("myColours")}</span>}
            </button>
          );
        })}
      </div>

      <div className="bp-tp-sec">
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
      </div>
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
