import { closeTopLayer, fire } from "../bridge";
import { noteBpPadInput, playBpSound } from "./bpAudio";

export type BpButtonKey =
  | "Up" | "Down" | "Left" | "Right"
  | "A" | "B" | "X" | "Y"
  | "LB" | "RB" | "LT" | "RT"
  | "Menu" | "View" | "Home" | "L3" | "R3";

export interface BpPadStateSnapshot {
  pressed: string[];
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  lt: number;
  rt: number;
}

export interface BpInputHandlers {
  onBack: () => void;
  onPlay: () => void;
  onOptions: (anchor?: HTMLElement | null) => void;
  /** Y on a game tile: the game's details (A on a tile starts the game, or installs one that is not installed). */
  onDetails?: (anchor: HTMLElement) => void;
  onSearch: () => void;
  onQam: () => void;
  onShoulder: (dir: -1 | 1) => void;
  onSurprise?: () => void;
  onHelp?: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]):not([type="hidden"]), [tabindex]:not([tabindex="-1"]), [role="tab"], [data-bp-focusable]';

let activeHandlers: BpInputHandlers | null = null;

// ---------------------------------------------------------------------------------------------------------------------
// What the controller's face buttons do on the focused element (the console's way: every screen says what A, X and Y do
// right where you are, and the bar at the bottom shows exactly that). An element (or a container around it) is given its
// actions with padActions({...}) as a ref; X and Y run the nearest one up from the focus, else the screen's default.

export type PadAction = { label: string; run: () => void };
export type PadActions = { a?: string; x?: PadAction; y?: PadAction };
const padMap = new WeakMap<Element, PadActions>();
const focusListeners = new Set<() => void>();

/** A ref callback that gives an element its controller actions. */
export function padActions(actions: PadActions) {
  return (el: HTMLElement | null) => {
    if (el) padMap.set(el, actions);
  };
}

/** The actions in force at the focus: each button from the nearest element up the tree that names it. */
export function focusedPadActions(): PadActions {
  const out: PadActions = {};
  for (let el: Element | null = document.activeElement; el; el = el.parentElement) {
    const p = padMap.get(el);
    if (!p) continue;
    out.a ??= p.a;
    out.x ??= p.x;
    out.y ??= p.y;
    if (out.a && out.x && out.y) break;
  }
  return out;
}

const RING_ATTR = "data-bp-ring";
let lastReportedHasFocus: boolean | null = null;
let currentRingEl: Element | null = null;

function reportWebFocus(hasFocus: boolean) {
  if (lastReportedHasFocus === hasFocus) return;
  lastReportedHasFocus = hasFocus;
  fire("web.focus", { hasFocus });
}

function clearBpFocusRing(except?: Element | null) {
  if (currentRingEl && currentRingEl !== except) {
    currentRingEl.removeAttribute(RING_ATTR);
    currentRingEl = null;
  }
}

/**
 * Mirrors the focused element onto [data-bp-ring] whenever the document lacks OS keyboard focus
 * (e.g., WebView2 after an Xbox Game Bar overlay round trip while still foreground), so Big Picture's
 * focus highlight stays visible even when Chromium withholds :focus / :focus-visible.
 */
export function syncBpFocusRing(preferred?: HTMLElement | null): boolean {
  const hasFocus = document.hasFocus();
  reportWebFocus(hasFocus);
  if (hasFocus) {
    clearBpFocusRing();
    return false;
  }
  const raw = preferred && preferred.isConnected ? preferred : (document.activeElement as HTMLElement | null);
  const target = raw && raw !== document.body && raw !== document.documentElement && raw.isConnected ? raw : null;
  if (!target) {
    clearBpFocusRing();
    return false;
  }
  clearBpFocusRing(target);
  if (currentRingEl !== target) {
    target.setAttribute(RING_ATTR, "");
    currentRingEl = target;
  }
  return true;
}

/** Runs when the focus moves (the bottom bar follows it). */
export function onBpFocusChange(fn: () => void) {
  focusListeners.add(fn);
  return () => { focusListeners.delete(fn); };
}
if (typeof window !== "undefined") {
  window.addEventListener("focusin", () => {
    syncBpFocusRing();
    focusListeners.forEach((fn) => fn());
  });
  const onFocusOrBlur = () => {
    syncBpFocusRing();
    window.setTimeout(() => syncBpFocusRing(), 0);
  };
  window.addEventListener("blur", onFocusOrBlur);
  window.addEventListener("focus", onFocusOrBlur);
  window.addEventListener("hl-pointer-wake", () => clearBpFocusRing());
}
const stateListeners = new Set<(s: BpPadStateSnapshot) => void>();

