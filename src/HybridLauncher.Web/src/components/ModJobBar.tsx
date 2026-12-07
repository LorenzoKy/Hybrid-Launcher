// Floating background activity bar (bottom center): tracks both mod installs/updates (GameJobs) and active game downloads
// (Downloads) whenever the user switches to another tab. Clicking opens the game's page or Downloads tab; hovering reveals a
// clean dismiss (×) button so the user can tuck it away if it gets in the way.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fire, useStore } from "../bridge";
import { sized } from "./Cover";
import { Glyph } from "../icons";
import { ftx, tx } from "../strings";
import type { LiveModJob } from "../types";

const DONE_MS = 2200;

type ShownMod = LiveModJob & { done?: boolean };

function ActivityCover({ src, fallbackGlyph, size }: { src?: string | null; fallbackGlyph: string; size: number }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  if (!src || broken) {
    return <Glyph code={fallbackGlyph} size={size} />;
  }
  if (/\.webm(\?|&|$)/i.test(src)) {
    return (
      <video
        src={src}
        autoPlay
        loop
        muted
        playsInline
        disablePictureInPicture
        onError={() => setBroken(true)}
      />
    );
  }
  return <img src={sized(src, 96)} alt="" draggable={false} onError={() => setBroken(true)} />;
}

export function ModJobBar({ bigPicture }: { bigPicture: boolean }) {
  const mods = useStore((s) => s.live.mods);
  const jobs = useStore((s) => s.live.jobs);
  const route = useStore((s) => s.route);
  const routeId = useStore((s) => s.routeId);
  const libGames = useStore((s) => s.library?.games);
  const libOwned = useStore((s) => s.library?.owned);
  const [ended, setEnded] = useState<ShownMod[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const prevMods = useRef<LiveModJob[]>([]);
  const doneTimers = useRef<Map<string, number>>(new Map());

  useEffect(() => () => {
    for (const id of doneTimers.current.values()) window.clearTimeout(id);
    doneTimers.current.clear();
  }, []);

  useEffect(() => {
    const now = mods ?? [];
    for (const m of now) {
      const k = `${m.gameId}:${m.kind}`;
      const existing = doneTimers.current.get(k);
      if (existing !== undefined) {
        window.clearTimeout(existing);
        doneTimers.current.delete(k);
      }
    }
    const gone = prevMods.current.filter((p) => !now.some((m) => m.gameId === p.gameId && m.kind === p.kind));
    prevMods.current = now;
    if (gone.length === 0) return;
    setEnded((e) => [...e.filter((x) => !gone.some((g) => g.gameId === x.gameId && g.kind === x.kind)), ...gone.map((g) => ({ ...g, done: true }))]);
    for (const g of gone) {
      const k = `${g.gameId}:${g.kind}`;
      const prev = doneTimers.current.get(k);
      if (prev !== undefined) window.clearTimeout(prev);
      const timer = window.setTimeout(() => {
        doneTimers.current.delete(k);
        setEnded((e) => e.filter((x) => !(x.gameId === g.gameId && x.kind === g.kind)));
        setDismissed((d) => {
          if (!d.has(`mod:${k}`)) return d;
          const next = new Set(d);
          next.delete(`mod:${k}`);
          return next;
        });
      }, DONE_MS);
      doneTimers.current.set(k, timer);
    }
  }, [mods]);

  // Clear dismissed download keys once those downloads disappear so a future download shows up again.
  useEffect(() => {
    const activeIds = new Set(Object.keys(jobs ?? {}).map((id) => `dl:${id}`));
    setDismissed((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (k.startsWith("dl:") && !activeIds.has(k)) { changed = true; continue; }
        next.add(k);
      }
      return changed ? next : prev;
    });
  }, [jobs]);

  const dismiss = (key: string) => setDismissed((prev) => new Set(prev).add(key));

  const allMods: ShownMod[] = [...(mods ?? []), ...ended.filter((e) => !(mods ?? []).some((m) => m.gameId === e.gameId))];
  const visibleMods = (bigPicture ? allMods : allMods.filter((m) => !(route === "game" && routeId === m.gameId)))
    .filter((m) => !dismissed.has(`mod:${m.gameId}:${m.kind}`));

  // Background game downloads: shown whenever the user is NOT on the Downloads tab (and not dismissed).
  const activeDownloads = Object.entries(jobs ?? {})
    .filter(([id, j]) => {
      if (j.state !== "downloading" && j.state !== "waiting") return false;
      if (j.queued) return false;
      if (!bigPicture && route === "downloads") return false;
      return !dismissed.has(`dl:${id}`);
    })
    .map(([id, j]) => ({
      id,
      key: `dl:${id}`,
      title: j.title || libGames?.[id]?.title || libOwned?.[id]?.name || id,
      cover: libGames?.[id]?.cover ?? libOwned?.[id]?.cover ?? null,
      job: j,
    }));

  if (visibleMods.length === 0 && activeDownloads.length === 0) return null;

  return createPortal(
    <div className={"hl-modjobs" + (bigPicture ? " bp" : "")} aria-live="polite">
      {activeDownloads.slice(0, 2).map((d) => {
        const known = d.job.known && d.job.fraction >= 0;
        const pct = known ? Math.round(d.job.fraction * 100) : 0;
        const meta = [
          d.job.speed || "",
          d.job.eta ? ftx("{0} left", d.job.eta) : "",
        ].filter(Boolean).join(" · ");
        const stageText = meta || d.job.text || tx("Downloading…");
        return (
          <div key={d.key} className="hl-modjob-wrap">
            {bigPicture ? (
              <div className="hl-modjob" role="status">
                <span className="hl-modjob-art" aria-hidden>
                  <ActivityCover src={d.cover} fallbackGlyph="E896" size={22} />
                </span>
                <span className="hl-modjob-text">
                  <span className="hl-modjob-title">{d.title}</span>
                  <span className="hl-modjob-status">
                    <span className="hl-modjob-stage">{stageText}</span>
                    {known && <span className="hl-modjob-pct">{pct}%</span>}
                  </span>
                  <span className={"hl-modjob-track" + (!known ? " indeterminate" : "") + (d.job.error ? " failed" : "")}>
                    <span className="hl-modjob-fill" style={{ transform: `scaleX(${pct / 100})` }} />
                  </span>
                </span>
              </div>
            ) : (
              <button
                type="button"
                className="hl-modjob"
                title={tx("Open Downloads")}
                onClick={() => fire("shell.nav", { route: "downloads" })}
              >
                <span className="hl-modjob-art" aria-hidden>
                  <ActivityCover src={d.cover} fallbackGlyph="E896" size={18} />
                </span>
                <span className="hl-modjob-text">
                  <span className="hl-modjob-title">{d.title}</span>
                  <span className="hl-modjob-status">
                    <span className="hl-modjob-stage">{stageText}</span>
                    {known && <span className="hl-modjob-pct">{pct}%</span>}
                  </span>
                  <span className={"hl-modjob-track" + (!known ? " indeterminate" : "") + (d.job.error ? " failed" : "")}>
                    <span className="hl-modjob-fill" style={{ transform: `scaleX(${pct / 100})` }} />
                  </span>
                </span>
              </button>
            )}
            {!bigPicture && (
              <button
                type="button"
                className="hl-modjob-x"
                aria-label={tx("Dismiss")}
                title={tx("Dismiss")}
                onClick={(e) => { e.stopPropagation(); dismiss(d.key); }}
              >
                <Glyph code="E711" size={10} />
              </button>
            )}
          </div>
        );
      })}

      {visibleMods.slice(0, 2).map((m) => {
        const known = m.fraction >= 0 && !m.done;
        const pct = m.done ? 100 : known ? Math.round(m.fraction * 100) : 0;
        const cover = libGames?.[m.gameId]?.cover ?? libOwned?.[m.gameId]?.cover ?? null;
        const failed = m.failed;
        const status = m.done ? (failed ? tx("Failed") : tx("Done")) : m.stage || (known ? `${pct}%` : tx("Working…"));
        const key = `mod:${m.gameId}:${m.kind}`;
        const body = (
          <>
            <span className="hl-modjob-art" aria-hidden>
              <ActivityCover src={cover} fallbackGlyph="E896" size={bigPicture ? 22 : 18} />
            </span>
            <span className="hl-modjob-text">
              <span className="hl-modjob-title">{ftx("{0} in {1}", m.what, m.title)}</span>
              <span className="hl-modjob-status">
                <span className="hl-modjob-stage">{status}</span>
                {known && m.stage && <span className="hl-modjob-pct">{pct}%</span>}
              </span>
              <span className={"hl-modjob-track" + (!known && !m.done ? " indeterminate" : "") + (failed ? " failed" : m.done ? " done" : "")}>
                <span className="hl-modjob-fill" style={{ transform: `scaleX(${pct / 100})` }} />
              </span>
            </span>
          </>
        );
        return (
          <div key={key} className="hl-modjob-wrap">
            {bigPicture ? (
              <div className={"hl-modjob" + (m.done ? " ending" : "")} role="status">{body}</div>
            ) : (
              <button
                type="button"
                className={"hl-modjob" + (m.done ? " ending" : "")}
                title={tx("Open the game's page")}
                onClick={() => fire("library.open", { id: m.gameId })}
              >
                {body}
              </button>
            )}
            {!bigPicture && (
              <button
                type="button"
                className="hl-modjob-x"
                aria-label={tx("Dismiss")}
                title={tx("Dismiss")}
                onClick={(e) => { e.stopPropagation(); dismiss(key); }}
              >
                <Glyph code="E711" size={10} />
              </button>
            )}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
