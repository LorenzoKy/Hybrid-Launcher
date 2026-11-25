// The pages' tooltips: one small flyout for every element with a title, in place of the browser's own (slow, square, no
// animation). A title is taken off the element while the pointer is on it (so the browser draws nothing) and put back when
// it leaves. The flyout waits a moment, fades and rises a little into place, stays on screen, and the next one shows at once
// when it follows another within a moment (as WinUI's tips do). Lines of the title stay lines; the first one is the heading.
import { toPage } from "./scale";

// A tip shows only after the pointer has rested on an element for 3 s (they got in the way of reading and choosing); no quick chaining.
const DELAY = 3000, CHAIN = 0;
let box: HTMLDivElement | null = null;
let timer = 0;
let target: HTMLElement | null = null;
let hiddenAt = 0;

function ensure() {
  if (box) return box;
  box = document.createElement("div");
  box.className = "hl-tip";
  document.body.appendChild(box);
  return box;
}

function hide() {
  window.clearTimeout(timer);
  if (box?.classList.contains("on")) hiddenAt = performance.now();
  box?.classList.remove("on");
  if (target) {
    const t = target.getAttribute("data-hl-title");
    if (t !== null && !target.hasAttribute("title")) target.setAttribute("title", t);
    target.removeAttribute("data-hl-title");
    target = null;
  }
}

function show(el: HTMLElement, text: string, x: number) {
  const b = ensure();
  b.textContent = "";
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  lines.forEach((l, i) => {
    const d = document.createElement("div");
    d.className = i === 0 && lines.length > 1 ? "hl-tip-h" : "hl-tip-l";
    d.textContent = l;
    b.appendChild(d);
  });
  b.style.left = "0px";
  b.style.top = "0px";
  b.classList.remove("on");
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight; // viewport pixels
  const bw = b.getBoundingClientRect().width, bh = b.getBoundingClientRect().height;
  let left = Math.min(Math.max(8, x - bw / 2), vw - bw - 8);
  let top = r.bottom + 10;
  if (top + bh > vh - 8) top = Math.max(8, r.top - bh - 10);
  left = Math.max(8, left);
  b.style.left = toPage(left) + "px";
  b.style.top = toPage(top) + "px";
  requestAnimationFrame(() => b.classList.add("on"));
}

export function startTooltips() {
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const el = (e.target as HTMLElement | null)?.closest?.("[title],[data-hl-title]") as HTMLElement | null;
    // Choosing controls (combo boxes, their lists, selects, switches) never show one: the tip only gets in the way of choosing.
    if (el?.closest?.(".combo, .combo-pop, select, [role=combobox], [role=listbox], [role=option], [role=switch], .toggle-with-state")) { hide(); if (el.hasAttribute("title")) { el.setAttribute("data-hl-no-tip", el.getAttribute("title") ?? ""); el.removeAttribute("title"); } return; }
    if (el === target) return;
    hide();
    if (!el) return;
    const t = el.getAttribute("title");
    if (!t || !t.trim()) return;
    el.setAttribute("data-hl-title", t);
    el.removeAttribute("title");
    target = el;
    const x = e.clientX;
    window.clearTimeout(timer);
    const wait = performance.now() - hiddenAt < CHAIN ? 0 : DELAY;
    timer = window.setTimeout(() => { if (target === el) show(el, t, x); }, wait);
  }, true);
  document.addEventListener("pointerout", (e) => {
    const to = e.relatedTarget as Node | null;
    if (target && (!to || !target.contains(to))) hide();
  }, true);
  for (const ev of ["pointerdown", "keydown", "wheel", "blur"] as const) window.addEventListener(ev, hide, true);
  window.addEventListener("scroll", hide, true);
}