export function registerBpHandlers(h: BpInputHandlers | null) {
  activeHandlers = h;
}

export function subscribeBpPadState(fn: (s: BpPadStateSnapshot) => void) {
  stateListeners.add(fn);
  return () => { stateListeners.delete(fn); };
}

export function onNativeBpPadState(snapshot: BpPadStateSnapshot) {
  stateListeners.forEach((fn) => fn(snapshot));
}

// ---------------------------------------------------------------------------------------------------------------------
// The controller test (Settings → Controller) takes the controller for itself: while it runs, no button moves the focus,
// opens a menu or goes back, so every press shows on the tester only. It stops with the Home button, by holding B, or with
// the mouse or Esc on the keyboard (BigPicture's key handler).

let padCapture: ((key: BpButtonKey) => void) | null = null;

/** Gives every controller button to fn until it is called again with null. */
export function setBpPadCapture(fn: ((key: BpButtonKey) => void) | null) {
  padCapture = fn;
  if (fn) {
    document.querySelectorAll<HTMLElement>(".bp-ps-body, .bp-main").forEach((el) => bpCancelScroll(el));
  }
}

export function bpPadCaptured(): boolean {
  return padCapture !== null;
}

function isVisible(el: HTMLElement): boolean {
  if (el.closest("[aria-hidden='true'], .hidden, [hidden]")) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0.05;
}

/** Active Big Picture interaction layer (top modal -> virtual keyboard -> QAM -> main root). */
function activeScope(): HTMLElement | null {
  // .hl-fly: every flyout, sub menus too (they are on <body>, after their parent), so the controller works in the newest.
  const overlays = document.querySelectorAll<HTMLElement>(".modal-scrim, .ctx-menu, .hl-fly, .popover, .bp-modal, .bp-lightbox, .bp-qam");
  for (let i = overlays.length - 1; i >= 0; i--) {
    const el = overlays[i];
    if (el.offsetParent !== null || getComputedStyle(el).position === "fixed") return el;
  }
  return document.querySelector<HTMLElement>(".bp-root");
}

function focusablesIn(container: Element): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isVisible);
}

function currentFocus(scope: HTMLElement): HTMLElement | null {
  const el = document.activeElement as HTMLElement | null;
  return el && el !== document.body && scope.contains(el) && isVisible(el) ? el : null;
}

interface ScrollAnim {
  targetLeft?: number;
  targetTop?: number;
  raf: number;
  lastT: number;
}

const scrollAnims = new WeakMap<HTMLElement, ScrollAnim>();

export function bpCancelScroll(el: HTMLElement) {
  const anim = scrollAnims.get(el);
  if (!anim) return;
  if (anim.raf) cancelAnimationFrame(anim.raf);
  scrollAnims.delete(el);
}

function getPendingTop(el: HTMLElement): number {
  return scrollAnims.get(el)?.targetTop ?? el.scrollTop;
}

export function bpAnimateScroll(el: HTMLElement, target: { left?: number; top?: number }, instant = false) {
  const maxL = Math.max(0, el.scrollWidth - el.clientWidth);
  const maxT = Math.max(0, el.scrollHeight - el.clientHeight);
  const nextLeft = target.left !== undefined ? Math.max(0, Math.min(maxL, target.left)) : undefined;
  const nextTop = target.top !== undefined ? Math.max(0, Math.min(maxT, target.top)) : undefined;

  if (instant) {
    bpCancelScroll(el);
    if (nextLeft !== undefined) el.scrollLeft = nextLeft;
    if (nextTop !== undefined) el.scrollTop = nextTop;
    return;
  }

  let anim = scrollAnims.get(el);
  if (!anim) {
    anim = { raf: 0, lastT: 0 };
    scrollAnims.set(el, anim);
  }
  if (nextLeft !== undefined) anim.targetLeft = nextLeft;
  if (nextTop !== undefined) anim.targetTop = nextTop;

  if (anim.raf) return;

  const tick = (t: number) => {
    const dt = anim!.lastT ? Math.min(0.048, Math.max(0.004, (t - anim!.lastT) / 1000)) : 1 / 60;
    anim!.lastT = t;
    const alpha = 1 - Math.exp(-dt * 12);
    let active = false;

    if (anim!.targetLeft !== undefined) {
      const diff = anim!.targetLeft - el.scrollLeft;
      if (Math.abs(diff) <= 0.75) {
        el.scrollLeft = anim!.targetLeft;
        anim!.targetLeft = undefined;
      } else {
        el.scrollLeft += diff * alpha;
        active = true;
      }
    }
    if (anim!.targetTop !== undefined) {
      const diff = anim!.targetTop - el.scrollTop;
      if (Math.abs(diff) <= 0.75) {
        el.scrollTop = anim!.targetTop;
        anim!.targetTop = undefined;
      } else {
        el.scrollTop += diff * alpha;
        active = true;
      }
    }

    if (active) {
      anim!.raf = requestAnimationFrame(tick);
    } else {
      anim!.raf = 0;
      scrollAnims.delete(el);
    }
  };

  anim.lastT = 0;
  anim.raf = requestAnimationFrame(tick);
}

