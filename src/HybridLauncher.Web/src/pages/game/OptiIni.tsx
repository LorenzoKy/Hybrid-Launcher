// The OptiScaler tab's Quick Panel and OptiScaler.ini editor (GamePage.Ini), from Web/OptiFeed.Ini.cs: "opti.ini" reads the
// view (Essentials, Before launch, Changed, All sections, or a search) as cards of settings, each with the control that
// suits it; changes go back as "opti.do" iniSet and come back through "optiExtras".
import { useEffect, useRef, useState } from "react";
import { call, fire, useStore } from "../../bridge";
import { GI } from "../../components/LIcon";
import { Combo, FlyHead, FlyItem, FlySep, Flyout } from "../../components/Flyout";
import { t } from "../../strings";
import type { OptiState } from "../../types";
import { Menu, Switch } from "./Opti";
import { KeyCapture } from "./OptiExtras";

type Ctl =
  | { t: "key"; label: string; tip: string }
  | { t: "switch"; on: boolean; text: string }
  | { t: "slider"; min: number; max: number; step: number; value: number; text: string; tip: string }
  | { t: "seg" | "combo"; opts: { v: string; l: string; tip: string | null }[]; value: string }
  | { t: "text"; value: string; placeholder: string; tip: string | null };
interface Setting { path: string; name: string; sub: string | null; tip: string; desc: string | null; descTip: string; changed: boolean; reset: string; ctl: Ctl; slot?: string | null; iniKey?: string }
interface IniCard { id: string; section: boolean; glyph: string; tint: string; title: string; sub: string; hint: string | null; open: boolean; entries: Setting[] }
interface Quick { own: boolean; scope: string; profileNote: string; entries?: Setting[] }
interface IniData { gameId?: string; has: boolean; path: string; error?: string | null; view: string; changed?: number; title?: string; hint?: string; restart?: string; empty?: string; cards?: IniCard[]; quick: Quick; profiles: { name: string; count: number; tip: string }[] }

const act = (action: string, arg = "", id?: string) => fire("opti.do", id ? { action, arg, id } : { action, arg });
const setVal = (gameId: string, path: string, value: string) =>
  call("opti.do", { action: "iniSet", arg: `${path}=${value}`, id: gameId }).catch(() => {});
const tint = (name: string) => `var(--tint${name}, var(--accentText))`;

