// A game's Properties (GamePage.Menu's window) and its Artwork window (Controls/ArtworkDialog) on the web, from
// Web/PropsFeed.cs. Properties: the game's name and the pages on a dark rail, the page on the right, a close button; rows
// with a switch, a button, a text box. Customization starts with the artwork picker (components/Artwork.tsx), as Hydra's
// game options have it in their Customization page; the rail shows each page's icon as Hydra's sidebar does.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { call, openCustomize, openProps, useStore } from "../bridge";
import { Combo } from "./Flyout";
import { Glyph } from "../icons";
import { t } from "../strings";
import { ArtworkPanel } from "./Artwork";

interface Control {
  kind: "button" | "switch" | "slider" | "combo" | "none";
  label?: string;
  action?: string;
  arg?: string;
  danger?: boolean;
  enabled?: boolean;
  on?: boolean;
  value?: number | string;
  min?: number;
  max?: number;
  unit?: string;
  options?: { value: string; label: string }[];
}
interface Item { title?: string; detail?: string; control?: Control; heading?: string; note?: string; input?: string; placeholder?: string; action?: string; enabled?: boolean; link?: string }
interface PropsData { id: string; title: string; close: string; pages: { id: string; title: string; items: Item[] }[] }

const PAGE_GLYPH: Record<string, string> = { general: "E713", files: "E8B7", library: "E8F1", custom: "E790" };