function findVertScrollContainer(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const st = getComputedStyle(p);
    if ((st.overflowY === "auto" || st.overflowY === "scroll") && p.scrollHeight > p.clientHeight + 4) {
      return p;
    }
  }
  return null;
}

export function bpScrollElementIntoView(el: HTMLElement, instant = false) {
  const inRow = el.closest<HTMLElement>("[data-bp-flow='row']");
  if (inRow) {
    const scroller = inRow.classList.contains("bp-carousel-wrap")
      ? inRow.querySelector<HTMLElement>(".bp-carousel")
      : (inRow.scrollWidth > inRow.clientWidth + 4 ? inRow : null);
    if (scroller) {
      if (scroller.classList.contains("bp-carousel")) {
        // Compute invariant slot position so expanding CSS width transitions never fight scrollTo mid-frame.
        const slot = el.closest<HTMLElement>(".bp-strip-slot");
        const slots = Array.from(scroller.querySelectorAll<HTMLElement>(".bp-strip-slot"));
        const idx = slot ? slots.indexOf(slot) : -1;
        if (idx >= 0) {
          const compact = window.innerHeight <= 820 || window.innerWidth <= 1120;
          const baseW = compact ? 166 : 194;
          const activeW = compact ? 254 : 298;
          const gap = compact ? 14 : 18;
          const padL = compact ? 20 : 28;
          const center = padL + idx * (baseW + gap) + activeW / 2;
          const viewLeft = scroller.scrollLeft;
          const viewRight = viewLeft + scroller.clientWidth;
          if (center - activeW / 2 < viewLeft + 48 || center + activeW / 2 > viewRight - 140) {
            const targetLeft = Math.max(0, Math.min(scroller.scrollWidth - scroller.clientWidth, center - scroller.clientWidth * 0.36));
            if (Math.abs(targetLeft - scroller.scrollLeft) > 2) bpAnimateScroll(scroller, { left: targetLeft }, instant);
          }
        }
      } else {
        const sRect = scroller.getBoundingClientRect();
        const eRect = el.getBoundingClientRect();
        const elCenter = scroller.scrollLeft + (eRect.left - sRect.left) + eRect.width / 2;
        const targetLeft = Math.max(0, Math.min(scroller.scrollWidth - scroller.clientWidth, elCenter - sRect.width / 2));
        if (Math.abs(targetLeft - scroller.scrollLeft) > 2) {
          bpAnimateScroll(scroller, { left: targetLeft }, instant);
        }
      }
    }
    const root = document.querySelector<HTMLElement>(".bp-root");
    if (root && root.scrollLeft !== 0) root.scrollLeft = 0;
    const bpMain = document.querySelector<HTMLElement>(".bp-main");
    if (bpMain) {
      if (bpMain.scrollLeft !== 0) bpMain.scrollLeft = 0;
      if (el.closest("[data-bp-zone='topbar'], [data-bp-zone='carousel']") && bpMain.scrollTop > 2) {
        bpAnimateScroll(bpMain, { top: 0 }, instant);
      }
    }
    if (el.closest("[data-bp-zone='topbar'], [data-bp-zone='carousel']")) return;
  }

  const vScroller = findVertScrollContainer(el);
  if (!vScroller) return;
  const sRect = vScroller.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  const viewH = vScroller.clientHeight;
  if (viewH <= 0) return;
  const relTop = vScroller.scrollTop + (eRect.top - sRect.top);
  const relBottom = relTop + eRect.height;

  // Keep element framed smoothly inside [20%, 78%] of viewport (or centered if taller than 58%).
  if (eRect.height >= viewH * 0.58) {
    const centered = relTop - (viewH - eRect.height) * 0.5;
    bpAnimateScroll(vScroller, { top: centered }, instant);
    return;
  }
  const safeTop = vScroller.scrollTop + Math.max(94, viewH * 0.16);
  const safeBottom = vScroller.scrollTop + Math.min(viewH - 88, viewH * 0.8);
  if (relTop < safeTop) {
    bpAnimateScroll(vScroller, { top: relTop - Math.max(98, viewH * 0.18) }, instant);
  } else if (relBottom > safeBottom) {
    bpAnimateScroll(vScroller, { top: relBottom - Math.min(viewH - 92, viewH * 0.78) }, instant);
  }
}

