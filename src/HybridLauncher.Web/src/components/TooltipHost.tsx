// Global Flyout-styled hover tooltip (1.5 s hover delay).
// Intercepts native browser `title` attributes on hover so the harsh white OS tooltip never shows;
// restores `title` on pointer leave, and renders a crisp Flyout-consistent tooltip inside viewport bounds.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toPage } from "../scale";

const DELAY_MS = 1500;
const PAD = 10;
const SUPPRESS_SEL = '.hl-fly, .hl-combo, [role="combobox"], [role="listbox"], [role="option"], [role="switch"]';

interface TipState {
  text: string;
  x: number;
  y: number;
}

export function TooltipHost({ bigPicture }: { bigPicture: boolean }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (bigPicture) {
      setTip(null);
      return;
    }

    let timer = 0;
    let activeEl: HTMLElement | null = null;
    let savedTitle: string | null = null;
    let lastX = 0;
    let lastY = 0;

    const clearTimer = () => {
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
    };

    const restore = () => {
      clearTimer();
      if (activeEl && savedTitle !== null) {
        activeEl.setAttribute("title", savedTitle);
        activeEl.removeAttribute("data-hl-tip");
      }
      activeEl = null;
      savedTitle = null;
      setTip(null);
    };

    const findTitled = (node: EventTarget | null): HTMLElement | null => {
      let cur = node instanceof HTMLElement ? node : null;
      while (cur) {
        if (cur.matches(SUPPRESS_SEL)) return null;
        const t = cur.getAttribute("title") ?? cur.getAttribute("data-hl-tip");
        if (t && t.trim().length > 0) return cur;
        cur = cur.parentElement;
      }
      return null;
    };

    const onOver = (e: MouseEvent) => {
      const target = findTitled(e.target);
      if (target === activeEl) return;
      restore();
      if (!target) return;
      const text = (target.getAttribute("title") ?? target.getAttribute("data-hl-tip") ?? "").trim();
      if (!text) return;
      activeEl = target;
      savedTitle = text;
      // Suppress the native OS tooltip cleanly while hovered.
      target.removeAttribute("title");
      target.setAttribute("data-hl-tip", text);
      lastX = toPage(e.clientX);
      lastY = toPage(e.clientY);
      timer = window.setTimeout(() => {
        timer = 0;
        if (activeEl === target && document.contains(target)) {
          setTip({ text, x: lastX, y: lastY });
        }
      }, DELAY_MS);
    };

    const onMove = (e: MouseEvent) => {
      lastX = toPage(e.clientX);
      lastY = toPage(e.clientY);
    };

    const onOut = (e: MouseEvent) => {
      if (!activeEl) return;
      const related = e.relatedTarget as Node | null;
      if (related && activeEl.contains(related)) return;
      restore();
    };

    const onHide = () => restore();

    document.addEventListener("mouseover", onOver, true);
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("mouseout", onOut, true);
    document.addEventListener("mousedown", onHide, true);
    document.addEventListener("keydown", onHide, true);
    window.addEventListener("scroll", onHide, true);
    window.addEventListener("blur", onHide);

    return () => {
      restore();
      document.removeEventListener("mouseover", onOver, true);
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mouseout", onOut, true);
      document.removeEventListener("mousedown", onHide, true);
      document.removeEventListener("keydown", onHide, true);
      window.removeEventListener("scroll", onHide, true);
      window.removeEventListener("blur", onHide);
    };
  }, [bigPicture]);

  useEffect(() => {
    if (!tip) {
      setPos(null);
      return;
    }
    const measure = () => {
      const el = tipRef.current;
      const w = el ? el.offsetWidth : 220;
      const h = el ? el.offsetHeight : 36;
      const vw = toPage(window.innerWidth);
      const vh = toPage(window.innerHeight);
      let left = tip.x + 12;
      let top = tip.y + 18;
      if (left + w + PAD > vw) left = Math.max(PAD, tip.x - w - 10);
      if (top + h + PAD > vh) top = Math.max(PAD, tip.y - h - 12);
      setPos({ left: Math.round(left), top: Math.round(top) });
    };
    measure();
    const id = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(id);
  }, [tip]);

  if (!tip) return null;

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className="hl-tooltip"
      style={{
        left: pos ? pos.left : tip.x + 12,
        top: pos ? pos.top : tip.y + 18,
        visibility: pos ? "visible" : "hidden",
      }}
    >
      {tip.text}
    </div>,
    document.body,
  );
}
