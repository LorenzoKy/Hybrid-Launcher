// The Library (LibraryPage): the title and the library's figures, the Last played banner, the bar (collection, launchers,
// order, filters, and the cover size), then the covers: favorites first, then one block per launcher (foldable, dragged
// by its heading to reorder) or one block of every game, and the games owned but not installed.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { boxOf, fire, openFilterPopover, useStore } from "../bridge";
import { Glyph, Oct, PillIcon, StoreTile } from "../icons";
import { GameCover, OwnedCover } from "../components/Cover";
import { Divider } from "../components/bits";
import { VirtualGrid } from "../components/VirtualGrid";
import { useSize } from "../hooks";
import { t } from "../strings";
import type { LibraryState, Pill, Section } from "../types";
import { Recent } from "./Recent";
import { fs, pageZoom, toPage } from "../scale";

const MIN_TILE = 180, MAX_TILE = 330, GAP = 16;
const MIN_ZOOM = 120, MAX_ZOOM = 480, ZOOM_STEP = 1.08;
// The name and the launcher under the art (8 + 20 + 19 + 2).
const TILE_EXTRA = 49;

const toPercent = (size: number) => Math.round(((size - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100);
const fromPercent = (p: number) => MIN_ZOOM + ((MAX_ZOOM - MIN_ZOOM) * Math.min(100, Math.max(0, p))) / 100;

/** The widest row of covers the block can have (it is never wider than that). */
function widestRow(sections: Section[]) {
  return Math.max(1, ...sections.map((s) => Math.max(s.games.length, s.owned.length)));
}

/**
 * Automatic size (LibraryPage.AutoSize): the biggest covers with which every cover fits in the window at once under the
 * bar; a library too big for that keeps as many columns as fit at the smallest automatic width.
 */
function autoSize(avail: number, viewport: number, sections: Section[], folded: Set<string>): [number, number] {
  const widest = widestRow(sections);
  const tileFor = (c: number) => Math.floor((avail - GAP * (c - 1)) / c);
  if (viewport > 0 && sections.length > 0) {
    const room = viewport - 40 - 32;
    let best = 0, bestCols = 0;
    for (let c = 1; c <= widest; c++) {
      const wide = Math.min(MAX_TILE, tileFor(c));
      if (wide < MIN_TILE) break;
      let fixed = 0, rows = 0, prev = "";
      for (const s of sections) {
        if (prev) fixed += prev === "pinned" ? 20 : 14;
        prev = s.kind;
        fixed += s.kind === "pinned" ? 28 : s.kind === "group" ? 38 : s.kind === "owned" ? 34 : 0;
        const open = !folded.has(s.key) && s.open;
        const count = s.games.length + s.owned.length;
        if (open && count > 0) rows += Math.ceil(count / c);
      }
      const tall = rows === 0 ? wide : Math.floor(((room - fixed) / rows - TILE_EXTRA - GAP) / 1.5);
      const tile = Math.min(wide, tall);
      if (tile > best + 0.5 || (Math.abs(tile - best) <= 0.5 && c > bestCols)) { best = tile; bestCols = c; }
    }
    if (bestCols > 0 && best >= MIN_TILE) return [bestCols, best];
  }
  let cols = Math.max(1, Math.floor((avail + GAP) / (MIN_TILE + GAP)));
  if (widest < cols) cols = widest;
  return [cols, Math.min(MAX_TILE, tileFor(cols))];
}

// ---------- the bar ----------

function BarPill({ which, pill }: { which: "collection" | "launchers" | "sort" | "filters"; pill: Pill }) {
  const activePopover = useStore((s) => s.filterPopover);
  const open = activePopover?.which === which && !activePopover.list;
  const filtered =
    (which === "collection" && pill.icon.k !== "oct")
    || (which === "launchers" && (pill.icon.k !== "oct" || pill.value !== t("all")))
    || !!pill.badge;
  return (
    <button
      className={"bar-pill" + (open ? " open" : "") + (filtered ? " filtered" : "")}
      onClick={(e) => {
        if (open) openFilterPopover(null);
        else openFilterPopover({ which, list: false, full: false, box: boxOf(e.currentTarget) });
      }}
      aria-label={pill.label ? `${pill.label}: ${pill.value}` : pill.value}
    >
      {pill.label && <span className="bar-pill-lbl">{pill.label}</span>}
      <PillIcon icon={pill.icon} />
      <span className="value">{pill.value}</span>
      {!!pill.badge && <span className="badge">{pill.badge}</span>}
      <Oct name="chevron" size={12} className="chev" />
    </button>
  );
}

function ZoomBar({ size, auto, onZoom, onStep }: { size: number; auto: boolean; onZoom: (s: number) => void; onStep: (dir: number) => void }) {
  const pct = toPercent(size);
  return (
    <div className="row zoom lib-zoom">
      <button className="btn flat icon lib-zoom-btn" title={t("smaller")} aria-label={t("smaller")} onClick={() => onStep(-1)}><Glyph code="E71F" size={13} /></button>
      <input type="range" min={0} max={100} step={1} value={pct} style={{ "--pct": `${pct}%` } as React.CSSProperties} title={t("coverSize")} aria-label={t("coverSize")} onChange={(e) => onZoom(fromPercent(Number(e.target.value)))} />
      <button className="btn flat icon lib-zoom-btn" title={t("bigger")} aria-label={t("bigger")} onClick={() => onStep(1)}><Glyph code="E8A3" size={13} /></button>
      <button className={"btn flat lib-auto-btn" + (auto ? " on" : "")} aria-pressed={auto} title={t("autoTip")} onClick={() => { if (!auto) onZoom(0); }}>{t("auto")}</button>
    </div>
  );
}

// ---------- the covers ----------

const Grid = memo(function Grid({ ids, tile }: { ids: string[]; cols: number; tile: number }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: GAP, rowGap: GAP, width: "100%" }}>
      {ids.map((id) => <GameCover key={id} id={id} width={tile} />)}
    </div>
  );
});

