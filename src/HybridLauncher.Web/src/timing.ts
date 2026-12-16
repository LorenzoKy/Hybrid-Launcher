// How quick a page is to show (the snappy pillar, docs/snappy.md): from the moment the route arrives to the first frame
// drawn with the page, then 1.5 s of frames watched for the ones missed. Sent to the app ("web.shown"), which logs it and
// gives it to the self-test; the same shape as MainWindow.Snappy's numbers (first frame, jank).
import { fire } from "./bridge";

let watching = 0;

export function measureShow(route: string, since: number) {
  const run = ++watching;
  // Two frames: the first one runs the layout of the change, the second is the one on screen.
  requestAnimationFrame(() =>
    requestAnimationFrame((t0) => {
      const firstFrame = t0 - since;
      // The app times this one from its own click, the message's way over included.
      fire("web.frame", { route });
      const deltas: number[] = [];
      let last = t0;
      const tick = (t: number) => {
        if (run !== watching) return;
        deltas.push(t - last);
        last = t;
        if (t - t0 < 1500) requestAnimationFrame(tick);
        else {
          const sorted = [...deltas].sort((a, b) => a - b);
          const frame = sorted[Math.floor(sorted.length / 2)] || 16.7;
          let missed = 0, jank = 0, worst = 0;
          for (const d of deltas) {
            worst = Math.max(worst, d);
            if (d > frame * 1.5) {
              missed += Math.round(d / frame) - 1;
              jank += d - frame;
            }
          }
          fire("web.shown", { route, firstFrame: Math.round(firstFrame), frame: Math.round(frame * 10) / 10, missed, jank: Math.round(jank), worst: Math.round(worst) });
        }
      };
      requestAnimationFrame(tick);
    }),
  );
}

/**
 * Catches the stalls the first-frame check does not: a script running 250 ms or more (the long task API) and a gap of
 * 700 ms or more between two frames while the window is shown. Each is sent to the app ("web.stall"), which logs it with the
 * route and the last thing the user did, so a "the launcher stalls" report points at the page that stalled and what ran.
 */
export function watchStalls() {
  let lastAction = "start";
  const note = (e: Event) => {
    const el = e.target as HTMLElement | null;
    lastAction = `${e.type} ${el?.tagName?.toLowerCase() ?? ""}${el?.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : ""} "${(el?.textContent ?? "").trim().slice(0, 30)}"`;
  };
  window.addEventListener("pointerdown", note, true);
  window.addEventListener("keydown", note, true);
  const route = () => location.hash || location.search || "";
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        if (e.duration >= 250) fire("web.stall", { kind: "script", ms: Math.round(e.duration), route: route(), last: lastAction, heap: Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576) });
    }).observe({ entryTypes: ["longtask"] });
  } catch { /* long tasks are not offered */ }
  let prev = 0;
  const tick = (t: number) => {
    const d = prev ? t - prev : 0;
    // Gaps above 30s (e.g. Modern Standby / sleep or launching an external stream like Moonlight) are suspend/background pauses, not UI stalls.
    if (d >= 700 && d < 30000 && document.visibilityState === "visible" && document.hasFocus()) {
      fire("web.stall", { kind: "frame", ms: Math.round(d), route: route(), last: lastAction, heap: 0 });
    }
    prev = t;
    requestAnimationFrame(tick);
  };
  // A hidden or unfocused window rests: reset the frame baseline so resuming never logs a bogus multi-minute stall.
  document.addEventListener("visibilitychange", () => { prev = 0; });
  window.addEventListener("blur", () => { prev = 0; });
  window.addEventListener("focus", () => { prev = 0; });
  requestAnimationFrame(tick);
}