export function bpFocusElement(el: HTMLElement, scrollBehavior: ScrollBehavior = "smooth", fromPad = true) {
  if (fromPad) document.body.classList.add("pad-focus");
  el.focus({ preventScroll: true });
  syncBpFocusRing(el);
  bpScrollElementIntoView(el, scrollBehavior === "auto");
}

function findByPriority(all: HTMLElement[], selectorList: string): HTMLElement | undefined {
  for (const raw of selectorList.split(",")) {
    const sel = raw.trim();
    if (!sel) continue;
    const hit = all.find((el) => el.matches(sel));
    if (hit) return hit;
  }
  return undefined;
}

export function bpEnsureFocus(preferSelector?: string) {
  const scope = activeScope();
  if (!scope) return;
  const keepPad = document.body.classList.contains("pad-focus");
  const all = focusablesIn(scope);
  if (preferSelector) {
    const hit = findByPriority(all, preferSelector);
    if (hit) {
      bpFocusElement(hit, "auto", keepPad);
      return;
    }
  }
  const existing = currentFocus(scope);
  if (existing) {
    syncBpFocusRing(existing);
    return;
  }
  const active =
    findByPriority(
      all,
      "[data-bp-default], .bp-kb-key, .bp-auto-nav .bp-auto-mod-row, .bp-props-cat.on, .bp-settings-cat.on, .bp-dl-subtab.on, .bp-lib-tile, .bp-strip-card.active, .bp-play-btn, .bp-nav-tab.on",
    ) ?? all[0];
  if (active) bpFocusElement(active, "auto", keepPad);
}

function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aEnd < bStart) return bStart - aEnd;
  if (bEnd < aStart) return aStart - bEnd;
  return 0;
}