export function Properties() {
  const target = useStore((s) => s.props);
  const artAt = useStore((s) => s.artAt);
  const [data, setData] = useState<PropsData | null>(null);
  const [page, setPage] = useState("general");
  const [choosingPage, setChoosingPage] = useState(false);
  useEffect(() => {
    setData(null);
    setChoosingPage(false);
    if (!target) return;
    setPage(target.page);
    let alive = true;
    call<PropsData | null>("props.get", { id: target.id })
      .then((res) => { if (alive) setData(res); })
      .catch(() => {});
    return () => { alive = false; };
  }, [target]);
  useEffect(() => {
    if (!target || !artAt) return;
    let alive = true;
    call<PropsData | null>("props.get", { id: target.id })
      .then((res) => { if (alive) setData(res); })
      .catch(() => {});
    return () => { alive = false; };
  }, [target, artAt]);
  useEffect(() => {
    if (!target) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") openProps(null); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [target]);
  useEffect(() => {
    if (!target || !data) return;
    if (!document.body.classList.contains("pad-focus")) return;
    const id = window.setTimeout(() => {
      const btn = document.querySelector<HTMLElement>(".modal-scrim .aw-kind-card.on, .modal-scrim .props-nav.on, .modal-scrim button");
      btn?.focus({ preventScroll: true });
    }, 40);
    return () => window.clearTimeout(id);
  }, [target, !!data]);
  if (!target || !data) return null;
  const run = async (action: string, arg = "") => {
    if (action === "artwork") { setPage("custom"); return; }
    if (action === "choosePage") { setChoosingPage(true); return; }
    if (action === "customizeLayout") { openProps(null); openCustomize("dash"); return; }
    const res = await call<PropsData | null>("props.do", { id: data.id, action, arg }).catch(() => null);
    if (action === "hide" || action === "partsEverywhere") { openProps(null); return; }
    if (res) setData(res);
  };
  const shown = data.pages.find((p) => p.id === page) ?? data.pages[0];
  return createPortal(
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) openProps(null); }}>
      {choosingPage ? (
        <ChoosePageCard id={data.id} onClose={() => setChoosingPage(false)} onSaved={() => { setChoosingPage(false); openProps(null); }} />
      ) : (
        <div className={"props-window" + (shown.id === "custom" ? " wide" : "")} role="dialog" aria-modal="true" aria-label={data.title}>
          <nav className="props-rail">
            <div className="props-name">{data.title.toUpperCase()}</div>
            {data.pages.map((p) => (
              <button key={p.id} className={"props-nav" + (p.id === shown.id ? " on" : "")} onClick={() => setPage(p.id)}>
                <Glyph code={PAGE_GLYPH[p.id] ?? "E713"} size={15} /> {p.title}
              </button>
            ))}
          </nav>
          <div className="props-main">
            <button className="btn ghost icon-btn props-close" title={data.close} onClick={() => openProps(null)}><Glyph code="E711" size={12} /></button>
            <div className="props-body">
              <h2 className="props-title">{shown.title}</h2>
              {shown.id === "custom" && <ArtworkPanel id={data.id} />}
              {shown.items.map((it, i) => <PropItem key={shown.id + i} it={it} run={run} />)}
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

function ChoosePageCard({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [term, setTerm] = useState("");
  const [autoName, setAutoName] = useState("");
  const [choice, setChoice] = useState("auto");
  const [current, setCurrent] = useState("auto");
  const [pageName, setPageName] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; detail: string; image: string | null }[]>([]);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    call<{ autoName: string; current: string; pageName: string } | null>("props.pageInfo", { id }).then((r) => {
      if (!r) return;
      setAutoName(r.autoName);
      setTerm(r.autoName);
      setChoice(r.current);
      setCurrent(r.current);
      setPageName(r.pageName);
    }).catch(() => {});
  }, [id]);

  useEffect(() => {
    const q = term.trim();
    if (!q) { setHits([]); setStatus(""); return; }
    setStatus(t("cpSearching"));
    const timer = window.setTimeout(() => {
      call<{ hits: { id: string; name: string; detail: string; image: string | null }[]; empty?: boolean; error?: string }>("props.pageSearch", { q })
        .then((r) => {
          setHits(r.hits ?? []);
          setStatus(r.error ? t("cpFailed") : r.empty ? t("cpNoHits") : "");
        })
        .catch(() => setStatus(t("cpFailed")));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [term]);

  const rows = [
    { id: "auto", name: t("cpAuto"), detail: t("cpAutoDesc"), image: null as string | null },
    { id: "none", name: t("cpNone"), detail: t("cpNoneDesc"), image: null as string | null },
    ...(current !== "auto" && current !== "none" && !hits.some((h) => h.id === current)
      ? [{ id: current, name: `Steam app ${current}`, detail: t("cpPrev"), image: null as string | null }] : []),
    ...hits,
  ];

  const save = async () => {
    setSaving(true);
    try {
      await call("props.pageSave", { id, appId: choice, name: pageName });
      onSaved();
    } finally { setSaving(false); }
  };

  return (
    <div className="modal-card wide" role="dialog" aria-label={t("cpTitle")}>
      <div className="modal-title">{t("cpTitle")}</div>
      <div className="modal-body">
        <p className="modal-p dim small">{t("cpIntro")}</p>
        <input className="text-box" placeholder={t("cpSearch")} value={term} onChange={(e) => setTerm(e.target.value)} />
        <div className="cust-list" style={{ maxHeight: 280, overflowY: "auto" }}>
          {rows.map((r) => (
            <button
              key={r.id}
              type="button"
              className={"cust-row" + (choice === r.id ? " selected" : "")}
              style={{ textAlign: "left", boxShadow: choice === r.id ? "inset 0 0 0 1px var(--accent)" : undefined }}
              onClick={() => setChoice(r.id)}
            >
              {r.image && <img src={r.image} alt="" style={{ width: 64, height: 30, objectFit: "cover", borderRadius: 4, flex: "none" }} />}
              <div className="cust-text">
                <div className="cust-name">{r.name}</div>
                <div className="dim small">{r.detail}</div>
              </div>
              {choice === r.id && <Glyph code="E73E" size={14} style={{ color: "var(--accentText)" }} />}
            </button>
          ))}
        </div>
        {status && <div className="muted small">{status}</div>}
        <label className="col" style={{ gap: 4 }}>
          <span className="muted small">{t("cpWikiName")}</span>
          <input className="text-box" placeholder={autoName} value={pageName} onChange={(e) => setPageName(e.target.value)} />
        </label>
      </div>
      <div className="modal-buttons">
        <button className="btn" onClick={onClose}>{t("cancel")}</button>
        <button className="btn primary" disabled={saving} onClick={() => void save()}>{t("save")}</button>
      </div>
    </div>
  );
}

function PropItem({ it, run }: { it: Item; run: (action: string, arg?: string) => void }) {
  const [text, setText] = useState(it.input ?? "");
  const [sliderVal, setSliderVal] = useState<number>(typeof it.control?.value === "number" ? it.control.value : 100);
  useEffect(() => { setText(it.input ?? ""); }, [it.input]);
  useEffect(() => { if (typeof it.control?.value === "number") setSliderVal(it.control.value); }, [it.control?.value]);
  if (it.heading) return <div className="props-heading">{it.heading}</div>;
  if (it.note) return <div className="props-note">{it.note}</div>;
  if (it.link) return <button className="link-btn props-link" onClick={() => run(it.action!)}>{it.link}</button>;
  if (it.input !== undefined)
    return (
      <input className="modal-input props-input" value={text} disabled={it.enabled === false} placeholder={it.placeholder}
        onChange={(e) => setText(e.target.value)} onBlur={() => run(it.action!, text)} onKeyDown={(e) => { if (e.key === "Enter") run(it.action!, text); }} />
    );
  const c = it.control;
  return (
    <div className="props-row">
      <div className="grow min-0">
        <div className="props-row-title">{it.title}</div>
        {it.detail && <div className="props-row-detail selectable">{it.detail}</div>}
      </div>
      {c?.kind === "button" && (
        <button className={"btn props-btn" + (c.danger ? " danger" : "")} disabled={c.enabled === false} onClick={() => run(c.action!, c.arg)}>{c.label}</button>
      )}
      {c?.kind === "switch" && (
        <button type="button" role="switch" aria-checked={!!c.on} disabled={c.enabled === false} className="toggle-with-state" onClick={() => run(c.action!, c.on ? "0" : "1")}>
          <span className={"win-toggle" + (c.on ? " on" : "")}><span className="win-toggle-knob" /></span>
        </button>
      )}
      {c?.kind === "combo" && (
        <Combo
          className="compact"
          disabled={c.enabled === false}
          value={String(c.value ?? "")}
          options={c.options ?? []}
          onChange={(v) => run(c.action!, String(v))}
        />
      )}
      {c?.kind === "slider" && (
        <div className="props-slider-ctl">
          <Glyph code="E706" size={14} style={{ opacity: 0.75, color: "var(--accentText)" }} />
          <input
            type="range"
            min={c.min ?? 0}
            max={c.max ?? 100}
            step={1}
            disabled={c.enabled === false}
            value={sliderVal}
            style={{ "--pct": `${((sliderVal - (c.min ?? 0)) / Math.max(1, (c.max ?? 100) - (c.min ?? 0))) * 100}%` } as React.CSSProperties}
            onChange={(e) => setSliderVal(Number(e.target.value))}
            onPointerUp={() => run(c.action!, String(sliderVal))}
            onKeyUp={() => run(c.action!, String(sliderVal))}
            onBlur={() => run(c.action!, String(sliderVal))}
          />
          <span className="props-slider-val">{sliderVal}{c.unit ?? "%"}</span>
        </div>
      )}
    </div>
  );
}
