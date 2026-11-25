import { useEffect, useRef, useState } from "react";
import { call, fire, useStore } from "../bridge";
import { Glyph } from "../icons";
import { ftx, t, tx, useTx } from "../strings";
import type { FriendsData } from "../types";
import { requestBpPower } from "./BpSettings";
import { isBpSoundEnabled, playBpSound, setBpSoundEnabled } from "./bpAudio";
import { BpThemePicker } from "./BpThemePicker";
import { bpFocusElement } from "./bpPad";
import { ControllerIcon, detectControllerKind, PadLogo, type PadLayout } from "./GamepadGlyphs";
import { StoreMark } from "../icons";

export type QamTab = "notifications" | "friends" | "quick" | "theme" | "system" | "power";

export const QAM_TABS: { id: QamTab; label: string; short: string; glyph: string }[] = [
  { id: "notifications", get label() { return tx("Alerts"); }, get short() { return tx("Alerts"); }, glyph: "EA8F" },
  { id: "friends", get label() { return tx("Friends"); }, get short() { return tx("Friends"); }, glyph: "E716" },
  { id: "quick", get label() { return tx("Display"); }, get short() { return tx("Quick"); }, glyph: "E771" },
  { id: "theme", get label() { return tx("Theme and colours"); }, get short() { return tx("Theme"); }, glyph: "E790" },
  { id: "system", get label() { return tx("System"); }, get short() { return tx("System"); }, glyph: "E950" },
  { id: "power", get label() { return tx("Power"); }, get short() { return tx("Power"); }, glyph: "E7E8" },
];

