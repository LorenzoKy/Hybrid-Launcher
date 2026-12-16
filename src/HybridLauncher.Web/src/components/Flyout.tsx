// The app's one flyout. Every drop-down, picker, "..." menu, right-click menu and option list in the pages is drawn here,
// so they all look and move the same and a change to the look lands everywhere at once.
//
// - Flyout: the surface. A portal in the body, placed in the page's own pixels (scale.ts) next to an anchor element or at a
//   point, flipped to the side with room, kept on screen. Light dismiss (click outside, Esc, the controller's Back, scrolling
//   the page, resizing). Arrow keys / the controller's stick walk its rows, Enter / A presses, Home / End, type to jump.
// - FlyItem / FlySep / FlyHead / FlyNote: its rows. An item can show a glyph, a check, a second line, a shortcut, a sub menu.
// - Combo: a select (WinUI's ComboBox). Its list opens over the box with the chosen row on top of the box's text, growing
//   up and down from that row as WinUI's does; with no room it opens under or above the box.
// - useFlyout: the open state and anchor for a button that opens a menu.
//
// The look is flyout.css (theme variables only, nothing fixed), so it follows every theme and the light ones too.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { syncBpFocusRing } from "../bigpicture/bpPad";
import { Glyph } from "../icons";
import { toPage } from "../scale";
import { flyStack as stack } from "../flyStack";
import "./flyout.css";

// ---------------------------------------------------------------------------------------------------------------------
export { closeTopFlyout, flyoutOpen } from "../flyStack";

const SubCtx = createContext<{ closeAll: () => void; depth: number } | null>(null);

// ---------------------------------------------------------------------------------------------------------------------

export type Placement = "bottom-start" | "bottom-end" | "top-start" | "top-end" | "right-start" | "left-start" | "over";

export interface FlyoutProps {
  /** The element it opens from (a button, a chip, a row). */
  anchor?: RefObject<HTMLElement | null>;
  /** Or a point in viewport pixels (a right click). */
  at?: { x: number; y: number };
  /** Or a box in viewport pixels (an element the app measured). */
  rect?: { x: number; y: number; w: number; h: number };
  onClose: () => void;
  placement?: Placement;
  /** As wide as the anchor at least. */
  matchWidth?: boolean;
  minWidth?: number;
  maxWidth?: number;
  maxHeight?: number;
  /** For "over": the row to lay over the anchor (its index among the rows). */
  overIndex?: number;
  /** For "over": line the list up with the anchor's right edge instead of its left (a value shown on the right of a row). */
  overEnd?: boolean;
  role?: "menu" | "listbox" | "dialog";
  className?: string;
  style?: CSSProperties;
  /** Focus the first (or the chosen) row when it opens: true when opened from the keyboard or the controller. */
  autoFocus?: boolean;
  children: ReactNode;
  /** Pages that set their own size (Big Picture) */
  size?: "normal" | "large";
}

interface Pos {
  left: number;
  top: number;
  maxHeight: number;
  minWidth: number;
  maxWidth: number;
  /** Where it grows from, for the opening animation. */
  from: "top" | "bottom" | "left" | "right" | "row";
  /** For "over": the clip the list opens from (the row's band, in % of the list's height). */
  clipTop?: number;
  clipBottom?: number;
}

const PAD = 8;
const keepOnBlur = typeof location !== "undefined" && new URLSearchParams(location.search).has("keepfly");
const GAP = 4;

