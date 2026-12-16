// Big Picture's Settings: flat rows on the background as the PS5's, but with as few presses as possible.
// - The categories stay on the left all the time; moving onto one shows all of its rows on the right at once (no
//   sub-pages, no second list of sections: a category's parts follow each other under small headings).
// - The first category, Quick, holds what is changed most from the sofa (HDR, brightness, refresh rate, menu
//   sounds, button icons, start options, the PC's power), so those are one press away.
// - Rows: the name on the left, the value in grey on the right (a choice opens its list over the row), a switch for on/off.
// B goes back from the rows to the categories (bpPad), then out of Settings.
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./bp-settings.css";
import { call, fire, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { ftx, t, tx } from "../strings";
import { BP_SOUND_KINDS, bpOwnSoundKinds, getBpSoundStyle, getBpSoundVolume, isBpSoundEnabled, playBpSound, setBpOwnSounds, setBpSoundEnabled, setBpSoundStyle, setBpSoundVolume, warmBpOwnSounds, type BpSoundKind } from "./bpAudio";
import type { BpSoundStyle } from "./bpSynth";
import { bpEnsureFocus, type BpPadStateSnapshot } from "./bpPad";
import { BpThemePicker } from "./BpThemePicker";
import { Head, Note, RowAction, RowChoice, RowInfo, RowToggle } from "./BpRows";
import { bpPopupPrefs } from "./BpPopups";
import { ControllerIcon, PadLogo, type ControllerVisualKind, type PadLayout } from "./GamepadGlyphs";

export type SettingsCat = "quick" | "display" | "sound" | "achievements" | "controller" | "cloud" | "system" | "power";

export interface ConfirmModeState {
  gdi: string;
  before: { w: number; h: number; hz: number };
  wanted: { w: number; h: number; hz: number };
  seconds: number;
}

const CATS: { id: SettingsCat; glyph: string; label: () => string }[] = [
  { id: "quick", glyph: "E945", label: () => tx("Quick settings") },
  { id: "display", glyph: "E7F4", label: () => tx("Screen and video") },
  { id: "sound", glyph: "E767", label: () => tx("Sound and theme") },
  { id: "achievements", glyph: "E734", label: () => t("tabAchievements") },
  { id: "controller", glyph: "E7FC", label: () => tx("Controller") },
  { id: "cloud", glyph: "E753", label: () => tx("Cloud saves") },
  { id: "system", glyph: "E950", label: () => tx("System") },
  { id: "power", glyph: "E7E8", label: () => tx("Power") },
];

const SOUND_NAMES: Record<BpSoundKind, () => string> = {
  nav: () => tx("Move"),
  select: () => tx("Select"),
  back: () => tx("Back"),
  tab: () => tx("Switch tab"),
  toggle: () => tx("Switch on or off"),
  qamOpen: () => tx("Open the Hub"),
  qamClose: () => tx("Close the Hub"),
  launch: () => tx("Start a game"),
  enter: () => tx("Start Big Picture"),
  exit: () => tx("Leave Big Picture"),
  error: () => tx("Not possible"),
  notify: () => tx("Notification"),
};

const markOf = (st: string, sz: number) => <StoreMark store={st} size={sz} color="#fff" />;

export type PcAction = "sleep" | "hibernate" | "restart" | "shutdown";

let pendingPower: PcAction | null = null;

/** Asks for a PC power action from elsewhere (the Hub): Settings → Power opens with the question on screen. */
export function requestBpPower(a: PcAction): void {
  pendingPower = a;
  window.dispatchEvent(new Event("bp-ask-power"));
}

/* ---------- The dialog (display mode kept, PC power) ---------- */

function PsDialog(p: { title: string; text?: ReactNode; focusLast?: boolean; actions: { label: string; primary?: boolean; run: () => void }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The safe answer has the focus first (Cancel for the PC power), so a second press of A does nothing harmful.
    const id = window.setTimeout(() => {
      const all = ref.current?.querySelectorAll<HTMLButtonElement>("button");
      all?.[p.focusLast ? all.length - 1 : 0]?.focus();
    }, 30);
    return () => window.clearTimeout(id);
  }, []);
  return createPortal(
    <div className="bp-modal-backdrop bp-ps-dialog-veil">
      <div ref={ref} className="bp-modal bp-ps-dialog" role="dialog" aria-modal="true" aria-label={p.title}>
        <div className="bp-ps-dialog-title">{p.title}</div>
        {p.text && <div className="bp-ps-dialog-text">{p.text}</div>}
        <div className="bp-ps-dialog-actions">
          {p.actions.map((a) => (
            <button key={a.label} type="button" className={"bp-ps-dialog-btn" + (a.primary ? " primary" : "")} onClick={a.run}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}

/** A big square button for the PC's power, four in a row (Quick settings). */
function PowerTile(p: { glyph: string; label: string; onClick: () => void }) {
  return (
    <button type="button" className="bp-ps-power" onClick={p.onClick}>
      <Glyph code={p.glyph} size={26} />
      <span>{p.label}</span>
    </button>
  );
}

const BODY_FIRST = ".bp-ps-body .bp-ps-row:not(.bp-ps-info), .bp-ps-body .bp-ps-combo, .bp-ps-body button";

/* ---------- Settings ---------- */

export function BpSettings(p: {
  cat: SettingsCat | null;
  setCat: (c: SettingsCat | null) => void;
  backRef: MutableRefObject<(() => boolean) | null>;
  confirmMode: ConfirmModeState | null;
  setConfirmMode: (c: ConfirmModeState | null) => void;
  setDisplayMode: (gdi: string, curW: number, curH: number, curHz: number, w: number, h: number, hz: number) => void;
  glyphPref: "auto" | PadLayout;
  setGlyphMode: (v: "auto" | PadLayout) => void;
  controllerKind: ControllerVisualKind;
  padLayout: PadLayout;
  padTesterOn: boolean;
  setPadTesterOn: (on: boolean) => void;
  padLive: BpPadStateSnapshot;
  /** 0..1 while B is held during the controller test (1 stops it). */
  padHoldB: number;
}) {
  const shell = useStore((s) => s.shell);
  const hw = useStore((s) => s.hardware);
  const settings = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const cat: SettingsCat = p.cat ?? "quick";
  const [soundsOn, setSoundsOn] = useState(() => isBpSoundEnabled());
  const [soundVol, setSoundVol] = useState(() => getBpSoundVolume());
  const [soundStyle, setSoundStyle] = useState<BpSoundStyle>(() => getBpSoundStyle());
  const [ownCount, setOwnCount] = useState(() => bpOwnSoundKinds().length);
  const [popOn, setPopOn] = useState(() => bpPopupPrefs.on);
  const [popWin, setPopWin] = useState(() => bpPopupPrefs.windows);
  const takeOwn = (r: { kinds?: string[]; stamp?: string } | null | undefined) => {
    if (!r) return;
    setBpOwnSounds(r.kinds ?? [], r.stamp ?? "");
    setOwnCount((r.kinds ?? []).length);
    warmBpOwnSounds();
  };
  const loadOwnSounds = async () => takeOwn(await call<{ kinds: string[]; stamp: string }>("bpSounds.loadFolder").catch(() => null));
  const clearOwnSounds = async () => takeOwn(await call<{ kinds: string[]; stamp: string }>("bpSounds.clear", {}).catch(() => null));
  const [askPower, setAskPower] = useState<PcAction | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudText, setCloudText] = useState<string | null>(null);
  const [caps, setCaps] = useState<{ sleep: boolean; hibernate: boolean } | null>(null);

  useEffect(() => {
    const take = () => {
      if (pendingPower) {
        setAskPower(pendingPower);
        pendingPower = null;
      }
    };
    take();
    window.addEventListener("bp-ask-power", take);
    return () => window.removeEventListener("bp-ask-power", take);
  }, []);

  const padConnected = shell?.system?.gamepad.connected ?? false;
  const padName = shell?.system?.gamepad.names[0];

  useEffect(() => {
    if ((cat === "power" || cat === "quick") && !caps) {
      call<{ sleep: boolean; hibernate: boolean }>("shell.powerCaps")
        .then((c) => setCaps(c ?? { sleep: true, hibernate: false }))
        .catch(() => setCaps({ sleep: true, hibernate: false }));
    }
  }, [cat, caps]);

  // B: a dialog closes first; going from the rows back to the categories is bpPad's (settings-body → settings-nav).
  useEffect(() => {
    p.backRef.current = () => {
      if (askPower) {
        setAskPower(null);
        return true;
      }
      if (p.confirmMode) return true; // the display mode question waits for an answer (or its countdown)
      return false;
    };
    return () => {
      p.backRef.current = null;
    };
  });

  const runPower = (a: PcAction) => {
    setAskPower(null);
    playBpSound("select");
    void call("shell.pcPower", { action: a }).catch(() => {});
  };

  const sections = useMemo<{ name: string; body: () => ReactNode }[]>(() => {
    switch (cat) {
      case "quick": {
        const d = hw?.displays.find((x) => x.primary) ?? hw?.displays[0];
        const rates = d ? d.modes.find((m) => m.w === d.currentW && m.h === d.currentH)?.rates ?? [] : [];
        const f = settings?.features;
        return [
          {
            name: tx("Screen"),
            body: () => (
              <>
                {d?.hdrSupported && <RowToggle label="HDR" desc={d.name} on={d.hdrOn} onChange={(on) => void call("hw.setHdr", { gdi: d.gdi, on }).catch(() => {})} />}
                {d?.brightnessReady && d.brightness !== null && (
                  <RowChoice
                    label={tx("Brightness")}
                    value={String(Math.round(d.brightness / 10) * 10)}
                    options={Array.from({ length: 11 }, (_, i) => ({ value: String(i * 10), label: `${i * 10}%` }))}
                    onChange={(v) => fire("hw.setBrightness", { gdi: d.gdi, value: Number(v) })}
                  />
                )}
                {d && rates.length > 0 && (
                  <RowChoice
                    label={tx("Refresh rate")}
                    desc={`${d.currentW} × ${d.currentH}`}
                    value={String(d.currentHz)}
                    options={rates.map((hz) => ({ value: String(hz), label: `${hz} Hz` }))}
                    onChange={(v) => p.setDisplayMode(d.gdi, d.currentW, d.currentH, d.currentHz, d.currentW, d.currentH, Number(v))}
                  />
                )}
                {!hw && <Note>{tx("Reading the screens…")}</Note>}
              </>
            ),
          },
          {
            name: tx("Sound and controller"),
            body: () => (
              <>
                <RowToggle
                  label={tx("Menu sounds")}
                  on={soundsOn}
                  onChange={(on) => {
                    setSoundsOn(on);
                    setBpSoundEnabled(on);
                    if (on) playBpSound("toggle");
                  }}
                />
                <RowChoice
                  label={tx("Button icons")}
                  value={p.glyphPref}
                  options={[
                    { value: "auto", label: tx("Same as the controller") },
                    { value: "playstation", label: "PlayStation" },
                    { value: "xbox", label: "Xbox" },
                  ]}
                  onChange={(v) => p.setGlyphMode(v as "auto" | PadLayout)}
                />
              </>
            ),
          },
          ...(f
            ? [
                {
                  name: tx("Start"),
                  body: () => (
                    <>
                      <RowChoice
                        label={tx("Start mode")}
                        value={f.startInBigPicture ? "bp" : "desktop"}
                        options={[
                          { value: "desktop", label: tx("Desktop") },
                          { value: "bp", label: "Big Picture" },
                        ]}
                        onChange={(v) => fire("settings.set", { key: "startInBigPicture", value: v === "bp" })}
                      />
                      <RowToggle label={tx("Xbox Full Screen Experience")} desc={tx("Raw HID fallback and FSE shell handling on handhelds")} on={f.xboxFseMode} onChange={(on) => fire("settings.set", { key: "xboxFseMode", value: on })} />
                      <RowToggle label={tx("Step aside while a game runs")} desc={tx("Big Picture comes back when the game closes")} on={f.hideWhilePlaying} onChange={(on) => fire("settings.set", { key: "hideWhilePlaying", value: on })} />
                    </>
                  ),
                },
              ]
            : []),
          {
            name: tx("Power"),
            body: () => (
              <div className="bp-ps-power-row">
                {(caps?.sleep ?? true) && <PowerTile glyph="E708" label={tx("Sleep")} onClick={() => setAskPower("sleep")} />}
                <PowerTile glyph="E777" label={tx("Restart")} onClick={() => setAskPower("restart")} />
                <PowerTile glyph="E7E8" label={tx("Turn off")} onClick={() => setAskPower("shutdown")} />
                <PowerTile glyph="E7F4" label={tx("Desktop")} onClick={() => fire("shell.power", { action: "desktop" })} />
              </div>
            ),
          },
        ];
      }

      case "display": {
        const out: { name: string; body: () => ReactNode }[] = (hw?.displays ?? []).map((d) => ({
          name: d.name + (d.primary && (hw?.displays.length ?? 0) > 1 ? ` (${tx("main")})` : ""),
          body: () => {
            const sizes = d.modes.map((m) => ({ value: `${m.w}x${m.h}`, label: `${m.w} × ${m.h}` }));
            const rates = d.modes.find((m) => m.w === d.currentW && m.h === d.currentH)?.rates ?? [];
            return (
              <>
                {sizes.length > 0 && (
                  <RowChoice
                    label={tx("Resolution")}
                    value={`${d.currentW}x${d.currentH}`}
                    options={sizes}
                    onChange={(v) => {
                      const [w, h] = v.split("x").map(Number);
                      const r = d.modes.find((m) => m.w === w && m.h === h)?.rates ?? [];
                      const hz = r.includes(d.currentHz) ? d.currentHz : Math.max(...r, 60);
                      p.setDisplayMode(d.gdi, d.currentW, d.currentH, d.currentHz, w, h, hz);
                    }}
                  />
                )}
                {rates.length > 0 && (
                  <RowChoice
                    label={tx("Refresh rate")}
                    value={String(d.currentHz)}
                    options={rates.map((hz) => ({ value: String(hz), label: `${hz} Hz` }))}
                    onChange={(v) => p.setDisplayMode(d.gdi, d.currentW, d.currentH, d.currentHz, d.currentW, d.currentH, Number(v))}
                  />
                )}
                {d.hdrSupported && (
                  <RowToggle label="HDR" desc={tx("Windows HDR on this screen")} on={d.hdrOn} onChange={(on) => void call("hw.setHdr", { gdi: d.gdi, on }).catch(() => {})} />
                )}
                {d.brightnessReady && d.brightness !== null && (
                  <RowChoice
                    label={tx("Brightness")}
                    value={String(Math.round(d.brightness / 10) * 10)}
                    options={Array.from({ length: 11 }, (_, i) => ({ value: String(i * 10), label: `${i * 10}%` }))}
                    onChange={(v) => fire("hw.setBrightness", { gdi: d.gdi, value: Number(v) })}
                  />
                )}
                <RowInfo label={tx("Now")} value={d.summary} />
              </>
            );
          },
        }));
        if (out.length === 0) out.push({ name: tx("Screen"), body: () => <Note>{tx("Reading the screens…")}</Note> });
        if (settings?.features) {
          const f = settings.features;
          out.push({
            name: tx("In-game brightness"),
            body: () => (
              <>
                <RowToggle
                  label={tx("Auto SDR brightness (all games)")}
                  desc={tx("Apply a fixed SDR brightness level when any game starts and restore it on exit. Games can override this in Properties.")}
                  on={!!f.autoBrightness}
                  onChange={(on) => fire("settings.set", { key: "autoBrightness", value: on })}
                />
                {f.autoBrightness && (
                  <RowChoice
                    label={tx("Default game brightness")}
                    value={String(Math.round((f.gameBrightness ?? 100) / 10) * 10)}
                    options={Array.from({ length: 10 }, (_, i) => ({ value: String((i + 1) * 10), label: `${(i + 1) * 10}%` }))}
                    onChange={(v) => fire("settings.set", { key: "gameBrightness", value: Number(v) })}
                  />
                )}
              </>
            ),
          });
        }
        return out;
      }

      case "achievements": {
        const a = settings?.achievements;
        if (!a) return [{ name: t("tabAchievements"), body: () => <Note>{tx("Reading the settings…")}</Note> }];
        const setVal = (key: string, value: string | number | boolean, sub?: string) =>
          fire("settings.set", { key, value, ...(sub !== undefined ? { sub } : {}) });
        return [
          {
            name: t("aPopupsH"),
            body: () => (
              <>
                <RowToggle
                  label={t("aPopups")}
                  desc={t("aPopupsD")}
                  on={a.popupsOn}
                  onChange={(on) => setVal("popupsOn", on)}
                />
                <RowAction
                  label={t("aTryIt")}
                  desc={tx("Show a sample achievement popup right now")}
                  glyph="E768"
                  onClick={() => fire("settings.action", { action: "testPopup", arg: "" })}
                />
                <RowChoice
                  label={t("aLook")}
                  desc={t("aLookD")}
                  disabled={!a.popupsOn}
                  value={a.look}
                  options={[
                    { value: "Hybrid", label: t("aLookHybrid") },
                    { value: "PlayStation", label: t("aLookPs5") },
                    { value: "PlayStation4", label: t("aLookPs4") },
                    { value: "PlayStation4Black", label: t("aLookPs4Black") },
                    { value: "Xbox", label: t("aLookXbox") },
                    { value: "Steam", label: t("aLookSteam") },
                    { value: "Gog", label: t("aLookGog") },
                    { value: "Epic", label: t("aLookEpic") },
                    { value: "Minimal", label: t("aLookMinimal") },
                    { value: "Auto", label: t("aLookAuto") },
                  ]}
                  onChange={(v) => setVal("popupLook", v)}
                />
                <RowChoice
                  label={t("aPosition")}
                  disabled={!a.popupsOn}
                  value={a.corner}
                  options={[
                    { value: "Native", label: t("aPosNative") },
                    { value: "BottomRight", label: t("aPosBR") },
                    { value: "BottomLeft", label: t("aPosBL") },
                    { value: "TopRight", label: t("aPosTR") },
                    { value: "TopLeft", label: t("aPosTL") },
                    { value: "TopCenter", label: t("aPosTC") },
                    { value: "BottomCenter", label: t("aPosBC") },
                  ]}
                  onChange={(v) => setVal("popupCorner", v)}
                />
                <RowChoice
                  label={t("aScreen")}
                  disabled={!a.popupsOn}
                  value={a.screen}
                  options={[
                    { value: "Game", label: t("aScreenGame") },
                    { value: "Primary", label: t("aScreenMain") },
                  ]}
                  onChange={(v) => setVal("popupScreen", v)}
                />
                <RowChoice
                  label={t("aSize")}
                  disabled={!a.popupsOn}
                  value={a.size}
                  options={[
                    { value: "Normal", label: t("aSizeNormal") },
                    { value: "Large", label: t("aSizeLarge") },
                  ]}
                  onChange={(v) => setVal("popupSize", v)}
                />
                <RowChoice
                  label={t("aColour")}
                  disabled={!a.popupsOn}
                  value={a.style}
                  options={[
                    { value: "Accent", label: t("aStyleAccent") },
                    { value: "Gold", label: t("aStyleGold") },
                    { value: "Steam", label: t("aStyleSteam") },
                    { value: "Custom", label: t("aStyleMine") },
                  ]}
                  onChange={(v) => setVal("popupStyle", v)}
                />
                <RowChoice
                  label={t("aSeconds")}
                  disabled={!a.popupsOn}
                  value={String(Math.round(a.seconds))}
                  options={[3, 4, 5, 6, 8, 10, 12, 15].map((n) => ({ value: String(n), label: `${n} s` }))}
                  onChange={(v) => setVal("popupSeconds", Number(v))}
                />
                <RowChoice
                  label={t("aOpacity")}
                  disabled={!a.popupsOn}
                  value={String(Math.round(a.opacity / 5) * 5)}
                  options={[60, 70, 75, 80, 85, 90, 95, 100].map((n) => ({ value: String(n), label: `${n}%` }))}
                  onChange={(v) => setVal("popupOpacity", Number(v))}
                />
                <RowToggle
                  label={t("aRarity")}
                  desc={t("aRarityHint")}
                  disabled={!a.popupsOn}
                  on={a.showRarity}
                  onChange={(on) => setVal("popupRarity", on)}
                />
              </>
            ),
          },
          {
            name: t("aSoundsH"),
            body: () => (
              <>
                <RowChoice
                  label={t("aSound")}
                  desc={t("aSoundD")}
                  value={a.soundMode}
                  options={[
                    { value: "Windows", label: t("aSoundWindows") },
                    { value: "File", label: t("aSoundFile") },
                    { value: "None", label: t("aSoundNone") },
                  ]}
                  onChange={(v) => setVal("soundMode", v)}
                />
                <RowChoice
                  label={t("aVolume")}
                  desc={t("aVolumeD")}
                  disabled={a.soundMode === "None"}
                  value={String(Math.round(a.soundVolume / 10) * 10)}
                  options={Array.from({ length: 11 }, (_, i) => ({ value: String(i * 10), label: `${i * 10}%` }))}
                  onChange={(v) => setVal("soundVolume", Number(v))}
                />
              </>
            ),
          },
          {
            name: t("aOnUnlockH"),
            body: () => (
              <>
                <RowToggle
                  label={t("aScreenshot")}
                  on={a.extras.screenshot}
                  onChange={(on) => setVal("achScreenshot", on)}
                />
                {a.extras.screenshot && (
                  <RowToggle
                    label={t("aWithPopup")}
                    desc={t("aWithPopupD")}
                    on={a.extras.screenshotWithPopup}
                    onChange={(on) => setVal("achScreenshotPopup", on)}
                  />
                )}
                <RowToggle
                  label={t("aProgressPopups")}
                  desc={t("aProgressPopupsD")}
                  on={a.extras.progressOn}
                  onChange={(on) => setVal("achProgressOn", on)}
                />
                <RowToggle
                  label={t("aRumble")}
                  desc={t("aRumbleD")}
                  on={a.extras.rumble}
                  onChange={(on) => setVal("achRumble", on)}
                />
                <RowToggle
                  label={t("aHistory")}
                  on={a.extras.historyOn}
                  onChange={(on) => setVal("achHistoryOn", on)}
                />
              </>
            ),
          },
        ];
      }

      case "sound":
        return [
          {
            name: tx("Sounds"),
            body: () => (
              <>
                <RowToggle
                  label={tx("Menu sounds")}
                  desc={tx("A short sound when you move, pick and go back")}
                  on={soundsOn}
                  onChange={(on) => {
                    setSoundsOn(on);
                    setBpSoundEnabled(on);
                    if (on) playBpSound("toggle");
                  }}
                />
                <RowChoice
                  label={tx("Volume")}
                  disabled={!soundsOn}
                  value={String(Math.round(soundVol * 10) * 10)}
                  options={Array.from({ length: 10 }, (_, i) => ({ value: String((i + 1) * 10), label: `${(i + 1) * 10}%` }))}
                  onChange={(v) => {
                    const n = Number(v) / 100;
                    setSoundVol(n);
                    setBpSoundVolume(n);
                    window.setTimeout(() => playBpSound("select"), 60);
                  }}
                />
                <RowChoice
                  label={tx("Sound prototype")}
                  desc={tx("Switch between built-in sound styles on the fly")}
                  disabled={!soundsOn}
                  value={soundStyle}
                  options={[
                    { value: "aura", label: tx("1 · Velvet Glass (silky crystal)") },
                    { value: "quartz", label: tx("2 · Soft Droplet (clean tock)") },
                    { value: "horizon", label: tx("3 · Horizon Prism (deep glow)") },
                    { value: "switch", label: tx("4 · Switch Click (matte woody)") },
                    { value: "wii", label: tx("5 · Wii Warm (soft marimba)") },
                    { value: "xmb", label: tx("6 · PlayStation Calm (deep velvet)") },
                  ]}
                  onChange={(v) => {
                    const next = v as BpSoundStyle;
                    setSoundStyle(next);
                    setBpSoundStyle(next);
                    window.setTimeout(() => playBpSound("select"), 40);
                  }}
                />
                <RowAction
                  label={tx("My sounds")}
                  desc={tx("Load a folder of your own sound files. Files named after a sound (Navigation, Navigation_Enter, Navigation_Back, Control Center_On ...) replace it; the others stay as they are.")}
                  glyph="E8B7"
                  value={ownCount > 0 ? ftx("{0} of {1}", ownCount, BP_SOUND_KINDS.length) : tx("Built-in")}
                  onClick={() => void loadOwnSounds()}
                />
                {ownCount > 0 && <RowAction quiet label={tx("Use the built-in sounds again")} glyph="E777" onClick={() => void clearOwnSounds()} />}
                <Head>{tx("Hear each sound")}</Head>
                {BP_SOUND_KINDS.map((k) => (
                  <RowAction
                    key={k}
                    quiet
                    label={SOUND_NAMES[k]()}
                    value={bpOwnSoundKinds().includes(k) ? tx("Your file") : undefined}
                    glyph="E768"
                    disabled={!soundsOn}
                    onClick={() => playBpSound(k)}
                  />
                ))}
              </>
            ),
          },
          {
            name: tx("Notifications"),
            body: () => (
              <>
                <RowToggle
                  label={tx("Notification pop-ups")}
                  desc={tx("A small card at the top right when something new arrives")}
                  on={popOn}
                  onChange={(on) => {
                    setPopOn(on);
                    bpPopupPrefs.set("on", on);
                  }}
                />
                <RowToggle
                  label={tx("Include Windows notifications")}
                  desc={tx("Also show what Windows and your other apps send (read only, from the notification centre)")}
                  on={popWin}
                  disabled={!popOn}
                  onChange={(on) => {
                    setPopWin(on);
                    bpPopupPrefs.set("windows", on);
                  }}
                />
              </>
            ),
          },
          {
            name: tx("Theme"),
            body: () => (
              <>
                <BpThemePicker settings={settings} />
                {settings?.appearance && (
                  <>
                    <RowToggle
                      label={tx("Animate covers on focus")}
                      desc={tx("Show the static cover at rest and play the animated cover only when focused or hovered.")}
                      on={settings.appearance.animateOnHover ?? true}
                      onChange={(on) => fire("settings.set", { key: "animateOnHover", value: on })}
                    />
                    <RowToggle
                      label={tx("3D game cases (Desktop)")}
                      desc={tx("Render Desktop library covers as physical 3D game cases with a real spine on hover.")}
                      on={!!settings.appearance.cover3d}
                      onChange={(on) => fire("settings.set", { key: "cover3d", value: on })}
                    />
                  </>
                )}
              </>
            ),
          },
        ];

      case "controller": {
        const c = settings?.controller;
        const list: { name: string; body: () => ReactNode }[] = [
          {
            name: tx("Controller"),
            body: () => (
              <>
                <div className="bp-ps-pad">
                  <span className="bp-ps-pad-mark">
                    {padConnected ? <PadLogo name={padName} layout={p.padLayout} size={26} markOf={markOf} /> : <ControllerIcon kind={p.controllerKind} size={40} />}
                  </span>
                  <span className="bp-ps-copy">
                    <span className="bp-ps-label">{padConnected ? padName ?? tx("Controller") : tx("No controller connected")}</span>
                    <span className="bp-ps-desc">
                      {padConnected ? tx("Connected") : tx("Connect a DualSense, DualShock or Xbox controller with a cable or Bluetooth.")}
                    </span>
                  </span>
                </div>
                <RowToggle
                  label={tx("Test the buttons and sticks")}
                  desc={
                    p.padTesterOn
                      ? ftx("The controller only feeds the test now. To stop, hold {0} or press the Home button.", p.padLayout === "playstation" ? "○" : "B")
                      : tx("While the test is on, buttons and sticks move nothing else on the screen")
                  }
                  on={p.padTesterOn}
                  onChange={(on) => p.setPadTesterOn(on)}
                />
                {p.padTesterOn && <PadTester live={p.padLive} layout={p.padLayout} holdB={p.padHoldB} />}
                <RowChoice
                  label={tx("Button icons")}
                  desc={tx("The buttons shown at the bottom of the screen")}
                  value={p.glyphPref}
                  options={[
                    { value: "auto", label: tx("Same as the controller") },
                    { value: "playstation", label: "PlayStation" },
                    { value: "xbox", label: "Xbox" },
                  ]}
                  onChange={(v) => p.setGlyphMode(v as "auto" | PadLayout)}
                />
              </>
            ),
          },
        ];
        if (c) {
          list.push({
            name: tx("Home button"),
            body: () => (
              <>
                <RowToggle label={tx("Home button brings Hybrid Launcher back")} desc={tx("The PS or Xbox button, during a game")} on={c.homeButton} onChange={(on) => fire("settings.set", { key: "homeButton", value: on })} />
                <RowChoice
                  label={tx("Press or hold")}
                  value={c.homeTrigger}
                  disabled={!c.homeButton}
                  options={[{ value: "Press", label: t("xPress") }, { value: "Hold", label: t("xHold") }]}
                  onChange={(v) => fire("settings.set", { key: "homeTrigger", value: v })}
                />
                <RowChoice
                  label={tx("Opens on")}
                  value={c.homeOpens}
                  disabled={!c.homeButton}
                  options={[{ value: "Game", label: t("xOpensGame") }, { value: "Library", label: t("xOpensLibrary") }, { value: "Last", label: t("xOpensLast") }]}
                  onChange={(v) => fire("settings.set", { key: "homeOpens", value: v })}
                />
                <RowToggle label={tx("Press again to go back to the game")} on={c.homeGoesBack} disabled={!c.homeButton} onChange={(on) => fire("settings.set", { key: "homeGoesBack", value: on })} />
                <RowToggle label={t("xPsDirect")} on={c.homePlayStation} disabled={!c.homeButton} onChange={(on) => fire("settings.set", { key: "homePlayStation", value: on })} />
                <RowAction label={t("xGameBar")} glyph="E8A7" value={t("xGameBarBtn")} onClick={() => fire("hw.openUri", { uri: "ms-settings:gaming-gamebar" })} />
              </>
            ),
          });
        }
        return list;
      }

      case "cloud":
      {
        const c = settings?.cloud;
        if (!c) return [{ name: tx("Cloud saves"), body: () => <Note>{tx("Reading the settings…")}</Note> }];
        const setVal = (key: string, value: string | number | boolean, sub?: string) => fire("settings.set", { key, value, ...(sub !== undefined ? { sub } : {}) });
        const act = async (action: string, arg = "") => {
          setCloudBusy(true);
          try {
            const res = (await call("settings.action", { action, arg }).catch(() => null)) as { text?: string } | null;
            if (res?.text) setCloudText(res.text);
          } finally {
            setCloudBusy(false);
          }
        };
        const list: { name: string; body: () => ReactNode }[] = [
          {
            name: tx("Sync"),
            body: () => (
              <>
                <RowToggle label={t("cSync")} desc={tx("Saves go to the cloud after you play and come back before you play")} on={c.enabled} onChange={(on) => setVal("cloudEnabled", on)} />
                {c.enabled && (
                  <>
                    <RowAction
                      glyph="E895"
                      label={t("cSyncAll")}
                      desc={c.syncState ?? cloudText ?? t("cSyncAllD")}
                      disabled={!c.canSyncAll || cloudBusy}
                      onClick={() => void act("cloudSyncAll")}
                    />
                    <RowChoice
                      label={t("cKeep")}
                      desc={t("cKeepD")}
                      value={String(c.keepVersions)}
                      options={[1, 2, 3, 5, 10, 15, 20, 30].map((n) => ({ value: String(n), label: String(n) }))}
                      onChange={(v) => setVal("cloudKeep", Number(v))}
                    />
                    <RowToggle label={t("cConfig")} desc={c.configText} on={c.syncConfig} onChange={(on) => setVal("cloudSyncConfig", on)} />
                  </>
                )}
              </>
            ),
          },
        ];
        if (c.enabled) {
          list.push({
            name: "OneDrive",
            body: () => (
              <>
                <Note>{c.oneDriveText}</Note>
                {!c.oneDriveFolder ? (
                  <>
                    <RowAction glyph="E753" label={t("cSetUpOd")} disabled={cloudBusy} onClick={() => void act("oneDriveSetup")} />
                    <RowAction glyph="E72C" label={t("cCheckAgain")} disabled={cloudBusy} onClick={() => void act("refresh")} />
                  </>
                ) : (
                  <>
                    <RowToggle label={tx("Use OneDrive")} on={c.oneDriveUse} disabled={cloudBusy} onChange={(on) => setVal("cloudUse", on, "onedrive")} />
                    {c.oneDriveUse && <RowAction glyph="E838" label={t("cOpenFolder")} disabled={cloudBusy} onClick={() => void act("openCloudFolder")} />}
                  </>
                )}
              </>
            ),
          });
          list.push({
            name: "MEGA",
            body: () => (
              <>
                <Note>{c.megaText}</Note>
                {c.megaSignedIn ? (
                  <>
                    <RowToggle label={tx("Use MEGA")} on={c.megaUse} disabled={cloudBusy} onChange={(on) => setVal("cloudUse", on, "mega")} />
                    <RowAction glyph="F3B1" label={t("aSignOut")} disabled={cloudBusy} onClick={() => void act("megaSignOut")} />
                  </>
                ) : (
                  <RowAction glyph="E77B" label={t("cSignIn")} disabled={cloudBusy} onClick={() => void act("megaSignIn")} />
                )}
              </>
            ),
          });
          list.push({
            name: t("cFolder"),
            body: () => (
              <>
                <Note>{c.folderPath ?? t("cFolderD")}</Note>
                {c.folderPath && c.folderExists && (
                  <RowToggle label={tx("Use this folder")} on={c.folderUse} disabled={cloudBusy} onChange={(on) => setVal("cloudUse", on, "folder")} />
                )}
                <RowAction glyph="E8DA" label={t("cChoose")} disabled={cloudBusy} onClick={() => void act("pickCloudFolder")} />
                {c.folderPath && <RowAction glyph="E74D" label={t("aRemove")} disabled={cloudBusy} onClick={() => void act("removeCloudFolder")} />}
              </>
            ),
          });
        }
        return list;
      }

      case "system":
        return [
          {
            name: tx("System information"),
            body: () =>
              hw ? (
                <>
                  <RowInfo label={tx("PC name")} value={hw.machineName} />
                  <RowInfo label="Windows" value={hw.system.windows} />
                  {hw.gpus.map((g, i) => (
                    <RowInfo key={i} label={hw.gpus.length > 1 ? `${tx("Graphics card")} ${i + 1}` : tx("Graphics card")} value={`${g.name} · ${g.vram}`} />
                  ))}
                  {hw.gpus[0] && <RowInfo label={tx("Graphics driver")} value={hw.gpus[0].driver} />}
                  <RowInfo label={tx("Processor")} value={`${hw.cpu.name} · ${hw.cpu.cores} / ${hw.cpu.threads}`} />
                  <RowInfo label={tx("Memory")} value={`${hw.memory.used} / ${hw.memory.total}`} bar={hw.memory.ratio} />
                  <RowInfo label={tx("Motherboard")} value={hw.system.board} />
                  <RowAction label={tx("Read again")} glyph="E72C" onClick={() => fire("hw.refresh")} />
                </>
              ) : (
                <Note>{tx("Reading the hardware…")}</Note>
              ),
          },
          {
            name: tx("Storage"),
            body: () => (hw?.drives ?? []).map((d, i) => <RowInfo key={i} label={d.title} value={d.detail} bar={d.ratio} />),
          },
          ...(hw && hw.switches.hags !== null
            ? [
                {
                  name: tx("Graphics"),
                  body: () => (
                    <RowToggle
                      label={tx("Hardware-accelerated GPU scheduling")}
                      desc={tx("Windows applies it after a restart")}
                      on={!!hw.switches.hags}
                      onChange={(on) => fire("hw.setHags", { on })}
                    />
                  ),
                },
              ]
            : []),
        ];

      case "power": {
        const f = settings?.features;
        const out: { name: string; body: () => ReactNode }[] = [
          {
            name: tx("Power"),
            body: () => (
              <>
                {(caps?.sleep ?? true) && <RowAction glyph="E708" label={tx("Sleep")} desc={tx("The PC sleeps, a key or the power button wakes it")} onClick={() => setAskPower("sleep")} />}
                {caps?.hibernate && <RowAction glyph="E823" label={tx("Hibernate")} desc={tx("Saves what is open and turns the PC off")} onClick={() => setAskPower("hibernate")} />}
                <RowAction glyph="E777" label={tx("Restart the PC")} onClick={() => setAskPower("restart")} />
                <RowAction glyph="E7E8" label={tx("Turn off the PC")} onClick={() => setAskPower("shutdown")} />
                <Head>Hybrid Launcher</Head>
                <RowAction glyph="E7F4" label={tx("Exit Big Picture")} desc={tx("Back to the desktop")} onClick={() => fire("shell.power", { action: "desktop" })} />
                <RowAction glyph="E921" label={tx("Minimize Hybrid Launcher")} onClick={() => fire("shell.power", { action: "minimize" })} />
                <RowAction glyph="E711" label={tx("Quit Hybrid Launcher")} onClick={() => fire("shell.power", { action: "quit" })} />
              </>
            ),
          },
        ];
        if (f) {
          out.push({
            name: tx("Start"),
            body: () => (
              <>
                <RowChoice
                  label={tx("Start mode")}
                  value={f.startInBigPicture ? "bp" : "desktop"}
                  options={[
                    { value: "desktop", label: tx("Desktop") },
                    { value: "bp", label: "Big Picture" },
                  ]}
                  onChange={(v) => fire("settings.set", { key: "startInBigPicture", value: v === "bp" })}
                />
                <RowToggle label={tx("Start with Windows")} on={f.startWithWindows} onChange={(on) => fire("settings.set", { key: "startWithWindows", value: on })} />
                <RowToggle label={tx("Xbox Full Screen Experience")} desc={tx("Raw HID fallback and FSE shell handling on handhelds")} on={f.xboxFseMode} onChange={(on) => fire("settings.set", { key: "xboxFseMode", value: on })} />
                <RowToggle label={tx("Step aside while a game runs")} desc={tx("Big Picture comes back when the game closes")} on={f.hideWhilePlaying} onChange={(on) => fire("settings.set", { key: "hideWhilePlaying", value: on })} />
              </>
            ),
          });
        }
        if (profile && profile.profiles.length > 1) {
          out.push({
            name: tx("Profiles"),
            body: () =>
              profile.profiles.map((pr) => (
                <RowAction
                  key={pr.id}
                  icon={<span className="bp-ps-avatar">{pr.avatar ? <img src={pr.avatar} alt="" /> : pr.initials}</span>}
                  label={pr.name}
                  value={pr.active ? tx("In use") : undefined}
                  onClick={() => fire("profile.switch", { id: pr.id })}
                />
              )),
          });
        }
        return out;
      }
    }
  }, [p, cat, hw, settings, profile, soundsOn, soundVol, ownCount, popOn, popWin, caps, padConnected, padName, cloudBusy, cloudText]);

  const catInfo = CATS.find((c) => c.id === cat) ?? CATS[0];
  const powerText: Record<PcAction, { title: string; go: string }> = {
    sleep: { title: tx("Put the PC to sleep?"), go: tx("Sleep") },
    hibernate: { title: tx("Hibernate the PC?"), go: tx("Hibernate") },
    restart: { title: tx("Restart the PC?"), go: tx("Restart") },
    shutdown: { title: tx("Turn off the PC?"), go: tx("Turn off") },
  };

  return (
    <div className="bp-ps-settings">
      <div className="bp-ps-page">
        <nav className="bp-ps-rail" data-bp-zone="settings-nav" aria-label={tx("Settings")}>
          <h1 className="bp-ps-title">{tx("Settings")}</h1>
          {CATS.map((c) => (
            <button
              key={c.id}
              type="button"
              data-cat={c.id}
              aria-current={c.id === cat ? "page" : undefined}
              className={"bp-ps-cat bp-settings-cat" + (c.id === cat ? " on" : "")}
              onFocus={() => {
                if (c.id !== cat) p.setCat(c.id);
              }}
              onClick={() => {
                if (c.id !== cat) {
                  playBpSound("tab");
                  p.setCat(c.id);
                }
                window.setTimeout(() => bpEnsureFocus(BODY_FIRST), 30);
              }}
            >
              <span className="bp-ps-icon">
                {c.id === "controller" ? <ControllerIcon kind={p.controllerKind} size={26} /> : <Glyph code={c.glyph} size={22} />}
              </span>
              <span className="bp-ps-label">{c.label()}</span>
            </button>
          ))}
        </nav>
        <section className="bp-ps-body" data-bp-zone="settings-body" key={cat} aria-label={catInfo.label()}>
          <h2 className="bp-ps-cat-title">{catInfo.label()}</h2>
          {sections.map((sec, i) => (
            <div key={sec.name + i} className="bp-ps-group">
              {(sections.length > 1 || sec.name !== catInfo.label()) && <Head>{sec.name}</Head>}
              {sec.body()}
            </div>
          ))}
        </section>
      </div>

      {p.confirmMode && (
        <PsDialog
          title={tx("Keep this display mode?")}
          text={
            <>
              {p.confirmMode.wanted.w} × {p.confirmMode.wanted.h} · {p.confirmMode.wanted.hz} Hz
              <br />
              {tx("Going back in")} {p.confirmMode.seconds} s
            </>
          }
          actions={[
            { label: tx("Keep"), primary: true, run: () => p.setConfirmMode(null) },
            {
              label: tx("Go back"),
              run: () => {
                const c = p.confirmMode!;
                fire("hw.revertMode", { gdi: c.gdi, ...c.before });
                p.setConfirmMode(null);
              },
            },
          ]}
        />
      )}

      {askPower && (
        <PsDialog
          title={powerText[askPower].title}
          focusLast
          text={askPower === "sleep" || askPower === "hibernate" ? undefined : tx("Programs that are open will close. Save your games first.")}
          actions={[
            { label: powerText[askPower].go, primary: true, run: () => runPower(askPower) },
            { label: tx("Cancel"), run: () => setAskPower(null) },
          ]}
        />
      )}
    </div>
  );
}

/** The controller drawn from above: every button lights while pressed, the sticks move, the triggers fill. */
function PadTester({ live, layout, holdB }: { live: BpPadStateSnapshot; layout: PadLayout; holdB: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wrapRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  const ps = layout === "playstation";
  const on = (k: string) => live.pressed.includes(k);
  const face: Record<string, string> = ps ? { Y: "△", X: "□", B: "○", A: "✕" } : { Y: "Y", X: "X", B: "B", A: "A" };
  const key = (k: string, label: string, cls = "") => (
    <span key={k} className={"bp-pt-key " + cls + (on(k) ? " hit" : "")}>{label}</span>
  );
  const stick = (label: string, x: number, y: number, pressed: boolean) => {
    const px = Math.max(-1, Math.min(1, x)) * 34;
    const py = Math.max(-1, Math.min(1, -y)) * 34;
    return (
      <div className="bp-pt-stick-wrap">
        <div className={"bp-pt-stick" + (pressed ? " hit" : "")}>
          <span className="bp-pt-stick-dot" style={{ transform: `translate(${px}px, ${py}px)` }} />
        </div>
        <span className="bp-pt-cap">{label}</span>
      </div>
    );
  };
  const trigger = (label: string, v: number) => (
    <div className="bp-pt-trigger">
      <span className="bp-pt-cap">{label}</span>
      <span className="bp-pt-tbar"><span style={{ width: `${Math.round(v * 100)}%` }} /></span>
      <span className="bp-pt-num">{Math.round(v * 100)}%</span>
    </div>
  );
  return (
    <div ref={wrapRef} className="bp-ps-tester" aria-live="off">
      <div className="bp-pt-top">
        {trigger(ps ? "L2" : "LT", live.lt)}
        {key("LB", ps ? "L1" : "LB", "wide")}
        <span className="bp-pt-mid">
          {key("View", ps ? "Create" : "View", "pill")}
          {key("Menu", ps ? "Options" : "Menu", "pill")}
        </span>
        {key("RB", ps ? "R1" : "RB", "wide")}
        {trigger(ps ? "R2" : "RT", live.rt)}
      </div>
      <div className="bp-pt-body">
        <div className="bp-pt-cross">
          {key("Up", "▲", "n")}
          {key("Left", "◀", "w")}
          {key("Right", "▶", "e")}
          {key("Down", "▼", "s")}
        </div>
        {stick(ps ? "L3" : "LS", live.lx, live.ly, on("L3"))}
        {stick(ps ? "R3" : "RS", live.rx, live.ry, on("R3"))}
        <div className="bp-pt-cross face">
          {key("Y", face.Y, "n y")}
          {key("X", face.X, "w x")}
          {key("B", face.B, "e b")}
          {key("A", face.A, "s a")}
        </div>
      </div>
      <div className={"bp-pt-hold" + (holdB > 0 ? " on" : "")}>
        <span className="bp-pt-hold-bar"><span style={{ width: `${Math.round(holdB * 100)}%` }} /></span>
        <span>{ftx("Hold {0} to stop the test", face.B)}</span>
      </div>
    </div>
  );
}
