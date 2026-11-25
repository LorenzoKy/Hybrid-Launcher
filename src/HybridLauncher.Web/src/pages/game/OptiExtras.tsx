import { useEffect, useRef, useState } from "react";
import { pageZoom } from "../../scale";
import { call, fire, useStore } from "../../bridge";
import { GI } from "../../components/LIcon";
import { t } from "../../strings";
import type { OptiState } from "../../types";
import { Answer, Menu, Switch } from "./Opti";
import { FlyItem, FlySep } from "../../components/Flyout";
import { Card, useFold } from "./tabs";

// The OptiScaler tab's in-game keys (GamePage KeysPanel / KeyCapture), ASI plugins card (GamePage AsiCard) and Custom DLLs
// card (GamePage.CustomDlls), from Web/OptiFeed.Extras.cs and OptiFeed.CustomDlls.cs: "opti.extras" / "opti.customDlls" read
// them, clicks go back as "opti.do", "optiExtras" says they changed.

interface KeyRow { section: string; key: string; name: string; hint: string; label: string; auto: boolean; tip: string }
interface AsiRow { file: string; name: string; detail: string; on: boolean }
interface Extras { keys: KeyRow[]; asi: AsiRow[]; asiSummary: string }

const act = (action: string, arg = "") => fire("opti.do", { action, arg });

/** The keys and plugins, read again when OptiScaler's state or the extras change. */
function useExtras(o: OptiState): Extras | null {
  const at = useStore((s) => s.optiExtrasAt);
  const [data, setData] = useState<Extras | null>(null);
  useEffect(() => {
    let alive = true;
    call<Extras | null>("opti.extras", {}).then((r) => { if (alive) setData(r); }).catch(() => {});
    return () => { alive = false; };
  }, [o.id, o.state, o.ini, o.busy, at]);
  return data;
}

// Windows virtual-key codes the browser's keyCode already matches; gamepad "keys" (0xC3-0xDA) are not keyboard keys.
function vkOf(e: KeyboardEvent): number | null {
  const vk = e.keyCode;
  if (vk <= 0 || vk > 0xfe || (vk >= 0xc3 && vk <= 0xda)) return null;
  if (e.code === "ShiftRight") return 0xa1;
  if (e.code === "ControlRight") return 0xa3;
  if (e.code === "AltRight") return 0xa5;
  return vk;
}

export function KeyCapture({ row }: { row: KeyRow }) {
  const [listening, setListening] = useState(false);
  const [more, setMore] = useState(false);
  const choose = (value: string) => act("key", `${row.section}/${row.key}=${value}`);
  useEffect(() => {
    if (!listening) return;
    const down = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") { setListening(false); return; }
      if (e.key === "PrintScreen") return; // arrives on release only
      const vk = vkOf(e);
      if (vk === null) return;
      setListening(false);
      choose("0x" + vk.toString(16).toUpperCase().padStart(2, "0"));
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "PrintScreen") return;
      e.preventDefault();
      setListening(false);
      choose("0x2C");
    };
    const away = () => setListening(false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", away);
    };
  }, [listening]);
  return (
    <span className={"op-keycap" + (listening ? " listening" : "")}>
      <button className={"btn" + (listening ? " accent" : "")} title={row.tip} onClick={() => setListening(!listening)} onBlur={() => setListening(false)} onContextMenu={(e) => { e.preventDefault(); setMore(true); }}>
        <GI code={listening ? "E765" : "E92E"} size={14} />
        <span style={{ opacity: row.auto && !listening ? 0.75 : 1 }}>{listening ? t("oKeyListen") : row.label}</span>
      </button>
      <span style={{ position: "relative" }}>
        <button className="btn ghost icon-btn" title={t("oKeyMore")} onClick={() => setMore(!more)}><GI code="E712" size={14} /></button>
        {more && (
          <Menu onClose={() => setMore(false)}>
            <FlyItem glyph="E777" onSelect={() => { setMore(false); choose("auto"); }}>{t("oKeyAuto")}</FlyItem>
            <FlyItem glyph="E711" onSelect={() => { setMore(false); choose("-1"); }}>{t("oKeyNone")}</FlyItem>
          </Menu>
        )}
      </span>
    </span>
  );
}

/**
 * "In-game keys": read from the installed OptiScaler.ini; nothing when it is not installed. Folded by default to one line
 * that names the menu key; opened, the list can be made taller or shorter by its bottom edge (it remembers both).
 */