export function Flyout(p: FlyoutProps) {
  const ref = useRef<HTMLDivElement>(null);
  const parent = useContext(SubCtx);
  const [pos, setPos] = useState<Pos | null>(null);
  const onCloseRef = useRef(p.onClose);
  onCloseRef.current = p.onClose;
  const closeAll = useCallback(() => {
    if (parent) parent.closeAll();
    onCloseRef.current();
  }, [parent]);

  // Placement, in viewport pixels, written in the page's own.
  const overScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const zoomK = toPage(1) || 1; // page px per viewport px
      const a = p.anchor?.current?.getBoundingClientRect();
      const box = a ? { x: a.left, y: a.top, w: a.width, h: a.height } : p.rect ? { ...p.rect } : { x: p.at?.x ?? 0, y: p.at?.y ?? 0, w: 0, h: 0 };
      // A list that matches its box (ComboBox) is never narrower than the box, however wide (WinUI); laid over the box it
      // reaches 4 px past each side, so the rows' text lines up with the box's.
      const overPad = p.placement === "over" && p.matchWidth ? 8 / zoomK : 0;
      const maxW = Math.min(Math.max((p.maxWidth ?? 520) / zoomK, p.matchWidth ? box.w + overPad : 0), vw - PAD * 2);
      const minW = Math.min(Math.max((p.minWidth ?? 200) / zoomK, p.matchWidth ? box.w + overPad : 0), maxW);
      // Measure at its natural height (unclipped).
      el.style.maxHeight = "none";
      el.style.minWidth = `${toPage(minW)}px`;
      el.style.maxWidth = `${toPage(maxW)}px`;
      const r = el.getBoundingClientRect();
      const w = Math.max(r.width, minW);
      const natural = r.height;
      const capH = (p.maxHeight ?? 360) / zoomK;
      let placement = p.placement ?? (p.at ? "bottom-start" : "bottom-start");
      let left = box.x, top = 0, from: Pos["from"] = "top", maxH = Math.min(natural, capH);
      let clipTop: number | undefined, clipBottom: number | undefined;

      if (placement === "over" && a) {
        // WinUI ComboBox: the chosen row sits on the box, the list grows from it.
        const rows = Array.from(el.querySelectorAll<HTMLElement>("[data-fly-item]"));
        const row = rows[Math.max(0, p.overIndex ?? 0)];
        const h = Math.min(natural, capH, vh - PAD * 2);
        if (row) {
          // A long list scrolls so the chosen row still lands on the box; only near the screen's edges does it move off.
          const rr = row.getBoundingClientRect();
          const rowTop = rr.top - r.top, rowH = rr.height;
          const boxMid = box.y + box.h / 2;
          const maxS = Math.max(0, natural - h);
          const clampS = (v: number) => Math.max(0, Math.min(maxS, v));
          let sc = clampS(rowTop + rowH / 2 - h / 2);
          let t = boxMid - (rowTop - sc) - rowH / 2;
          t = Math.max(PAD, Math.min(t, vh - PAD - h));
          sc = clampS(rowTop + rowH / 2 - (boxMid - t));
          overScroll.current = sc;
          top = t;
          maxH = h;
          left = p.overEnd ? box.x + box.w - w + 4 / zoomK : box.x - 4 / zoomK; // the row's text lines up with the box's text
          const bandTop = Math.max(0, rowTop - sc);
          clipTop = (bandTop / h) * 100;
          clipBottom = Math.max(0, ((h - bandTop - rowH) / h) * 100);
          from = "row";
        } else placement = "bottom-start";
      }
      if (placement !== "over") {
        const below = vh - (box.y + box.h) - GAP - PAD;
        const above = box.y - GAP - PAD;
        const right = vw - (box.x + box.w) - GAP - PAD;
        const leftRoom = box.x - GAP - PAD;
        if (placement === "right-start" || placement === "left-start") {
          const goRight = placement === "right-start" ? right >= w || right >= leftRoom : !(leftRoom >= w || leftRoom >= right);
          left = goRight ? box.x + box.w + GAP / 2 : box.x - w - GAP / 2;
          from = goRight ? "left" : "right";
          maxH = Math.min(natural, capH, vh - PAD * 2);
          top = Math.max(PAD, Math.min(box.y - 5 / zoomK, vh - PAD - maxH));
        } else {
          const wantUp = placement.startsWith("top");
          const up = wantUp ? !(above < Math.min(natural, capH) && below > above) : below < Math.min(natural, capH, 200) && above > below;
          maxH = Math.min(natural, capH, up ? above : below);
          top = up ? box.y - GAP - maxH : box.y + box.h + GAP;
          from = up ? "bottom" : "top";
          left = placement.endsWith("end") ? box.x + box.w - w : box.x;
        }
      }
      left = Math.max(PAD, Math.min(left, vw - PAD - w));
      // On whole device pixels: a flyout at a fraction of a pixel draws its text soft.
      const dpr = window.devicePixelRatio || 1;
      const px = (v: number) => toPage(Math.round(v * dpr) / dpr);
      const mh = toPage(Math.max(80, Math.round(maxH)));
      // Written straight away too: React skips the style when the numbers did not change, and the measuring above cleared it.
      el.style.maxHeight = `${mh}px`;
      el.dataset.scrolls = natural > maxH + 1 ? "1" : "";
      setPos({
        left: px(left),
        top: px(top),
        maxHeight: mh,
        minWidth: toPage(minW),
        maxWidth: toPage(maxW),
        from,
        clipTop,
        clipBottom,
      });
    };
    place();
    // Rows that arrive later (a menu filled by the app) place it again.
    const ro = new ResizeObserver(() => place());
    ro.observe(el.firstElementChild ?? el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.anchor, p.at?.x, p.at?.y, p.rect?.x, p.rect?.y, p.placement, p.overIndex, p.overEnd]);

  // The chosen row in view, focus for keyboard / controller.
  useEffect(() => {
    const el = ref.current;
    if (!el || !pos) return;
    const chosen = el.querySelector<HTMLElement>("[data-fly-item][aria-selected='true'], [data-fly-item][aria-checked='true']");
    const scroller = el.querySelector<HTMLElement>(".hl-fly-scroll");
    // The chosen row in the middle of a long list (moved inside the list only: scrollIntoView would scroll the page too).
    if (chosen && scroller && scroller.scrollHeight > scroller.clientHeight) {
      scroller.style.scrollBehavior = "auto";
      scroller.scrollTop = overScroll.current ?? Math.max(0, chosen.offsetTop - scroller.clientHeight / 2 + chosen.offsetHeight / 2);
      scroller.style.scrollBehavior = "";
    }
    edges();
    if (p.autoFocus || (p.autoFocus !== false && document.body.classList.contains("pad-focus"))) {
      const first = chosen ?? el.querySelector<HTMLElement>("[data-fly-item]:not(:disabled)");
      if (first) {
        first.focus({ preventScroll: true });
        syncBpFocusRing(first);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos === null]);

  // Light dismiss and the stack.
  useEffect(() => {
    const entry = { close: () => onCloseRef.current(), el: () => ref.current };
    stack.push(entry);
    const inside = (n: EventTarget | null) => {
      if (!(n instanceof Node)) return false;
      // Inside this flyout or one of its sub menus (newer entries).
      const i = stack.indexOf(entry);
      for (let k = i; k < stack.length; k++) if (stack[k].el()?.contains(n)) return true;
      return false;
    };
    const onDown = (e: PointerEvent) => {
      if (inside(e.target)) return;
      if (p.anchor?.current?.contains(e.target as Node)) return; // the anchor's own click toggles it
      if (stack[stack.length - 1] !== entry && parent) return; // the sub menu handles it
      e.stopPropagation();
      closeAll();
    };
    const onScroll = (e: Event) => {
      if (inside(e.target)) return;
      onCloseRef.current();
    };
    const onResize = () => onCloseRef.current();
    // The window losing focus closes it, as WinUI's do (a screenshot tool in the browser preview: ?keepfly).
    const onBlur = () => { if (!keepOnBlur) onCloseRef.current(); };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onBlur);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The list's ends fade while there is more to scroll that way.
  const edges = () => {
    const sc = ref.current?.querySelector<HTMLElement>(".hl-fly-scroll");
    if (!sc) return;
    const more = sc.scrollHeight > sc.clientHeight + 1;
    sc.classList.toggle("fade-top", more && sc.scrollTop > 2);
    sc.classList.toggle("fade-bottom", more && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2);
  };

  const typed = useRef({ text: "", at: 0 });
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-fly-item]:not(:disabled)"));
    const i = items.indexOf(document.activeElement as HTMLElement);
    const go = (k: number) => {
      e.preventDefault();
      e.stopPropagation();
      items[(k + items.length) % items.length]?.focus();
    };
    if (e.key === "ArrowDown") go(i < 0 ? 0 : i + 1);
    else if (e.key === "ArrowUp") go(i < 0 ? items.length - 1 : i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "Escape" || (e.key === "ArrowLeft" && parent)) {
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
      (p.anchor?.current as HTMLElement | undefined)?.focus();
    } else if (e.key === "Tab") {
      e.preventDefault();
      onCloseRef.current();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const now = performance.now();
      typed.current.text = (now - typed.current.at > 700 ? "" : typed.current.text) + e.key.toLowerCase();
      typed.current.at = now;
      const hit = items.findIndex((x) => (x.textContent ?? "").trim().toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) go(hit);
    }
  };

  const style: CSSProperties = {
    ...p.style,
    left: pos?.left ?? -9999,
    top: pos?.top ?? -9999,
    maxHeight: pos?.maxHeight,
    minWidth: pos?.minWidth,
    maxWidth: pos?.maxWidth,
    visibility: pos ? undefined : "hidden",
  };
  if (pos?.from === "row") {
    (style as Record<string, string>)["--fly-clip-top"] = `${pos.clipTop ?? 0}%`;
    (style as Record<string, string>)["--fly-clip-bottom"] = `${pos.clipBottom ?? 0}%`;
  }

  return createPortal(
    <SubCtx.Provider value={{ closeAll, depth: (parent?.depth ?? 0) + 1 }}>
      <div
        ref={ref}
        role={p.role ?? "menu"}
        className={"hl-fly" + (p.size === "large" ? " hl-fly-lg" : "") + (p.className ? " " + p.className : "")}
        data-from={pos?.from}
        data-open={pos ? "" : undefined}
        style={style}
        onKeyDown={onKey}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="hl-fly-scroll" onScroll={edges}>{p.children}</div>
      </div>
    </SubCtx.Provider>,
    document.body,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Rows

export interface FlyItemProps {
  /** A Segoe Fluent Icons code ("E896") or a drawn icon. */
  glyph?: string;
  icon?: ReactNode;
  /** A check in the icon column (toggles, radio choices). */
  checked?: boolean;
  /** The chosen value in a list (accent pill at the left, as WinUI's ComboBox). */
  selected?: boolean;
  /** A second, quieter line. */
  desc?: ReactNode;
  /** Right-aligned text: a shortcut, a size, a date. */
  trailing?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  /** Keep the flyout open after a press (switch rows). */
  keepOpen?: boolean;
  onSelect?: () => void;
  /** A sub menu: its rows. */
  sub?: ReactNode;
  children: ReactNode;
  role?: "menuitem" | "option" | "menuitemcheckbox" | "menuitemradio";
}

export function FlyItem(p: FlyItemProps) {
  const ctx = useContext(SubCtx);
  const ref = useRef<HTMLButtonElement>(null);
  const [subOpen, setSubOpen] = useState(false);
  const hoverT = useRef<number>(0);
  const hasIconCol = p.glyph !== undefined || p.icon !== undefined || p.checked !== undefined;
  const role = p.role ?? (p.selected !== undefined ? "option" : p.checked !== undefined ? "menuitemcheckbox" : "menuitem");
  const press = () => {
    if (p.disabled) return;
    if (p.sub) {
      setSubOpen(true);
      return;
    }
    if (!p.keepOpen) ctx?.closeAll();
    p.onSelect?.();
  };
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-fly-item=""
        role={role}
        aria-selected={role === "option" ? !!p.selected : undefined}
        aria-checked={role === "menuitemcheckbox" || role === "menuitemradio" ? !!p.checked : undefined}
        aria-haspopup={p.sub ? "menu" : undefined}
        aria-expanded={p.sub ? subOpen : undefined}
        disabled={p.disabled}
        title={p.title}
        className={
          "hl-fly-item" +
          (p.selected ? " is-selected" : "") +
          (p.danger ? " is-danger" : "") +
          (p.desc ? " has-desc" : "") +
          (subOpen ? " is-sub-open" : "")
        }
        onClick={press}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLElement).focus({ preventScroll: true });
          window.clearTimeout(hoverT.current);
          if (p.sub) hoverT.current = window.setTimeout(() => setSubOpen(true), 180);
        }}
        onMouseLeave={() => window.clearTimeout(hoverT.current)}
        onKeyDown={(e) => {
          if (p.sub && e.key === "ArrowRight") {
            e.preventDefault();
            e.stopPropagation();
            setSubOpen(true);
          }
        }}
      >
        {hasIconCol && (
          <span className="hl-fly-icon" aria-hidden>
            {p.checked ? <CheckMark /> : p.icon ?? (p.glyph ? <Glyph code={p.glyph} size={16} /> : null)}
          </span>
        )}
        <span className="hl-fly-text">
          <span className="hl-fly-label">{p.children}</span>
          {p.desc && <span className="hl-fly-desc">{p.desc}</span>}
        </span>
        {p.trailing !== undefined && <span className="hl-fly-trail">{p.trailing}</span>}
        {p.sub && (
          <span className="hl-fly-chev" aria-hidden>
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 2 3 3-3 3" /></svg>
          </span>
        )}
      </button>
      {p.sub && subOpen && (
        <Flyout anchor={ref} placement="right-start" onClose={() => setSubOpen(false)} autoFocus minWidth={200}>
          {p.sub}
        </Flyout>
      )}
    </>
  );
}

