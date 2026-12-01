// The controller inside the pages (3.0). The app reads the controller (MainWindow.Gamepad) and sends what a press means
// ("pad" events); this moves the page's focus the way the stick points (to the nearest control in that direction, as a
// console does), presses, closes, steps through tabs and scrolls with the same glide as the mouse wheel. While the
// controller is in use the focused control wears a ring (body.pad-focus); the mouse takes it away again.
import { closeTopLayer, fire } from "./bridge";
import { noteBpPadInput, playBpSound } from "./bigpicture/bpAudio";
import { bpCancelScroll, bpPadCaptured } from "./bigpicture/bpPad";

type PadEvent = {
  move?: "up" | "down" | "left" | "right";
  press?: boolean;
  back?: boolean;
  menu?: boolean;
  qam?: boolean;
  tab?: number;
  page?: number;
  drive?: number;
  driveX?: number;
  scroll?: [number, number];
  focus?: "list" | "search" | "page";
};

const FOCUSABLE =
  'button:not([disabled]), a[href], a.link, input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [role="button"], [role="tab"], [role="menuitem"], [data-pad]';

/** The layer the controller works in: the top window or popover when one is open, else Big Picture or the shell. */
function scope(): Element {
  const layers = document.querySelectorAll(".modal-scrim, .bp-modal, .bp-qam, .feature-sheet, .popover, .props-scrim, .customize-scrim, .hl-fly");
  for (let i = layers.length - 1; i >= 0; i--) {
    const el = layers[i] as HTMLElement;
    if (el.offsetParent !== null || getComputedStyle(el).position === "fixed") return el;
  }
  const bp = document.querySelector(".bp-root") as HTMLElement | null;
  if (bp && getComputedStyle(bp).display !== "none") return bp;
  return document.querySelector(".shell-root") ?? document.body;
}

function visible(el: HTMLElement): boolean {
  if (el.closest("[aria-hidden='true'], .hidden, [hidden]")) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) return false;
  const style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
}