export function KeysBlock({ o }: { o: OptiState }) {
  const x = useExtras(o);
  const fold = useFold("opti-keys", false);
  const [height, setHeight] = useState<number | null>(() => { const v = Number(localStorage.getItem("opti-keys-h")); return v > 0 ? v : null; });
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (!el || !fold.open) return;
    // The list's own resize handle: its height is kept for the next time.
    const ro = new ResizeObserver(() => {
      const h = Math.round(el.getBoundingClientRect().height / (pageZoom() || 1));
      if (el.style.height && h > 0 && h !== height) { setHeight(h); try { localStorage.setItem("opti-keys-h", String(h)); } catch { /* private */ } }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fold.open, height]);
  if (!x || x.keys.length === 0) return null;
  const menu = x.keys[0];
  return (
    <div className={"op-keys" + (fold.open ? " open" : "")}>
      <button className="op-keys-head" aria-expanded={fold.open} onClick={fold.toggle}>
        <span style={{ color: "var(--accentText)" }}><GI code="E92E" size={14} /></span>
        <span className="op-keys-title">{t("oKeys")}</span>
        <span className="op-keys-sum ellipsis">{fold.open ? t("oKeysHint") : `${menu.name}: ${menu.label}` + (x.keys.length > 1 ? `  ·  +${x.keys.length - 1}` : "")}</span>
        <GI code="E70D" size={11} className={"ini-chev" + (fold.open ? " open" : "")} />
      </button>
      {fold.open && (
        <div ref={listRef} className="op-keys-list" style={height ? { height } : undefined}>
          <div className="op-answers">
            {x.keys.map((k) => (
              <Answer key={k.section + "/" + k.key} title={k.name} desc={k.hint}><KeyCapture row={k} /></Answer>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** "ASI plugins": the shared folder's .asi files, each switched for this game, renamed or deleted. */
export function AsiCard({ o }: { o: OptiState }) {
  const x = useExtras(o);
  const fold = useFold("opti-asi");
  return (
    <Card
      title={t("oAsi")}
      sub={x?.asiSummary}
      fold={fold}
      className="op-asi"
      right={
        <div className="row" style={{ gap: 4 }}>
          <button className="btn ghost icon-btn" title={t("oAsiAdd")} onClick={() => act("asiAdd")}><GI code="E710" size={14} /></button>
          <button className="btn ghost icon-btn" title={t("oAsiRefresh")} onClick={() => act("asiRefresh")}><GI code="E72C" size={14} /></button>
          <button className="btn ghost icon-btn" title={t("oAsiOpen")} onClick={() => act("asiOpen")}><GI code="E838" size={14} /></button>
        </div>
      }
    >
      <div className="settings-row-desc">{t("oAsiText")}</div>
      {x && x.asi.length > 0 ? (
        <div className="op-answers">
          {x.asi.map((a) => (
            <Answer key={a.file} title={a.name} desc={a.detail}>
              <span className="row" style={{ gap: 4 }}>
                <Switch on={a.on} onChange={(on) => act("asiToggle", (on ? "1|" : "0|") + a.file)} />
                <button className="btn ghost icon-btn" title={t("oAsiRename")} onClick={() => act("asiRename", a.file)}><GI code="E8AC" size={13} /></button>
                <button className="btn ghost icon-btn op-uninstall" title={t("oAsiDelete")} onClick={() => act("asiDelete", a.file)}><GI code="E74D" size={13} /></button>
              </span>
            </Answer>
          ))}
        </div>
      ) : x ? (
        <button className="link" style={{ padding: 0, alignSelf: "flex-start" }} onClick={() => act("asiAdd")}>{t("oAsiEmpty")}</button>
      ) : null}
    </Card>
  );
}

interface DllFile { file: string; kind: string; group: string; size: string; loaded: boolean; tip: string }
interface DllEntry { name: string; on: boolean; detail: string; tip: string; files: DllFile[] }
interface Dlls { entries: DllEntry[]; summary: string; kinds: { id: string; label: string }[] }

function useDlls(o: OptiState): Dlls | null {
  const at = useStore((s) => s.optiExtrasAt);
  const [data, setData] = useState<Dlls | null>(null);
  useEffect(() => {
    let alive = true;
    call<Dlls | null>("opti.customDlls", {}).then((r) => { if (alive) setData(r); }).catch(() => {});
    return () => { alive = false; };
  }, [o.id, o.state, o.busy, at]);
  return data;
}

/** "Custom DLLs": the shared folder's entries (a name OptiScaler's menu shows, holding upscaler / DLSS / DLSSG dlls), each on per game. */
export function CustomDllCard({ o }: { o: OptiState }) {
  const x = useDlls(o);
  const fold = useFold("opti-customdlls");
  const [addOpen, setAddOpen] = useState(false);
  return (
    <Card
      title={t("oCdll")}
      sub={x?.summary}
      fold={fold}
      className="op-asi"
      right={
        <div className="row" style={{ gap: 4 }}>
          <span style={{ position: "relative" }}>
            <button className="btn ghost icon-btn" title={t("oCdllAdd")} onClick={() => setAddOpen(!addOpen)}><GI code="E710" size={14} /></button>
            {addOpen && (
              <Menu onClose={() => setAddOpen(false)}>
                <FlyItem  glyph="E8E5" title={t("oCdllFilesTip")} onSelect={() => { setAddOpen(false); act("cdllAddFiles"); }}>{t("oCdllFiles")}</FlyItem>
                <FlyItem  glyph="E8B7" onSelect={() => { setAddOpen(false); act("cdllAddFolder"); }}>{t("oCdllFolder")}</FlyItem>
              </Menu>
            )}
          </span>
          <button className="btn ghost icon-btn" title={t("oAsiRefresh")} onClick={() => act("cdllRefresh")}><GI code="E72C" size={14} /></button>
          <button className="btn ghost icon-btn" title={t("oCdllOpen")} onClick={() => act("cdllOpen")}><GI code="E838" size={14} /></button>
        </div>
      }
    >
      <div className="settings-row-desc">{t("oCdllText")}</div>
      {x && x.entries.length > 0 ? (
        <div className="op-answers">
          {x.entries.map((e) => <DllEntryRow key={e.name} e={e} all={x} />)}
        </div>
      ) : x ? (
        <button className="link" style={{ padding: 0, alignSelf: "flex-start" }} onClick={() => act("cdllAddFiles")}>{t("oCdllEmpty")}</button>
      ) : null}
    </Card>
  );
}

function DllEntryRow({ e, all }: { e: DllEntry; all: Dlls }) {
  const groups: { group: string; files: DllFile[] }[] = [];
  for (const f of e.files) {
    const g = groups.find((x) => x.group === f.group);
    if (g) g.files.push(f); else groups.push({ group: f.group, files: [f] });
  }
  return (
    <div className="settings-row op-dll">
      <div className="op-dll-head">
        <span className="op-dll-folder" title={t("oCdllFolderTip")}><GI code="E8B7" size={18} /></span>
        <div className="grow" style={{ minWidth: 0 }} title={e.tip}>
          <div className="settings-row-title ellipsis">{e.name}</div>
          <div className="settings-row-desc ellipsis">{e.detail}</div>
        </div>
        <span className="row" style={{ gap: 2 }}>
          <span title={t("oCdllOnTip")}><Switch on={e.on} onChange={(on) => act("cdllToggle", (on ? "1|" : "0|") + e.name)} /></span>
          <button className="btn ghost icon-btn" title={t("oCdllAddTo")} onClick={() => act("cdllAddFiles", e.name)}><GI code="E710" size={13} /></button>
          <button className="btn ghost icon-btn" title={t("oCdllRename")} onClick={() => act("cdllRename", e.name)}><GI code="E8AC" size={13} /></button>
          <button className="btn ghost icon-btn op-uninstall" title={t("oCdllDelete")} onClick={() => act("cdllDelete", e.name)}><GI code="E74D" size={13} /></button>
        </span>
      </div>
      {groups.map((g) => (
        <div key={g.group} className="op-dll-group">
          <div className="settings-row-desc op-dll-kind">{g.group}</div>
          {g.files.map((f) => <DllFileRow key={f.kind + f.file} entry={e.name} f={f} all={all} />)}
        </div>
      ))}
    </div>
  );
}

function DllFileRow({ entry, f, all }: { entry: string; f: DllFile; all: Dlls }) {
  const [open, setOpen] = useState<"" | "menu">("");
  const key = `${entry}|${f.kind}|${f.file}`;
  const close = () => setOpen("");
  return (
    <div className="op-dll-file">
      <span className="row grow" style={{ gap: 8, minWidth: 0 }} title={f.tip}>
        <span style={{ opacity: f.loaded ? 1 : 0.55 }}><GI code={f.loaded ? "E73E" : "E8A5"} size={12} /></span>
        <span className="ellipsis">{f.file}</span>
        <span className="settings-row-desc">{f.size}</span>
      </span>
      <span style={{ position: "relative" }}>
        <button className="btn ghost icon-btn" title={t("oCdllMore")} onClick={() => setOpen(open ? "" : "menu")}><GI code="E712" size={14} /></button>
        {open === "menu" && (
          <Menu onClose={close}>
            <FlyItem glyph="E8AC" onSelect={() => act("cdllFileRename", key)}>{t("oCdllFileRename")}</FlyItem>
            <FlyItem
              glyph="E8EC"
              sub={all.kinds.map((k) => (
                <FlyItem key={k.id} role="menuitemradio" checked={k.id === f.kind} onSelect={() => act("cdllFileKind", `${key}|${k.id}`)}>{k.label}</FlyItem>
              ))}
            >
              {t("oCdllKind")}
            </FlyItem>
            <FlyItem
              glyph="E8DE"
              sub={
                <>
                  {all.entries.filter((x) => x.name !== entry).map((x) => (
                    <FlyItem key={x.name} onSelect={() => act("cdllFileMove", `${key}|${x.name}`)}>{x.name}</FlyItem>
                  ))}
                  <FlySep />
                  <FlyItem glyph="E710" onSelect={() => act("cdllFileMove", `${key}|`)}>{t("oCdllNewEntry")}</FlyItem>
                </>
              }
            >
              {t("oCdllMove")}
            </FlyItem>
            <FlySep />
            <FlyItem glyph="E74D" danger onSelect={() => act("cdllFileDelete", key)}>{t("oCdllFileDelete")}</FlyItem>
          </Menu>
        )}
      </span>
    </div>
  );
}
