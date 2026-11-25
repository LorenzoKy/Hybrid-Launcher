// The launch bar's HDR and Cloud buttons for the shadcn page, with a right-click menu on each.
// HDR: a click turns Smart HDR on or off for the game, as WinUI's toggle does; the right-click menu holds the switch, what it does
// and Windows' HDR settings. Cloud: a click opens the menu WinUI shows (GamePage.Cloud: CloudButton_Click, items from the app's
// "game.cloudMenu"), and a right-click opens the same menu at the pointer. The menus are drawn here, in a portal in the body and
// placed with toPage as the app's other flyouts are, not by Radix: the banner clips what opens under the bar, and Radix places
// its popups in viewport pixels while the page is zoomed.
import { useState } from "react";
import { FlyItem, FlyNote, FlySep, Flyout } from "../components/Flyout";
import { call, fire } from "../bridge";
import { Glyph } from "../icons";
import { t } from "../strings";
import type { CloudMenuItem, GameCloudState, GameState } from "../types";
import { cn } from "./ui";

/** The bar's flat glass button: the icon in its 26 by 34 slot, the bold word and the small state under it. */
export const barFlat = "h-auto min-h-[46px] items-center gap-2 rounded-[9px] py-1 pl-[7px] pr-3.5 text-left font-normal text-white transition-[background-color,box-shadow] duration-150 hover:bg-transparent hover:bg-gradient-to-b hover:from-white/[.27] hover:to-white/[.13] hover:text-white hover:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)] active:from-white/[.12] active:to-white/[.06] disabled:opacity-50";

const code = (g?: string) => (g ? (g.codePointAt(0) as number).toString(16) : "E712");

// WinUI's sweeps (GamePage.UpdateHdrToggle): amber, orange, pink; the sun runs corner to corner, the word left to right.
const SUN_SWEEP = "linear-gradient(135deg, #FFD34D, #FF8A3D 50%, #FF4FA3)";
const WORD_SWEEP = "linear-gradient(90deg, #FFD34D, #FF8A3D 50%, #FF4FA3)";

// A menu row: an item (maybe checked, maybe with a sub menu), a quiet note, or a separator.
export type Row = { sep: true } | { note: string } | { text: string; glyph?: string; checked?: boolean; disabled?: boolean; onSelect?: () => void; sub?: Row[] };
function rowsView(rows: Row[]): React.ReactNode {
  return rows.map((r, i) =>
    "sep" in r ? <FlySep key={i} />
    : "note" in r ? <FlyNote key={i}>{r.note}</FlyNote>
    : (
      <FlyItem key={i} glyph={r.glyph} checked={r.checked} disabled={r.disabled} sub={r.sub ? rowsView(r.sub) : undefined} onSelect={r.onSelect}>
        {r.text}
      </FlyItem>
    ));
}

/** The menu at a viewport point, drawn by the app's one Flyout. */
export function Pop({ at, rows, close }: { at: { x: number; y: number }; rows: Row[]; close: () => void }) {
  return <Flyout at={at} onClose={close}>{rowsView(rows)}</Flyout>;
}

export function HdrButton({ game, icons }: { game: GameState; icons: boolean }) {
  const h = game.hdr;
  const smart = h.smart, windowsOn = !smart && h.windowsOn;
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const sun: React.CSSProperties = smart
    ? { background: SUN_SWEEP, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }
    : { color: windowsOn ? "#FFC83D" : "rgba(255,255,255,0.7)" };
  const word: React.CSSProperties = smart ? { background: WORD_SWEEP, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" } : {};
  const set = (on: boolean) => fire("game.hdr", { on });
  const rows: Row[] = [
    { text: t("gpSmartHdr"), checked: smart, disabled: !h.enabled, onSelect: () => set(!smart) },
    { note: t("gpSmartHdrDesc") },
    { sep: true },
    { text: t("hdrSettings"), glyph: "E713", onSelect: () => fire("hw.openUri", { uri: "ms-settings:display-hdr" }) },
  ];
  return (
    <>
      <button data-tour="hdr" disabled={!h.enabled} title={h.tip} onClick={() => set(!smart)} onContextMenu={(e) => { e.preventDefault(); setAt({ x: e.clientX, y: e.clientY }); }} className={cn("inline-flex cursor-pointer", barFlat)}>
        {icons && <span className="flex h-[34px] w-[26px] items-center justify-center" style={sun}><Glyph code="E706" size={20} /></span>}
        <span className="flex flex-col">
          <b className="text-f13 font-semibold tracking-[0.04em]">{t("gpHdr")}</b>
          <small className={cn("text-f11", smart || windowsOn ? "font-semibold opacity-100" : "opacity-75")} style={word}>{smart ? t("gpSmart") : windowsOn ? t("onLabel") : t("offLabel")}</small>
        </span>
      </button>
      {at && <Pop at={at} rows={rows} close={() => setAt(null)} />}
    </>
  );
}

function toRows(items: CloudMenuItem[]): Row[] {
  return items.map((it): Row => it.sep ? { sep: true } : it.note ? { note: it.text ?? "" }
    : { text: it.text ?? "", glyph: code(it.glyph), disabled: it.enabled === false, onSelect: it.act ? () => fire("game.cloudDo", { act: it.act!, arg: it.arg ?? "" }) : undefined, sub: it.sub ? toRows(it.sub) : undefined });
}

export function CloudBtn({ cloud, icons }: { cloud: GameCloudState | null; icons: boolean }) {
  const [menu, setMenu] = useState<{ x: number; y: number; rows: Row[] } | null>(null);
  const c = cloud;
  // Reading the menu is what the app answers with Cloud's settings when cloud saves are off, so it is read only on a click or a
  // right-click, never on hover.
  const open = async (x: number, y: number) => {
    const r = await call<CloudMenuItem[] | null>("game.cloudMenu", {}).catch(() => null);
    if (r) setMenu({ x, y, rows: toRows(r) });
  };
  return (
    <>
      <button title={c?.tip} className={cn("inline-flex cursor-pointer", barFlat)}
        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); void open(b.left, b.bottom + 4); }}
        onContextMenu={(e) => { e.preventDefault(); void open(e.clientX, e.clientY); }}>
        {icons && (
          <span className="flex h-[34px] w-[26px] items-center justify-center">
            {c?.busy ? <span className="spinner" style={{ color: "var(--tintCyan)" }} /> : <span style={{ color: c?.color }}><Glyph code={code(c?.glyph)} size={20} /></span>}
          </span>
        )}
        <span className="flex flex-col">
          <b className="text-f13 font-semibold tracking-[0.04em]">{t("gpCloud")}</b>
          {c && c.text && <small className={cn("text-f11", c.synced ? "font-semibold text-[#7DE8C8]" : "text-white", c.synced || c.lit || c.busy ? "opacity-100" : "opacity-75")}>{c.text}</small>}
        </span>
      </button>
      {menu && <Pop at={menu} rows={menu.rows} close={() => setMenu(null)} />}
    </>
  );
}
