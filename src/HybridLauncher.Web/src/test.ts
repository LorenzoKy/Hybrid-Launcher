// What the self-test asks the page (MainWindow.SelfTest through WebHost.EvalAsync): the route shown, the errors the page
// caught since the last ask (scripts and React), how many elements it holds (the memory budget, docs/memory.md), and a
// scroll of the page shown, a command sent as a click sends it. Harmless outside the test: nothing here runs until asked.
import { fire, getState, testEvent } from "./bridge";
import { onNativeBpPadKey, type BpButtonKey } from "./bigpicture/bpPad";

const errors: string[] = [];

window.addEventListener("error", (e) => errors.push(String(e.message || e.error)));
window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String((e.reason && e.reason.message) || e.reason)));

/** A React error boundary or a component reports what went wrong here. */
export function reportError(what: string) {
  errors.push(what);
}

declare global {
  interface Window {
    hlTest?: { state(): { route: string; errors: string; nodes: number }; scroll(down: boolean): void; send(cmd: string, args?: Record<string, unknown>): void; pad(key: string): void; muted(): boolean; event(name: string, data: unknown): void };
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
  /** True when the copy was started by the test scripts (HL_MUTE_SOUNDS=1): no sound plays, Big Picture's included. */
  muted() {
    return !!getState().shell?.system?.mutedForTests;
  },
};
