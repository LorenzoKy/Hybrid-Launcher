// Big Picture's Settings, laid out as the PS5's: no cards, everything on the background.
// - The first screen: a large light title and one centred column of categories (icon and name), a thin line between them.
// - A category: its title, the list of its sections on the left in grey (the open one white), and on the right full-width
//   rows: the name on the left, the value in grey on the right (a choice opens its list over the row), a switch for on/off.
// - The row in focus is outlined in white with a soft lighter fill.
// B goes back: from the rows to the sections, from the sections to the first screen (backRef, called by BigPicture).
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import "./bp-settings.css";
import { call, fire, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { t, tx } from "../strings";
import { Combo } from "../components/Flyout";
import { BP_SOUND_KINDS, getBpSoundVolume, isBpSoundEnabled, playBpSound, setBpSoundEnabled, setBpSoundVolume, type BpSoundKind } from "./bpAudio";
import { bpEnsureFocus, type BpPadStateSnapshot } from "./bpPad";
import { BpThemePicker } from "./BpThemePicker";
import { ControllerIcon, PadLogo, type ControllerVisualKind, type PadLayout } from "./GamepadGlyphs";

export type SettingsCat = "display" | "sound" | "controller" | "cloud" | "system" | "power";

export interface ConfirmModeState {
  gdi: string;
  before: { w: number; h: number; hz: number };
  wanted: { w: number; h: number; hz: number };
  seconds: number;
}

const CATS: { id: SettingsCat; glyph: string; label: () => string }[] = [
  { id: "display", glyph: "E7F4", label: () => tx("Screen and video") },
  { id: "sound", glyph: "E767", label: () => tx("Sound and theme") },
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
  qamOpen: () => tx("Open Quick access"),
  qamClose: () => tx("Close Quick access"),
  launch: () => tx("Start a game"),
  enter: () => tx("Start Big Picture"),
  exit: () => tx("Leave Big Picture"),
  error: () => tx("Not possible"),
};

const markOf = (st: string, sz: number) => <StoreMark store={st} size={sz} color="#fff" />;

export type PcAction = "sleep" | "hibernate" | "restart" | "shutdown";

let pendingPower: PcAction | null = null;

/** Asks for a PC power action from elsewhere (Quick access): Settings → Power opens with the question on screen. */
export function requestBpPower(a: PcAction): void {
  pendingPower = a;
  window.dispatchEvent(new Event("bp-ask-power"));
}

/* ---------- Rows ---------- */

function Copy({ label, desc }: { label: ReactNode; desc?: ReactNode }) {
  return (
    <span className="bp-ps-copy">
      <span className="bp-ps-label">{label}</span>
      {desc && <span className="bp-ps-desc">{desc}</span>}
    </span>
  );
}

function RowToggle(p: { label: ReactNode; desc?: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={p.on}
      aria-pressed={p.on}
      disabled={p.disabled}
      className={"bp-ps-row" + (p.on ? " on" : "")}
      onClick={() => p.onChange(!p.on)}
    >
      <Copy label={p.label} desc={p.desc} />
      <span className="bp-switch" aria-hidden />
    </button>
  );
}

function RowChoice(p: {
  label: ReactNode;
  desc?: ReactNode;
  value: string | number | null | undefined;
  options: { value: string; label: string }[];
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className={"bp-ps-row bp-ps-choice" + (p.disabled ? " is-disabled" : "")}>
      <Copy label={p.label} desc={p.desc} />
      <Combo
        size="large"
        variant="row"
        className="bp-ps-combo"
        title={typeof p.label === "string" ? p.label : undefined}
        value={p.value}
        disabled={p.disabled}
        options={p.options}
        onChange={p.onChange}
      />
    </div>
  );
}

function RowAction(p: { label: ReactNode; desc?: ReactNode; value?: ReactNode; glyph?: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; quiet?: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={p.disabled} data-bp-quiet={p.quiet ? "1" : undefined} className={"bp-ps-row bp-ps-action" + (p.danger ? " danger" : "")} onClick={p.onClick}>
      {(p.icon || p.glyph) && <span className="bp-ps-icon">{p.icon ?? <Glyph code={p.glyph!} size={24} />}</span>}
      <Copy label={p.label} desc={p.desc} />
      {p.value !== undefined && <span className="bp-ps-value">{p.value}</span>}
    </button>
  );
}

function RowInfo({ label, value, bar }: { label: ReactNode; value: ReactNode; bar?: number }) {
  return (
    <div className="bp-ps-row bp-ps-info">
      <Copy label={label} />
      <span className="bp-ps-value">
        {value}
        {bar !== undefined && (
          <span className="bp-ps-bar" aria-hidden>
            <span style={{ width: `${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%` }} />
          </span>
        )}
      </span>
    </div>
  );
}

function Head({ children }: { children: ReactNode }) {
  return <div className="bp-ps-head">{children}</div>;
}

function Note({ children }: { children: ReactNode }) {
  return <p className="bp-ps-note">{children}</p>;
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
  return (
    <div className="bp-modal-backdrop bp-ps-dialog-veil">
      <div ref={ref} className="bp-modal bp-ps-dialog" role="dialog" aria-label={p.title}>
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
    </div>
  );
}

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
}) {
  const shell = useStore((s) => s.shell);
  const hw = useStore((s) => s.hardware);
  const settings = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const [section, setSection] = useState(0);
  const [soundsOn, setSoundsOn] = useState(() => isBpSoundEnabled());
  const [soundVol, setSoundVol] = useState(() => getBpSoundVolume());
  const [askPower, setAskPower] = useState<PcAction | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudText, setCloudText] = useState<string | null>(null);
  const [caps, setCaps] = useState<{ sleep: boolean; hibernate: boolean } | null>(null);
  const lastCat = useRef<SettingsCat | null>(null);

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
    if (p.cat === "power" && !caps) {
      call<{ sleep: boolean; hibernate: boolean }>("shell.powerCaps")
        .then((c) => setCaps(c ?? { sleep: true, hibernate: false }))
        .catch(() => setCaps({ sleep: true, hibernate: false }));
    }
  }, [p.cat, caps]);

  // Opening a category starts at its first section with the focus on it; closing one puts the focus back on its line.
  useEffect(() => {
    setSection(0);
    if (p.cat) {
      lastCat.current = p.cat;
      window.setTimeout(() => bpEnsureFocus(".bp-ps-sec.on, .bp-ps-body .bp-ps-row:not(.bp-ps-info):not(.bp-ps-choice), .bp-ps-body .bp-ps-combo"), 50);
    } else if (lastCat.current) {
      const c = lastCat.current;
      window.setTimeout(() => bpEnsureFocus(`.bp-ps-cat[data-cat="${c}"]`), 50);
    }
  }, [p.cat]);

  // B: a dialog closes, then a category goes back to the first screen.
  useEffect(() => {
    p.backRef.current = () => {
      if (askPower) {
        setAskPower(null);
        return true;
      }
      if (p.confirmMode) return true; // the display mode question waits for an answer (or its countdown)
      if (p.cat) {
        p.setCat(null);
        return true;
      }
      return false;
    };
    return () => {
      p.backRef.current = null;
    };
  });

  const runPower = (a: PcAction) => {
    setAskPower(null);
    playBpSound("select");
    void call("shell.pcPower", { action: a });
  };

  const sections = useMemo<{ name: string; body: () => ReactNode }[]>(() => {
    if (!p.cat) return [];
    switch (p.cat) {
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
                  <RowToggle label="HDR" desc={tx("Windows HDR on this screen")} on={d.hdrOn} onChange={(on) => void call("hw.setHdr", { gdi: d.gdi, on })} />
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
        if (hw?.switches.nightLight !== null && hw?.switches.nightLight !== undefined) {
          out.push({
            name: tx("Night light"),
            body: () => (
              <>
                <RowToggle
                  label={tx("Night light")}
                  desc={tx("Warmer colours that are easier on the eyes at night (Windows Night light)")}
                  on={!!hw.switches.nightLight}
                  onChange={(on) => fire("hw.setNightLight", { on })}
                />
              </>
            ),
          });
        }
        if (out.length === 0) out.push({ name: tx("Screen"), body: () => <Note>{tx("Reading the screens…")}</Note> });
        return out;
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
                <Head>{tx("Hear each sound")}</Head>
                {BP_SOUND_KINDS.map((k) => (
                  <RowAction key={k} quiet label={SOUND_NAMES[k]()} glyph="E768" disabled={!soundsOn} onClick={() => playBpSound(k)} />
                ))}
              </>
            ),
          },
          { name: tx("Theme"), body: () => <BpThemePicker settings={settings} /> },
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
                <RowAction
                  label={p.padTesterOn ? tx("Stop the test") : tx("Test the buttons and sticks")}
                  glyph="E7FC"
                  value={p.padTesterOn ? tx("On") : undefined}
                  onClick={() => p.setPadTesterOn(!p.padTesterOn)}
                />
                {p.padTesterOn && <PadTester live={p.padLive} />}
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
            const res = (await call("settings.action", { action, arg })) as { text?: string } | null;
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
                <RowToggle label={tx("Start in Big Picture")} on={f.startInBigPicture} onChange={(on) => fire("settings.set", { key: "startInBigPicture", value: on })} />
                <RowToggle label={tx("Start with Windows")} on={f.startWithWindows} onChange={(on) => fire("settings.set", { key: "startWithWindows", value: on })} />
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
  }, [p, hw, settings, profile, soundsOn, soundVol, caps, padConnected, padName, cloudBusy, cloudText]);

  const sec = sections[Math.min(section, Math.max(0, sections.length - 1))];
  const catInfo = CATS.find((c) => c.id === p.cat);
  const powerText: Record<PcAction, { title: string; go: string }> = {
    sleep: { title: tx("Put the PC to sleep?"), go: tx("Sleep") },
    hibernate: { title: tx("Hibernate the PC?"), go: tx("Hibernate") },
    restart: { title: tx("Restart the PC?"), go: tx("Restart") },
    shutdown: { title: tx("Turn off the PC?"), go: tx("Turn off") },
  };

  return (
    <div className="bp-ps-settings">
      {!p.cat || !catInfo ? (
        <>
          <h1 className="bp-ps-title">{tx("Settings")}</h1>
          <div className="bp-ps-root" data-bp-zone="settings-root">
            {CATS.map((c) => (
              <button
                key={c.id}
                type="button"
                data-cat={c.id}
                className="bp-ps-row bp-ps-cat"
                onClick={() => {
                  playBpSound("select");
                  p.setCat(c.id);
                }}
              >
                <span className="bp-ps-icon">
                  {c.id === "controller" ? <ControllerIcon kind={p.controllerKind} size={26} /> : <Glyph code={c.glyph} size={24} />}
                </span>
                <span className="bp-ps-label">{c.label()}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h1 className="bp-ps-title">{catInfo.label()}</h1>
          <div className={"bp-ps-page" + (sections.length > 1 ? "" : " single")}>
            {sections.length > 1 && (
              <nav className="bp-ps-secs" data-bp-zone="settings-nav">
                {sections.map((s, i) => (
                  <button
                    key={s.name + i}
                    type="button"
                    className={"bp-ps-sec" + (i === section ? " on" : "")}
                    onFocus={() => {
                      if (i !== section) setSection(i);
                    }}
                    onClick={() => {
                      setSection(i);
                      window.setTimeout(() => bpEnsureFocus(".bp-ps-body .bp-ps-row:not(.bp-ps-info), .bp-ps-body .bp-ps-combo, .bp-ps-body button"), 30);
                    }}
                  >
                    {s.name}
                  </button>
                ))}
              </nav>
            )}
            <section className="bp-ps-body" data-bp-zone="settings-body" key={p.cat + ":" + section}>
              {sec?.body()}
            </section>
          </div>
        </>
      )}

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

function PadTester({ live }: { live: BpPadStateSnapshot }) {
  const stick = (label: string, x: number, y: number, pressed: boolean) => {
    const px = Math.max(-1, Math.min(1, x)) * 28;
    const py = Math.max(-1, Math.min(1, -y)) * 28;
    return (
      <div className="bp-stick-wrap">
        <div className={"bp-stick-pad" + (pressed ? " hit" : "")}>
          <div className="bp-stick-dot" style={{ transform: `translate(${px}px, ${py}px)` }} />
        </div>
        <div className="bp-ps-desc">{label}</div>
      </div>
    );
  };
  return (
    <div className="bp-ps-tester">
      <div className="bp-sticks">
        {stick(tx("Left Stick"), live.lx, live.ly, live.pressed.includes("L3"))}
        {stick(tx("Right Stick"), live.rx, live.ry, live.pressed.includes("R3"))}
      </div>
      <div className="bp-triggers">
        <div>
          <div className="bp-ps-desc">L2 / LT {Math.round(live.lt * 100)}%</div>
          <div className="bp-ps-bar"><span style={{ width: `${Math.round(live.lt * 100)}%` }} /></div>
        </div>
        <div>
          <div className="bp-ps-desc">R2 / RT {Math.round(live.rt * 100)}%</div>
          <div className="bp-ps-bar"><span style={{ width: `${Math.round(live.rt * 100)}%` }} /></div>
        </div>
      </div>
      <div className="bp-btn-viz">
        {["Up", "Down", "Left", "Right", "A", "B", "X", "Y", "LB", "RB", "View", "Menu", "L3", "R3"].map((k) => (
          <span key={k} className={"bp-viz-key" + (live.pressed.includes(k) ? " hit" : "")}>{k}</span>
        ))}
      </div>
    </div>
  );
}