export function FlySep() {
  return <div className="hl-fly-sep" role="separator" />;
}

/** A small heading over a group of rows. */
export function FlyHead({ children }: { children: ReactNode }) {
  return <div className="hl-fly-head">{children}</div>;
}

/** A quiet line of text (an explanation, "Nothing here yet"). */
export function FlyNote({ children }: { children: ReactNode }) {
  return <div className="hl-fly-note">{children}</div>;
}

function CheckMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 7.4 2.6 2.6L11 4.4" />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

/** A button that opens a menu: `const m = useFlyout(); <button ref={m.ref} onClick={m.toggle}/> {m.open && <Flyout anchor={m.ref} onClose={m.close}>…}` */
export function useFlyout<T extends HTMLElement = HTMLButtonElement>() {
  const ref = useRef<T>(null);
  const [open, setOpen] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback((e?: { detail?: number }) => {
    setKeyboard(!!e && e.detail === 0);
    setOpen((v) => !v);
  }, []);
  return { ref, open, close, toggle, setOpen, keyboard };
}

// ---------------------------------------------------------------------------------------------------------------------
// Combo: the select

export interface ComboOption {
  value: string | number;
  label: string;
  /** A second line under the label (a version's date, a fork's author). */
  desc?: string;
  /** Right side text (a size, "Latest"). */
  trailing?: string;
  /** Starts a group: a small heading shown above this option. */
  group?: string;
  title?: string;
  disabled?: boolean;
  glyph?: string;
  swatch?: { bg: string; accent: string };
}