/** The ini read again when the view or search changes, the window regains focus, or the file changed (optiExtras). */
function useIni(o: OptiState, view: string, q: string): { data: IniData | null; reload: () => void } {
  const at = useStore((s) => s.optiExtrasAt);
  const [data, setData] = useState<IniData | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = () => setNonce((n) => n + 1);
  useEffect(() => {
    const onFocus = () => setNonce((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      call<IniData | null>("opti.ini", { view, q, id: o.id })
        .then((r) => {
          if (!alive) return;
          if (!r || (r.gameId && r.gameId !== o.id)) return;
          setData(r);
        })
        .catch(() => {});
    }, q ? 180 : 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [o.id, o.state, o.ini, o.busy, at, view, q, nonce]);
  const current = data && (!data.gameId || data.gameId === o.id) ? data : null;
  return { data: current, reload };
}

export function OptiIniSections({ o }: { o: OptiState }) {
  const [view, setView] = useState("");
  const [q, setQ] = useState("");
  const { data: d, reload } = useIni(o, view, q);
  useEffect(() => () => flushAllDrafts(), [o.id]);
  if (!d) return null;
  const shown = d.view;
  const pick = (v: string) => { flushAllDrafts(); setQ(""); setView(v); act("iniView", v, o.id); };
  return (
    <>
      <QuickPanel gameId={o.id} d={d} />
      <div className="sec-rule" style={{ "--tint": "#5FA8FF" } as React.CSSProperties} />
      <section id="sec-opti-settings" className="gp-card ini-card">
        <div className="ini-head">
          <span className="ini-tile" style={{ color: tint("Blue") }}><GI code="E9E9" size={23} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 10 }}>
              <span className="gp-h">{t("iniTitle")}</span>
              {!!d.changed && <span className="ini-pill" title={t("iniChangedTip")}>{t("iniChanged").replace("{0}", String(d.changed))}</span>}
            </div>
            <div className="row" style={{ gap: 6, minWidth: 0 }}>
              <span className="settings-row-desc ellipsis selectable">{d.path}</span>
              {d.has && (
                <>
                  <button className="btn ghost icon-btn ini-open-btn" title={t("oIniTip")} onClick={() => act("openIni", "", o.id)}>
                    <GI code="E8A7" size={11} />
                  </button>
                  <button className="btn ghost icon-btn ini-open-btn" title={t("refresh") || "Refresh"} onClick={reload}>
                    <GI code="E72C" size={11} />
                  </button>
                </>
              )}
            </div>
          </div>
          {d.has && (
            <div className="row wrap" style={{ gap: 8 }}>
              <div className="ini-search-wrap">
                <GI code="E721" size={13} className="ini-search-ic" />
                <input
                  data-search="true"
                  className="ini-search-input"
                  placeholder={t("iniSearch")}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape" && q) setQ(""); }}
                />
                {q && (
                  <button className="ini-search-clear" onClick={() => setQ("")}>
                    <GI code="E711" size={10} />
                  </button>
                )}
              </div>
              <Profiles gameId={o.id} d={d} />
              <button className="btn" title={t("iniRestoreTip")} onClick={() => act("restoreDefaults", "", o.id)}><GI code="E777" size={14} /> {t("iniRestore")}</button>
            </div>
          )}
        </div>
        <div className="ini-rule" />
        {!d.has ? (
          <div className="row ini-pad" style={{ gap: 12, justifyContent: "space-between" }}>
            <div className="muted">{d.error ? `${t("iniUnavailable")} (${d.error})` : t("iniUnavailable")}</div>
            {d.error && <button className="btn" onClick={reload}><GI code="E72C" size={13} /> {t("retry") || "Retry"}</button>}
          </div>
        ) : (
          <div className="ini-body">
            <div className="ini-views" role="tablist">
              {VIEWS.map((v) => (
                <button key={v.id} role="tab" aria-selected={shown === v.id && !q} className={"ini-view" + (shown === v.id && !q ? " on" : "")} onClick={() => pick(v.id)}>
                  <span style={{ color: tint(v.tint) }}><GI code={v.glyph} size={15} /></span>
                  <span>{t(v.label as Parameters<typeof t>[0])}</span>
                  {v.id === "changed" && !!d.changed && <span className="ini-tab-count">{d.changed}</span>}
                </button>
              ))}
            </div>
            <div className="col" style={{ gap: 2 }}>
              <div className="ini-pane-title">{d.title}</div>
              <div className="settings-row-desc">{d.hint}</div>
            </div>
            {d.restart && !q && (
              <div className="op-row ini-restart-note">
                <span style={{ color: "var(--partial)", flex: "none" }}><GI code="E7BA" size={16} /></span>
                <span className="settings-row-desc">{d.restart}</span>
              </div>
            )}
            {d.empty && <div className="muted">{d.empty}</div>}
            {d.cards && d.cards.length > 0 && (
              <div className="ini-grid">
                {d.cards.map((c) => <SettingsCard key={`${o.id}:${c.id}:${shown}`} gameId={o.id} c={c} />)}
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}

const VIEWS = [
  { id: "essentials", label: "iniEssentials", glyph: "E734", tint: "Gold" },
  { id: "restart", label: "iniRestart", glyph: "E7E8", tint: "Orange" },
  { id: "changed", label: "iniChangedView", glyph: "E70F", tint: "Blue" },
  { id: "all", label: "iniAll", glyph: "E8FD", tint: "Slate" },
];

function Profiles({ gameId, d }: { gameId: string; d: IniData }) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<string | null>(null);
  const close = () => { setOpen(false); setSub(null); };
  return (
    <span style={{ position: "relative" }}>
      <button className="btn" title={t("iniProfilesTip")} onClick={() => setOpen(!open)}><GI code="E8F1" size={14} /> {t("iniProfiles")} <GI code="E70D" size={10} /></button>
      {open && (
        <Menu onClose={close}>
          {sub === null ? (
            <>
              <FlyItem  glyph="E74E" onSelect={() => { close(); flushAllDrafts(); act("profileSave", "", gameId); }}>{t("iniProfileSave")}</FlyItem>
              <FlySep />
              {d.profiles.length === 0 && <FlyHead>{t("iniNoProfiles")}</FlyHead>}
              {d.profiles.map((p) => (
                <FlyItem key={p.name}  glyph="E8F1" title={p.tip} onSelect={() => setSub(p.name)} trailing={<GI code="E76C" size={10} />} keepOpen>{`${p.name}  (${p.count})`}</FlyItem>
              ))}
            </>
          ) : (
            <>
              <FlyHead>{sub}</FlyHead>
              <FlyItem  glyph="E73E" onSelect={() => { close(); act("profileApply", sub, gameId); }}>{t("iniProfileApply")}</FlyItem>
              <FlyItem  glyph="E72C" onSelect={() => { close(); flushAllDrafts(); act("profileSave", sub, gameId); }}>{t("iniProfileReplace")}</FlyItem>
              <FlySep />
              <FlyItem  glyph="E74D" onSelect={() => { close(); act("profileDelete", sub, gameId); }}>{t("iniProfileDelete")}</FlyItem>
            </>
          )}
        </Menu>
      )}
    </span>
  );
}

function SettingsCard({ gameId, c }: { gameId: string; c: IniCard }) {
  const [open, setOpen] = useState(c.open);
  useEffect(() => { if (!c.section) setOpen(c.open); }, [c.open, c.section]);
  const fold = () => {
    const next = !open;
    setOpen(next);
    if (!c.section) act("iniFold", `${c.id}|${next ? 1 : 0}`, gameId);
  };
  return (
    <section className={"gp-card ini-set" + (open ? "" : " folded")}>
      <button className="ini-set-head" title={t("iniFoldTip")} onClick={fold}>
        <span className="ini-badge" style={{ color: tint(c.tint) }}><GI code={c.glyph} size={20} /></span>
        <span className="grow" style={{ minWidth: 0, textAlign: "left" }}>
          <span className="ini-set-title">{c.title}</span>
          <span className="settings-row-desc">{c.sub}</span>
        </span>
        <span className={"ini-chev" + (open ? " open" : "")}><GI code="E70D" size={11} /></span>
      </button>
      {open && (
        <div className="ini-set-body">
          {c.hint && <div className="settings-row-desc" style={{ marginTop: -2, marginBottom: 2 }}>{c.hint}</div>}
          {c.entries.map((e) => <Editor key={e.path} gameId={gameId} e={e} />)}
        </div>
      )}
    </section>
  );
}

/** One setting: the name, the key (where people look for keys), the control, the description, and back to Auto. */
export function Editor({ gameId, e, extra }: { gameId: string; e: Setting; extra?: React.ReactNode }) {
  const c = e.ctl;
  let right: React.ReactNode = null;
  let below: React.ReactNode = null;
  if (c.t === "key") {
    const [section, ...rest] = e.path.split("/");
    right = <KeyCapture gameId={gameId} row={{ section, key: rest.join("/"), name: e.name, hint: "", label: c.label, auto: !e.changed, tip: c.tip }} />;
  } else if (c.t === "switch") {
    right = (
      <span className="row" style={{ gap: 8, opacity: e.changed ? 1 : 0.7 }}>
        <span className="settings-row-desc">{c.text}</span>
        <Switch on={c.on} onChange={(on) => { void setVal(gameId, e.path, on ? "true" : "false"); }} />
      </span>
    );
  } else if (c.t === "slider") {
    right = <SliderValue gameId={gameId} e={e} c={c} />;
  } else if (c.t === "seg") {
    below = (
      <div className="ini-seg" style={{ gridTemplateColumns: `repeat(${c.opts.length}, minmax(0, 1fr))` }}>
        {c.opts.map((x) => (
          <button key={x.v} className={x.v.toLowerCase() === c.value.toLowerCase() ? "on" : ""} title={x.tip ?? undefined} onClick={() => { void setVal(gameId, e.path, x.v); }}>{x.l}</button>
        ))}
      </div>
    );
  } else if (c.t === "combo") {
    right = (
      <Combo
        className="ini-combo"
        value={c.opts.find((x) => x.v.toLowerCase() === c.value.toLowerCase())?.v ?? c.value}
        options={c.opts.map((x) => ({ value: x.v, label: x.l, title: x.tip ?? undefined }))}
        onChange={(v) => { void setVal(gameId, e.path, v); }}
      />
    );
  } else {
    right = <TextValue gameId={gameId} e={e} c={c as Extract<Ctl, { t: "text" }>} />;
  }
  return (
    <div className="ini-ed">
      <span className="ini-bar" style={{ opacity: e.changed ? 1 : 0 }} />
      <div className="ini-ed-main">
        <div className="ini-ed-line">
          <div className="grow" style={{ minWidth: 0 }} title={e.tip}>
            <div className="ini-name">{e.name}</div>
            {e.sub && <div className="ini-key selectable">{e.sub}</div>}
          </div>
          {e.changed && <button className="btn ghost icon-btn" title={e.reset} onClick={() => { clearDraft(gameId, e.path); void setVal(gameId, e.path, "auto"); }}><GI code="E777" size={12} /></button>}
          {right}
          {extra}
        </div>
        {c.t === "slider" && <SliderBar gameId={gameId} e={e} c={c} />}
        {below}
        {e.desc && <div className="settings-row-desc ini-desc" title={e.descTip}>{e.desc}</div>}
      </div>
    </div>
  );
}

// The slider's value and bar share one draft: the bar moves it, the value shows it, and it writes 260 ms after stopping
// (or immediately on release / unmount), keeping the draft visible until the write resolves so it never snaps back.
const drafts = new Map<string, { gameId: string; path: string; step: number; v: number; timer: number | null; saving: boolean }>();
function clearDraft(gameId: string, path: string) {
  const key = `${gameId}:${path}`;
  const d = drafts.get(key);
  if (!d) return;
  if (d.timer !== null) window.clearTimeout(d.timer);
  drafts.delete(key);
  window.dispatchEvent(new Event("ini-draft"));
}
function commitDraft(key: string) {
  const d = drafts.get(key);
  if (!d) return;
  if (d.timer !== null) { window.clearTimeout(d.timer); d.timer = null; }
  if (d.saving) return;
  d.saving = true;
  const targetVal = fmt(d.v, d.step);
  const { gameId, path } = d;
  void setVal(gameId, path, targetVal).finally(() => {
    const cur = drafts.get(key);
    if (cur && cur.saving && fmt(cur.v, cur.step) === targetVal) {
      drafts.delete(key);
      window.dispatchEvent(new Event("ini-draft"));
    }
  });
}
function flushAllDrafts() {
  for (const key of Array.from(drafts.keys())) commitDraft(key);
}
function useDraft(gameId: string, e: Setting, c: Extract<Ctl, { t: "slider" }>) {
  const [, bump] = useState(0);
  useEffect(() => {
    const k = () => bump((x) => x + 1);
    window.addEventListener("ini-draft", k);
    return () => window.removeEventListener("ini-draft", k);
  }, []);
  const key = `${gameId}:${e.path}`;
  const d = drafts.get(key);
  const move = (v: number) => {
    const old = drafts.get(key);
    if (old?.timer !== null && old?.timer !== undefined) window.clearTimeout(old.timer);
    const timer = window.setTimeout(() => commitDraft(key), 260);
    drafts.set(key, { gameId, path: e.path, step: c.step, v, timer, saving: false });
    window.dispatchEvent(new Event("ini-draft"));
  };
  const flush = () => commitDraft(key);
  return { value: d ? d.v : c.value, moving: !!d, move, flush };
}
function fmt(v: number, step: number) {
  const s = Math.round(v / step) * step;
  return step >= 1 ? String(Math.round(s)) : (Math.round(s * 100) / 100).toFixed(2).replace(/0$/, "");
}
function SliderValue({ gameId, e, c }: { gameId: string; e: Setting; c: Extract<Ctl, { t: "slider" }> }) {
  const d = useDraft(gameId, e, c);
  return <span className="ini-slider-value" style={{ opacity: e.changed || d.moving ? 1 : 0.65 }}>{d.moving ? fmt(d.value, c.step) : c.text}</span>;
}
function SliderBar({ gameId, e, c }: { gameId: string; e: Setting; c: Extract<Ctl, { t: "slider" }> }) {
  const d = useDraft(gameId, e, c);
  const pct = c.max > c.min ? Math.max(0, Math.min(100, ((d.value - c.min) / (c.max - c.min)) * 100)) : 0;
  return (
    <input
      type="range"
      className="ini-range"
      style={{ opacity: e.changed || d.moving ? 1 : 0.75, "--pct": `${pct}%` } as React.CSSProperties}
      title={c.tip}
      min={c.min}
      max={c.max}
      step={c.step}
      value={d.value}
      onChange={(ev) => d.move(Number(ev.target.value))}
      onPointerUp={() => d.flush()}
      onKeyUp={() => d.flush()}
    />
  );
}

function TextValue({ gameId, e, c }: { gameId: string; e: Setting; c: Extract<Ctl, { t: "text" }> }) {
  const [v, setV] = useState(c.value);
  const focused = useRef(false);
  const latestRef = useRef({ v: c.value, saved: c.value, gameId, path: e.path });
  latestRef.current.saved = c.value;
  latestRef.current.gameId = gameId;
  latestRef.current.path = e.path;
  useEffect(() => {
    if (!focused.current) {
      setV(c.value);
      latestRef.current.v = c.value;
    }
  }, [c.value]);
  const commit = () => {
    const cur = latestRef.current;
    const x = cur.v.trim();
    if (x !== cur.saved) {
      cur.saved = x;
      void setVal(cur.gameId, cur.path, x || "auto");
    }
  };
  useEffect(() => () => { if (focused.current) commit(); }, []);
  return (
    <input
      className="modal-input ini-text"
      value={v}
      placeholder={c.placeholder}
      title={c.tip ?? undefined}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; commit(); }}
      onChange={(ev) => { const next = ev.target.value; latestRef.current.v = next; setV(next); }}
      onKeyDown={(ev) => { if (ev.key === "Enter") { commit(); (ev.currentTarget as HTMLInputElement).blur(); } }}
    />
  );
}

// ---------- Quick Panel ----------

/** Crisp 2×2 command-bento Quick Panel icon with top-right spark tile. */
export function QuickPanelIcon({ size = 26, color }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? "currentColor"}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block", flexShrink: 0, overflow: "visible" }}
      aria-hidden="true"
    >
      <rect x="3" y="3" width="8" height="8" rx="2.2" />
      <rect x="3" y="13" width="8" height="8" rx="2.2" />
      <rect x="13" y="13" width="8" height="8" rx="2.2" />
      <path d="M17.5 2.8l-1.9 3.6h3.2l-1.9 3.6" fill="none" strokeWidth={2} />
    </svg>
  );
}