export function QuickAccessMenu({
  open,
  tab,
  onTabChange,
  onClose,
  onOpenSettings,
  padLayout,
  glyphPref,
  onGlyphPrefChange,
  padName,
}: {
  open: boolean;
  tab: QamTab;
  onTabChange: (t: QamTab) => void;
  onClose: () => void;
  onOpenSettings: (section?: string) => void;
  padLayout: PadLayout;
  glyphPref: "auto" | PadLayout;
  onGlyphPrefChange: (v: "auto" | PadLayout) => void;
  padName?: string;
}) {
  useTx();
  const shell = useStore((s) => s.shell);
  const hw = useStore((s) => s.hardware);
  const profile = useStore((s) => s.profile);
  const settings = useStore((s) => s.settings);
  const [friends, setFriends] = useState<FriendsData | null>(null);
  const [soundsOn, setSoundsOn] = useState(() => isBpSoundEnabled());
  const [confirmMode, setConfirmMode] = useState<{
    gdi: string;
    before: { w: number; h: number; hz: number };
    wanted: { w: number; h: number; hz: number };
    seconds: number;
  } | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!open) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setSoundsOn(isBpSoundEnabled());
    fire("hw.refresh");
    if (shell?.sidebar.friendsVisible) {
      call<FriendsData>("friends.load").then((d) => { if (d) setFriends(d); }).catch(() => {});
    }
    const id = window.setTimeout(() => {
      const first = drawerRef.current?.querySelector<HTMLElement>(
        ".bp-qam-body button:not([disabled]), .bp-qam-body input:not([disabled]), .bp-qam-tab.on",
      );
      if (first) bpFocusElement(first, "auto");
    }, 60);
    return () => window.clearTimeout(id);
  }, [open, tab, shell?.sidebar.friendsVisible]);

  useEffect(() => {
    if (!confirmMode) return;
    if (confirmMode.seconds <= 0) {
      fire("hw.revertMode", { gdi: confirmMode.gdi, ...confirmMode.before });
      setConfirmMode(null);
      return;
    }
    const id = window.setTimeout(() => setConfirmMode((c) => (c ? { ...c, seconds: c.seconds - 1 } : null)), 1000);
    return () => window.clearTimeout(id);
  }, [confirmMode]);

  if (!open) return null;

  const title = shell?.title;
  const inbox = title?.inbox ?? [];
  const unread = title?.unread ?? 0;
  const primaryDisplay = hw?.displays.find((d) => d.primary) ?? hw?.displays[0];
  const padConnected = shell?.system?.gamepad.connected ?? false;
  const detectedPadName = padName || shell?.system?.gamepad.names[0];
  const controllerKind = detectControllerKind(detectedPadName, padLayout);
  const controllerLabel = detectedPadName
    ? (/dualsense\s*edge/i.test(detectedPadName)
        ? "DualSense Edge"
        : /dualsense/i.test(detectedPadName)
          ? "DualSense"
          : /dualshock/i.test(detectedPadName)
            ? "DualShock"
            : /xbox/i.test(detectedPadName)
              ? tx("Xbox controller")
              : detectedPadName.slice(0, 18))
    : padLayout === "playstation"
      ? "PlayStation"
      : "Xbox / XInput";
  const power = shell?.system?.power;
  // The date in the app's language (Settings → Language), not the system's: "auto" follows Windows.
  const appLang = settings?.appearance.language;
  const dateLocale = appLang && appLang !== "auto" ? appLang : [];

  const setDisplayMode = async (w: number, h: number, hz: number) => {
    if (!primaryDisplay) return;
    const before = { w: primaryDisplay.currentW, h: primaryDisplay.currentH, hz: primaryDisplay.currentHz };
    const res = await call<{ ok?: boolean }>("hw.setMode", { gdi: primaryDisplay.gdi, w, h, hz }).catch(() => null);
    if (res?.ok) setConfirmMode({ gdi: primaryDisplay.gdi, before, wanted: { w, h, hz }, seconds: 15 });
  };

  return (
    <div
      className="bp-qam-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside ref={drawerRef} className="bp-qam" aria-label={tx("Control Center")}>
        <div className="bp-qam-head" data-bp-zone="qam-head">
          <div className="bp-qam-title">
            <span className="bp-qam-title-dot" aria-hidden />
            <span>{tx("Control Center")}</span>
          </div>
          <button type="button" className="bp-icon-btn" onClick={onClose} title={t("close")} aria-label={t("close")}>
            <Glyph code="E8BB" size={14} />
          </button>
        </div>

        {/* What a glance from the sofa wants: the time, the controller, the screen, the machine. */}
        <div className="bp-qam-status">
          <div className="bp-qam-status-top">
            <div className="bp-qam-time">
              <div className="bp-qam-clock">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
              <div className="bp-qam-date">{now.toLocaleDateString(dateLocale, { weekday: "long", day: "numeric", month: "long" })}</div>
            </div>
            <div className="bp-qam-pad">
              {padConnected ? (
                <PadLogo name={detectedPadName} layout={padLayout} size={22} markOf={(st, sz) => <StoreMark store={st} size={sz} color="#fff" />} />
              ) : (
                <span className="muted">{tx("No controller")}</span>
              )}
              {power?.hasBattery && (
                <span className="bp-qam-batt">
                  <Glyph code={power.charging ? "E83E" : "E854"} size={15} />
                  <span>{power.percent}%</span>
                </span>
              )}
            </div>
          </div>
          <div className="bp-qam-facts">
            {primaryDisplay && (
              <div className="bp-qam-fact">
                <Glyph code="E7F4" size={18} />
                <div className="bp-qam-fact-copy">
                  <div className="bp-qam-fact-val">{primaryDisplay.currentW}×{primaryDisplay.currentH} · {primaryDisplay.currentHz} Hz</div>
                  <div className="bp-qam-fact-lbl">{primaryDisplay.hdrSupported ? (primaryDisplay.hdrOn ? tx("HDR on") : tx("HDR off")) : tx("Display")}</div>
                </div>
              </div>
            )}
            {hw?.gpus[0] && (
              <div className="bp-qam-fact">
                <Glyph code="E950" size={18} />
                <div className="bp-qam-fact-copy">
                  <div className="bp-qam-fact-val ellipsis">{hw.gpus[0].name.replace(/^(NVIDIA|AMD|Intel\(R\))\s+/i, "")}</div>
                  <div className="bp-qam-fact-lbl">{hw.gpus[0].vram}</div>
                </div>
              </div>
            )}
            {hw && (
              <div className="bp-qam-fact">
                <Glyph code="E964" size={18} />
                <div className="bp-qam-fact-copy">
                  <div className="bp-qam-fact-val">{Math.round(hw.memory.ratio * 100)}%</div>
                  <div className="bp-qam-fact-lbl">{ftx("Memory used of {0}", hw.memory.total)}</div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="bp-qam-tabs" role="tablist" data-bp-zone="qam-tabs" data-bp-flow="row" data-bp-wrap="1">
          {QAM_TABS.map((qt) => {
            const active = qt.id === tab;
            return (
              <button
                key={qt.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-bp-active={active ? "true" : undefined}
                className={"bp-qam-tab" + (active ? " on" : "")}
                onClick={() => {
                  playBpSound("tab");
                  onTabChange(qt.id);
                }}
                title={qt.label}
              >
                <Glyph code={qt.glyph} size={21} />
                <span className="bp-qam-tab-lbl">{qt.short}</span>
                {qt.id === "notifications" && unread > 0 && <span className="bp-qam-badge">{unread > 9 ? "9+" : unread}</span>}
                {qt.id === "friends" && (shell?.sidebar.friendsOnline ?? 0) > 0 && (
                  <span className="bp-qam-badge good">{shell?.sidebar.friendsOnline}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="bp-qam-body" data-bp-zone="qam-body">
          {tab === "notifications" && (
            <div className="bp-qam-sec">
              <div className="bp-qam-sec-head">
                <span>{t("notifications")}</span>
                {inbox.length > 0 && (
                  <div className="row" style={{ gap: 6 }}>
                    <button type="button" className="bp-chip-btn" disabled={unread === 0} onClick={() => fire("shell.inbox", { action: "readAll" })}>
                      {t("markAllRead")}
                    </button>
                    <button type="button" className="bp-chip-btn" onClick={() => fire("shell.inbox", { action: "clear" })}>
                      {t("clear")}
                    </button>
                  </div>
                )}
              </div>
              {inbox.length === 0 ? (
                <div className="bp-qam-empty">
                  <Glyph code="EA8F" size={26} />
                  <div>{t("caughtUp")}</div>
                  <div className="muted small">{t("caughtUpBody")}</div>
                </div>
              ) : (
                <div className="bp-qam-list">
                  {inbox.slice(0, 25).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={"bp-qam-item" + (item.read ? "" : " unread")}
                      onClick={() => {
                        if (item.clickable) {
                          onClose();
                          fire("shell.bigPicture", { on: false });
                          fire("shell.inbox", { action: "open", key: item.key });
                        }
                      }}
                    >
                      <span className="bp-qam-item-ic" style={{ color: item.color }}>
                        <Glyph code={item.glyph.charCodeAt(0).toString(16)} size={18} />
                      </span>
                      <div className="bp-qam-item-copy">
                        <div className="bp-qam-item-title">{item.title}</div>
                        {item.text && <div className="bp-qam-item-sub">{item.text}</div>}
                        <div className="bp-qam-item-meta">{item.kindName} · {item.when}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "friends" && (
            <div className="bp-qam-sec">
              <div className="bp-qam-sec-head">
                <span>{tx("Steam Friends")}</span>
                <button
                  type="button"
                  className="bp-chip-btn"
                  onClick={() => {
                    call<FriendsData>("friends.load").then((d) => { if (d) setFriends(d); }).catch(() => {});
                  }}
                >
                  {t("refresh")}
                </button>
              </div>
              {!shell?.sidebar.friendsVisible ? (
                <div className="bp-qam-empty">
                  <Glyph code="E716" size={26} />
                  <div>{tx("Steam is not signed in")}</div>
                  <div className="muted small">{tx("Sign in to Steam in Settings to see online friends.")}</div>
                </div>
              ) : !friends ? (
                <div className="bp-qam-empty"><div className="spinner" /></div>
              ) : friends.error ? (
                <div className="bp-qam-empty"><div>{friends.error}</div></div>
              ) : (
                <div className="bp-qam-list">
                  {friends.groups.map((g) => (
                    <div key={g.label} className="bp-qam-group">
                      <div className="bp-qam-group-lbl">{g.label} ({g.items.length})</div>
                      {g.items.slice(0, 18).map((fr) => (
                        <button
                          key={fr.steamId}
                          type="button"
                          className="bp-qam-item"
                          onClick={() => fire("friends.open", { url: fr.profileUrl })}
                        >
                          <div className={"bp-friend-av" + (fr.inGame ? " ingame" : fr.online ? " online" : "")}>
                            {fr.avatar ? <img src={fr.avatar} alt="" /> : <span>{fr.name.slice(0, 1).toUpperCase()}</span>}
                          </div>
                          <div className="bp-qam-item-copy">
                            <div className="bp-qam-item-title">{fr.name}</div>
                            <div className={"bp-qam-item-sub" + (fr.inGame ? " ingame" : "")}>
                              {fr.playingName ? `In game: ${fr.playingName}` : fr.detail}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "quick" && (
            <div className="bp-qam-sec">
              <div className="bp-qam-sec-head">
                <span>{tx("Switches")}</span>
                <button type="button" className="bp-chip-btn" onClick={() => { onClose(); onOpenSettings("display"); }}>
                  {tx("All display settings")}
                </button>
              </div>

              {confirmMode && (
                <div className="bp-qam-alert">
                  <div>Keep {confirmMode.wanted.w}×{confirmMode.wanted.h} @ {confirmMode.wanted.hz}Hz? ({confirmMode.seconds}s)</div>
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button type="button" className="bp-chip-btn primary" onClick={() => setConfirmMode(null)}>{tx("Keep")}</button>
                    <button
                      type="button"
                      className="bp-chip-btn"
                      onClick={() => {
                        fire("hw.revertMode", { gdi: confirmMode.gdi, ...confirmMode.before });
                        setConfirmMode(null);
                      }}
                    >
                      {tx("Revert")}
                    </button>
                  </div>
                </div>
              )}

              {/* Tactile 2x2 Frosted Quick Tiles */}
              <div className="bp-qam-quick-grid">
                {primaryDisplay?.hdrSupported && (
                  <button
                    type="button"
                    aria-pressed={primaryDisplay.hdrOn}
                    className={"bp-qam-tile" + (primaryDisplay.hdrOn ? " on" : "")}
                    onClick={() => {
                      playBpSound("select");
                      void call("hw.setHdr", { gdi: primaryDisplay.gdi, on: !primaryDisplay.hdrOn });
                    }}
                  >
                    <div className="bp-qam-tile-top">
                      <Glyph code="E7F4" size={22} />
                      <span className="bp-switch" aria-hidden />
                    </div>
                    <div className="bp-qam-tile-lbl">{tx("Windows HDR")}</div>
                    <div className="bp-qam-tile-sub">{primaryDisplay.hdrOn ? tx("On") : tx("Off")}</div>
                  </button>
                )}

                {hw?.switches.nightLight !== null && hw?.switches.nightLight !== undefined && (
                  <button
                    type="button"
                    aria-pressed={hw.switches.nightLight}
                    className={"bp-qam-tile" + (hw.switches.nightLight ? " on" : "")}
                    onClick={() => {
                      playBpSound("select");
                      fire("hw.setNightLight", { on: !hw.switches.nightLight });
                    }}
                  >
                    <div className="bp-qam-tile-top">
                      <Glyph code="E708" size={22} />
                      <span className="bp-switch" aria-hidden />
                    </div>
                    <div className="bp-qam-tile-lbl">{tx("Night Light")}</div>
                    <div className="bp-qam-tile-sub">{hw.switches.nightLight ? tx("On") : tx("Off")}</div>
                  </button>
                )}

                <button
                  type="button"
                  aria-pressed={soundsOn}
                  className={"bp-qam-tile" + (soundsOn ? " on" : "")}
                  onClick={() => {
                    const next = !soundsOn;
                    setSoundsOn(next);
                    setBpSoundEnabled(next);
                    if (next) playBpSound("select");
                  }}
                >
                  <div className="bp-qam-tile-top">
                    <Glyph code="E767" size={22} />
                    <span className="bp-switch" aria-hidden />
                  </div>
                  <div className="bp-qam-tile-lbl">{tx("Sounds")}</div>
                  <div className="bp-qam-tile-sub">{soundsOn ? tx("On") : tx("Muted")}</div>
                </button>

                <button
                  type="button"
                  className="bp-qam-tile"
                  onClick={() => {
                    onClose();
                    window.dispatchEvent(new Event("bp-open-help"));
                  }}
                >
                  <div className="bp-qam-tile-top">
                    <ControllerIcon kind={controllerKind} size={28} />
                    <Glyph code="E76C" size={14} />
                  </div>
                  <div className="bp-qam-tile-lbl">{tx("Shortcuts")}</div>
                  <div className="bp-qam-tile-sub">{tx("Button guide (R3)")}</div>
                </button>
              </div>

              {primaryDisplay && (
                <div className="bp-qam-card">
                  <div className="row between" style={{ gap: 8 }}>
                    <div className="bp-qam-card-title ellipsis">{primaryDisplay.name}</div>
                    <span className="bp-viz-badge">{primaryDisplay.currentW}×{primaryDisplay.currentH} · {primaryDisplay.currentHz}Hz</span>
                  </div>

                  {primaryDisplay.brightnessReady && primaryDisplay.brightness !== null && (
                    <label className="bp-qam-slider">
                      <div className="row between">
                        <span>{tx("Brightness")}</span>
                        <span className="muted small" style={{ fontVariantNumeric: "tabular-nums" }}>{primaryDisplay.brightness}%</span>
                      </div>
                      <input
                        className="bp-range"
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        defaultValue={primaryDisplay.brightness}
                        onChange={(e) => fire("hw.setBrightness", { gdi: primaryDisplay.gdi, value: Number(e.target.value) })}
                      />
                    </label>
                  )}

                  {primaryDisplay.modes.length > 0 && (
                    <div className="bp-qam-subblock">
                      <div className="muted small" style={{ marginBottom: 6 }}>{tx("Refresh Rate")}</div>
                      <div className="bp-chip-row">
                        {(primaryDisplay.modes.find((m) => m.w === primaryDisplay.currentW && m.h === primaryDisplay.currentH)?.rates ?? [])
                          .slice(0, 8)
                          .map((hz) => (
                            <button
                              key={hz}
                              type="button"
                              className={"bp-chip-btn" + (hz === primaryDisplay.currentHz ? " primary" : "")}
                              onClick={() => void setDisplayMode(primaryDisplay.currentW, primaryDisplay.currentH, hz)}
                            >
                              {hz} Hz
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="bp-qam-card">
                <div className="row between" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <ControllerIcon kind={controllerKind} size={22} />
                    <div className="bp-qam-card-title">{tx("Button Prompts")}</div>
                  </div>
                  <span className="muted small">{controllerLabel}</span>
                </div>
                <div className="bp-chip-row" style={{ marginTop: 4 }}>
                  {(["auto", "xbox", "playstation"] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={"bp-chip-btn" + (glyphPref === opt ? " primary" : "")}
                      onClick={() => {
                        playBpSound("tab");
                        onGlyphPrefChange(opt);
                      }}
                    >
                      {opt === "auto" ? "Auto" : opt === "xbox" ? "Xbox" : "PlayStation"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "theme" && (
            <div className="bp-qam-sec">
              <div className="bp-qam-sec-head">
                <span>{t("xLookH")} &amp; {t("myColours")}</span>
                <button type="button" className="bp-chip-btn" onClick={() => { onClose(); onOpenSettings("appearance"); }}>
                  {tx("All appearance settings")}
                </button>
              </div>

              <BpThemePicker settings={settings} compact />
            </div>
          )}

          {tab === "system" && (
            <div className="bp-qam-sec">
              <div className="bp-qam-sec-head">
                <span>{tx("System")}</span>
                <button type="button" className="bp-chip-btn" onClick={() => fire("hw.refresh")}>{t("refresh")}</button>
              </div>
              {!hw ? (
                <div className="bp-qam-empty"><div className="spinner" /></div>
              ) : (
                <>
                  <div className="bp-qam-card">
                    <div className="bp-qam-card-title">{tx("GPU & Driver")}</div>
                    {hw.gpus.map((g, i) => (
                      <div key={i}>
                        <div style={{ fontWeight: 600 }}>{g.name}</div>
                        <div className="muted small">{g.vram} · Driver {g.driver}</div>
                      </div>
                    ))}
                  </div>
                  <div className="bp-qam-card">
                    <div className="bp-qam-card-title">{tx("CPU & Memory")}</div>
                    <div style={{ fontWeight: 600 }}>{hw.cpu.name}</div>
                    <div className="muted small">{hw.cpu.cores} cores / {hw.cpu.threads} threads</div>
                    <div className="bp-qam-bar-wrap" style={{ marginTop: 8 }}>
                      <div className="row between">
                        <span>Memory {hw.memory.total}</span>
                        <span className="muted small">{Math.round(hw.memory.ratio * 100)}% used</span>
                      </div>
                      <div className="bp-meter"><div style={{ width: `${Math.round(hw.memory.ratio * 100)}%` }} /></div>
                    </div>
                  </div>
                  <div className="bp-qam-card">
                    <div className="bp-qam-card-title">{tx("Storage Drives")}</div>
                    {hw.drives.map((d, i) => (
                      <div key={i} className="bp-qam-bar-wrap">
                        <div style={{ fontWeight: 600 }} className="ellipsis">{d.title}</div>
                        <div className="muted small">{d.detail}</div>
                        <div className="bp-meter"><div style={{ width: `${Math.round(d.ratio * 100)}%` }} /></div>
                      </div>
                    ))}
                  </div>
                  <button type="button" className="bp-power-btn" onClick={() => { onClose(); onOpenSettings("controller"); }}>
                    <ControllerIcon kind={controllerKind} size={22} />
                    <div>
                      <div>{tx("Controller")}</div>
                      <div className="muted small">{tx("Sticks and triggers")}</div>
                    </div>
                  </button>
                </>
              )}
            </div>
          )}

          {tab === "power" && (
            <div className="bp-qam-sec">
              <div className="bp-qam-sec-head"><span>{tx("Power & Session")}</span></div>
              {settings && (
                <button
                  type="button"
                  aria-pressed={settings.features.startInBigPicture}
                  className={"bp-qam-toggle" + (settings.features.startInBigPicture ? " on" : "")}
                  onClick={() => fire("settings.set", { key: "startInBigPicture", value: !settings.features.startInBigPicture })}
                >
                  <div className="bp-setting-copy">
                    <span>{t("xStartBp")}</span>
                    <span className="muted small">{tx("Start in Big Picture")}</span>
                  </div>
                  <span className="bp-switch" aria-hidden />
                </button>
              )}
              {profile && profile.profiles.length > 1 && (
                <div className="bp-qam-card">
                  <div className="bp-qam-card-title">{tx("Switch Profile")}</div>
                  <div className="bp-qam-list" style={{ marginTop: 6 }}>
                    {profile.profiles.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={"bp-qam-item" + (p.active ? " unread" : "")}
                        onClick={() => fire("profile.switch", { id: p.id })}
                      >
                        <div className="bp-profile-mini">
                          {p.avatar ? <img src={p.avatar} alt="" /> : <span>{p.initials}</span>}
                        </div>
                        <div className="bp-qam-item-copy">
                          <div className="bp-qam-item-title">{p.name}</div>
                          <div className="bp-qam-item-meta">{p.active ? "Active" : "Switch"}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="bp-power-actions">
                <button type="button" className="bp-power-btn" onClick={() => { onClose(); onOpenSettings("power"); requestBpPower("sleep"); }}>
                  <Glyph code="E708" size={18} />
                  <div>
                    <div>{tx("Sleep")}</div>
                  </div>
                </button>
                <button type="button" className="bp-power-btn" onClick={() => { onClose(); onOpenSettings("power"); requestBpPower("restart"); }}>
                  <Glyph code="E777" size={18} />
                  <div>
                    <div>{tx("Restart the PC")}</div>
                  </div>
                </button>
                <button type="button" className="bp-power-btn" onClick={() => { onClose(); onOpenSettings("power"); requestBpPower("shutdown"); }}>
                  <Glyph code="E7E8" size={18} />
                  <div>
                    <div>{tx("Turn off the PC")}</div>
                  </div>
                </button>
                <button
                  type="button"
                  className="bp-power-btn primary"
                  onClick={() => {
                    onClose();
                    fire("shell.power", { action: "desktop" });
                  }}
                >
                  <Glyph code="E7F4" size={18} />
                  <div>
                    <div>{tx("Exit Big Picture")}</div>
                    <div className="muted small">{tx("Back to the desktop")}</div>
                  </div>
                </button>
                <button type="button" className="bp-power-btn" onClick={() => fire("shell.power", { action: "minimize" })}>
                  <Glyph code="E921" size={18} />
                  <div>
                    <div>{tx("Minimize Window")}</div>
                    <div className="muted small">{tx("Minimize Hybrid Launcher")}</div>
                  </div>
                </button>
                <button type="button" className="bp-power-btn danger" onClick={() => fire("shell.power", { action: "quit" })}>
                  <Glyph code="E7E8" size={18} />
                  <div>
                    <div>{tx("Quit Hybrid Launcher")}</div>
                    <div className="muted small">{tx("Close Hybrid Launcher")}</div>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
