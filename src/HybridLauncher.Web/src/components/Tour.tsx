// The welcome tour (MainWindow.Tour.cs): a card beside the real part of the window it talks about, one step at a time. The
// app opens each step's page; the card finds its target on the page by [data-tour] and stays clear of it.
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fire, useStore } from "../bridge";
import { Glyph } from "../icons";
import { pageWidth, toPage } from "../scale";
import { SupportCard } from "./Modal";

interface Place { left: number; top: number; ring: { l: number; t: number; w: number; h: number } | null }

export function Tour() {
  const step = useStore((s) => s.tour);
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);

  useLayoutEffect(() => {
    setPlace(null);
    if (!step) return;
    let alive = true;
    let tries = 0;
    const find = () => {
      if (!alive) return;
      const el = step.target ? (document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null) : null;
      const card = ref.current;
      // The page the step opened may not be drawn yet: looked for a few frames.
      if (!el && step.target && tries++ < 20) {
        requestAnimationFrame(find);
        return;
      }
      const cw = card?.offsetWidth ?? 380, ch = card?.offsetHeight ?? 200;
      const W = pageWidth(), H = toPage(window.innerHeight);
      if (!el || el.getBoundingClientRect().width === 0) {
        setPlace({ left: (W - cw) / 2, top: (H - ch) / 2, ring: null });
        return;
      }
      const r = el.getBoundingClientRect();
      const l = toPage(r.left), t = toPage(r.top), w = toPage(r.width), h = toPage(r.height);
      // To the right of a control in the side list, else under it (above when there is no room).
      let left = l + w + 14, top = t;
      if (l >= 340 || t <= 60) {
        left = l;
        top = t + h + 14;
        if (top + ch > H - 8) top = Math.max(8, t - ch - 14);
      }
      setPlace({ left: Math.max(8, Math.min(left, W - cw - 8)), top: Math.max(8, Math.min(top, H - ch - 8)), ring: { l, t, w, h } });
    };
    requestAnimationFrame(find);
    return () => {
      alive = false;
    };
  }, [step]);

  if (!step) return null;
  const welcome = step.index === 0;
  return createPortal(
    <div className="tour-layer">
      {place?.ring && <div className="tour-ring" style={{ left: place.ring.l - 4, top: place.ring.t - 4, width: place.ring.w + 8, height: place.ring.h + 8 }} />}
      <div ref={ref} className={"tour-card" + (welcome ? " welcome" : "")} style={place ? { left: place.left, top: place.top } : { visibility: "hidden" }}>
        {welcome && <div className="tour-hero"><img src="https://hl.files/appicon" alt="" draggable={false} /></div>}
        <div className="tour-title">{step.title}</div>
        <div className="tour-text">{step.text}</div>
        {step.support && <SupportCard support={step.support} where="Welcome" />}
        <div className="tour-foot">
          {step.of && <span className="muted small">{step.of}</span>}
          <span className="grow" />
          <button className="btn flat" onClick={() => fire("tour.end")}>{step.skip}</button>
          {step.index > 0 && <button className="btn" onClick={() => fire("tour.move", { by: -1 })}><Glyph code="E72B" size={12} /> {step.back}</button>}
          <button className="btn accent" onClick={() => fire("tour.move", { by: 1 })}>{step.next}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
