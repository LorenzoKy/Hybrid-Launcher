// Tab and Dashboard customization modal (Controls/TabsDialog + DashboardView.CustomizeAsync), backed by game.tabsGet/Save and game.dashGet/Save.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { call, openCustomize, useStore } from "../bridge";
import { Glyph, TabIcon } from "../icons";
import { f, t } from "../strings";

interface TabCustomItem { id: string; name: string; info: string; glyph: string; tint: string; everywhere: boolean; here: boolean }
interface DashCustomItem { id: string; name: string; info: string; glyph: string; tint: string; wide: boolean; shown: boolean }

export function CustomizeModal() {
  const kind = useStore((s) => s.customize);
  const [tabs, setTabs] = useState<TabCustomItem[]>([]);
  const [gameTitle, setGameTitle] = useState("");
  const [cards, setCards] = useState<DashCustomItem[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async (what: "tabs" | "dash", defaults = false) => {
    if (what === "tabs") {
      const r = await call<{ gameTitle: string; items: TabCustomItem[] } | null>("game.tabsGet", defaults ? { defaults: true } : {}).catch(() => null);
      if (r) { setGameTitle(r.gameTitle); setTabs(r.items); }
    } else {
      const r = await call<{ items: DashCustomItem[] } | null>("game.dashGet", defaults ? { defaults: true } : {}).catch(() => null);
      if (r) setCards(r.items);
    }
  };

  useEffect(() => {
    if (!kind) return;
    setDragId(null);
    setOverId(null);
    void load(kind);
  }, [kind]);

  useEffect(() => {
    if (!kind) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") openCustomize(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kind]);

  if (!kind) return null;

  const reorder = <T extends { id: string }>(list: T[], fromId: string, toId: string): T[] => {
    if (fromId === toId) return list;
    const from = list.findIndex((x) => x.id === fromId);
    const to = list.findIndex((x) => x.id === toId);
    if (from < 0 || to < 0) return list;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  };

  const save = async () => {
    setSaving(true);
    try {
      if (kind === "tabs") {
        await call("game.tabsSave", { items: tabs.map((x) => ({ id: x.id, everywhere: x.everywhere, here: x.here })) });
      } else {
        await call("game.dashSave", { items: cards.map((x) => ({ id: x.id, shown: x.shown })) });
      }
      openCustomize(null);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) openCustomize(null); }}>
      <div className="modal-card wide" role="dialog" aria-modal="true" aria-label={kind === "tabs" ? t("gpTabsCustomizeTitle") : t("dashCustomizeTitle")}>
        <div className="modal-title cust-head">
          <span>{kind === "tabs" ? t("gpTabsCustomizeTitle") : t("dashCustomizeTitle")}</span>
          <div className="cust-switch">
            <button className={"cust-pill" + (kind === "dash" ? " on" : "")} onClick={() => openCustomize("dash")}>{t("dashCardsPill")}</button>
            <button className={"cust-pill" + (kind === "tabs" ? " on" : "")} onClick={() => openCustomize("tabs")}>{t("dashTabsPill")}</button>
          </div>
        </div>

        <div className="modal-body">
          <p className="modal-p dim small">{kind === "tabs" ? t("gpTabsHint") : t("dashCustomizeHint")}</p>

          {kind === "tabs" ? (
            <>
              <div className="cust-cols-head group-header">
                <span className="grow" />
                <span className="cust-col-lbl">{t("gpTabsAllGames")}</span>
                <span className="cust-col-lbl">{t("gpTabsThisGame")}</span>
              </div>
              <div className="cust-list">
                {tabs.map((x) => (
                  <div
                    key={x.id}
                    draggable
                    onDragStart={(e) => { setDragId(x.id); e.dataTransfer.effectAllowed = "move"; }}
                    onDragOver={(e) => { e.preventDefault(); if (overId !== x.id) setOverId(x.id); }}
                    onDrop={(e) => { e.preventDefault(); if (dragId) setTabs((l) => reorder(l, dragId, x.id)); setDragId(null); setOverId(null); }}
                    onDragEnd={() => { setDragId(null); setOverId(null); }}
                    className={"cust-row" + (overId === x.id && dragId !== x.id ? " over" : "") + (dragId === x.id ? " dragging" : "")}
                  >
                    <Glyph code="E76F" size={12} className="cust-grip" />
                    <span className="cust-ic" style={{ color: x.tint }}><TabIcon glyph={x.glyph} size={17} /></span>
                    <div className="cust-text">
                      <div className="cust-name">{x.name}</div>
                      <div className="dim small">{x.info}</div>
                    </div>
                    <label className="cust-chk" title={t("gpTabsAllTip")}>
                      <input type="checkbox" checked={x.everywhere} onChange={(e) => {
                        const on = e.target.checked;
                        setTabs((l) => l.map((r) => (r.id === x.id ? { ...r, everywhere: on } : r)));
                      }} />
                    </label>
                    <label className="cust-chk" title={f("gpTabsThisTip", gameTitle)}>
                      <input type="checkbox" disabled={!x.everywhere} checked={x.here} onChange={(e) => {
                        const on = e.target.checked;
                        setTabs((l) => l.map((r) => (r.id === x.id ? { ...r, here: on } : r)));
                      }} />
                    </label>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="cust-list">
              {cards.map((c) => (
                <div
                  key={c.id}
                  draggable
                  onDragStart={(e) => { setDragId(c.id); e.dataTransfer.effectAllowed = "move"; }}
                  onDragOver={(e) => { e.preventDefault(); if (overId !== c.id) setOverId(c.id); }}
                  onDrop={(e) => { e.preventDefault(); if (dragId) setCards((l) => reorder(l, dragId, c.id)); setDragId(null); setOverId(null); }}
                  onDragEnd={() => { setDragId(null); setOverId(null); }}
                  className={"cust-row" + (overId === c.id && dragId !== c.id ? " over" : "") + (dragId === c.id ? " dragging" : "")}
                >
                  <Glyph code="E76F" size={12} className="cust-grip" />
                  <span className="cust-ic" style={{ color: c.tint }}><TabIcon glyph={c.glyph} size={17} /></span>
                  <div className="cust-text">
                    <div className="cust-name">{c.name}</div>
                    <div className="dim small">{c.info}</div>
                  </div>
                  <label className="cust-chk" title={t("dashCustomizeShow")}>
                    <input type="checkbox" checked={c.shown} onChange={(e) => {
                      const on = e.target.checked;
                      setCards((l) => l.map((r) => (r.id === c.id ? { ...r, shown: on } : r)));
                    }} />
                  </label>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-buttons">
          <button className="btn ghost" style={{ marginRight: "auto" }} onClick={() => void load(kind, true)}>{t("gpTabsReset")}</button>
          <button className="btn" onClick={() => openCustomize(null)}>{t("cancel")}</button>
          <button className="btn primary" disabled={saving} onClick={() => void save()}>{t("save")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