export function Combo({
  value,
  options,
  onChange,
  placeholder,
  disabled,
  className,
  style,
  title,
  size,
  variant,
}: {
  value: string | number | undefined | null;
  options: ComboOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  title?: string;
  size?: "normal" | "large";
  /** "row": the box is a whole settings row (laid over it, the value on the right), as Big Picture's Settings. */
  variant?: "box" | "row";
}) {
  const m = useFlyout();
  const valStr = value == null ? "" : String(value);
  const idx = options.findIndex((o) => String(o.value) === valStr);
  const current = idx >= 0 ? options[idx] : undefined;
  const display = current?.label ?? placeholder ?? options[0]?.label ?? "";
  const pick = (o: ComboOption) => {
    if (String(o.value) !== valStr) onChange(String(o.value));
    m.ref.current?.focus();
  };
  const step = (d: number) => {
    // Arrow keys on a closed box step through the choices, as WinUI's do.
    let k = idx;
    for (let n = 0; n < options.length; n++) {
      k = Math.max(0, Math.min(options.length - 1, k + d));
      if (!options[k].disabled) break;
    }
    if (k >= 0 && k !== idx) onChange(String(options[k].value));
  };
  // As WinUI's ComboBox: the list opens over the box with the chosen row on it (a long list scrolled to it); with nothing
  // chosen yet it opens under the box.
  return (
    <>
      <button
        ref={m.ref}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={m.open}
        title={title ?? current?.title}
        style={style}
        className={"hl-combo combo" + (m.open ? " is-open" : "") + (size === "large" ? " hl-combo-lg" : "") + (variant === "row" ? " hl-combo-row" : "") + (className ? " " + className : "")}
        onClick={(e) => !disabled && m.toggle(e)}
        onKeyDown={(e) => {
          if (disabled || m.open) return;
          if ((e.key === "ArrowDown" && e.altKey) || e.key === "F4") { e.preventDefault(); m.setOpen(true); }
          else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !document.body.classList.contains("pad-focus")) { e.preventDefault(); step(e.key === "ArrowDown" ? 1 : -1); }
        }}
      >
        {current?.swatch && <Swatch s={current.swatch} />}
        {current?.glyph && <Glyph code={current.glyph} size={14} />}
        <span className={"hl-combo-label" + (!current && placeholder ? " is-placeholder" : "")}>{display}</span>
        <svg className="hl-combo-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m2.75 4.5 3.25 3.25 3.25-3.25" />
        </svg>
      </button>
      {m.open && (
        <Flyout
          anchor={m.ref}
          onClose={m.close}
          role="listbox"
          placement={idx >= 0 ? "over" : "bottom-start"}
          overIndex={idx}
          overEnd={variant === "row"}
          matchWidth={variant !== "row"}
          minWidth={160}
          maxWidth={560}
          maxHeight={size === "large" ? 480 : 318}
          autoFocus
          size={size}
          className="hl-fly-list"
        >
          {options.map((o, i) => (
            <ComboRow key={`${o.value}-${i}`} o={o} on={i === idx} onPick={() => pick(o)} />
          ))}
        </Flyout>
      )}
    </>
  );
}

