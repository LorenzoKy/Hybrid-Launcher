// Big Picture's Hub (Menu / Home on the controller, Ctrl+2): the drawer on the right with what a player wants from the
// sofa without leaving the screen they are on. Same look as Settings: flat on a dark glass, thin lines, light type.
// - Top: the time and date large, the controller and the battery.
// - Switches always in sight (HDR when supported, menu sounds, button guide): one press each.
// - Below, one part at a time (Alerts, Friends, Display, Theme, PC, Power) chosen from a row of icons.
// The drawer keeps the class bp-qam / bp-qam-body: pad.ts and bpPad.ts find the open layer and its scroller by them.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { call, fire, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { ftx, t, tx, useTx } from "../strings";
import type { FriendsData, InboxItem, SysNote } from "../types";
import { requestBpPower } from "./BpSettings";
import { isBpSoundEnabled, playBpSound, setBpSoundEnabled } from "./bpAudio";
import { BpThemePicker } from "./BpThemePicker";
import { bpFocusElement } from "./bpPad";
import { ControllerIcon, detectControllerKind, PadLogo, type PadLayout } from "./GamepadGlyphs";
import "./bp-hub.css";

export type QamTab = "notifications" | "friends" | "quick" | "theme" | "system" | "power";

export const QAM_TABS: { id: QamTab; label: string; glyph: string }[] = [
  { id: "notifications", get label() { return tx("Alerts"); }, glyph: "EA8F" },
  { id: "friends", get label() { return tx("Friends"); }, glyph: "E716" },
  { id: "quick", get label() { return tx("Display"); }, glyph: "E7F4" },
  { id: "theme", get label() { return tx("Theme"); }, glyph: "E790" },
  { id: "system", get label() { return tx("PC"); }, glyph: "E950" },
  { id: "power", get label() { return tx("Power"); }, glyph: "E7E8" },
];

/** A switch tile of the top row: icon, name, state; lit with the accent when on. */
function HubSwitch(p: { icon: ReactNode; label: string; state: string; on?: boolean; pressed?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={p.pressed === undefined ? undefined : p.pressed}
      className={"bp-hub-switch" + (p.on ? " on" : "")}
      onClick={p.onClick}
    >
      <span className="bp-hub-switch-ic">{p.icon}</span>
      <span className="bp-hub-switch-lbl">{p.label}</span>
      <span className="bp-hub-switch-state">{p.state}</span>
    </button>
  );
}

/** A flat row as in Settings: icon, name and a line under it, the value or an arrow on the right. */
type AlertRow = { kind: "hl"; at: number; item: InboxItem } | { kind: "sys"; at: number; n: SysNote };

/** The launcher's alerts and Windows' notifications in one list, newest first. */
function mergeAlerts(inbox: InboxItem[], sys: SysNote[]): AlertRow[] {
  const rows: AlertRow[] = [
    ...inbox.map((item, i) => ({ kind: "hl" as const, at: item.at ?? Date.now() - i, item })),
    ...sys.map((n) => ({ kind: "sys" as const, at: n.at, n })),
  ];
  return rows.sort((a, b) => b.at - a.at);
}

function HubRow(p: { glyph?: string; icon?: ReactNode; label: ReactNode; sub?: ReactNode; value?: ReactNode; danger?: boolean; unread?: boolean; onClick?: () => void }) {
  return (
    <button type="button" className={"bp-hub-row" + (p.danger ? " danger" : "") + (p.unread ? " unread" : "")} onClick={p.onClick}>
      {(p.icon || p.glyph) && <span className="bp-hub-row-ic">{p.icon ?? <Glyph code={p.glyph!} size={20} />}</span>}
      <span className="bp-hub-row-copy">
        <span className="bp-hub-row-lbl">{p.label}</span>
        {p.sub && <span className="bp-hub-row-sub">{p.sub}</span>}
      </span>
      {p.value !== undefined && <span className="bp-hub-row-val">{p.value}</span>}
    </button>
  );
}

function HubHead({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="bp-hub-head">
      <span>{children}</span>
      {action}
    </div>
  );
}

