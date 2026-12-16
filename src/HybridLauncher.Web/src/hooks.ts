import { useLayoutEffect, useState, type RefObject } from "react";

/** The size of an element (its content box), kept current as the window changes. */
export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** A whole device pixel for a length (the column's left edge): half a pixel drew every text and cover soft. */
export const sharp = (v: number) => Math.floor(v * devicePixelRatio) / devicePixelRatio;