function QuickPanel({ gameId, d }: { gameId: string; d: IniData }) {
  const q = d.quick;
  const [custom, setCustom] = useState(false);
  const [rowCtx, setRowCtx] = useState<{ arg: string; x: number; y: number } | null>(null);
  return (
    <section id="sec-opti-quickpanel" className="gp-card">
      <div className="ini-head" style={{ padding: 0 }}>
        <span className="ini-tile qp-tile" style={{ color: tint("Gold") }}><QuickPanelIcon size={28} /></span>
        <div className="grow">
          <div className="gp-h">{t("qpTitle")}</div>
        </div>
        {q.entries && (
          <span style={{ position: "relative" }}>
            <button className="btn" title={t("qpCustomizeTip")} onClick={() => setCustom(!custom)}><GI code="E70F" size={13} /> {t("qpCustomize")} <GI code="E70D" size={10} /></button>
            {custom && (
              <Menu onClose={() => setCustom(false)}>
                <div className="qp-custom">
                  <div className="group-header">{t("qpIn")}</div>
                  <div className="settings-row-desc">{q.profileNote}</div>
                  {q.entries.length === 0 ? <div className="settings-row-desc">{t("qpNothing")}</div> : q.entries.map((e) => (
                    <div key={e.path} className="row" style={{ gap: 8 }}>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="ellipsis">{e.name}</div>
                        <div className="ini-key">{e.iniKey}</div>
                      </div>
                      <button className="btn ghost icon-btn" title={t("qpRemove")} onClick={() => act("quickRemove", `${e.slot ?? ""}|${e.path}`, gameId)}><GI code="E711" size={11} /></button>
                    </div>
                  ))}
                  <div className="group-header" style={{ marginTop: 8 }}>{t("qpAdd")}</div>
                  <AddBox gameId={gameId} onDone={() => setCustom(false)} />
                  <button className="btn" style={{ justifyContent: "center", marginTop: 8 }} onClick={() => { setCustom(false); act("quickReset", "", gameId); }}>{t("qpReset")}</button>
                </div>
              </Menu>
            )}
          </span>
        )}
      </div>
      {!q.entries ? (
        <div className="muted">{t("qpInstall")}</div>
      ) : (
        <>
          <div className="qp-scope">
            <span style={{ opacity: 0.75 }}><GI code="E71D" size={14} /></span>
            <div className="grow">
              <div style={{ fontWeight: 600 }}>{t("qpProfile")}</div>
              <div className="settings-row-desc">{q.scope}</div>
            </div>
            <div className="ini-views compact" role="tablist">
              <button role="tab" aria-selected={q.own} className={"ini-view" + (q.own ? " on" : "")} title={t("qpOwnTip")} onClick={() => act("quickScope", "own", gameId)}>{t("qpOwn")}</button>
              <button role="tab" aria-selected={!q.own} className={"ini-view" + (!q.own ? " on" : "")} title={t("qpGlobalTip")} onClick={() => act("quickScope", "global", gameId)}>{t("qpGlobal")}</button>
            </div>
          </div>
          <div className="qp-grid">
            {q.entries.length === 0 && <div className="muted">{t("qpEmpty")}</div>}
            {q.entries.map((e) => (
              <div
                key={e.path}
                className="settings-row qp-row"
                onContextMenu={(ev) => {
                  ev.preventDefault();
                  setRowCtx({ arg: `${e.slot ?? ""}|${e.path}`, x: ev.clientX, y: ev.clientY });
                }}
              >
                <Editor gameId={gameId} e={e} extra={<button className="btn ghost icon-btn qp-x" title={t("qpRemove")} onClick={() => act("quickRemove", `${e.slot ?? ""}|${e.path}`, gameId)}><GI code="E711" size={10} /></button>} />
              </div>
            ))}
            <AddTile gameId={gameId} />
          </div>
        </>
      )}
      {rowCtx && (
        <Flyout at={{ x: rowCtx.x, y: rowCtx.y }} onClose={() => setRowCtx(null)}>
          <FlyItem glyph="E738" onSelect={() => act("quickRemove", rowCtx.arg, gameId)}>{t("qpRemove")}</FlyItem>
        </Flyout>
      )}
    </section>
  );
}