function HubEmpty({ glyph, title, sub }: { glyph: string; title: string; sub?: string }) {
  return (
    <div className="bp-hub-empty">
      <Glyph code={glyph} size={30} />
      <div>{title}</div>
      {sub && <div className="bp-hub-row-sub">{sub}</div>}
    </div>
  );
}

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
  }, [open, shell?.sidebar.friendsVisible]);

  // The focus starts on the open part's tab, so Left/Right moves between parts and Down goes into it.
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      const first = drawerRef.current?.querySelector<HTMLElement>(".bp-hub-tab.on");
      if (first) bpFocusElement(first, "auto");
    }, 60);
    return () => window.clearTimeout(id);
  }, [open]);

  // LB / RB change the part while the focus may be inside the old part's body, which is rebuilt: the focus follows to
  // the new part's tab instead of falling out of the Hub (3.0.0-rc.10).
  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => {
      const drawer = drawerRef.current;
      const a = document.activeElement;
      if (!drawer || (a && a !== document.body && drawer.contains(a))) return;
      const tabEl = drawer.querySelector<HTMLElement>(".bp-hub-tab.on");
      if (tabEl) bpFocusElement(tabEl, "auto");
    });
    return () => window.cancelAnimationFrame(id);
  }, [open, tab]);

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

  // Alerts: the launcher's own, or everything (with Windows' notifications, read only while that list is open).
  const [alertScope, setAlertScopeState] = useState<"launcher" | "all">(() => {
    try {
      return window.localStorage.getItem("hl.bp.alertScope") === "all" ? "all" : "launcher";
    } catch {
      return "launcher";
    }
  });
  const setAlertScope = (v: "launcher" | "all") => {
    setAlertScopeState(v);
    try {
      window.localStorage.setItem("hl.bp.alertScope", v);
    } catch {
      /* private window */
    }
  };
  const [sysNotes, setSysNotes] = useState<SysNote[] | null>(null);
  useEffect(() => {
    if (!open || tab !== "notifications" || alertScope !== "all") return;
    let live = true;
    const load = () =>
      call<{ items: SysNote[] }>("sysnotes.list", { max: 40 })
        .then((r) => live && setSysNotes(r?.items ?? []))
        .catch(() => live && setSysNotes([]));
    void load();
    const id = window.setInterval(load, 8000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [open, tab, alertScope]);

  if (!open) return null;

  const title = shell?.title;
  const inbox = title?.inbox ?? [];
  const unread = title?.unread ?? 0;
  const primaryDisplay = hw?.displays.find((d) => d.primary) ?? hw?.displays[0];
  const padConnected = shell?.system?.gamepad.connected ?? false;
  const detectedPadName = padName || shell?.system?.gamepad.names[0];
  const controllerKind = detectControllerKind(detectedPadName, padLayout);
  const power = shell?.system?.power;
  // The date in the app's language (Settings → Language), not the system's: "auto" follows Windows.
  const appLang = settings?.appearance.language;
  const dateLocale = appLang && appLang !== "auto" ? appLang : [];
  const friendsOnline = shell?.sidebar.friendsOnline ?? 0;

  const setDisplayMode = async (w: number, h: number, hz: number) => {
    if (!primaryDisplay) return;
    const before = { w: primaryDisplay.currentW, h: primaryDisplay.currentH, hz: primaryDisplay.currentHz };
    const res = await call<{ ok?: boolean }>("hw.setMode", { gdi: primaryDisplay.gdi, w, h, hz }).catch(() => null);
    if (res?.ok) setConfirmMode({ gdi: primaryDisplay.gdi, before, wanted: { w, h, hz }, seconds: 15 });
  };

  const settingsLink = (label: string, section: string) => (
    <button type="button" className="bp-hub-link" onClick={() => { onClose(); onOpenSettings(section); }}>
      {label}
      <Glyph code="E76C" size={11} />
    </button>
  );

  return (
    <div
      className="bp-qam-backdrop bp-hub-veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside ref={drawerRef} className="bp-qam bp-hub" aria-label={tx("Hub")}>
        <header className="bp-hub-top">
          <div className="bp-hub-time">
            <span className="bp-hub-name">{tx("Hub")}</span>
            <span className="bp-hub-clock">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            <span className="bp-hub-date">{now.toLocaleDateString(dateLocale, { weekday: "long", day: "numeric", month: "long" })}</span>
          </div>
          <div className="bp-hub-status">
            {padConnected ? (
              <span className="bp-hub-chip" title={detectedPadName}>
                <PadLogo name={detectedPadName} layout={padLayout} size={20} markOf={(st, sz) => <StoreMark store={st} size={sz} color="#fff" />} />
              </span>
            ) : (
              <span className="bp-hub-chip dim"><ControllerIcon kind={controllerKind} size={20} /></span>
            )}
            {power?.hasBattery && (
              <span className="bp-hub-chip">
                <Glyph code={power.charging ? "E83E" : "E854"} size={16} />
                {power.percent}%
              </span>
            )}
            <button type="button" className="bp-hub-close" onClick={onClose} title={t("close")} aria-label={t("close")}>
              <Glyph code="E8BB" size={14} />
            </button>
          </div>
        </header>

        <div className="bp-hub-switches" data-bp-zone="hub-switches" data-bp-flow="row">
          {primaryDisplay?.hdrSupported && (
            <HubSwitch
              icon={<span className="bp-hub-hdr">HDR</span>}
              label="HDR"
              state={primaryDisplay.hdrOn ? tx("On") : tx("Off")}
              on={primaryDisplay.hdrOn}
              pressed={primaryDisplay.hdrOn}
              onClick={() => {
                playBpSound("toggle");
                void call("hw.setHdr", { gdi: primaryDisplay.gdi, on: !primaryDisplay.hdrOn }).catch(() => {});
              }}
            />
          )}
          <HubSwitch
            icon={<Glyph code={soundsOn ? "E767" : "E74F"} size={22} />}
            label={tx("Sounds")}
            state={soundsOn ? tx("On") : tx("Muted")}
            on={soundsOn}
            pressed={soundsOn}
            onClick={() => {
              const next = !soundsOn;
              setSoundsOn(next);
              setBpSoundEnabled(next);
              if (next) playBpSound("toggle");
            }}
          />
          <HubSwitch
            icon={<ControllerIcon kind={controllerKind} size={24} />}
            label={tx("Buttons")}
            state={tx("Guide")}
            onClick={() => {
              onClose();
              window.dispatchEvent(new Event("bp-open-help"));
            }}
          />
        </div>

        <div className="bp-hub-tabs" role="tablist" data-bp-zone="qam-tabs" data-bp-flow="row">
          {QAM_TABS.map((qt) => {
            const active = qt.id === tab;
            const badge = qt.id === "notifications" ? unread : qt.id === "friends" ? friendsOnline : 0;
            return (
              <button
                key={qt.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-bp-active={active ? "true" : undefined}
                className={"bp-hub-tab" + (active ? " on" : "")}
                onFocus={() => {
                  if (!active) {
                    playBpSound("tab");
                    onTabChange(qt.id);
                  }
                }}
                onClick={() => {
                  if (!active) {
                    playBpSound("tab");
                    onTabChange(qt.id);
                  }
                }}
                title={qt.label}
              >
                <Glyph code={qt.glyph} size={20} />
                <span>{qt.label}</span>
                {badge > 0 && <span className={"bp-hub-badge" + (qt.id === "friends" ? " good" : "")}>{badge > 9 ? "9+" : badge}</span>}
              </button>
            );
          })}
        </div>

        <div className="bp-qam-body bp-hub-body" data-bp-zone="qam-body" key={tab}>
          {tab === "notifications" && (
            <>
              <HubHead
                action={
                  <span className="bp-hub-head-acts">
                    <button
                      type="button"
                      className="bp-hub-link"
                      onClick={() => window.dispatchEvent(new CustomEvent("hl-bp-test-toast"))}
                    >
                      {tx("Test notification")}
                    </button>
                    {inbox.length > 0 && (
                      <>
                        <button type="button" className="bp-hub-link" disabled={unread === 0} onClick={() => fire("shell.inbox", { action: "readAll" })}>
                          {t("markAllRead")}
                        </button>
                        <button type="button" className="bp-hub-link" onClick={() => fire("shell.inbox", { action: "clear" })}>
                          {t("clear")}
                        </button>
                      </>
                    )}
                  </span>
                }
              >
                {t("notifications")}
              </HubHead>
              <div className="bp-hub-seg" role="tablist" data-bp-zone="qam-alert-scope" data-bp-flow="row">
                {(["launcher", "all"] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    role="tab"
                    aria-selected={alertScope === sc}
                    className={"bp-hub-seg-btn" + (alertScope === sc ? " on" : "")}
                    onClick={() => {
                      playBpSound("tab");
                      setAlertScope(sc);
                    }}
                  >
                    {sc === "launcher" ? "Hybrid Launcher" : tx("All notifications")}
                  </button>
                ))}
              </div>
              {alertScope === "all" && (
                sysNotes === null ? (
                  <div className="bp-hub-empty"><div className="spinner" /></div>
                ) : sysNotes.length === 0 && inbox.length === 0 ? (
                  <HubEmpty glyph="EA8F" title={t("caughtUp")} sub={tx("No notifications from Windows or your apps.")} />
                ) : (
                  <div className="bp-hub-alert-list">
                    {mergeAlerts(inbox, sysNotes).slice(0, 40).map((row) =>
                      row.kind === "sys" ? (
                        <div key={"w" + row.n.id} className="bp-hub-alert-card">
                          <span className="bp-hub-sys-ic">{row.n.app.slice(0, 1).toUpperCase()}</span>
                          <div className="bp-hub-alert-copy">
                            <div className="bp-hub-alert-top">
                              <span className="bp-hub-alert-title">{row.n.title}</span>
                              <span className="bp-hub-alert-when">{row.n.when}</span>
                            </div>
                            {row.n.text && <div className="bp-hub-alert-body">{row.n.text}</div>}
                            <div className="bp-hub-alert-meta"><span>{row.n.app}</span></div>
                          </div>
                        </div>
                      ) : (
                        <button
                          key={row.item.key}
                          type="button"
                          className={"bp-hub-alert-card" + (!row.item.read ? " unread" : "")}
                          onClick={() => {
                            if (row.item.clickable) {
                              onClose();
                              fire("shell.bigPicture", { on: false });
                              fire("shell.inbox", { action: "open", key: row.item.key });
                            }
                          }}
                        >
                          <span className={"bp-hub-alert-ic" + (row.item.kind === "ach" ? " ach" : "")} style={row.item.kind === "ach" ? undefined : { color: row.item.color }}>
                            <Glyph code={row.item.kind === "ach" ? "trophy" : row.item.glyph.charCodeAt(0).toString(16)} size={18} />
                          </span>
                          <div className="bp-hub-alert-copy">
                            <div className="bp-hub-alert-top">
                              <span className="bp-hub-alert-title">{row.item.title}</span>
                              <span className="bp-hub-alert-when">{row.item.when}</span>
                            </div>
                            {row.item.text && <div className="bp-hub-alert-body">{row.item.text}</div>}
                            <div className="bp-hub-alert-meta">
                              {!row.item.read && <span className="bp-hub-alert-dot" />}
                              <span>{row.item.kind === "ach" ? tx("Achievement") : "Hybrid Launcher"}</span>
                            </div>
                          </div>
                        </button>
                      ),
                    )}
                  </div>
                )
              )}
              {alertScope === "launcher" && (inbox.length === 0 ? (
                <HubEmpty glyph="EA8F" title={t("caughtUp")} sub={t("caughtUpBody")} />
              ) : (
                <div className="bp-hub-alert-list">
                  {inbox.slice(0, 25).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={"bp-hub-alert-card" + (!item.read ? " unread" : "")}
                      onClick={() => {
                        if (item.clickable) {
                          onClose();
                          fire("shell.bigPicture", { on: false });
                          fire("shell.inbox", { action: "open", key: item.key });
                        }
                      }}
                    >
                      <span className={"bp-hub-alert-ic" + (item.kind === "ach" ? " ach" : "")} style={item.kind === "ach" ? undefined : { color: item.color }}>
                        <Glyph code={item.kind === "ach" ? "trophy" : item.glyph.charCodeAt(0).toString(16)} size={18} />
                      </span>
                      <div className="bp-hub-alert-copy">
                        <div className="bp-hub-alert-top">
                          <span className="bp-hub-alert-title">{item.title}</span>
                          <span className="bp-hub-alert-when">{item.when}</span>
                        </div>
                        {item.text && <div className="bp-hub-alert-body">{item.text}</div>}
                        <div className="bp-hub-alert-meta">
                          {!item.read && <span className="bp-hub-alert-dot" />}
                          <span>{item.kind === "ach" ? tx("Achievement") : "Hybrid Launcher"}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ))}
            </>
          )}

          {tab === "friends" && (
            <>
              <HubHead
                action={
                  shell?.sidebar.friendsVisible && (
                    <button
                      type="button"
                      className="bp-hub-link"
                      onClick={() => call<FriendsData>("friends.load").then((d) => { if (d) setFriends(d); }).catch(() => {})}
                    >
                      {t("refresh")}
                    </button>
                  )
                }
              >
                {tx("Steam friends")}
              </HubHead>
              {!shell?.sidebar.friendsVisible ? (
                <HubEmpty glyph="E716" title={tx("Steam is not signed in")} sub={tx("Sign in to Steam in Settings to see online friends.")} />
              ) : !friends ? (
                <div className="bp-hub-empty"><div className="spinner" /></div>
              ) : friends.error ? (
                <HubEmpty glyph="E783" title={friends.error} />
              ) : (
                friends.groups.map((g) => (
                  <div key={g.label}>
                    <div className="bp-hub-sub">{g.label} · {g.items.length}</div>
                    {g.items.slice(0, 18).map((fr) => (
                      <HubRow
                        key={fr.steamId}
                        icon={
                          <span className={"bp-friend-av" + (fr.inGame ? " ingame" : fr.online ? " online" : "")}>
                            {fr.avatar ? <img src={fr.avatar} alt="" /> : <span>{fr.name.slice(0, 1).toUpperCase()}</span>}
                          </span>
                        }
                        label={fr.name}
                        sub={fr.playingName ? ftx("Playing {0}", fr.playingName) : fr.detail}
                        onClick={() => fire("friends.open", { url: fr.profileUrl })}
                      />
                    ))}
                  </div>
                ))
              )}
            </>
          )}

          {tab === "quick" && (
            <>
              <HubHead action={settingsLink(tx("All screen settings"), "display")}>{primaryDisplay?.name ?? tx("Display")}</HubHead>
              {confirmMode && (
                <div className="bp-hub-alert">
                  <div>{ftx("Keep {0}?", `${confirmMode.wanted.w} × ${confirmMode.wanted.h} · ${confirmMode.wanted.hz} Hz`)} ({confirmMode.seconds} s)</div>
                  <div className="bp-hub-alert-acts">
                    <button type="button" className="bp-hub-pill on" onClick={() => setConfirmMode(null)}>{tx("Keep")}</button>
                    <button
                      type="button"
                      className="bp-hub-pill"
                      onClick={() => {
                        fire("hw.revertMode", { gdi: confirmMode.gdi, ...confirmMode.before });
                        setConfirmMode(null);
                      }}
                    >
                      {tx("Go back")}
                    </button>
                  </div>
                </div>
              )}
              {!primaryDisplay ? (
                <div className="bp-hub-empty"><div className="spinner" /></div>
              ) : (
                <>
                  <div className="bp-hub-field">
                    <span className="bp-hub-row-lbl">{tx("Resolution")}</span>
                    <div className="bp-hub-pills">
                      {[...primaryDisplay.modes]
                        .sort((a, b) => b.w * b.h - a.w * a.h)
                        .filter((m, i, all) => all.findIndex((x) => x.w === m.w && x.h === m.h) === i)
                        .slice(0, 6)
                        .map((m) => {
                          const on = m.w === primaryDisplay.currentW && m.h === primaryDisplay.currentH;
                          // Keep the refresh rate when the new size has it, else take its fastest.
                          const hz = m.rates.includes(primaryDisplay.currentHz) ? primaryDisplay.currentHz : Math.max(...m.rates);
                          return (
                            <button
                              key={`${m.w}x${m.h}`}
                              type="button"
                              className={"bp-hub-pill" + (on ? " on" : "")}
                              onClick={() => { if (!on) void setDisplayMode(m.w, m.h, hz); }}
                            >
                              {m.w} × {m.h}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                  <div className="bp-hub-field">
                    <span className="bp-hub-row-lbl">{tx("Refresh rate")}</span>
                    <div className="bp-hub-pills">
                      {(primaryDisplay.modes.find((m) => m.w === primaryDisplay.currentW && m.h === primaryDisplay.currentH)?.rates ?? [])
                        .slice(0, 8)
                        .map((hz) => (
                          <button
                            key={hz}
                            type="button"
                            className={"bp-hub-pill" + (hz === primaryDisplay.currentHz ? " on" : "")}
                            onClick={() => void setDisplayMode(primaryDisplay.currentW, primaryDisplay.currentH, hz)}
                          >
                            {hz} Hz
                          </button>
                        ))}
                    </div>
                  </div>
                  {primaryDisplay.brightnessReady && primaryDisplay.brightness !== null && (
                    <label className="bp-hub-field">
                      <span className="bp-hub-field-top">
                        <span className="bp-hub-row-lbl">{tx("Brightness")}</span>
                        <span className="bp-hub-row-val">{primaryDisplay.brightness}%</span>
                      </span>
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
                  {primaryDisplay.hdrSupported && (
                    <HubRow
                      icon={<span className="bp-hub-hdr">HDR</span>}
                      label="HDR"
                      sub={tx("Brighter highlights in games and videos that use it")}
                      value={<span className={"bp-hub-switch-dot" + (primaryDisplay.hdrOn ? " on" : "")}>{primaryDisplay.hdrOn ? tx("On") : tx("Off")}</span>}
                      onClick={() => {
                        playBpSound("toggle");
                        void call("hw.setHdr", { gdi: primaryDisplay.gdi, on: !primaryDisplay.hdrOn }).catch(() => {});
                      }}
                    />
                  )}
                  <div className="bp-hub-field">
                    <span className="bp-hub-row-lbl">{tx("Button icons")}</span>
                    <div className="bp-hub-pills">
                      {(["auto", "xbox", "playstation"] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={"bp-hub-pill" + (glyphPref === opt ? " on" : "")}
                          onClick={() => {
                            playBpSound("tab");
                            onGlyphPrefChange(opt);
                          }}
                        >
                          {opt === "auto" ? tx("Auto") : opt === "xbox" ? "Xbox" : "PlayStation"}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {tab === "theme" && (
            <>
              <HubHead action={settingsLink(tx("All theme settings"), "appearance")}>{tx("Theme")}</HubHead>
              <div className="bp-hub-theme">
                <BpThemePicker settings={settings} compact />
              </div>
            </>
          )}

          {tab === "system" && (
            <>
              <HubHead action={<button type="button" className="bp-hub-link" onClick={() => fire("hw.refresh")}>{t("refresh")}</button>}>
                {hw?.machineName ?? tx("PC")}
              </HubHead>
              {!hw ? (
                <div className="bp-hub-empty"><div className="spinner" /></div>
              ) : (
                <>
                  {hw.gpus.map((g, i) => (
                    <div key={i} className="bp-hub-stat">
                      <span className="bp-hub-row-ic"><Glyph code="E950" size={20} /></span>
                      <span className="bp-hub-row-copy">
                        <span className="bp-hub-row-lbl">{g.name}</span>
                        <span className="bp-hub-row-sub">{g.vram} · {ftx("driver {0}", g.driver)}</span>
                      </span>
                    </div>
                  ))}
                  <div className="bp-hub-stat">
                    <span className="bp-hub-row-ic"><Glyph code="EEA1" size={20} /></span>
                    <span className="bp-hub-row-copy">
                      <span className="bp-hub-row-lbl">{hw.cpu.name}</span>
                      <span className="bp-hub-row-sub">{ftx("{0} cores, {1} threads", hw.cpu.cores, hw.cpu.threads)}</span>
                    </span>
                  </div>
                  <div className="bp-hub-stat">
                    <span className="bp-hub-row-ic"><Glyph code="E964" size={20} /></span>
                    <span className="bp-hub-row-copy">
                      <span className="bp-hub-field-top">
                        <span className="bp-hub-row-lbl">{tx("Memory")}</span>
                        <span className="bp-hub-row-val">{hw.memory.used} / {hw.memory.total}</span>
                      </span>
                      <span className="bp-hub-meter"><span style={{ width: `${Math.round(hw.memory.ratio * 100)}%` }} /></span>
                    </span>
                  </div>
                  {hw.drives.map((d, i) => (
                    <div key={i} className="bp-hub-stat">
                      <span className="bp-hub-row-ic"><Glyph code="EDA2" size={20} /></span>
                      <span className="bp-hub-row-copy">
                        <span className="bp-hub-field-top">
                          <span className="bp-hub-row-lbl">{d.title}</span>
                          <span className="bp-hub-row-val">{d.detail}</span>
                        </span>
                        <span className="bp-hub-meter"><span style={{ width: `${Math.round(d.ratio * 100)}%` }} /></span>
                      </span>
                    </div>
                  ))}
                  <HubRow icon={<ControllerIcon kind={controllerKind} size={22} />} label={tx("Controller")} sub={tx("Test the buttons and sticks")} value={<Glyph code="E76C" size={12} />} onClick={() => { onClose(); onOpenSettings("controller"); }} />
                </>
              )}
            </>
          )}

          {tab === "power" && (
            <>
              <HubHead>{tx("PC")}</HubHead>
              <div className="bp-hub-power">
                <button type="button" className="bp-hub-power-btn" onClick={() => { onClose(); onOpenSettings("power"); requestBpPower("sleep"); }}>
                  <Glyph code="E708" size={24} />
                  <span>{tx("Sleep")}</span>
                </button>
                <button type="button" className="bp-hub-power-btn" onClick={() => { onClose(); onOpenSettings("power"); requestBpPower("restart"); }}>
                  <Glyph code="E777" size={24} />
                  <span>{tx("Restart")}</span>
                </button>
                <button type="button" className="bp-hub-power-btn" onClick={() => { onClose(); onOpenSettings("power"); requestBpPower("shutdown"); }}>
                  <Glyph code="E7E8" size={24} />
                  <span>{tx("Turn off")}</span>
                </button>
              </div>
              <HubHead>Hybrid Launcher</HubHead>
              <HubRow glyph="E7F4" label={tx("Back to the desktop")} sub={tx("Leaves Big Picture")} onClick={() => { onClose(); fire("shell.power", { action: "desktop" }); }} />
              <HubRow glyph="E921" label={tx("Minimize Hybrid Launcher")} onClick={() => fire("shell.power", { action: "minimize" })} />
              <HubRow glyph="E711" label={tx("Quit Hybrid Launcher")} danger onClick={() => fire("shell.power", { action: "quit" })} />
              {settings && (
                <HubRow
                  glyph="E8FC"
                  label={tx("Start in Big Picture")}
                  value={<span className={"bp-switch" + (settings.features.startInBigPicture ? " on" : "")} aria-hidden />}
                  onClick={() => fire("settings.set", { key: "startInBigPicture", value: !settings.features.startInBigPicture })}
                />
              )}
              {profile && profile.profiles.length > 1 && (
                <>
                  <HubHead>{tx("Profiles")}</HubHead>
                  {profile.profiles.map((p) => (
                    <HubRow
                      key={p.id}
                      icon={<span className="bp-profile-mini">{p.avatar ? <img src={p.avatar} alt="" /> : <span>{p.initials}</span>}</span>}
                      label={p.name}
                      value={p.active ? tx("In use") : undefined}
                      onClick={() => fire("profile.switch", { id: p.id })}
                    />
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
