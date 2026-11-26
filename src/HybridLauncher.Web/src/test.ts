// What the self-test asks the page (MainWindow.SelfTest through WebHost.EvalAsync): the route shown, the errors the page
// caught since the last ask (scripts and React), how many elements it holds (the memory budget, docs/memory.md), and a
// scroll of the page shown, a command sent as a click sends it. Harmless outside the test: nothing here runs until asked.
import { fire, getState, testEvent } from "./bridge";
import { onNativeBpPadKey, type BpButtonKey } from "./bigpicture/bpPad";

const errors: string[] = [];

/**
 * One timed action of the self-test's "snappy" step (3.0.0-rc.9, the web UI's own measure): from the action to the first
 * frame drawn after the page changed (the first DOM change, then two frames: layout, then on screen), then 1.5 s of frames
 * watched for the ones missed, as timing.ts does for a route. "busy" is the longest script task seen in that time.
 */
export type Timed = { first: number; missed: number; jank: number; worst: number; frame: number; settled: number; busy: number; changed: boolean };
const times = new Map<string, Timed>();

function timeAction(label: string, action: () => void) {
  times.delete(label);
  const t0 = performance.now();
  let busy = 0;
  let longTasks: PerformanceObserver | null = null;
  try {
    longTasks = new PerformanceObserver((list) => list.getEntries().forEach((e) => (busy = Math.max(busy, e.duration))));
    longTasks.observe({ type: "longtask", buffered: false });
  } catch {
    longTasks = null;
  }
  let changedAt = -1;
  let lastChange = -1;
  const mo = new MutationObserver(() => {
    const now = performance.now();
    if (changedAt < 0) changedAt = now;
    lastChange = now;
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  const watch = (first: number) => {
    const deltas: number[] = [];
    let last = performance.now();
    const tick = (t: number) => {
      deltas.push(t - last);
      last = t;
      if (t - t0 < first + 1500) requestAnimationFrame(tick);
      else {
        mo.disconnect();
        longTasks?.disconnect();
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
        times.set(label, {
          first: Math.round(first), missed, jank: Math.round(jank), worst: Math.round(worst), frame: Math.round(frame * 10) / 10,
          settled: Math.round((lastChange > 0 ? lastChange : t0 + first) - t0), busy: Math.round(busy), changed: changedAt > 0,
        });
      }
    };
    requestAnimationFrame(tick);
  };
  // Wait for the page to change (up to 3 s: an action that changes nothing is reported as such), then two frames.
  const waitChange = () => {
    if (changedAt < 0 && performance.now() - t0 < 3000) { requestAnimationFrame(waitChange); return; }
    requestAnimationFrame(() => requestAnimationFrame((t) => watch(t - t0)));
  };
  action();
  requestAnimationFrame(waitChange);
}

window.addEventListener("error", (e) => errors.push(String(e.message || e.error)));
window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String((e.reason && e.reason.message) || e.reason)));

/** A React error boundary or a component reports what went wrong here. */
export function reportError(what: string) {
  errors.push(what);
}

declare global {
  interface Window {
    hlTest?: {
      state(): { route: string; errors: string; nodes: number };
      scroll(down: boolean): void;
      send(cmd: string, args?: Record<string, unknown>): void;
      pad(key: string): void;
      muted(): boolean;
      event(name: string, data: unknown): void;
      time(label: string, action: () => void): void;
      timed(label: string): Timed | null;
    };
  }
}

window.hlTest = {
  state() {
    const out = errors.splice(0, errors.length);
    return { route: getState().route, errors: out.join(" | "), nodes: document.getElementsByTagName("*").length };
  },
  scroll(down: boolean) {
    const page = document.querySelector<HTMLElement>(".page:not(.hidden)");
    let el: HTMLElement | null = page;
    for (const c of page ? Array.from(page.querySelectorAll<HTMLElement>("*")) : []) {
      const s = getComputedStyle(c);
      if ((s.overflowY === "auto" || s.overflowY === "scroll") && c.scrollHeight > c.clientHeight + 2) { el = c; break; }
    }
    el?.scrollBy({ top: down ? el.clientHeight * 0.9 : -el.clientHeight * 0.9, behavior: "smooth" });
  },
  /** A command to the app as a page click sends it (checks driven from outside: open a game, a tab, Big Picture). */
  send(cmd: string, args?: Record<string, unknown>) {
    fire(cmd, args ?? {});
  },
  /** A controller button, as the app sends it (Big Picture): A, B, X, Y, LB, RB, Up, Down, Left, Right, Menu, View… */
  pad(key: string) {
    onNativeBpPadKey(key as BpButtonKey);
  },
  /** An app event as if the app sent it (the floating mod bar is checked with a made-up "live" state). */
  event(name: string, data: unknown) {
    testEvent(name, data);
  },
  /** Times an action (the "snappy" step): read the result with timed(label) once it is there. */
  time(label: string, action: () => void) {
    timeAction(label, action);
  },
  timed(label: string) {
    return times.get(label) ?? null;
  },
  /** True when the copy was started by the test scripts (HL_MUTE_SOUNDS=1): no sound plays, Big Picture's included. */
  muted() {
    return !!getState().shell?.system?.mutedForTests;
  },
};