function ComboRow({ o, on, onPick }: { o: ComboOption; on: boolean; onPick: () => void }) {
  return (
    <>
      {o.group && <FlyHead>{o.group}</FlyHead>}
      <FlyItem
        role="option"
        selected={on}
        disabled={o.disabled}
        title={o.title}
        desc={o.desc}
        trailing={o.trailing}
        icon={o.swatch ? <Swatch s={o.swatch} /> : undefined}
        glyph={o.swatch ? undefined : o.glyph}
        onSelect={onPick}
      >
        {o.label}
      </FlyItem>
    </>
  );
}

function Swatch({ s }: { s: { bg: string; accent: string } }) {
  return (
    <span className="hl-swatch" style={{ background: s.bg }}>
      <i style={{ background: s.accent }} />
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

/** A flyout under the element it is written in (its parent: usually a button's relative wrapper). */
export function FlyoutHere({ onClose, children, placement, role, className, minWidth, maxWidth, maxHeight }: { onClose: () => void; children: ReactNode; placement?: Placement; role?: FlyoutProps["role"]; className?: string; minWidth?: number; maxWidth?: number; maxHeight?: number }) {
  const marker = useRef<HTMLSpanElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    anchor.current = marker.current?.parentElement ?? null;
    setReady(true);
  }, []);
  return (
    <>
      <span ref={marker} hidden />
      {ready && <Flyout anchor={anchor} onClose={onClose} placement={placement} role={role} className={className} minWidth={minWidth} maxWidth={maxWidth} maxHeight={maxHeight}>{children}</Flyout>}
    </>
  );
}

