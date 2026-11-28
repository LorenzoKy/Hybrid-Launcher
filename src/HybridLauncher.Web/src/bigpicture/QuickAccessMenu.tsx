// Big Picture's Hub (Menu / Home on the controller, Ctrl+2): the drawer on the right with what a player wants from the
// sofa without leaving the screen they are on. Same look as Settings: flat on a dark glass, thin lines, light type.
// - Top: the time and date large, the controller and the battery.
// - Four switches always in sight (HDR, Night light, menu sounds, button guide): one press each.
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
import { bpFocusElement, padActions } from "./bpPad";
import { ControllerIcon, detectControllerKind, PadLogo, type PadLayout } from "./GamepadGlyphs";
import "./bp-hub.css";

export type QamTab = "notifications" | "friends" | "achievements" | "quick" | "theme" | "system" | "power";

export const QAM_TABS: { id: QamTab; label: string; glyph: string }[] = [
  { id: "notifications", get label() { return tx("Alerts"); }, glyph: "EA8F" },
  { id: "friends", get label() { return tx("Friends"); }, glyph: "E716" },
  { id: "achievements", get label() { return tx("Trophies"); }, glyph: "trophy" },
  { id: "quick", get label() { return tx("Display"); }, glyph: "E7F4" },
  { id: "theme", get label() { return tx("Theme"); }, glyph: "E790" },
  { id: "system", get label() { return tx("PC"); }, glyph: "E950" },
  { id: "power", get label() { return tx("Power"); }, glyph: "E7E8" },
];

function coverInitials(title: string): string {
  const words = title.trim().split(/[\s:–—-]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return title.trim().slice(0, 2).toUpperCase() || "?";
}

function HubAchCover({ src, title }: { src?: string | null; title: string }) {
  const [bad, setBad] = useState(!src);
  useEffect(() => { setBad(!src); }, [src]);
  return (
    <span className="bp-ach-cover">
      {!bad && src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />
      ) : (
        <span className="bp-ach-cover-mark">{coverInitials(title)}</span>
      )}
    </span>
  );
}

function HubAchIcon({ src, tier }: { src?: string | null; tier?: "Bronze" | "Silver" | "Gold" }) {
  const [bad, setBad] = useState(!src);
  useEffect(() => { setBad(!src); }, [src]);
  const tierCls = tier === "Gold" ? " gold" : tier === "Silver" ? " silver" : tier === "Bronze" ? " bronze" : "";
  return (
    <span className={"bp-ach-ic-block" + (bad || !src ? tierCls : "")}>
      {!bad && src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />
      ) : (
        <Glyph code="trophy" size={15} />
      )}
    </span>
  );
}

