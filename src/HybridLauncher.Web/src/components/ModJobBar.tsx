// 3.0.0-rc.7: the floating progress bar of a mod being installed or removed (OptiScaler, ReShade, RenoDX, Luma, DXVK, Ultra+).
// The game page shows the job in its own tab; once the user goes elsewhere (another page, another game, Big Picture) this bar
// at the bottom of the window keeps the progress in view, in real time, from the "live" event (Web/LiveFeed.cs, GameJobs).
// On the desktop pages a click opens the game's page; in Big Picture it is only shown (the controller never stops on it).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fire, useStore } from "../bridge";
import { Glyph } from "../icons";
import { ftx, tx } from "../strings";
import type { LiveModJob } from "../types";

/** How long a finished job stays on the bar (full, "Done") before it slides away. */
const DONE_MS = 2200;

type Shown = LiveModJob & { done?: boolean };

export function ModJobBar({ bigPicture }: { bigPicture: boolean }) {
  const mods = useStore((s) => s.live.mods);
  const route = useStore((s) => s.route);
  const routeId = useStore((s) => s.routeId);
  const covers = useStore((s) => s.library?.games);
  const [ended, setEnded] = useState<Shown[]>([]);
  const prev = useRef<LiveModJob[]>([]);

  // A job that left the list finished (or failed): kept for a moment as "Done", so the bar does not just vanish at 97%.
  useEffect(() => {
    const now = mods ?? [];
    const gone = prev.current.filter((p) => !now.some((m) => m.gameId === p.gameId && m.kind === p.kind));
    prev.current = now;
    if (gone.length === 0) return;
    setEnded((e) => [...e.filter((x) => !gone.some((g) => g.gameId === x.gameId)), ...gone.map((g) => ({ ...g, done: true }))]);
    const timer = window.setTimeout(() => setEnded((e) => e.filter((x) => !gone.some((g) => g.gameId === x.gameId && g.kind === x.kind))), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [mods]);

  const all: Shown[] = [...(mods ?? []), ...ended.filter((e) => !(mods ?? []).some((m) => m.gameId === e.gameId))];
  // On the desktop the game's own page already shows the job: the bar is for the other pages.
  const list = bigPicture ? all : all.filter((m) => !(route === "game" && routeId === m.gameId));
  if (list.length === 0) return null;

  return createPortal(
    <div className={"hl-modjobs" + (bigPicture ? " bp" : "")} aria-live="polite">
      {list.slice(0, 3).map((m) => {
        const known = m.fraction >= 0 && !m.done;
        const pct = m.done ? 100 : known ? Math.round(m.fraction * 100) : 0;
        const cover = covers?.[m.gameId]?.cover;
        const failed = m.failed;
        const status = m.done ? (failed ? tx("Failed") : tx("Done")) : m.stage || (known ? `${pct}%` : tx("Working…"));
        const body = (
          <>
            <span className="hl-modjob-art" aria-hidden>
              {cover ? <img src={cover} alt="" draggable={false} /> : <Glyph code="E896" size={bigPicture ? 20 : 16} />}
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
        const key = `${m.gameId}:${m.kind}`;
        return bigPicture ? (
          <div key={key} className={"hl-modjob" + (m.done ? " ending" : "")} role="status">{body}</div>
        ) : (
          <button
            key={key}
            type="button"
            className={"hl-modjob" + (m.done ? " ending" : "")}
            title={tx("Open the game's page")}
            onClick={() => fire("library.open", { id: m.gameId })}
          >
            {body}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