function OwnedBlock({ ids, cols, tile }: { ids: string[]; cols: number; tile: number }) {
  const owned = useStore((s) => s.library?.owned);
  const items = useMemo(() => ids.map((id) => owned?.[id]).filter((x) => !!x), [ids, owned]);
  return (
    <VirtualGrid
      items={items}
      cols={cols}
      cellWidth={tile}
      cellHeight={Math.round(tile * 1.5) + 58}
      gapX={GAP}
      gapY={GAP}
      keyOf={(g) => g!.id}
      render={(g) => <OwnedCover {...g!} width={tile} page="library" />}
    />
  );
}

function OwnedHeading({ count, small }: { count: number; small: boolean }) {
  return (
    <div className="row" style={{ gap: 8, margin: `${small ? 2 : 6}px 0 0 0` }}>
      <Glyph code="E896" size={small ? 11 : 13} style={{ color: "var(--accentText)" }} />
      <span className={small ? "muted" : "group-header"} style={{ fontWeight: 600 }}>{t("notInstalled")}</span>
      <span className="lib-sec-count">{count}</span>
      {!small && <Divider />}
    </div>
  );
}

/** A launcher's block: its heading (click to fold, drag to move), its covers, its games not installed. */
function Group({
  s, cols, tile, folded, onFold, onDragStart, dragging, offset,
}: {
  s: Section; cols: number; tile: number; folded: boolean; onFold: () => void;
  onDragStart: (e: ReactPointerEvent<HTMLDivElement>) => void; dragging: boolean; offset: number;
}) {
  return (
    <div className={"group" + (dragging ? " dragging" : "")} data-key={s.key} style={{ transform: offset ? `translateY(${offset}px)` : undefined, transition: dragging ? "none" : "transform 0.18s" }}>
      <div className={"group-head" + (folded ? " closed" : "")} title={t("foldTip")} onPointerDown={onDragStart} onClick={onFold}>
        <Oct name="chevron" size={11} className="chev" />
        <span className="row" style={{ gap: 8 }}>
          <StoreTile store={s.store ?? ""} size={20} folder={s.folder} />
          <span className="group-header" style={{ fontSize: fs(13), letterSpacing: "0.02em", color: "var(--text)" }}>{s.label}</span>
          <span className="lib-sec-count">{s.count}</span>
        </span>
        <Divider />
        <span className="group-grip" aria-hidden><Glyph code="E76F" size={11} /></span>
      </div>
      <div className={"fold" + (folded ? " closed" : "")}>
        <div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 6 }}>
            {s.games.length > 0 && <Grid ids={s.games} cols={cols} tile={tile} />}
            {s.owned.length > 0 && (
              <>
                <OwnedHeading count={s.owned.length} small />
                <OwnedBlock ids={s.owned} cols={cols} tile={tile} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The launcher blocks with their reorder: a press on a heading that moves more than a few pixels drags the block; it
 * swaps with its neighbours as it passes their middle, and the new order is saved on release (LibraryPage.DragToReorder).
 */
function Groups({ sections, cols, tile, folded, setFolded }: { sections: Section[]; cols: number; tile: number; folded: Set<string>; setFolded: (key: string, on: boolean) => void }) {
  const [order, setOrder] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<{ key: string; offset: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const byKey = new Map(sections.map((s) => [s.key, s]));
  const keys = order ?? sections.map((s) => s.key);
  const list = keys.map((k) => byKey.get(k)).filter((x): x is Section => !!x);

  const start = (key: string) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const head = e.currentTarget;
    const startY = e.clientY;
    const startTop = head.getBoundingClientRect().top;
    let current = keys.slice();
    let dragging = false;
    let offset = 0;
    moved.current = false;
    const move = (ev: PointerEvent) => {
      const dy = toPage(ev.clientY - startY);
      if (!dragging && Math.abs(dy) < 6) return;
      if (!dragging) {
        dragging = true;
        moved.current = true;
        head.setPointerCapture(e.pointerId);
      }
      // Swap with a neighbour once the pointer is past its middle.
      const blocks = [...(box.current?.querySelectorAll<HTMLElement>(":scope > .group") ?? [])];
      const at = current.indexOf(key);
      for (const b of blocks) {
        const k = b.dataset.key!;
        if (k === key) continue;
        const r = b.getBoundingClientRect();
        const mid = r.top + Math.min(r.height, 60) / 2;
        const i = current.indexOf(k);
        if ((i > at && ev.clientY > mid) || (i < at && ev.clientY < mid)) {
          current = current.filter((x) => x !== key);
          current.splice(current.indexOf(k) + (i > at ? 1 : 0), 0, key);
          setOrder(current.slice());
          break;
        }
      }
      const el = box.current?.querySelector<HTMLElement>(`:scope > .group[data-key="${CSS.escape(key)}"] > .group-head`);
      // Where the heading would be without the drag (its block may have moved in the list), and the offset from there.
      const natural = el ? el.getBoundingClientRect().top - offset * pageZoom() : startTop;
      offset = toPage(ev.clientY - startY - (natural - startTop));
      setDrag({ key, offset });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (dragging) {
        setDrag(null);
        fire("library.reorder", { keys: current });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // The app's own order arrived: the local one is dropped.
  useEffect(() => setOrder(null), [sections]);

  return (
    <div ref={box} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {list.map((s) => (
        <Group
          key={s.key}
          s={s}
          cols={cols}
          tile={tile}
          folded={folded.has(s.key)}
          onFold={() => {
            if (moved.current) return;
            setFolded(s.key, !folded.has(s.key));
          }}
          onDragStart={start(s.key)}
          dragging={drag?.key === s.key}
          offset={drag?.key === s.key ? drag.offset : 0}
        />
      ))}
    </div>
  );
}

// ---------- the page ----------

export function Library({ active }: { active: boolean }) {
  const lib = useStore((s) => s.library);
  const page = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(page);
  return (
    <div ref={page} className={"page" + (active ? "" : " hidden")}>
      {lib && width > 0 && <LibraryBody lib={lib} width={width} height={height} page={page} />}
    </div>
  );
}

function LibraryBody({ lib, width, height, page }: { lib: LibraryState; width: number; height: number; page: RefObject<HTMLDivElement | null> }) {
  // The cover size the user picks; the app's value once it has it (a zoom is saved a moment after it stops).
  const [zoom, setZoom] = useState(lib.tileSize);
  useEffect(() => setZoom(lib.tileSize), [lib.tileSize]);
  // Folds answer at once; the app's state follows.
  const [folded, setFoldedState] = useState<Set<string>>(new Set());
  useEffect(() => setFoldedState(new Set(lib.sections.filter((s) => !s.open).map((s) => s.key))), [lib.sections]);
  const setFolded = (key: string, on: boolean) => {
    setFoldedState((f) => {
      const n = new Set(f);
      if (on) n.add(key); else n.delete(key);
      return n;
    });
    fire("library.fold", { key, folded: on });
  };

  const avail = Math.max(MIN_TILE, width - 48);
  const [cols, tile] = useMemo(() => {
    if (zoom > 0) {
      const t = Math.max(MIN_ZOOM, Math.min(avail, Math.round(zoom)));
      const c = Math.max(1, Math.floor((avail + GAP) / (t + GAP)));
      return [c, t];
    }
    return autoSize(avail, height, lib.sections, folded);
  }, [zoom, avail, height, lib.sections, folded]);

  const applyZoom = (size: number, anchorY = 0) => {
    size = size <= 0 ? 0 : Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, size)) * 10) / 10;
    const el = page.current;
    // The point under the pointer keeps its place in the content as the rows change height.
    const before = el ? { top: el.scrollTop, height: el.scrollHeight } : null;
    setZoom(size);
    fire("library.zoom", { size });
    if (el && before && before.height > 0) {
      requestAnimationFrame(() => {
        el.scrollTop = Math.max(0, ((before.top + anchorY) * el.scrollHeight) / before.height - anchorY);
      });
    }
  };
  const current = zoom > 0 ? zoom : Math.max(MIN_ZOOM, tile);
  const step = (dir: number) => {
    const next = dir > 0 ? Math.min(MAX_ZOOM, Math.round(current * 1.15)) : Math.max(MIN_ZOOM, Math.round(current / 1.15));
    applyZoom(next);
  };

  // Ctrl + wheel: bigger covers up, smaller down; the page does not scroll meanwhile.
  const zoomRef = useRef(applyZoom);
  zoomRef.current = (s, a) => applyZoom(s, a);
  const currentRef = useRef(current);
  currentRef.current = current;
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if ((e.target as Element).closest(".zoom")) return;
      const r = el.getBoundingClientRect();
      zoomRef.current(currentRef.current * Math.pow(ZOOM_STEP, -e.deltaY / 100), toPage(e.clientY - r.top));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [page]);

  const pinned = lib.sections.find((s) => s.kind === "pinned");
  const groups = lib.sections.filter((s) => s.kind === "group");
  const all = lib.sections.find((s) => s.kind === "all");
  const owned = lib.sections.find((s) => s.kind === "owned");

  return (
    <div style={{ width: avail, margin: "0 auto", padding: "8px 0 32px", display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="lib-head">
        <h1 className="title">{t("library")}</h1>
        {lib.summary && <div className="lib-summary">{lib.summary}</div>}
      </div>

      {lib.recent && <Recent r={lib.recent} width={avail} />}

      <div className="lib-dock">
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <BarPill which="collection" pill={lib.toolbar.collection} />
          <BarPill which="launchers" pill={lib.toolbar.launchers} />
          <BarPill which="sort" pill={lib.toolbar.sort} />
          <BarPill which="filters" pill={lib.toolbar.filters} />
        </div>
        <span className="lib-count ellipsis">{lib.count}</span>
        <ZoomBar size={current} auto={zoom <= 0} onZoom={(s) => applyZoom(s)} onStep={step} />
      </div>

      {!lib.empty && (
        <div style={{ width: avail, display: "flex", flexDirection: "column", gap: 20 }}>
          {pinned && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="row" style={{ gap: 8, padding: "4px 0" }}>
                <Glyph code="EB52" size={13} style={{ color: "#FF5A6E" }} />
                <span className="group-header">{t("favorites")}</span>
                <span className="lib-sec-count">{pinned.count}</span>
                <Divider />
              </div>
              <Grid ids={pinned.games} cols={cols} tile={tile} />
            </div>
          )}
          {groups.length > 0 && <Groups sections={groups} cols={cols} tile={tile} folded={folded} setFolded={setFolded} />}
          {all && all.games.length > 0 && <Grid ids={all.games} cols={cols} tile={tile} />}
          {owned && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <OwnedHeading count={owned.owned.length} small={false} />
              <OwnedBlock ids={owned.owned} cols={cols} tile={tile} />
            </div>
          )}
        </div>
      )}
      {lib.empty && (() => {
        const hasSearch = !!lib.filter;
        const hasFilter =
          lib.toolbar.collection.icon.k !== "oct"
          || lib.toolbar.launchers.icon.k !== "oct"
          || lib.toolbar.launchers.value !== t("all")
          || !!lib.toolbar.filters.badge;
        return (
          <div className="card lib-empty">
            <span className="lib-empty-ic">
              <Glyph code="E8F1" size={22} />
            </span>
            <div className="lib-empty-msg">{lib.empty}</div>
            {(hasSearch || hasFilter) && (
              <div className="row" style={{ gap: 8, marginTop: 4 }}>
                {hasSearch && (
                  <button type="button" className="btn" onClick={() => fire("shell.search", { text: "" })}>
                    <Glyph code="E711" size={11} />
                    <span>{t("clear")}</span>
                  </button>
                )}
                {hasFilter && (
                  <button type="button" className="btn accent" onClick={() => fire("shell.setFilter", { list: false, op: "reset" })}>
                    <Glyph code="E777" size={12} />
                    <span>{t("resetOrderFilters")}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
