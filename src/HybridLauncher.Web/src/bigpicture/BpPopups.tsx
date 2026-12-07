// Big Picture's notification pop-ups (3.0.0-rc.9), as a console shows them: a small card slides in at the top right
// with the source, the title and a line of text, stays five seconds and slides out, with the notification sound. New
// launcher alerts always count; Windows' own notifications only when "Include Windows notifications" is on (they are
// read only, every few seconds while Big Picture is open). Both switches live in Settings → Sound and theme.
import { useEffect, useRef, useState } from "react";
import "./bp-alerts.css";
import { call, useStore } from "../bridge";
import { Glyph } from "../icons";
import type { SysNote } from "../types";
import { playBpSound } from "./bpAudio";

const KEY_ON = "hl.bp.popups";
const KEY_WIN = "hl.bp.popupsWindows";

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

export const bpPopupPrefs = {
  get on() { return readFlag(KEY_ON, true); },
  get windows() { return readFlag(KEY_WIN, false); },
  set(key: "on" | "windows", value: boolean) {
    try {
      window.localStorage.setItem(key === "on" ? KEY_ON : KEY_WIN, value ? "1" : "0");
    } catch {
      /* private window */
    }
    window.dispatchEvent(new Event("hl-bp-popups"));
  },
};

type Pop = { id: string; src: string; title: string; text: string; glyph?: string; color?: string; sys: boolean; leaving?: boolean };

export function BpPopups() {
  const inbox = useStore((s) => s.shell?.title?.inbox);
  const [pops, setPops] = useState<Pop[]>([]);
  const [prefs, setPrefs] = useState(() => ({ on: bpPopupPrefs.on, windows: bpPopupPrefs.windows }));
  const seenInbox = useRef<Set<string> | null>(null);
  const sysSince = useRef<number>(Date.now());
  const seenSys = useRef<Set<string>>(new Set());
  const timers = useRef<Set<number>>(new Set());

  useEffect(() => () => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current.clear();
  }, []);

  useEffect(() => {
    const sync = () => setPrefs({ on: bpPopupPrefs.on, windows: bpPopupPrefs.windows });
    window.addEventListener("hl-bp-popups", sync);
    return () => window.removeEventListener("hl-bp-popups", sync);
  }, []);

  const show = (p: Pop) => {
    setPops((cur) => [p, ...cur.filter((x) => x.id !== p.id)].slice(0, 3));
    playBpSound("notify");
    const t1 = window.setTimeout(() => {
      timers.current.delete(t1);
      setPops((cur) => cur.map((x) => (x.id === p.id ? { ...x, leaving: true } : x)));
    }, 5200);
    const t2 = window.setTimeout(() => {
      timers.current.delete(t2);
      setPops((cur) => cur.filter((x) => x.id !== p.id));
    }, 5500);
    timers.current.add(t1);
    timers.current.add(t2);
  };

  useEffect(() => {
    const onTest = () => {
      show({
        id: "test:" + Date.now(),
        src: "Hybrid Launcher",
        title: "Test Notification",
        text: "This is how alerts appear in Big Picture Mode.",
        glyph: "\uEA8F",
        color: "var(--accentText)",
        sys: false,
      });
    };
    window.addEventListener("hl-bp-test-toast", onTest);
    return () => window.removeEventListener("hl-bp-test-toast", onTest);
  }, []);

  // New launcher alerts: the ones present when Big Picture opened are not news.
  useEffect(() => {
    if (!inbox) return;
    if (seenInbox.current === null) {
      seenInbox.current = new Set(inbox.map((i) => i.key));
      return;
    }
    for (const item of inbox) {
      if (seenInbox.current.has(item.key)) continue;
      seenInbox.current.add(item.key);
      if (prefs.on && !item.read) show({ id: "hl:" + item.key, src: "Hybrid Launcher", title: item.title, text: item.text, glyph: item.glyph, color: item.color, sys: false });
    }
  }, [inbox, prefs.on]);

  // Windows' notifications, only when asked for.
  useEffect(() => {
    if (!prefs.on || !prefs.windows) return;
    let live = true;
    const poll = () =>
      call<{ items: SysNote[] }>("sysnotes.list", { max: 12 })
        .then((r) => {
          if (!live || !r) return;
          for (const n of [...r.items].reverse()) {
            if (n.at <= sysSince.current || seenSys.current.has(n.id)) continue;
            seenSys.current.add(n.id);
            show({ id: "w:" + n.id, src: n.app, title: n.title, text: n.text, sys: true });
          }
          const newest = r.items[0]?.at;
          if (newest && newest > sysSince.current) sysSince.current = newest;
        })
        .catch(() => {});
    const id = window.setInterval(poll, 6000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [prefs.on, prefs.windows]);

  if (pops.length === 0) return null;
  return (
    <div className="bp-pops" aria-live="polite">
      {pops.map((p) => (
        <div key={p.id} className={"bp-pop" + (p.leaving ? " out" : "")} role="status">
          <span className={"bp-pop-ic" + (p.sys ? " sys" : "")} style={p.color && !p.sys ? { color: p.color } : undefined}>
            {p.sys ? p.src.slice(0, 1).toUpperCase() : <Glyph code={(p.glyph ?? "").charCodeAt(0).toString(16)} size={22} />}
          </span>
          <span className="bp-pop-copy">
            <span className="bp-pop-src">{p.src}</span>
            <span className="bp-pop-title">{p.title}</span>
            {p.text && <span className="bp-pop-text">{p.text}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