function AddTile({ gameId }: { gameId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: "relative" }}>
      <button className="qp-add" title={t("qpAddTip")} onClick={() => setOpen(!open)}><GI code="E710" size={14} /> {t("qpAddSetting")}</button>
      {open && (
        <Menu onClose={() => setOpen(false)}>
          <div className="qp-custom">
            <div className="group-header">{t("qpAdd")}</div>
            <AddBox gameId={gameId} onDone={() => setOpen(false)} />
          </div>
        </Menu>
      )}
    </span>
  );
}

function AddBox({ gameId, onDone }: { gameId: string; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ path: string; name: string; key: string }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    let alive = true;
    const timer = window.setTimeout(() => {
      void call<{ path: string; name: string; key: string }[]>("opti.iniFind", { q, id: gameId })
        .then((res) => { if (alive) setFound(res); })
        .catch(() => {});
    }, 150);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [q, gameId]);
  return (
    <div className="qp-addbox">
      <div className="ini-search-wrap" style={{ width: "100%" }}>
        <GI code="E721" size={13} className="ini-search-ic" />
        <input autoFocus className="ini-search-input" placeholder={t("qpSearchAll")} value={q} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button className="ini-search-clear" onClick={() => setQ("")}>
            <GI code="E711" size={10} />
          </button>
        )}
      </div>
      {found.map((f) => (
        <FlyItem key={f.path} desc={<span className="ini-key">{f.key}</span>} onSelect={() => { act("quickAdd", f.path, gameId); onDone(); }}>{f.name}</FlyItem>
      ))}
    </div>
  );
}