/** "Delete this?" under its button: the text and one button that does it. */
export function FlyConfirm({ text, button, onConfirm, onClose }: { text: ReactNode; button: ReactNode; onConfirm: () => void; onClose: () => void }) {
  return (
    <FlyoutHere onClose={onClose} role="dialog" placement="bottom-end" className="hl-fly-confirm" minWidth={240}>
      <div className="hl-fly-confirm-text">{text}</div>
      <button className="btn accent" data-fly-item="" onClick={() => { onClose(); onConfirm(); }}>{button}</button>
    </FlyoutHere>
  );
}

/** Suggestions under a search box (as WinUI's AutoSuggestBox): the box keeps the focus. */
export function SuggestList<T>({ anchor, items, label, desc, onPick }: { anchor: RefObject<HTMLElement | null>; items: T[]; label: (x: T) => string; desc?: (x: T) => ReactNode; onPick: (x: T) => void }) {
  const [hidden, setHidden] = useState<string | null>(null);
  const key = items.map(label).join("|");
  if (items.length === 0 || hidden === key) return null;
  return (
    <Flyout anchor={anchor} onClose={() => setHidden(key)} matchWidth placement="bottom-start" role="listbox" autoFocus={false} maxHeight={280}>
      {items.map((x, i) => (
        <FlyItem key={i} desc={desc?.(x)} onSelect={() => onPick(x)}>{label(x)}</FlyItem>
      ))}
    </Flyout>
  );
}
