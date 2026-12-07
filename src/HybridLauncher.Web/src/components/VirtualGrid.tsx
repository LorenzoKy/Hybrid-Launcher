// A grid that makes only the cells on screen and a screen around them (ItemsRepeater with its cache): a Steam library of
// 15,000 games costs what a screenful does. The page's scroller is found by the nearest .page; rows are a fixed height.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { toPage } from "../scale";

export function VirtualGrid<T>({
  items, cols, cellWidth, cellHeight, gapX, gapY, render, keyOf,
}: {
  items: T[]; cols: number; cellWidth: number; cellHeight: number; gapX: number; gapY: number;
  render: (item: T) => ReactNode; keyOf: (item: T) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const usedCols = Math.min(Math.max(1, cols), Math.max(1, items.length));
  const rows = Math.ceil(items.length / usedCols);
  const rowStep = cellHeight + gapY;
  const height = rows === 0 ? 0 : rows * rowStep - gapY;
  const gridWidth = usedCols * cellWidth + Math.max(0, usedCols - 1) * gapX;

  const measure = () => {
    const el = box.current;
    const page = el?.closest(".page") as HTMLElement | null;
    if (!el || !page) return;
    const view = page.clientHeight;
    const top = toPage(el.getBoundingClientRect().top - page.getBoundingClientRect().top);
    // A screen above and below what shows: scrolling meets covers that already exist.
    const first = Math.max(0, Math.floor((-top - view) / rowStep));
    const last = Math.min(rows, Math.ceil((-top + 2 * view) / rowStep));
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
  };

  const measureRef = useRef(measure);
  measureRef.current = measure;

  useLayoutEffect(() => { measureRef.current(); }, [rows, rowStep]);

  useEffect(() => {
    const page = box.current?.closest(".page");
    if (!page) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measureRef.current();
      });
    };
    page.addEventListener("scroll", onScroll, { passive: true });
    const resize = new ResizeObserver(onScroll);
    resize.observe(page);
    return () => {
      page.removeEventListener("scroll", onScroll);
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const cells: ReactNode[] = [];
  for (let r = range[0]; r < range[1]; r++) {
    const rowCount = Math.min(usedCols, items.length - r * usedCols);
    const rowOffset = Math.round(((usedCols - rowCount) * (cellWidth + gapX)) / 2);
    for (let c = 0; c < rowCount; c++) {
      const i = r * usedCols + c;
      if (i >= items.length) break;
      const item = items[i];
      cells.push(
        <div key={keyOf(item)} style={{ contain: "layout style", position: "absolute", left: rowOffset + c * (cellWidth + gapX), top: r * rowStep, width: cellWidth, height: cellHeight }}>
          {render(item)}
        </div>,
      );
    }
  }
  return (
    <div ref={box} style={{ position: "relative", width: gridWidth, height, margin: "0 auto" }}>
      {cells}
    </div>
  );
}