function formatRelativeTime(atMs: number | undefined, fallbackWhen: string, nowMs: number): string {
  if (!atMs || !Number.isFinite(atMs)) return fallbackWhen;
  const diffMin = Math.floor((nowMs - atMs) / 60000);
  if (diffMin < 0) return fallbackWhen;
  if (diffMin < 2) return tx("Just now");
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    const dAt = new Date(atMs);
    const dNow = new Date(nowMs);
    if (dAt.toDateString() === dNow.toDateString()) return `${diffHr}h ago`;
    return tx("Yesterday");
  }
  const startToday = new Date(nowMs);
  startToday.setHours(0, 0, 0, 0);
  const startAt = new Date(atMs);
  startAt.setHours(0, 0, 0, 0);
  const days = Math.round((startToday.getTime() - startAt.getTime()) / 86400000);
  if (days === 1) return tx("Yesterday");
  if (days < 7) return `${days}d ago`;
  return fallbackWhen;
}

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
  onOpenGameAchievements,
  onOpenProfile,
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
  onOpenGameAchievements: (gameId: string) => void;
  onOpenProfile?: () => void;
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
  const nightLight = hw?.switches.nightLight;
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
                void call("hw.setHdr", { gdi: primaryDisplay.gdi, on: !primaryDisplay.hdrOn });
              }}
            />
          )}
          {nightLight !== null && nightLight !== undefined && (
            <HubSwitch
              icon={<Glyph code="E708" size={22} />}
              label={tx("Night light")}
              state={nightLight ? tx("On") : tx("Off")}
              on={nightLight}
              pressed={nightLight}
              onClick={() => {
                playBpSound("toggle");
                fire("hw.setNightLight", { on: !nightLight });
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
                <Glyph code={qt.glyph} size={qt.glyph === "trophy" ? 17 : 20} />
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
                  inbox.length > 0 && (
                    <span className="bp-hub-head-acts">
                      <button type="button" className="bp-hub-link" disabled={unread === 0} onClick={() => fire("shell.inbox", { action: "readAll" })}>
                        {t("markAllRead")}
                      </button>
                      <button type="button" className="bp-hub-link" onClick={() => fire("shell.inbox", { action: "clear" })}>
                        {t("clear")}
                      </button>
                    </span>
                  )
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
                  mergeAlerts(inbox, sysNotes).slice(0, 40).map((row) =>
                    row.kind === "sys" ? (
                      <HubRow
                        key={"w" + row.n.id}
                        icon={<span className="bp-hub-sys-ic">{row.n.app.slice(0, 1).toUpperCase()}</span>}
                        label={row.n.title}
                        sub={<><span className="bp-hub-src">{row.n.app}</span>{row.n.text ? " · " + row.n.text : ""} · {row.n.when}</>}
                      />
                    ) : (
                      <HubRow
                        key={row.item.key}
                        unread={!row.item.read}
                        icon={<span style={{ color: row.item.color }}><Glyph code={row.item.glyph.charCodeAt(0).toString(16)} size={20} /></span>}
                        label={row.item.title}
                        sub={<><span className="bp-hub-src">Hybrid Launcher</span>{row.item.text ? " · " + row.item.text : ""} · {row.item.when}</>}
                      />
                    ),
                  )
                )
              )}
              {alertScope === "launcher" && (inbox.length === 0 ? (
                <HubEmpty glyph="EA8F" title={t("caughtUp")} sub={t("caughtUpBody")} />
              ) : (
                inbox.slice(0, 25).map((item) => (
                  <HubRow
                    key={item.key}
                    unread={!item.read}
                    icon={<span style={{ color: item.color }}><Glyph code={item.glyph.charCodeAt(0).toString(16)} size={20} /></span>}
                    label={item.title}
                    sub={(item.text ? item.text + " · " : "") + item.when}
                    onClick={() => {
                      if (item.clickable) {
                        onClose();
                        fire("shell.bigPicture", { on: false });
                        fire("shell.inbox", { action: "open", key: item.key });
                      }
                    }}
                  />
                ))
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

          {tab === "achievements" && (() => {
            const summary = profile?.achSummary;
            const totalGames = summary?.gamesCount ?? ((profile?.mostPlayed.length ?? 0) + (profile?.achProgress.length ?? 0));
            const achTotal = summary?.total ?? 0;
            const achUnlocked = summary?.unlocked ?? 0;
            const achAvg = summary?.avg ?? 0;
            const achPerfect = summary?.perfect ?? 0;
            const trackedCount = summary?.tracked ?? (profile?.achProgress.length ?? 0);
            const topGames = (profile?.achProgress ?? []).slice(0, 3);
            const recentUnlocks = (profile?.unlocks ?? []).slice(0, 3);
            const hasAnything = achTotal > 0 || topGames.length > 0 || recentUnlocks.length > 0;
            const profileBtn = onOpenProfile ? (
              <button
                type="button"
                className="bp-hub-link"
                ref={padActions({ a: tx("Open profile") })}
                onClick={onOpenProfile}
              >
                {tx("Profile")}
                <Glyph code="E76C" size={11} />
              </button>
            ) : undefined;

            return (
              <>
                <HubHead action={profileBtn}>{tx("Achievements")}</HubHead>
                {!profile ? (
                  <div className="bp-hub-empty"><div className="spinner" /></div>
                ) : !hasAnything ? (
                  totalGames === 0 ? (
                    <HubEmpty
                      glyph="trophy"
                      title={tx("No games in your library yet")}
                      sub={tx("Add a game or sign in to a launcher to track achievements.")}
                    />
                  ) : (
                    <HubEmpty
                      glyph="trophy"
                      title={tx("No achievements tracked")}
                      sub={tx("Play a game with achievements or sign in to a launcher in Profile.")}
                    />
                  )
                ) : (
                  <>
                    {achTotal > 0 && (
                      <div className="bp-hub-stat bp-ach-summary">
                        <span className="bp-hub-row-ic"><Glyph code="trophy" size={17} /></span>
                        <span className="bp-hub-row-copy">
                          <span className="bp-hub-field-top">
                            <span className="bp-hub-row-lbl">
                              {ftx("{0} / {1} unlocked", achUnlocked.toLocaleString(), achTotal.toLocaleString())}
                              <span className="bp-ach-summary-sub">· {ftx("{0} perfect", achPerfect)}</span>
                            </span>
                            <span className="bp-hub-row-val">{Math.round(achAvg)}%</span>
                          </span>
                          <span className="bp-hub-meter ach">
                            <span style={{ width: `${Math.max(0, Math.min(100, Math.round(achAvg)))}%` }} />
                          </span>
                        </span>
                      </div>
                    )}

                    {topGames.length > 0 && (
                      <>
                        <div className="bp-hub-sub">{tx("Games")} · {ftx("{0} tracked", trackedCount)}</div>
                        {topGames.map((g, idx) => {
                          const isZero = g.unlocked === 0;
                          const pct = g.total > 0 ? Math.max(0, Math.min(100, Math.round((g.unlocked / g.total) * 100))) : 0;
                          const isLast = idx === topGames.length - 1 && recentUnlocks.length === 0;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              ref={padActions({ a: tx("Open achievements") })}
                              className={"bp-hub-row bp-ach-game" + (isZero ? " empty" : "") + (isLast ? " no-div" : "")}
                              onClick={() => onOpenGameAchievements(g.id)}
                            >
                              <HubAchCover src={g.cover} title={g.title} />
                              <span className="bp-hub-row-copy">
                                <span className="bp-hub-field-top">
                                  <span className="bp-hub-row-lbl">{g.title}</span>
                                  <span className="bp-hub-row-val">
                                    {g.unlocked} / {g.total}
                                    <Glyph code="E76C" size={11} className="bp-ach-game-chev" />
                                  </span>
                                </span>
                                <span className="bp-hub-meter ach thin">
                                  <span style={{ width: `${pct}%` }} />
                                </span>
                                {g.latest ? (
                                  <span className="bp-hub-row-sub">{ftx("Latest: {0}", g.latest)}</span>
                                ) : isZero ? (
                                  <span className="bp-hub-row-sub">{tx("No unlocks yet")}</span>
                                ) : null}
                              </span>
                            </button>
                          );
                        })}
                      </>
                    )}

                    {recentUnlocks.length > 0 && (
                      <>
                        <div className="bp-hub-sub">
                          {tx("Recent unlocks")}
                          {profile.unlocksWeek ? ` · ${profile.unlocksWeek}` : ""}
                        </div>
                        {recentUnlocks.map((u, idx) => (
                          <button
                            key={`${u.gameId}-${u.name}-${idx}`}
                            type="button"
                            ref={padActions({ a: tx("Open achievements") })}
                            className={"bp-hub-row bp-ach-unlock" + (idx === recentUnlocks.length - 1 ? " no-div" : "")}
                            onClick={() => onOpenGameAchievements(u.gameId)}
                          >
                            <HubAchIcon src={u.icon} tier={u.tier} />
                            <span className="bp-hub-row-copy">
                              <span className="bp-hub-row-lbl">{u.name}</span>
                              <span className="bp-hub-row-sub">{u.game}</span>
                            </span>
                            <span className="bp-ach-time">{formatRelativeTime(u.at, u.when, now.getTime())}</span>
                          </button>
                        ))}
                      </>
                    )}
                  </>
                )}
              </>
            );
          })()}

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
                        void call("hw.setHdr", { gdi: primaryDisplay.gdi, on: !primaryDisplay.hdrOn });
                      }}
                    />
                  )}
                  {nightLight !== null && nightLight !== undefined && (
                    <HubRow
                      glyph="E708"
                      label={tx("Night light")}
                      sub={tx("Warmer colours, easier on the eyes at night")}
                      value={<span className={"bp-hub-switch-dot" + (nightLight ? " on" : "")}>{nightLight ? tx("On") : tx("Off")}</span>}
                      onClick={() => {
                        playBpSound("toggle");
                        fire("hw.setNightLight", { on: !nightLight });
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
