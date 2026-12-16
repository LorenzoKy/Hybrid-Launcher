import { useEffect, useRef, useState } from "react";
import { fire, useStore } from "../bridge";
import { flyStack } from "../flyStack";
import { Glyph } from "../icons";
import { f, t } from "../strings";
import type { InboxItem } from "../types";
import { fs } from "../scale";

export function TitleBar({ paneWidth, paneOpen, compact }: { paneWidth: number; paneOpen: boolean; compact: boolean }) {
  const win = useStore((s) => s.shell?.window);
  const title = useStore((s) => s.shell?.title);
  const route = useStore((s) => s.route);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [swing, setSwing] = useState(false);
  const prevUnread = useRef<number | null>(null);
  const bellRef = useRef<HTMLDivElement>(null);

  const unread = title?.unread ?? 0;
  useEffect(() => {
    const grew = prevUnread.current !== null && unread > prevUnread.current && title?.bellVisible;
    prevUnread.current = unread;
    if (grew) {
      setSwing(true);
      const id = window.setTimeout(() => setSwing(false), 900);
      return () => window.clearTimeout(id);
    }
  }, [unread, title?.bellVisible]);

  useEffect(() => {
    if (!inboxOpen) return;
    const closeInbox = () => {
      setInboxOpen(false);
      fire("shell.inbox", { action: "readAll" });
      fire("shell.inbox", { action: "dropUndo" });
    };
    const entry = { close: closeInbox, el: () => bellRef.current };
    flyStack.push(entry);
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) closeInbox();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeInbox();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      const idx = flyStack.indexOf(entry);
      if (idx >= 0) flyStack.splice(idx, 1);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [inboxOpen]);

  const showGameTitle = route === "game" && !!title?.gameTitle;
  const appIconSrc = window.chrome?.webview ? "https://hl.files/appicon" : "/AppIcon.png";
  const pageTitleMargin = paneOpen && !compact ? Math.max(24, paneWidth + 20 - 18 - 8 - 110) : 24;

  return (
    <header
      className="titlebar"
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest(".no-drag")) return;
        fire("shell.maximize");
      }}
    >
      <div className="row" style={{ minWidth: 0, height: "100%" }}>
        <button
          className="brand-btn no-drag"
          title={t("library")}
          onClick={() => fire("shell.navigate", { route: "library" })}
        >
          <span className="neon-logo">
            <span className="neon-word">HYBRID</span>
            <span className="neon-bar" />
          </span>
          <img
            src={appIconSrc}
            alt=""
            width={18}
            height={18}
            style={{ marginLeft: 10, display: "block", pointerEvents: "none" }}
          />
        </button>

        {showGameTitle && (
          <div className="row no-drag" style={{ marginLeft: pageTitleMargin, gap: 6, minWidth: 0 }}>
            {win?.canGoBack && (
              <button className="title-back" title={t("back")} onClick={() => fire("shell.back")}>
                <Glyph code="E72B" size={14} />
              </button>
            )}
            <span className="page-title-text ellipsis">{title?.gameTitle.toUpperCase()}</span>
          </div>
        )}
      </div>

      <div className="row no-drag" style={{ height: "100%", alignItems: "stretch" }}>
        <div className="title-tools">
          {title?.updateVersion && (
            <button
              className="update-pill"
              title={f("newVersion") + ` (${title.updateVersion})`}
              onClick={() => fire("shell.update")}
            >
              <Glyph code="E896" size={12} />
              <span>{t("update")}</span>
            </button>
          )}

          <button
            className="title-tool-btn bp"
            title="Big Picture Mode (F11 / Alt+Enter)"
            aria-label="Big Picture Mode"
            onClick={() => fire("shell.bigPicture", { on: true })}
          >
            <BigPictureIcon />
          </button>

          {title?.bellVisible !== false && (
            <div ref={bellRef} style={{ position: "relative" }}>
              <button
                className={"title-tool-btn" + (unread > 0 ? " has-unread" : "")}
                title={unread === 0 ? t("notifications") : `${t("notifications")} (${unread})`}
                aria-label={t("notifications")}
                onClick={() => {
                  if (inboxOpen) {
                    setInboxOpen(false);
                    fire("shell.inbox", { action: "readAll" });
                    fire("shell.inbox", { action: "dropUndo" });
                  } else {
                    setInboxOpen(true);
                  }
                }}
              >
                <span className={"bell-wrap" + (swing ? " swing" : "")}>
                  <Glyph code="EA8F" size={15} style={{ color: unread > 0 ? "var(--accentText)" : undefined }} />
                  {unread > 0 && <span className="bell-badge">{unread > 9 ? "9+" : unread}</span>}
                </span>
              </button>
              {inboxOpen && <InboxPopover onClose={() => { setInboxOpen(false); fire("shell.inbox", { action: "readAll" }); }} />}
            </div>
          )}
        </div>

        <span className="title-tools-sep" aria-hidden="true" />

        <button className="caption-btn" title={t("minimize")} aria-label={t("minimize")} onClick={() => fire("shell.minimize")}>
          <Glyph code="E921" size={11} />
        </button>
        <MaxButton maximized={!!win?.maximized} />
        <button className="caption-btn close" title={t("close")} aria-label={t("close")} onClick={() => fire("shell.close")}>
          <Glyph code="E8BB" size={11} />
        </button>
      </div>
    </header>
  );
}

function BigPictureIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.25" y="4" width="19.5" height="13" rx="2.75" stroke="currentColor" strokeWidth="1.65" />
      <path d="M8.5 20h7M12 17v3" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <path
        d="M8.75 8.5h6.5a2.1 2.1 0 0 1 2 1.6l.55 2.15a1.1 1.1 0 0 1-1.82 1.05l-1.18-1.05H9.2l-1.18 1.05a1.1 1.1 0 0 1-1.82-1.05l.55-2.15a2.1 2.1 0 0 1 2-1.6Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function InboxPopover({ onClose }: { onClose: () => void }) {
  const title = useStore((s) => s.shell?.title);
  if (!title) return null;
  const entries = title.inbox;
  const unread = title.unread;
  const filter = title.inboxFilter;
  const shown = filter ? entries.filter((e) => e.kind === filter) : entries;

  const grouped: { day: string; items: InboxItem[] }[] = [];
  for (const item of shown) {
    const last = grouped[grouped.length - 1];
    if (!last || last.day !== item.day) grouped.push({ day: item.day, items: [item] });
    else last.items.push(item);
  }

  return (
    <div className="popover inbox-pop">
      <div className="row" style={{ gap: 2, marginBottom: 10 }}>
        <div className="row grow" style={{ gap: 8, paddingLeft: 2 }}>
          <span style={{ fontSize: fs(17), fontWeight: 600 }}>{t("notifications")}</span>
          {unread > 0 && <span className="inbox-new-pill">{unread} new</span>}
        </div>
        {entries.length > 0 && (
          <>
            <button
              className="inbox-head-btn"
              disabled={unread === 0}
              title={t("markAllRead")}
              aria-label={t("markAllRead")}
              onClick={() => fire("shell.inbox", { action: "readAll" })}
            >
              <Glyph code="E73E" size={13} />
            </button>
            <button
              className="inbox-head-btn"
              title={t("clear")}
              aria-label={t("clear")}
              onClick={() => fire("shell.inbox", { action: "clear" })}
            >
              <Glyph code="E74D" size={13} />
            </button>
          </>
        )}
        <button
          className="inbox-head-btn"
          title={t("notificationSettings")}
          aria-label={t("notificationSettings")}
          onClick={() => {
            onClose();
            fire("shell.inbox", { action: "settings" });
          }}
        >
          <Glyph code="E713" size={13} />
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="inbox-empty">
          <Glyph code="EA8F" size={22} style={{ opacity: 0.6 }} />
          <div style={{ fontWeight: 600, marginTop: 8 }}>{t("caughtUp")}</div>
          <div className="muted small" style={{ marginTop: 4 }}>{t("caughtUpBody")}</div>
          {title.inboxUndoCount > 0 && (
            <button className="btn flat" style={{ marginTop: 10, color: "var(--accentText)" }} onClick={() => fire("shell.inbox", { action: "undo" })}>
              {t("undo")} ({title.inboxUndoCount})
            </button>
          )}
        </div>
      ) : (
        <>
          {title.inboxKinds.length > 1 && (
            <div className="inbox-chips">
              <button
                className={"inbox-chip" + (filter === null ? " on" : "")}
                onClick={() => fire("shell.inbox", { action: "filter", kind: "" })}
              >
                {t("all")}{"\u00A0\u00A0"}{entries.length}
              </button>
              {title.inboxKinds.map((k) => (
                <button
                  key={k.kind}
                  className={"inbox-chip" + (filter === k.kind ? " on" : "")}
                  onClick={() => fire("shell.inbox", { action: "filter", kind: k.kind })}
                >
                  {k.label}{"\u00A0\u00A0"}{k.count}
                </button>
              ))}
            </div>
          )}
          <div className="inbox-scroll">
            {grouped.map((g) => (
              <div key={g.day} className="inbox-group">
                <div className="inbox-day">{g.day}</div>
                {g.items.map((item) => (
                  <div
                    key={item.key}
                    className={"inbox-row" + (item.read ? "" : " unread") + (item.clickable ? " clickable" : "")}
                    style={!item.read ? { background: `color-mix(in srgb, ${item.color} 7%, transparent)` } : undefined}
                    title={item.tip || undefined}
                    onClick={() => {
                      if (!item.clickable) return;
                      onClose();
                      fire("shell.inbox", { action: "open", key: item.key });
                    }}
                  >
                    <span className="inbox-icon-tile" style={{ color: `color-mix(in srgb, ${item.color} 82%, #fff)` }}>
                      <Glyph code={item.glyph.charCodeAt(0).toString(16)} size={25} />
                    </span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="inbox-title" style={{ fontWeight: item.read ? 400 : 600 }}>{item.title}</div>
                      {item.text && <div className="inbox-text">{item.text}</div>}
                      <div className="inbox-meta">{item.kindName}  ·  {item.when}</div>
                    </div>
                    {!item.read && <span className="inbox-dot" />}
                    <button
                      className="inbox-remove"
                      title={t("remove")}
                      onClick={(e) => {
                        e.stopPropagation();
                        fire("shell.inbox", { action: "remove", key: item.key });
                      }}
                    >
                      <Glyph code="E711" size={10} />
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The Maximize button. Its place goes to the app, which lays a see-through window over it so Windows 11 shows the snap
 * layouts on hover (Win32Host.Snap); that window gets the pointer, and tells the button how to look ("hl-maxbutton").
 */
function MaxButton({ maximized }: { maximized: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState("none");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = "";
    const send = () => {
      const r = el.getBoundingClientRect();
      const k = window.devicePixelRatio || 1;
      const rect = { x: r.left * k, y: r.top * k, w: r.width * k, h: r.height * k };
      const key = JSON.stringify(rect);
      if (key === last) return;
      last = key;
      fire("shell.maxRect", rect);
    };
    send();
    const ro = new ResizeObserver(send);
    ro.observe(el);
    ro.observe(document.documentElement);
    window.addEventListener("resize", send);
    const onState = (e: Event) => setState((e as CustomEvent<string>).detail);
    window.addEventListener("hl-maxbutton", onState);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", send);
      window.removeEventListener("hl-maxbutton", onState);
      fire("shell.maxRect", { x: 0, y: 0, w: 0, h: 0 });
    };
  }, []);
  return (
    <button
      ref={ref}
      className={"caption-btn" + (state === "hover" ? " is-hover" : state === "press" ? " is-press" : "")}
      title={maximized ? t("restore") : t("maximize")}
      aria-label={maximized ? t("restore") : t("maximize")}
      onClick={() => fire("shell.maximize")}
    >
      <Glyph code={maximized ? "E923" : "E922"} size={11} />
    </button>
  );
}