function candidates(): HTMLElement[] {
  return Array.from(scope().querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
}

/** The control nearest the focus in a direction: the one whose centre is closest along it, with sideways distance weighed more. */
function nearest(from: DOMRect, dir: NonNullable<PadEvent["move"]>, list: HTMLElement[], current: HTMLElement | null): HTMLElement | null {
  const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
  const sameRowOverlap = (r: DOMRect) => r.bottom > from.top + 4 && r.top < from.bottom - 4;
  const sameColOverlap = (r: DOMRect) => r.right > from.left + 4 && r.left < from.right - 4;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === current || (current && (current.contains(el) || el.contains(current)))) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2, ey = r.top + r.height / 2;
    let along: number, side: number;
    switch (dir) {
      case "up": along = from.top - r.bottom; side = Math.abs(ex - cx); if (ey >= cy - 1) continue; break;
      case "down": along = r.top - from.bottom; side = Math.abs(ex - cx); if (ey <= cy + 1) continue; break;
      case "left": along = from.left - r.right; side = Math.abs(ey - cy); if (ex >= cx - 1) continue; break;
      default: along = r.left - from.right; side = Math.abs(ey - cy); if (ex <= cx + 1) continue; break;
    }
    const aligned = (dir === "left" || dir === "right") ? sameRowOverlap(r) : sameColOverlap(r);
    // Prefer controls in the same visual row/column so stray header or corner icons never steal focus across bands.
    const score = Math.max(0, along) + side * (aligned ? 1.8 : 2.8) + (aligned ? 0 : 90);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

function focusEl(el: HTMLElement) {
  document.body.classList.add("pad-focus");
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
}

function current(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null;
  return a && a !== document.body && scope().contains(a) && visible(a) ? a : null;
}

/** The first control of the page shown (or of the open window). */
export function focusFirst() {
  const layer = scope();
  const bp = layer.classList.contains("bp-root") ? layer : null;
  const page = bp
    ? (bp.querySelector(".bp-main") ?? bp)
    : layer.classList.contains("shell-root")
      ? (document.querySelector(".page-stage .page:not(.hidden)") ?? layer)
      : layer;
  const first = Array.from(page.querySelectorAll<HTMLElement>(FOCUSABLE)).find(visible) ?? candidates()[0];
  if (first) focusEl(first);
}

function move(dir: NonNullable<PadEvent["move"]>) {
  const cur = current();
  // Text boxes keep left/right for moving inside non-empty text, but let an empty box (or edge caret) exit cleanly.
  if (cur && (dir === "left" || dir === "right") && (cur instanceof HTMLInputElement && cur.type !== "checkbox" && cur.type !== "range")) {
    const len = cur.value.length;
    const atEdge = len === 0
      || (dir === "right" && cur.selectionStart === len && cur.selectionEnd === len)
      || (dir === "left" && cur.selectionStart === 0 && cur.selectionEnd === 0);
    if (!atEdge) return;
  }
  if (cur instanceof HTMLInputElement && cur.type === "range" && (dir === "left" || dir === "right")) {
    const step = Number(cur.step) || 1;
    cur.valueAsNumber = Math.min(Number(cur.max), Math.max(Number(cur.min), cur.valueAsNumber + (dir === "right" ? step : -step)));
    cur.dispatchEvent(new Event("input", { bubbles: true }));
    cur.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if (!cur) { focusFirst(); return; }

  const rect = cur.getBoundingClientRect();
  // Crossing from the sidebar or Settings nav rail into the active page on D-Pad Right: jump directly to page controls
  // unless moving along the sidebar's own top icon row (search -> filter -> collapse).
  if (dir === "right") {
    const inSidebar = cur.closest(".sidebar");
    if (inSidebar) {
      const inTopRow = cur.closest(".pane-top");
      if (inTopRow) {
        const sameRow = Array.from(inTopRow.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
          if (!visible(el) || el === cur) return false;
          const r = el.getBoundingClientRect();
          return Math.abs((r.top + r.height / 2) - (rect.top + rect.height / 2)) < 24 && r.left >= rect.right - 4;
        });
        if (sameRow.length > 0) {
          const hit = nearest(rect, "right", sameRow, cur);
          if (hit) { playBpSound("nav"); focusEl(hit); return; }
        }
      }
      const page = document.querySelector<HTMLElement>(".page-stage .page:not(.hidden)");
      if (page) {
        const pageItems = Array.from(page.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
        const hit = nearest(rect, "right", pageItems, cur) ?? pageItems[0];
        if (hit) { playBpSound("nav"); focusEl(hit); return; }
      }
    }
    if (cur.closest(".settings-nav, .settings-rail")) {
      const body = document.querySelector<HTMLElement>(".page:not(.hidden) .settings-body");
      if (body) {
        const bodyItems = Array.from(body.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
        const hit = nearest(rect, "right", bodyItems, cur) ?? bodyItems[0];
        if (hit) { playBpSound("nav"); focusEl(hit); return; }
      }
    }
  }

  // Keep Up/Down inside the current vertically scrollable pane (e.g. .settings-body, .sidebar) while it still has
  // content in that direction, instead of jumping sideways into another column's rail.
  if (dir === "up" || dir === "down") {
    const pane = scrollableAncestor(cur);
    if (pane) {
      const paneItems = Array.from(pane.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
      const hit = nearest(rect, dir, paneItems, cur);
      if (hit) { playBpSound("nav"); focusEl(hit); return; }
      const canScroll = dir === "down"
        ? pane.scrollTop + pane.clientHeight < pane.scrollHeight - 4
        : pane.scrollTop > 4;
      if (canScroll) {
        pane.scrollBy({ top: dir === "down" ? 260 : -260, behavior: "smooth" });
        return;
      }
    }
  }

  const next = nearest(rect, dir, candidates(), cur);
  if (next) { playBpSound("nav"); focusEl(next); }
  else if (dir === "up" || dir === "down") glidePush(dir === "down" ? 240 : -240);
}

function press() {
  const cur = current();
  if (!cur) { focusFirst(); return; }
  if (cur instanceof HTMLInputElement && (cur.type === "checkbox" || cur.type === "radio")) { cur.click(); return; }
  if (cur instanceof HTMLSelectElement) {
    // A native drop-down cannot be opened by script: step to the next choice instead (wraps).
    cur.selectedIndex = (cur.selectedIndex + 1) % Math.max(1, cur.options.length);
    cur.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  playBpSound("select");
  cur.click();
}

function contextMenu() {
  const cur = current();
  if (!cur) return;
  const r = cur.getBoundingClientRect();
  cur.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
}

function stepTab(by: number) {
  // The game page's tab row or Settings' side list: the tab after (or before) the open one.
  const tabs = Array.from(document.querySelectorAll<HTMLElement>(".page:not(.hidden) [role='tab'], .page:not(.hidden) [data-tab]")).filter(visible);
  if (tabs.length === 0) return;
  const at = Math.max(0, tabs.findIndex((t) => t.getAttribute("aria-selected") === "true" || t.classList.contains("active") || t.classList.contains("selected")));
  const next = tabs[(at + by + tabs.length) % tabs.length];
  next.click();
  focusEl(next);
}

// ---------- scrolling: the same glide as the wheel ----------

function isHorizontalStrip(el: HTMLElement): boolean {
  return el.matches(".bp-carousel, [data-bp-flow='row'], .bp-nav, .bp-detail-tabs, .bp-filter-pills");
}

function isVertScrollable(el: HTMLElement): boolean {
  if (isHorizontalStrip(el)) return false;
  const s = getComputedStyle(el);
  if (s.overflowY !== "auto" && s.overflowY !== "scroll") return false;
  return el.scrollHeight > el.clientHeight + 8;
}

function scrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  const layer = scope() as HTMLElement;
  for (let p: HTMLElement | null = el; p && p !== layer.parentElement; p = p.parentElement) {
    if (isVertScrollable(p)) return p;
  }
  return null;
}

function activePageScroller(layer: HTMLElement): HTMLElement | null {
  const activePage = layer.querySelector<HTMLElement>(".page:not(.hidden)")
    ?? document.querySelector<HTMLElement>(".page:not(.hidden)");
  if (!activePage) return null;
  for (const sel of [".settings-body", ".page-scroll"]) {
    const el = activePage.querySelector<HTMLElement>(sel);
    if (el && isVertScrollable(el)) return el;
  }
  if (isVertScrollable(activePage)) return activePage;
  let best: HTMLElement | null = null;
  let bestArea = 0;
  for (const el of activePage.querySelectorAll<HTMLElement>("*")) {
    if (el.closest(".settings-nav, .settings-rail") || !isVertScrollable(el)) continue;
    const r = el.getBoundingClientRect();
    const area = r.width * r.height;
    if (area > bestArea) { bestArea = area; best = el; }
  }
  return best;
}

function scroller(): HTMLElement | null {
  const layer = scope() as HTMLElement;
  const cur = current();
  const start = cur && layer.contains(cur) ? cur : null;
  // When focused on Settings' left navigation rail, right-stick / LT / RT scroll the Settings content pane.
  if (start && !start.closest(".settings-nav, .settings-rail")) {
    const anc = scrollableAncestor(start);
    if (anc) return anc;
  }
  if (layer.classList.contains("bp-qam")) {
    const q = layer.querySelector<HTMLElement>(".bp-qam-body");
    if (q) return q;
  }
  if (layer.classList.contains("bp-modal") || layer.classList.contains("modal-scrim")) {
    const inside = Array.from(layer.querySelectorAll<HTMLElement>("*")).find(isVertScrollable);
    if (inside) return inside;
    if (isVertScrollable(layer)) return layer;
  }
  if (layer.classList.contains("bp-root")) {
    return layer.querySelector<HTMLElement>(".bp-main");
  }
  const pageScroller = activePageScroller(layer);
  if (pageScroller) return pageScroller;
  return document.querySelector<HTMLElement>(".bp-main, .page:not(.hidden) .settings-body, .page:not(.hidden) .page-scroll, .page:not(.hidden)");
}

let driveRate = 0;
let driveLast = 0;
let driveVel = 0;
let driveCarry = 0;
let driveRaf = 0;

function driveTick(t: number) {
  const dt = driveLast ? Math.min(50, t - driveLast) / 1000 : 0;
  driveLast = t;
  // Toward the asked speed, eased; let go, it slows down as the wheel's glide does.
  const k = driveRate === 0 ? 1 - Math.exp(-dt * 7) : 1 - Math.exp(-dt * 14);
  driveVel += (driveRate - driveVel) * k;
  const el = scroller();
  if (el) {
    bpCancelScroll(el);
    // Accumulate sub-pixel deltas across high-refresh frames (e.g. 120-240 Hz) so slow stick tilts never truncate to 0.
    driveCarry += driveVel * dt;
    const step = Math.trunc(driveCarry);
    if (step !== 0) {
      driveCarry -= step;
      const before = el.scrollTop;
      el.scrollTop = before + step;
      if (el.scrollTop === before) driveCarry = 0;
    }
  } else {
    driveCarry = 0;
  }
  if (Math.abs(driveVel) < 4 && driveRate === 0) { driveVel = 0; driveCarry = 0; driveRaf = 0; driveLast = 0; return; }
  driveRaf = requestAnimationFrame(driveTick);
}

function drive(rate: number) {
  driveRate = rate;
  if (!driveRaf) { driveLast = 0; driveCarry = 0; driveRaf = requestAnimationFrame(driveTick); }
}

let driveXRate = 0;
let driveXLast = 0;
let driveXVel = 0;
let driveXCarry = 0;
let driveXRaf = 0;

function horizScroller(): HTMLElement | null {
  const inBp = !!document.querySelector(".bp-root");
  if (!inBp) return null;
  const row = (current()?.closest(".bp-carousel, [data-bp-flow='row']") as HTMLElement | null)
    ?? document.querySelector<HTMLElement>(".bp-carousel");
  return row && row.scrollWidth > row.clientWidth + 4 ? row : null;
}

function driveXTick(t: number) {
  const dt = driveXLast ? Math.min(50, t - driveXLast) / 1000 : 0;
  driveXLast = t;
  const k = driveXRate === 0 ? 1 - Math.exp(-dt * 8) : 1 - Math.exp(-dt * 14);
  driveXVel += (driveXRate - driveXVel) * k;
  const row = horizScroller();
  if (row) {
    bpCancelScroll(row);
    driveXCarry += driveXVel * dt;
    const step = Math.trunc(driveXCarry);
    if (step !== 0) {
      driveXCarry -= step;
      const before = row.scrollLeft;
      row.scrollLeft = before + step;
      if (row.scrollLeft === before) driveXCarry = 0;
    }
  } else {
    driveXCarry = 0;
  }
  if (Math.abs(driveXVel) < 4 && driveXRate === 0) { driveXVel = 0; driveXCarry = 0; driveXRaf = 0; driveXLast = 0; return; }
  driveXRaf = requestAnimationFrame(driveXTick);
}

function driveX(rate: number) {
  driveXRate = rate;
  if (!driveXRaf) { driveXLast = 0; driveXCarry = 0; driveXRaf = requestAnimationFrame(driveXTick); }
}

function glidePush(px: number) {
  const el = scroller();
  if (el) el.scrollBy({ top: px, behavior: "smooth" });
}

function page(share: number) {
  const el = scroller();
  if (el) el.scrollBy({ top: share * el.clientHeight, behavior: "smooth" });
}

export function onPad(e: PadEvent) {
  if (bpPadCaptured()) {
    drive(0);
    driveX(0);
    return;
  }
  document.body.classList.add("pad-focus");
  noteBpPadInput();
  const inBp = !!document.querySelector(".bp-root");
  if (e.qam && inBp) {
    window.dispatchEvent(new CustomEvent("bp-pad", { detail: { qam: true } }));
    return;
  }
  if (e.move) move(e.move);
  else if (e.press) press();
  else if (e.back) {
    if (inBp) {
      if (!closeTopLayer()) window.dispatchEvent(new CustomEvent("bp-pad", { detail: { back: true } }));
      return;
    }
    // A window or popover first, then the page before.
    if (!closeTopLayer()) fire("shell.back");
  } else if (e.menu) {
    if (inBp) {
      const cur = current();
      if (cur?.closest("[data-bp-card]") || cur?.classList.contains("bp-card") || cur?.closest(".bp-hero-actions")) {
        contextMenu();
      } else {
        window.dispatchEvent(new CustomEvent("bp-pad", { detail: { menu: true } }));
      }
    } else {
      contextMenu();
    }
  } else if (e.tab) {
    if (inBp) window.dispatchEvent(new CustomEvent("bp-pad", { detail: { tab: e.tab } }));
    else stepTab(e.tab);
  } else if (e.page) page(e.page);
  else if (e.drive !== undefined) drive(e.drive);
  else if (e.driveX !== undefined) driveX(e.driveX);
  else if (e.scroll) {
    // Only pan an explicit horizontal carousel/strip (never pan the Desktop main .page/.page-stage horizontally).
    const row = (current()?.closest(".bp-carousel, [data-bp-flow='row']") as HTMLElement | null)
      ?? (inBp ? document.querySelector<HTMLElement>(".bp-carousel") : null);
    if (row && row.scrollWidth > row.clientWidth + 4) row.scrollLeft += e.scroll[0];
  } else if (e.focus === "search") {
    if (inBp) {
      window.dispatchEvent(new CustomEvent("bp-pad", { detail: { search: true } }));
      return;
    }
    const box = document.querySelector<HTMLInputElement>(".sidebar input[type='search'], .sidebar .search input, .sidebar input");
    if (box) { box.focus(); box.select(); }
  } else if (e.focus === "list") {
    const sel = document.querySelector<HTMLElement>(".sidebar .selected, .sidebar [aria-current='true']") ?? document.querySelector<HTMLElement>(".sidebar button");
    if (sel) focusEl(sel);
  } else if (e.focus === "page") {
    window.setTimeout(focusFirst, 120);
  }
}

// Track global pointer position so Big Picture's GPU-composited cursor opens at the exact pointer location
// and hides immediately whenever controller input arrives.
export const lastPointerState = { x: -1, y: -1, active: false };
let sleepAnchor = { x: -1, y: -1 };

function sleepPointer() {
  lastPointerState.active = false;
  sleepAnchor = { x: lastPointerState.x, y: lastPointerState.y };
}

window.addEventListener("hl-pad-input", sleepPointer);

function wakePointerFromEvent(x: number, y: number, movedEnough: boolean) {
  lastPointerState.x = x;
  lastPointerState.y = y;
  if (!movedEnough) return;
  lastPointerState.active = true;
  document.body.classList.remove("pad-focus");
  window.dispatchEvent(new CustomEvent("hl-pointer-wake", { detail: { x, y } }));
}

window.addEventListener("mousemove", (e) => {
  const asleep = !lastPointerState.active || document.body.classList.contains("pad-focus");
  if (!asleep) {
    // Once awake, mirror every single pixel update so precision hovering never stalls or lags.
    wakePointerFromEvent(e.clientX, e.clientY, true);
    return;
  }
  const ax = sleepAnchor.x;
  const ay = sleepAnchor.y;
  const travel = ax < 0 ? 99 : Math.hypot(e.clientX - ax, e.clientY - ay);
  const moved = travel > 4 || Math.abs(e.movementX) > 2 || Math.abs(e.movementY) > 2;
  wakePointerFromEvent(e.clientX, e.clientY, moved);
}, { passive: true });

window.addEventListener("mousedown", (e) => {
  wakePointerFromEvent(e.clientX, e.clientY, true);
}, { passive: true });