function pickNearest(from: DOMRect, dir: "Up" | "Down" | "Left" | "Right", list: HTMLElement[], cur: HTMLElement): HTMLElement | null {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of list) {
    if (el === cur || cur.contains(el)) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2;
    const ey = r.top + r.height / 2;
    const sameRow = r.bottom > from.top + 6 && r.top < from.bottom - 6;
    const sameCol = r.right > from.left + 6 && r.left < from.right - 6;
    let along = 0;
    let side = 0;
    let misalignedPenalty = 0;
    switch (dir) {
      case "Up":
        if (ey >= cy - 4) continue;
        // Skip siblings on the exact same horizontal row when moving Up so tall vs short buttons never steal focus sideways.
        if (sameRow && r.top >= from.top - 8) continue;
        along = Math.max(0, from.top - r.bottom);
        side = intervalGap(cx, cx, r.left, r.right) * 1.4 + Math.abs(ex - cx) * 0.15;
        if (!sameCol) misalignedPenalty = 36;
        break;
      case "Down":
        if (ey <= cy + 4) continue;
        if (sameRow && r.bottom <= from.bottom + 8) continue;
        along = Math.max(0, r.top - from.bottom);
        side = intervalGap(cx, cx, r.left, r.right) * 1.4 + Math.abs(ex - cx) * 0.15;
        if (!sameCol) misalignedPenalty = 36;
        break;
      case "Left":
        if (ex >= cx - 4) continue;
        if (sameCol && r.left >= from.left - 8) continue;
        along = Math.max(0, from.left - r.right);
        side = intervalGap(cy, cy, r.top, r.bottom) * 1.8 + Math.abs(ey - cy) * 0.15;
        if (!sameRow) misalignedPenalty = 60;
        break;
      case "Right":
        if (ex <= cx + 4) continue;
        if (sameCol && r.right <= from.right + 8) continue;
        along = Math.max(0, r.left - from.right);
        side = intervalGap(cy, cy, r.top, r.bottom) * 1.8 + Math.abs(ey - cy) * 0.15;
        if (!sameRow) misalignedPenalty = 60;
        break;
    }
    const score = along + side * 2.2 + misalignedPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function stepRangeInput(cur: HTMLInputElement, delta: number, isFine: boolean): boolean {
  const min = cur.min !== "" ? Number(cur.min) : 0;
  const max = cur.max !== "" ? Number(cur.max) : 100;
  const baseStep = Number(cur.step) || (isFine ? 1 : 5);
  const step = isFine ? Math.max(1, Math.min(baseStep, 2)) : baseStep;
  const prev = Number.isFinite(cur.valueAsNumber) ? cur.valueAsNumber : min;
  const next = Math.min(max, Math.max(min, prev + delta * step));
  if (next === prev) return false;
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (nativeSetter) nativeSetter.call(cur, String(next));
  else cur.valueAsNumber = next;
  cur.dispatchEvent(new Event("input", { bubbles: true }));
  cur.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function moveDirection(dir: "Up" | "Down" | "Left" | "Right") {
  const scope = activeScope();
  if (!scope) return;
  const cur = currentFocus(scope);
  if (!cur) {
    bpEnsureFocus();
    return;
  }

  // Menus: Right opens a row's sub menu (as A does), Left closes the sub menu and goes back to its row.
  if (scope.classList.contains("hl-fly")) {
    if (dir === "Right" && cur.matches(".hl-fly-item[aria-haspopup='menu']")) {
      playBpSound("nav");
      cur.click();
      return;
    }
    if (dir === "Left" && closeSubMenu()) {
      playBpSound("back");
      return;
    }
  }

  // Range sliders adjust cleanly on Left / Right (falling through at boundary so Left can exit settings-body)
  if (cur instanceof HTMLInputElement && cur.type === "range" && (dir === "Left" || dir === "Right")) {
    if (stepRangeInput(cur, dir === "Right" ? 1 : -1, false)) {
      playBpSound("nav");
      return;
    }
    if (dir === "Right" || !cur.closest("[data-bp-zone='settings-body']")) return;
  }

  // Console steppers adjust Left / Right directly without losing focus
  if (cur.matches("[data-bp-stepper]") && (dir === "Left" || dir === "Right")) {
    cur.dispatchEvent(new CustomEvent("bp-step", { detail: { dir: dir === "Right" ? 1 : -1 }, bubbles: true }));
    playBpSound("nav");
    return;
  }

  // Within a linear horizontal strip/row (e.g. PS5 carousel, topbar tabs, hero actions, QAM tabs)
  const row = cur.closest<HTMLElement>("[data-bp-flow='row']");
  if (row && (dir === "Left" || dir === "Right")) {
    const rowItems = focusablesIn(row);
    const idx = rowItems.indexOf(cur);
    if (idx >= 0) {
      const target = rowItems[idx + (dir === "Right" ? 1 : -1)];
      if (target) {
        playBpSound("nav");
        bpFocusElement(target);
        return;
      }
      if (dir === "Left" && cur.closest("[data-bp-zone='auto-body'], [data-bp-zone='settings-body'], [data-bp-zone='props-body']")) {
        // Let Left on the leftmost item of a right-hand pane exit cleanly back to the left rail below.
      } else {
        if (row.dataset.bpWrap === "1" && rowItems.length > 1) {
          const wrapTarget = rowItems[dir === "Right" ? 0 : rowItems.length - 1];
          playBpSound("nav");
          bpFocusElement(wrapTarget);
        }
        return;
      }
    }
  }

  // Two-column Settings & Auto-Setup navigation: Left/Right cleanly cross between left rail and right controls.
  const inSettingsNav = cur.closest<HTMLElement>("[data-bp-zone='settings-nav']");
  if (inSettingsNav && dir === "Right") {
    const bodyZone = scope.querySelector<HTMLElement>("[data-bp-zone='settings-body']");
    const bodyTarget = bodyZone ? focusablesIn(bodyZone)[0] : null;
    if (bodyTarget) {
      playBpSound("nav");
      bpFocusElement(bodyTarget);
      return;
    }
  }
  const inSettingsBody = cur.closest<HTMLElement>("[data-bp-zone='settings-body']");
  if (inSettingsBody && dir === "Left") {
    const inBody = focusablesIn(inSettingsBody);
    const sameRowLeft = pickNearest(cur.getBoundingClientRect(), "Left", inBody, cur);
    if (!sameRowLeft) {
      const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='settings-nav']");
      const navTarget = navZone?.querySelector<HTMLElement>(".bp-settings-cat.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
      if (navTarget) {
        playBpSound("nav");
        bpFocusElement(navTarget);
        return;
      }
    }
  }

  const inAutoNav = cur.closest<HTMLElement>("[data-bp-zone='auto-nav']");
  if (inAutoNav && dir === "Right") {
    const bodyZone = scope.querySelector<HTMLElement>("[data-bp-zone='auto-body']");
    const bodyTarget = bodyZone ? focusablesIn(bodyZone)[0] : null;
    if (bodyTarget) {
      playBpSound("nav");
      bpFocusElement(bodyTarget);
      return;
    }
  }
  const inAutoBody = cur.closest<HTMLElement>("[data-bp-zone='auto-body']");
  if (inAutoBody && dir === "Left") {
    const inBody = focusablesIn(inAutoBody);
    const sameRowLeft = pickNearest(cur.getBoundingClientRect(), "Left", inBody, cur);
    if (!sameRowLeft) {
      const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='auto-nav']");
      const navTarget = navZone?.querySelector<HTMLElement>(".bp-auto-mod-row.focused, .bp-auto-mod-row.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
      if (navTarget) {
        playBpSound("nav");
        bpFocusElement(navTarget);
        return;
      }
    }
  }

  const inPropsNav = cur.closest<HTMLElement>("[data-bp-zone='props-nav']");
  if (inPropsNav && dir === "Right") {
    const bodyZone = scope.querySelector<HTMLElement>("[data-bp-zone='props-body']");
    const bodyTarget = bodyZone ? focusablesIn(bodyZone)[0] : null;
    if (bodyTarget) {
      playBpSound("nav");
      bpFocusElement(bodyTarget);
      return;
    }
  }
  const inPropsBody = cur.closest<HTMLElement>("[data-bp-zone='props-body']");
  if (inPropsBody && dir === "Left") {
    const inBody = focusablesIn(inPropsBody);
    const sameRowLeft = pickNearest(cur.getBoundingClientRect(), "Left", inBody, cur);
    if (!sameRowLeft) {
      const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='props-nav']");
      const navTarget = navZone?.querySelector<HTMLElement>(".bp-props-cat.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
      if (navTarget) {
        playBpSound("nav");
        bpFocusElement(navTarget);
        return;
      }
    }
  }

  const inDlNav = cur.closest<HTMLElement>("[data-bp-zone='dl-nav']");
  if (inDlNav && dir === "Right") {
    const bodyZone = scope.querySelector<HTMLElement>("[data-bp-zone='dl-body']");
    const bodyTarget = bodyZone ? focusablesIn(bodyZone)[0] : null;
    if (bodyTarget) {
      playBpSound("nav");
      bpFocusElement(bodyTarget);
      return;
    }
  }
  const inDlBody = cur.closest<HTMLElement>("[data-bp-zone='dl-body']");
  if (inDlBody && dir === "Left") {
    const inBody = focusablesIn(inDlBody);
    const sameRowLeft = pickNearest(cur.getBoundingClientRect(), "Left", inBody, cur);
    if (!sameRowLeft) {
      const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='dl-nav']");
      const navTarget = navZone?.querySelector<HTMLElement>(".bp-dl-subtab.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
      if (navTarget) {
        playBpSound("nav");
        bpFocusElement(navTarget);
        return;
      }
    }
  }

  // Zone-first lookup so items inside the same UI block feel predictable.
  // Important: in single horizontal rows (topbar, PS5 game carousel, hero actions), Up/Down MUST exit the row directly
  // instead of matching slightly differently-sized cards in the same strip.
  const zone = cur.closest<HTMLElement>("[data-bp-zone]");
  if (zone) {
    if (zone.dataset.bpFlow !== "row" || dir === "Left" || dir === "Right") {
      const sameZone = focusablesIn(zone);
      const inZoneHit = pickNearest(cur.getBoundingClientRect(), dir, sameZone, cur);
      if (inZoneHit) {
        playBpSound("nav");
        bpFocusElement(inZoneHit);
        return;
      }
    }

    // Moving between stacked vertical zones cleanly (e.g. topbar <-> carousel <-> actions <-> cards)
    if (dir === "Up" || dir === "Down") {
      // Pressing Up from top of Settings nav/body returns cleanly to topbar; from top of Auto-Setup nav/body returns to hub actions
      if (dir === "Up" && (zone.dataset.bpZone === "settings-nav" || zone.dataset.bpZone === "settings-body")) {
        const topbar = scope.querySelector<HTMLElement>("[data-bp-zone='topbar']");
        const topItems = topbar ? focusablesIn(topbar) : [];
        const topHit = topItems.find((el) => el.matches(".bp-nav-tab.on")) ?? topItems[0];
        if (topHit) {
          playBpSound("nav");
          bpFocusElement(topHit);
          return;
        }
      }
      if (dir === "Up" && (zone.dataset.bpZone === "auto-nav" || zone.dataset.bpZone === "auto-body")) {
        const hubEl = scope.querySelector<HTMLElement>("[data-bp-zone='hub-actions']");
        const hubItems = hubEl ? focusablesIn(hubEl) : [];
        const fallbackEl = hubItems.length > 0 ? null : scope.querySelector<HTMLElement>("[data-bp-zone='detail-tabs']");
        const targets = hubItems.length > 0 ? hubItems : (fallbackEl ? focusablesIn(fallbackEl) : []);
        const hubHit = pickNearest(cur.getBoundingClientRect(), "Up", targets, cur) ?? targets[0];
        if (hubHit) {
          playBpSound("nav");
          bpFocusElement(hubHit);
          return;
        }
      }
      const zones = Array.from(scope.querySelectorAll<HTMLElement>("[data-bp-zone]")).filter((z) => {
        if (focusablesIn(z).length === 0) return false;
        // Skip outer wrapper zones when nested sub-zones are present inside them
        return !z.querySelector("[data-bp-zone]");
      });
      const activeZone = cur.closest<HTMLElement>("[data-bp-zone]") ?? zone;
      const zIdx = zones.indexOf(activeZone);
      if (zIdx >= 0) {
        let nextZone = zones[zIdx + (dir === "Down" ? 1 : -1)];
        if (dir === "Down" && activeZone.dataset.bpZone === "auto-nav" && nextZone?.dataset.bpZone === "auto-body") {
          nextZone = zones[zIdx + 2];
        }
        if (dir === "Down" && activeZone.dataset.bpZone === "props-nav" && nextZone?.dataset.bpZone === "props-body") {
          nextZone = zones[zIdx + 2];
        }
        if (nextZone) {
          const zItems = focusablesIn(nextZone);
          // Prefer an enabled active item when returning into carousel/tabs, else closest aligned item
          const preferred = zItems.find((el) => el.matches("[data-bp-active='true'], .bp-strip-card.active, .bp-nav-tab.on, .bp-play-btn"));
          const target = preferred ?? pickNearest(cur.getBoundingClientRect(), dir, zItems, cur) ?? zItems[0];
          if (target) {
            playBpSound("nav");
            bpFocusElement(target);
            return;
          }
        }
      }
    }
  }

  // Fallback global spatial search inside scope
  const all = focusablesIn(scope);
  const hit = pickNearest(cur.getBoundingClientRect(), dir, all, cur);
  if (hit) {
    playBpSound("nav");
    bpFocusElement(hit);
    return;
  }

  // Scroll page stage smoothly if already at bottom/top edge of scrollable content
  if (dir === "Up" || dir === "Down") {
    const scroller = scope.querySelector<HTMLElement>(".bp-picker-list, .bp-main, .bp-qam-body") ?? scope;
    bpAnimateScroll(scroller, { top: getPendingTop(scroller) + (dir === "Down" ? 220 : -220) });
  }
}

/** Closes the newest flyout when it is a sub menu and puts the focus back on the row that opened it. */
function closeSubMenu(): boolean {
  const rows = document.querySelectorAll<HTMLElement>(".hl-fly-item.is-sub-open");
  const parentRow = rows[rows.length - 1];
  if (!parentRow) return false;
  closeTopLayer();
  window.setTimeout(() => bpFocusElement(parentRow), 30);
  return true;
}

export function onNativeBpPadKey(key: BpButtonKey) {
  document.body.classList.add("pad-focus");
  noteBpPadInput();
  window.dispatchEvent(new Event("hl-pad-input"));
  try {
    onNativeBpPadKeyInner(key);
  } finally {
    syncBpFocusRing();
  }
}

function onNativeBpPadKeyInner(key: BpButtonKey) {
  if (padCapture) {
    padCapture(key);
    return;
  }
  const scope = activeScope();
  if (!scope) return;

  if (key === "Up" || key === "Down" || key === "Left" || key === "Right") {
    moveDirection(key);
    return;
  }

  const cur = currentFocus(scope);
  switch (key) {
    case "A": {
      if (!cur) {
        bpEnsureFocus();
        return;
      }
      // A on a game tile starts the game straight away (the console's way); Y opens its details.
      if (cur.hasAttribute("data-bp-tile") && activeHandlers) {
        activeHandlers.onPlay();
        return;
      }
      if (!cur.hasAttribute("data-bp-quiet")) {
        playBpSound(cur.hasAttribute("aria-pressed") || cur.getAttribute("role") === "switch" ? "toggle" : "select");
      }
      if (cur instanceof HTMLSelectElement) {
        const nextIdx = (cur.selectedIndex + 1) % Math.max(1, cur.options.length);
        const nextVal = cur.options[nextIdx]?.value ?? "";
        const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
        if (nativeSetter) nativeSetter.call(cur, nextVal);
        else cur.selectedIndex = nextIdx;
        cur.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }
      cur.click();
      break;
    }
    case "B": {
      playBpSound("back");
      if (cur?.closest("[data-bp-zone='props-body']")) {
        const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='props-nav']");
        const navTarget = navZone?.querySelector<HTMLElement>(".bp-props-cat.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
        if (navTarget) {
          bpFocusElement(navTarget);
          return;
        }
      }
      if (scope.classList.contains("hl-fly") && closeSubMenu()) return;
      if (closeTopLayer()) {
        window.setTimeout(() => bpEnsureFocus(), 40);
        return;
      }
      if (cur?.closest("[data-bp-zone='settings-body']")) {
        const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='settings-nav']");
        const navTarget = navZone?.querySelector<HTMLElement>(".bp-settings-cat.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
        if (navTarget) {
          bpFocusElement(navTarget);
          return;
        }
      }
      if (cur?.closest("[data-bp-zone='dl-body']")) {
        const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='dl-nav']");
        const navTarget = navZone?.querySelector<HTMLElement>(".bp-ps-cat.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
        if (navTarget) {
          bpFocusElement(navTarget);
          return;
        }
      }
      if (cur?.closest("[data-bp-zone='auto-body']")) {
        const navZone = scope.querySelector<HTMLElement>("[data-bp-zone='auto-nav']");
        const navTarget = navZone?.querySelector<HTMLElement>(".bp-auto-mod-row.focused, .bp-auto-mod-row.on") ?? (navZone ? focusablesIn(navZone)[0] : null);
        if (navTarget) {
          bpFocusElement(navTarget);
          return;
        }
      }
      activeHandlers?.onBack();
      break;
    }
    case "Y": {
      if (scope.classList.contains("bp-search-modal")) {
        scope.querySelector<HTMLButtonElement>("[data-bp-kb-space]")?.click();
        return;
      }
      const own = focusedPadActions().y;
      if (own) { playBpSound("select"); own.run(); return; }
      if (cur?.hasAttribute("data-bp-tile") && activeHandlers?.onDetails) {
        activeHandlers.onDetails(cur);
        return;
      }
      activeHandlers?.onPlay();
      break;
    }
    case "X": {
      if (scope.classList.contains("bp-search-modal")) {
        scope.querySelector<HTMLButtonElement>("[data-bp-kb-backspace]")?.click();
        return;
      }
      const own = focusedPadActions().x;
      if (own) { playBpSound("select"); own.run(); return; }
      activeHandlers?.onOptions(cur);
      break;
    }
    case "LB":
    case "RB": {
      if (cur instanceof HTMLInputElement && cur.type === "range") {
        if (stepRangeInput(cur, key === "RB" ? 1 : -1, true)) playBpSound("nav");
        return;
      }
      activeHandlers?.onShoulder(key === "RB" ? 1 : -1);
      break;
    }
    case "LT":
    case "RT": {
      const scroller = scope.querySelector<HTMLElement>(".bp-picker-list, .bp-main, .bp-qam-body");
      if (scroller) bpAnimateScroll(scroller, { top: getPendingTop(scroller) + (key === "RT" ? 1 : -1) * Math.round(scroller.clientHeight * 0.72) });
      break;
    }
    case "View":
      activeHandlers?.onSearch();
      break;
    case "Menu":
    case "Home":
      activeHandlers?.onQam();
      break;
    case "L3":
      activeHandlers?.onSurprise?.();
      break;
    case "R3":
      activeHandlers?.onHelp?.();
      break;
  }
}
