// What the game page's tabs show. Each reads its content when it opens ("game.section", kept per game for the session).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { call, fire } from "../../bridge";
import { TechTag } from "../../components/bits";
import { Glyph, Trophy, TrophyGlyph } from "../../icons";
import { fs } from "../../scale";
import { f, t } from "../../strings";
import { notify } from "../../components/ToastStack";
import { FlyItem, FlySep, Flyout } from "../../components/Flyout";
import type { RunCheckData } from "../../components/RunCheck";
import type { GameState, GameTabInfo, RichLineData } from "../../types";

// ---------- reading a section ----------

const cache = new Map<string, unknown>();

export function useSection<T>(gameId: string, section: string): T | null | undefined {
  const key = gameId + ":" + section;
  const [v, setV] = useState<T | null | undefined>(() => cache.get(key) as T | undefined);
  useEffect(() => {
    if (cache.has(key)) {
      setV(cache.get(key) as T | null);
      return;
    }
    let alive = true;
    setV(undefined);
    call<T | null>("game.section", { section })
      .then((r) => {
        if (!alive) return;
        if (r !== null) {
          if (cache.size > 80) cache.clear();
          cache.set(key, r);
        }
        setV(r);
      })
      .catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
  }, [key, section]);
  return v;
}

export const open = (url: string | null | undefined) => url && fire("game.open", { url });

export function Loading() {
  return <div className="center-pad"><div className="spinner small" /></div>;
}

export function FoldSection({ title, glyph, tint, badge, defaultOpen = false, onToggle, children }: {
  title: string; glyph?: string; tint?: string; badge?: string | number; defaultOpen?: boolean; onToggle?: (open: boolean) => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    onToggle?.(next);
  };
  return (
    <div className={"gp-fold" + (open ? " open" : "")}>
      <button type="button" className="gp-fold-head" aria-expanded={open} onClick={toggle}>
        {glyph && <span className="gp-fold-ic" style={{ color: tint ?? "var(--accentText)" }}><Glyph code={glyph} size={15} /></span>}
        <span className="grow ellipsis" style={{ textAlign: "left" }}>{title}</span>
        {badge !== undefined && badge !== "" && <span className="chip">{badge}</span>}
        <Glyph code="E70D" size={11} className="gp-fold-chev" />
      </button>
      {open && <div className="gp-fold-body">{children}</div>}
    </div>
  );
}

function FallbackIcon({ src, fallback, size = 18 }: { src?: string | null; fallback: string; size?: number }) {
  const [dead, setDead] = useState(false);
  useEffect(() => setDead(false), [src]);
  if (!src || dead) {
    if (fallback === "trophy") return <TrophyGlyph size={Math.round(size * 0.85)} style={{ opacity: 0.72 }} />;
    return <Glyph code={fallback} size={size} style={{ opacity: 0.7 }} />;
  }
  return <img decoding="async" src={src} alt="" width={size} height={size} draggable={false} onError={() => setDead(true)} />;
}

/** GamePage.OfflineCard: a tab about the game's files on a game not installed yet: what it will do, and Download (or the download). */
export function OfflineCard({ game, info }: { game: GameState; info: GameTabInfo }) {
  const downloading = !!game.download;
  return (
    <section className="gp-card gp-offline">
      <div className="gp-offline-body">
        <span className="gp-offline-ic" style={{ color: info.tint }}><Glyph code={info.glyph} size={36} /></span>
        <div className="gp-offline-title">{info.name}</div>
        <div className="gp-offline-text">{(info.info ? `${info.info}.\n` : "") + f("gpOfflineNote", game.title)}</div>
        <button className="btn accent gp-offline-btn" onClick={() => (downloading ? fire("game.openDownloads") : fire("game.play", { id: game.id }))}>
          {downloading ? t("gpShowDownload") : t("gpDownload")}
        </button>
      </div>
    </section>
  );
}

/** A side card folded by its title, as GamePage.Foldable (the chevron before the title, the choice kept on this PC). */
export function useFold(key: string, openByDefault = true): { open: boolean; toggle: () => void } {
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem("fold:" + key);
      return v === null ? openByDefault : v !== "1";
    } catch { return openByDefault; }
  });
  const toggle = () => setOpen((o) => { try { localStorage.setItem("fold:" + key, o ? "1" : "0"); } catch { /* private window */ } return !o; });
  return { open, toggle };
}

export function Card({ glyph, tint, title, sub, right, children, className, fold }: { glyph?: string; tint?: string; title: string; sub?: string; right?: ReactNode; children: ReactNode; className?: string; fold?: { open: boolean; toggle: () => void } }) {
  return (
    <section className={"gp-card " + (className ?? "")}>
      <div className="gp-card-head">
        {fold && (
          <button className="gp-fold-chev" title={t("cardFoldTip")} onClick={fold.toggle} aria-expanded={fold.open}>
            <Glyph code="E70D" size={11} style={{ transform: fold.open ? "none" : "rotate(-90deg)" }} />
          </button>
        )}
        {glyph && (
          <span className="gp-tab-badge" style={{ color: tint ?? "var(--accentText)" }}>
            {glyph === "trophy" ? <TrophyGlyph size={18} /> : <Glyph code={glyph} size={18} />}
          </span>
        )}
        <div className="grow">
          <div className="gp-h" onClick={fold?.toggle} title={fold ? t("cardFoldTip") : undefined}>{title}</div>
          {sub && <div className="muted small">{sub}</div>}
        </div>
        {right}
      </div>
      {(!fold || fold.open) && children}
    </section>
  );
}

/** The store's and the wiki's formatted text (a heading, a paragraph, a list item, a picture or looping animation on its own line). */
function RichMedia({ line }: { line: RichLineData }) {
  const [fallback, setFallback] = useState(false);
  if ((line.video || line.videoAlt) && !fallback) {
    return (
      <video
        key={(line.video ?? "") + (line.videoAlt ?? "")}
        poster={line.image ?? undefined}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        onError={() => line.image && setFallback(true)}
      >
        {line.video && <source src={line.video} />}
        {line.videoAlt && <source src={line.videoAlt} />}
      </video>
    );
  }
  return line.image ? <img decoding="async" src={line.image} alt="" loading="lazy" draggable={false} /> : null;
}

export function Rich({ lines, max }: { lines: RichLineData[]; max?: number }) {
  return (
    <div className="gp-rich selectable">
      {lines.slice(0, max).map((l, i) => {
        if (l.video || l.videoAlt || l.image) return <RichMedia key={i} line={l} />;
        const runs = l.runs.map((r, j) => {
          let el: ReactNode = r.t;
          if (r.c) el = <code>{el}</code>;
          if (r.b) el = <b>{el}</b>;
          if (r.i) el = <i>{el}</i>;
          if (r.l) return <a key={j} onClick={() => open(r.l)}>{el}</a>;
          return <span key={j}>{el}</span>;
        });
        if (l.heading) return <div key={i} className="gp-rich-h">{runs}</div>;
        if (l.level > 0) return <div key={i} className="gp-rich-li" style={{ marginLeft: (l.level - 1) * 16 }}>• {runs}</div>;
        return <p key={i}>{runs}</p>;
      })}
    </div>
  );
}

// ---------- Dashboard ----------

export interface About {
  short: string; lines: RichLineData[]; developers: string; publishers: string; genres: string; release: string | null; metacritic: number | null; website: string | null; storeUrl: string | null;
  // rc.9: the Details card's extra facts and Will it run?
  deck?: string; deckLabel?: string; controller?: string | null; features?: string[]; languages?: number; size?: string | null; folder?: string | null; appId?: string | null;
  runCheck?: RunCheckData | null;
}
export interface MediaMovie {
  name: string;
  thumb: string;
  url: string;
  hls?: string | null;
  dash?: string | null;
  mp4?: string | null;
  mp4_480?: string | null;
  webm?: string | null;
  webm_480?: string | null;
}
export interface Media { shots: { thumb: string; full: string }[]; movies: MediaMovie[] }
export interface Reqs { min: { name: string; value: string }[]; rec: { name: string; value: string }[] }
export interface Review {
  author: string; up: boolean; hours: string; posted: string; text: string; helpful: string; url: string;
  avatar?: string | null; votesUp?: number; earlyAccess?: boolean;
}
export interface ReviewMonth { label: string; up: number; down: number; share: number }
export interface Reviews {
  label: string; recentLabel: string; up: number; down: number; recentUp?: number; recentDown?: number;
  share: number; url: string; top: Review[]; recent: Review[]; months?: ReviewMonth[];
}
export interface Hltb { main: number; extra: number; complete: number; all: number; submissions?: number; url?: string; foot?: string | null }

export const hours = (h: number) => (h <= 0 ? "—" : h < 1 ? `${Math.round(h * 60)} min` : `${Math.round(h)} h`);

export function Fact({ label, value }: { label: string; value: string }) {
  return <div className="gp-fact"><small>{label}</small><b>{value}</b></div>;
}

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return <div className="gp-row"><span className="gp-dim">{label}</span><span className="selectable">{value}</span></div>;
}

// ---------- Achievements ----------

interface AchItem {
  key: string; name: string; desc: string; realName?: string; realDesc?: string;
  unlocked: boolean; secret: boolean; icon: string | null; realIcon?: string | null;
  at: string | null; tier?: string | null; percent: number | null; points: number | null;
  progress: { now: number; max: number } | null;
}

export function Achievements({ game }: { game: GameState }) {
  const [items, setItems] = useState<AchItem[] | null>(null);
  const [filter, setFilter] = useState<"all" | "unlocked" | "locked">("all");
  const [query, setQuery] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [detail, setDetail] = useState<AchItem | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    call<{ items: AchItem[] }>("game.achievements").then((r) => alive && setItems(r.items)).catch(() => alive && setItems([]));
    return () => { alive = false; };
  }, [game.id, game.ach?.unlocked, game.ach?.total]);

  const shown = useMemo(() => (items ?? []).filter((a) => {
    if (filter !== "all" && a.unlocked !== (filter === "unlocked")) return false;
    if (!query) return true;
    const isRev = revealed.has(a.key);
    if (a.secret && !isRev) return false;
    const n = isRev ? (a.realName ?? a.name) : a.name;
    const d = isRev ? (a.realDesc ?? a.desc) : a.desc;
    return (n + " " + d).toLowerCase().includes(query.toLowerCase());
  }), [items, filter, query, revealed]);

  const toggleReveal = (key: string) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await call<{ ok: boolean; path?: string }>("game.achExport");
      if (res?.ok && res.path) notify.success(t("gpAchievements"), res.path);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card glyph="trophy" tint="#F2B82E" title={t("gpAchievements")} sub={game.ach?.summary}
      right={
        <div className="row" style={{ gap: 6 }}>
          {(["all", "unlocked", "locked"] as const).map((k) => (
            <button key={k} className={"gp-seg" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>
              {k === "all" ? t("gpAll") : k === "unlocked" ? t("gpUnlocked") : t("gpLocked")}
            </button>
          ))}
          <input data-search="true" className="gp-search" placeholder={t("gpSearchAch")} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn icon-btn" title={t("achExportTip")} disabled={exporting || !items?.length} onClick={() => void handleExport()}>
            <Glyph code="EDE1" size={14} />
          </button>
        </div>
      }>
      {!items ? <Loading /> : (
        <div className="gp-ach-grid">
          {shown.map((a) => {
            const isRev = a.secret && revealed.has(a.key);
            const title = isRev ? (a.realName || a.name) : a.name;
            const desc = isRev ? (a.realDesc || a.desc) : a.desc;
            const icon = isRev ? (a.realIcon ?? a.icon) : a.icon;
            return (
              <button
                key={a.key}
                type="button"
                className={"gp-ach" + (a.unlocked ? "" : " locked") + (detail?.key === a.key ? " selected" : "")}
                title={a.secret && !isRev ? t("achReveal") : title}
                onClick={() => {
                  if (a.secret && !isRev) toggleReveal(a.key);
                  else setDetail(a);
                }}
              >
                <div className="gp-ach-icon">
                  <FallbackIcon src={icon} fallback={a.secret && !isRev ? "E72E" : "trophy"} size={30} />
                </div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="gp-ach-name ellipsis">{title}</span>
                    {a.secret && !isRev && <span className="gp-ach-spoiler">{t("achReveal")}</span>}
                  </div>
                  <div className="gp-ach-desc">{desc}</div>
                  {a.progress && (
                    <>
                      <div className="gp-dim">{a.progress.max === 100 ? f("gpProgress", `${Math.round(a.progress.now)}%`, "100%") : f("gpProgress", a.progress.now, a.progress.max)}</div>
                      <div className="gp-rev-bar thin"><div style={{ width: `${(a.progress.now / a.progress.max) * 100}%` }} /></div>
                    </>
                  )}
                  <div className={"gp-dim" + (a.unlocked ? " hi" : "")}>
                    {a.unlocked ? (a.at ? `${t("gpUnlocked")} ${a.at}` : t("gpUnlocked")) : t("gpLocked")}
                    {a.percent != null ? "  ·  " + f("gpOfPlayers", a.percent) : ""}{a.points ? `  ·  ${a.points} G` : ""}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {detail && createPortal(
        <div className="modal-scrim" onMouseDown={() => setDetail(null)} onKeyDown={(e) => e.key === "Escape" && setDetail(null)}>
          <div className="modal-card" style={{ maxWidth: 460 }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-title row" style={{ gap: 12 }}>
              <Trophy size={20} tier={detail.tier ?? "Gold"} />
              <span className="ellipsis grow">{detail.secret ? (detail.realName || detail.name) : detail.name}</span>
            </div>
            <div className="modal-body">
              <div className="row" style={{ gap: 14, alignItems: "flex-start" }}>
                <div className="gp-ach-icon" style={{ width: 68, height: 68 }}>
                  <FallbackIcon src={detail.secret ? (detail.realIcon ?? detail.icon) : detail.icon} fallback="trophy" size={34} />
                </div>
                <div className="col grow" style={{ gap: 6, minWidth: 0 }}>
                  <div className="selectable" style={{ lineHeight: 1.5, color: "var(--text)" }}>
                    {(detail.secret ? (detail.realDesc || detail.desc) : detail.desc) || "—"}
                  </div>
                  <div className={"gp-dim" + (detail.unlocked ? " hi" : "")}>
                    {detail.unlocked ? (detail.at ? `${t("gpUnlocked")} ${detail.at}` : t("gpUnlocked")) : t("gpLocked")}
                    {detail.percent != null ? "  ·  " + f("gpOfPlayers", detail.percent) : ""}
                    {detail.points ? `  ·  ${detail.points} G` : ""}
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-buttons">
              {detail.secret && (
                <button className="btn" onClick={() => { toggleReveal(detail.key); setDetail(null); }}>
                  {t("achHideSpoiler")}
                </button>
              )}
              <button className="btn" onClick={() => {
                const n = detail.secret ? (detail.realName || detail.name) : detail.name;
                void navigator.clipboard?.writeText(n);
                notify.success(n);
              }}>
                <Glyph code="E8C8" size={13} /> {t("achCopy")}
              </button>
              <button className="btn accent" onClick={() => {
                const n = detail.secret ? (detail.realName || detail.name) : detail.name;
                open(`https://www.google.com/search?q=${encodeURIComponent(`${game.title} "${n}" achievement`)}`);
              }}>
                <Glyph code="E721" size={13} /> {t("achSearchGuide")}
              </button>
              <button className="btn" onClick={() => setDetail(null)}>{t("close")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </Card>
  );
}

// ---------- Links ----------

interface LinkGroups { groups: { title: string; sub: string; items: { title: string; desc: string; url: string; host: string }[] }[] }

export function LinksTab({ game }: { game: GameState }) {
  const data = useSection<LinkGroups>(game.id, "links");
  if (data === undefined) return <Loading />;
  const looks: [string, string][] = [
    ["E719", "#5FA8FF"],
    ["E74C", "#F07F2A"],
    ["E9D9", "#3FC26A"],
    ["E7FC", "#B9A3FF"],
  ];
  return (
    <>
      {(data?.groups ?? []).map((g, gi) => {
        const [glyph, tint] = looks[gi % looks.length];
        return (
          <Card key={g.title} glyph={glyph} tint={tint} title={g.title} sub={g.sub}>
            <div className="gp-tiles">
              {g.items.map((l) => (
                <button key={l.url} className="gp-tile" title={l.host} onClick={() => open(l.url)}>
                  <span className="gp-link-fav"><FallbackIcon src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(l.host)}&sz=64`} fallback="E71B" size={18} /></span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <b className="ellipsis" style={{ display: "block" }}>{l.title}</b>
                    <span className="gp-dim gp-clamp2">{l.desc}</span>
                    <span className="gp-dim ellipsis" style={{ display: "block", opacity: 0.6 }}>{l.host}</span>
                  </span>
                  <Glyph code="E8A7" size={12} style={{ opacity: 0.6, alignSelf: "flex-start" }} />
                </button>
              ))}
            </div>
          </Card>
        );
      })}
    </>
  );
}

// ---------- PCGamingWiki (WinUI PcgwView 3-column reader parity) ----------

interface PcgwFieldData { label: string; state: string; tone: string; value: string; notes: string; valueLines?: RichLineData[] | null; noteLines?: RichLineData[] | null }
interface PcgwCellData { text: string; lines?: RichLineData[] | null }
interface PcgwBlockData {
  kind: "text" | "heading" | "fields" | "table" | "fix";
  id?: string; number?: string; title: string;
  lines?: RichLineData[];
  fields?: PcgwFieldData[];
  columns?: string[];
  rows?: PcgwCellData[][];
}
interface PcgwPageSec {
  id: string; number: string; title: string; glyph: string; tint: string;
  subs: { id: string; number: string; title: string }[];
  blocks: PcgwBlockData[];
}
interface PcgwInfoboxData {
  developers: string; publishers: string; engines: string;
  releases: { platform: string; date: string }[];
  scores: { site: string; score: string; url: string | null }[];
  taxonomy: { label: string; value: string }[];
  links: { site: string; url: string }[];
}
interface Pcgw {
  title: string; url: string; apis: string; upscaling: string; frameGen: string;
  chips?: { text: string; fg: boolean; api?: boolean }[];
  openIssues?: number; essentialCount?: number; fixedCount?: number;
  upscalingState?: { text: string; tone: string } | null;
  frameGenState?: { text: string; tone: string } | null;
  page?: PcgwPageSec[];
  infobox?: PcgwInfoboxData | null;
  features: Feat[]; video: Feat[]; input: Feat[]; improvements: Topic[]; unresolved: Topic[]; fixed: Topic[];
  paths: { kind: string; platform: string; path: string }[];
}
interface Feat { label: string; state: string; notes: string; tone: string }
interface Topic { title: string; lines: RichLineData[] }

function PcgwPill({ text, tone }: { text: string; tone: string }) {
  const tKey = tone === "good" || tone === "partial" || tone === "bad" ? tone : "unknown";
  const color = tKey === "good" ? "#8AE8A0" : tKey === "partial" ? "#FFC857" : tKey === "bad" ? "#FF8A8A" : "var(--text2)";
  return (
    <span className="pcgw-pill" style={{ background: `color-mix(in srgb, var(--${tKey}) 24%, transparent)`, color }}>
      {text}
    </span>
  );
}

function blockMatches(b: PcgwBlockData, q: string): boolean {
  if (!q) return true;
  if (b.title.toLowerCase().includes(q)) return true;
  if (b.lines?.some((l) => l.runs.some((r) => r.t.toLowerCase().includes(q)))) return true;
  if (b.fields?.some((f) => f.label.toLowerCase().includes(q) || f.value.toLowerCase().includes(q) || f.notes.toLowerCase().includes(q))) return true;
  if (b.rows?.some((r) => r.some((c) => c.text.toLowerCase().includes(q)))) return true;
  return false;
}

function PcgwBlockView({ b }: { b: PcgwBlockData }) {
  if (b.kind === "heading") {
    return (
      <div id={b.id} className="pcgw-subhead">
        {b.number && <span className="pcgw-num">{b.number}</span>}
        <span>{b.title}</span>
      </div>
    );
  }
  if (b.kind === "fix") {
    return (
      <div className="pcgw-fix">
        <span className="pcgw-fix-ic"><Glyph code="E946" size={13} /></span>
        <div className="grow min-0">
          {b.title && <div style={{ fontWeight: 600, marginBottom: 3 }}>{b.title}</div>}
          {b.lines && b.lines.length > 0 && <Rich lines={b.lines} />}
        </div>
      </div>
    );
  }
  if (b.kind === "fields" && b.fields && b.fields.length > 0) {
    return (
      <div className="col" style={{ gap: 6 }}>
        {b.title && <div className="group-header">{b.title.toUpperCase()}</div>}
        <div className="pcgw-table">
          {b.fields.map((f, i) => (
            <div key={f.label + i} className="pcgw-row">
              <span className="pcgw-k">{f.label}</span>
              <span className="grow min-0 muted small">
                {f.valueLines && f.valueLines.length > 0 ? <Rich lines={f.valueLines} /> : f.value ? <div>{f.value}</div> : null}
                {f.noteLines && f.noteLines.length > 0 ? <Rich lines={f.noteLines} /> : f.notes ? <div>{f.notes}</div> : null}
              </span>
              {f.state && <PcgwPill text={f.state} tone={f.tone} />}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (b.kind === "table" && b.rows && b.rows.length > 0) {
    return (
      <div className="col" style={{ gap: 6 }}>
        {b.title && <div className="group-header">{b.title.toUpperCase()}</div>}
        <div className="pcgw-data-wrap">
          <table className="pcgw-data-table">
            {b.columns && b.columns.length > 0 && (
              <thead>
                <tr>{b.columns.map((c, i) => <th key={i}>{c.toUpperCase()}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {b.rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className={ci === 0 ? "pcgw-td-first" : undefined}>
                      {cell.lines && cell.lines.length > 0 ? <Rich lines={cell.lines} /> : cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  if (b.lines && b.lines.length > 0) return <Rich lines={b.lines} />;
  return null;
}

function Feats({ list }: { list: Feat[] }) {
  return (
    <div className="pcgw-table">
      {list.map((x) => (
        <div key={x.label} className="pcgw-row" title={x.notes}>
          <span className="pcgw-k">{x.label}</span>
          <span className="muted small grow min-0">{x.notes}</span>
          <PcgwPill text={x.state} tone={x.tone} />
        </div>
      ))}
    </div>
  );
}

function Topics({ title, glyph, tint, list }: { title: string; glyph: string; tint: string; list: Topic[] }) {
  if (list.length === 0) return null;
  return (
    <Card glyph={glyph} tint={tint} title={title} right={<span className="au-fact neutral">{list.length}</span>}>
      <div className="gp-folds flush">
        {list.map((x) => (
          <FoldSection key={x.title} title={x.title}>
            <Rich lines={x.lines} />
          </FoldSection>
        ))}
      </div>
    </Card>
  );
}

export function PcgwTab({ game }: { game: GameState }) {
  const d = useSection<Pcgw>(game.id, "pcgw");
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState("pcgw-sec-intro");
  if (d === undefined) return <Loading />;
  if (!d) return <div className="gp-card muted">{t("gpNothing")}</div>;

  const page = d.page ?? [];
  const q = query.trim().toLowerCase();
  const filteredPage = page
    .map((sec) => {
      if (!q || sec.title.toLowerCase().includes(q)) return sec;
      const blocks = sec.blocks.filter((b) => blockMatches(b, q));
      return blocks.length > 0 ? { ...sec, blocks } : null;
    })
    .filter((x): x is PcgwPageSec => x !== null);

  const jump = (id: string) => {
    setActiveId(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Fallback when a cached entry has no parsed Page sections yet
  if (page.length === 0) {
    return (
      <>
        <Card glyph="E774" tint="#3D9BFF" title="PCGamingWiki" sub={d.title} right={<button className="btn" onClick={() => open(d.url)}><Glyph code="E8A7" size={12} /> {t("gpPcgwOpen")}</button>}>
          <div className="gp-facts">
            {d.apis && <Fact label={t("gpApis")} value={d.apis} />}
            {d.upscaling && <Fact label={t("gpUpscaling")} value={d.upscaling} />}
            {d.frameGen && <Fact label={t("gpFrameGen")} value={d.frameGen} />}
          </div>
          {d.features.length > 0 && <Feats list={d.features} />}
        </Card>
        {(d.video.length > 0 || d.input.length > 0) && (
          <div className={d.video.length > 0 && d.input.length > 0 ? "gp-two-col" : undefined}>
            {d.video.length > 0 && <Card glyph="E7F4" tint="#F07F2A" title="Video"><Feats list={d.video} /></Card>}
            {d.input.length > 0 && <Card glyph="E765" tint="#3FC26A" title="Input"><Feats list={d.input} /></Card>}
          </div>
        )}
        <Topics title={t("gpImprovements")} glyph="E735" tint="#3FC26A" list={d.improvements} />
        <Topics title={t("gpIssues")} glyph="E7BA" tint="#F07F2A" list={d.unresolved} />
        <Topics title={t("gpFixed")} glyph="E73E" tint="#8B94A8" list={d.fixed} />
        {d.paths.length > 0 && (
          <Card glyph="E838" tint="#F2B82E" title={t("gpPaths")}>
            <div className="gp-rows">
              {d.paths.map((p, i) => <Row key={i} label={p.kind === "saves" ? t("gpSavesFolder") : t("gpConfigFolder")} value={<span title={p.platform}>{p.path}</span>} />)}
            </div>
          </Card>
        )}
      </>
    );
  }

  return (
    <div className="pcgw-layout">
      <aside className="pcgw-toc gp-card">
        <div className="pcgw-toc-head">{t("pcgwContents")}</div>
        <div className="pcgw-toc-list">
          {filteredPage.map((sec) => (
            <div key={sec.id} className="pcgw-toc-group">
              <button className={"pcgw-toc-btn" + (activeId === sec.id ? " on" : "")} onClick={() => jump(sec.id)}>
                {sec.number && <span className="pcgw-toc-num">{sec.number}</span>}
                <span className="pcgw-toc-title">{sec.title}</span>
              </button>
              {sec.subs.map((sub) => (
                <button key={sub.id} className={"pcgw-toc-btn sub" + (activeId === sub.id ? " on" : "")} onClick={() => jump(sub.id)}>
                  <span className="pcgw-toc-num">{sub.number}</span>
                  <span className="pcgw-toc-title">{sub.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      <div className="pcgw-main">
        {filteredPage.length === 0 ? (
          <div className="gp-card muted">{t("gpNothing")}</div>
        ) : filteredPage.map((sec) => (
          <section key={sec.id} id={sec.id} className="gp-card pcgw-sec">
            <div className="gp-card-head">
              <span className="gp-tab-badge" style={{ color: sec.tint }}><Glyph code={sec.glyph} size={18} /></span>
              <div className="gp-h">
                {sec.number && <span className="pcgw-sec-num">{sec.number}</span>}
                {sec.title}
              </div>
            </div>
            <div className="col" style={{ gap: 10 }}>
              {sec.blocks.map((b, bi) => <PcgwBlockView key={bi} b={b} />)}
            </div>
          </section>
        ))}
      </div>

      <aside className="pcgw-side">
        <Card glyph="E774" tint="#5FA8FF" title={d.title} sub="PCGamingWiki">
          {d.chips && d.chips.length > 0 && (
            <div className="row wrap" style={{ gap: 5 }}>
              {d.chips.map((c, i) => (
                c.api
                  ? <span key={i} className="au-fact neutral">{c.text}</span>
                  : <TechTag key={i} text={c.text} frameGen={c.fg} font={11} padX={6} />
              ))}
            </div>
          )}
          <div className="col" style={{ gap: 6 }}>
            <div className="pcgw-glance-row"><span>{t("pcgwOpenIssues")}</span><PcgwPill text={String(d.openIssues ?? 0)} tone={(d.openIssues ?? 0) > 0 ? "bad" : "good"} /></div>
            <div className="pcgw-glance-row"><span>{t("pcgwEssential")}</span><PcgwPill text={String(d.essentialCount ?? 0)} tone={(d.essentialCount ?? 0) > 0 ? "good" : "unknown"} /></div>
            <div className="pcgw-glance-row"><span>{t("pcgwFixedIssues")}</span><PcgwPill text={String(d.fixedCount ?? 0)} tone="unknown" /></div>
            {d.upscalingState && <div className="pcgw-glance-row"><span>{t("gpUpscaling")}</span><PcgwPill text={d.upscalingState.text} tone={d.upscalingState.tone} /></div>}
            {d.frameGenState && <div className="pcgw-glance-row"><span>{t("gpFrameGen")}</span><PcgwPill text={d.frameGenState.text} tone={d.frameGenState.tone} /></div>}
          </div>
          <input data-search="true" className="gp-search" style={{ width: "100%", minWidth: 0 }} placeholder={t("pcgwSearchPage")} value={query} onChange={(e) => setQuery(e.target.value)} />
          <div>
            <button className="btn small" onClick={() => open(d.url)}>
              <span>{t("gpPcgwOpen")}</span> <Glyph code="E8A7" size={11} />
            </button>
          </div>
        </Card>

        {d.infobox && (
          <Card glyph="E946" tint="#8B94A8" title={t("pcgwGameInfo")}>
            <div className="col" style={{ gap: 12 }}>
              {d.infobox.developers && <div className="col" style={{ gap: 2 }}><div className="group-header">{t("gpDeveloper").toUpperCase()}</div><div className="selectable">{d.infobox.developers}</div></div>}
              {d.infobox.publishers && <div className="col" style={{ gap: 2 }}><div className="group-header">{t("gpPublisher").toUpperCase()}</div><div className="selectable">{d.infobox.publishers}</div></div>}
              {d.infobox.engines && <div className="col" style={{ gap: 2 }}><div className="group-header">{t("pcgwEngines").toUpperCase()}</div><div className="selectable">{d.infobox.engines}</div></div>}
              {d.infobox.releases.length > 0 && (
                <div className="col" style={{ gap: 4 }}>
                  <div className="group-header">{t("pcgwReleaseDates").toUpperCase()}</div>
                  {d.infobox.releases.map((r, i) => (
                    <div key={i} className="pcgw-glance-row"><span className="muted">{r.platform}</span><span>{r.date}</span></div>
                  ))}
                </div>
              )}
              {d.infobox.scores.length > 0 && (
                <div className="col" style={{ gap: 6 }}>
                  <div className="group-header">{t("pcgwReception").toUpperCase()}</div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {d.infobox.scores.map((s, i) => (
                      <button key={i} className="pcgw-score-pill" onClick={() => open(s.url ?? d.url)}>
                        <span>{s.site}</span> <b>{s.score}</b>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {d.infobox.taxonomy.length > 0 && (
                <div className="col" style={{ gap: 4 }}>
                  <div className="group-header">{t("pcgwTaxonomy").toUpperCase()}</div>
                  {d.infobox.taxonomy.map((tx, i) => (
                    <div key={i} className="pcgw-glance-row" style={{ alignItems: "flex-start" }}>
                      <span className="muted" style={{ flex: "none" }}>{tx.label}</span>
                      <span style={{ textAlign: "right", minWidth: 0 }}>{tx.value}</span>
                    </div>
                  ))}
                </div>
              )}
              {d.infobox.links.length > 0 && (
                <div className="col" style={{ gap: 6 }}>
                  <div className="group-header">{t("pcgwElsewhere").toUpperCase()}</div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {d.infobox.links.map((l, i) => (
                      <button key={i} className="btn small" onClick={() => open(l.url)}>
                        <span>{l.site}</span> <Glyph code="E8A7" size={10} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Card>
        )}
      </aside>
    </div>
  );
}

// ---------- Notes ----------

interface Note { id: string; title: string; text: string; updated: string }

export function NotesTab({ game }: { game: GameState }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [sel, setSel] = useState("");
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState("");
  const timer = useRef(0);
  const pending = useRef<{ gameId: string; id: string; title: string; text: string } | null>(null);
  const load = (op = "list", extra: Record<string, unknown> = {}) =>
    call<{ items: Note[] }>("game.notes", { op, gameId: game.id, ...extra }).then((r) => { setNotes(r.items); return r.items; });
  useEffect(() => {
    let stale = false;
    call<{ items: Note[] }>("game.notes", { op: "list", gameId: game.id })
      .then((r) => {
        if (stale) return;
        setNotes(r.items);
        setSel((s) => (s && r.items.some((x) => x.id === s) ? s : r.items[0]?.id || ""));
      })
      .catch(() => {});
    return () => {
      stale = true;
      if (timer.current) {
        window.clearTimeout(timer.current);
        timer.current = 0;
      }
      if (pending.current) {
        const p = pending.current;
        pending.current = null;
        void call("game.notes", { op: "save", ...p }).catch(() => {});
      }
    };
  }, [game.id]);
  const note = notes?.find((n) => n.id === sel);
  const edit = (patch: Partial<Note>) => {
    if (!note) return;
    const next = { ...note, ...patch };
    setNotes((l) => (l ?? []).map((n) => (n.id === note.id ? next : n)));
    setSaved("");
    pending.current = { gameId: game.id, id: next.id, title: next.title, text: next.text };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      const p = pending.current;
      if (!p) return;
      pending.current = null;
      void call("game.notes", { op: "save", ...p }).then(() => setSaved(t("gpSaved"))).catch(() => {});
    }, 600);
  };
  const [noteCtx, setNoteCtx] = useState<{ note: Note; idx: number; x: number; y: number } | null>(null);
  const list = (notes ?? []).filter((n) => !query || (n.title + " " + n.text).toLowerCase().includes(query.toLowerCase()));
  return (
    <Card glyph="E70B" tint="#B9A3FF" title={t("gpNotes")} sub={f("gpNotesSub", game.title)}>
      <div className="gp-notes">
        <div className="gp-notes-list">
          <button className="btn accent" onClick={() => load("new").then((n) => setSel(n[0]?.id ?? ""))}><Glyph code="E710" size={13} /> {t("gpNewNote")}</button>
          <input data-search="true" className="gp-search" placeholder={t("gpSearchNotes")} value={query} onChange={(e) => setQuery(e.target.value)} />
          {notes && notes.length === 0 && <div className="muted">{t("gpNoNotes")}</div>}
          {list.map((n) => {
            const idx = (notes ?? []).findIndex((x) => x.id === n.id);
            return (
              <button
                key={n.id}
                className={"gp-note-row" + (n.id === sel ? " on" : "")}
                onClick={() => setSel(n.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setNoteCtx({ note: n, idx, x: Math.min(e.clientX, window.innerWidth - 220), y: e.clientY + 4 });
                }}
              >
                <b className="ellipsis">{n.title || t("gpNotes")}</b>
                <span className="gp-dim ellipsis">{n.updated}</span>
              </button>
            );
          })}
        </div>
        {note && (
          <div className="gp-note-edit">
            <div className="row" style={{ gap: 8 }}>
              <input className="gp-note-title" placeholder={t("gpNoteTitle")} value={note.title} onChange={(e) => edit({ title: e.target.value })} />
              <span className="gp-dim">{saved}</span>
              <button className="btn flat icon" title={t("gpDeleteNote")} onClick={() => load("delete", { id: note.id }).then((n) => setSel(n[0]?.id ?? ""))}><Glyph code="E74D" size={14} /></button>
            </div>
            <textarea className="gp-note-body selectable" placeholder={t("gpNoteHint")} value={note.text} onChange={(e) => edit({ text: e.target.value })} />
          </div>
        )}
      </div>
      {noteCtx && (
        <Flyout at={{ x: noteCtx.x, y: noteCtx.y }} onClose={() => setNoteCtx(null)}>
          {noteCtx.idx > 0 && (
            <FlyItem glyph="E74A" onSelect={() => { void load("move", { id: noteCtx.note.id, by: -1 }); setNoteCtx(null); }}>{t("gpMoveUp")}</FlyItem>
          )}
          {noteCtx.idx >= 0 && noteCtx.idx < (notes?.length ?? 0) - 1 && (
            <FlyItem glyph="E74B" onSelect={() => { void load("move", { id: noteCtx.note.id, by: 1 }); setNoteCtx(null); }}>{t("gpMoveDown")}</FlyItem>
          )}
          <FlyItem glyph="E8C8" onSelect={() => { void load("duplicate", { id: noteCtx.note.id }).then((n) => setSel(n[0]?.id ?? "")); setNoteCtx(null); }}>{t("gpDuplicate")}</FlyItem>
          <FlySep />
          <FlyItem glyph="E74D" onSelect={() => { void load("delete", { id: noteCtx.note.id }).then((n) => setSel(n[0]?.id ?? "")); setNoteCtx(null); }}>{t("gpDeleteNote")}</FlyItem>
        </Flyout>
      )}
    </Card>
  );
}

// ---------- Quick access ----------

interface QuickItem { kind: string; path: string; label: string; typeLabel: string; glyph: string; tint: string; exists: boolean }
interface QuickSuggested { kind: string; path: string; label: string; displayLabel: string; glyph: string; tint: string }
interface QuickData { items: QuickItem[]; suggested: QuickSuggested[] }

export function QuickTab({ game }: { game: GameState }) {
  const [data, setData] = useState<QuickData | null>(null);
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [path, setPath] = useState("");
  const [ctx, setCtx] = useState<{ idx: number; item: QuickItem; x: number; y: number } | null>(null);
  const [rename, setRename] = useState<{ idx: number; text: string } | null>(null);

  const run = async (op: string, extra: Record<string, unknown> = {}) => {
    const r = await call<QuickData>("game.quick", { op, ...extra });
    setData(r);
    return r;
  };

  useEffect(() => {
    let stale = false;
    call<QuickData>("game.quick", { op: "list" })
      .then((r) => { if (!stale) setData(r); })
      .catch(() => {});
    return () => { stale = true; };
  }, [game.id]);

  const items = data?.items ?? [];
  const suggested = data?.suggested ?? [];

  return (
    <Card
      title={t("gpQuick")}
      sub={f("qaSubtitle", game.title)}
      right={
        <button
          type="button"
          className="btn accent"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            setAddMenu(addMenu ? null : { x: r.right - 240, y: r.bottom + 4 });
          }}
        >
          <Glyph code="E710" size={13} />
          <span>{t("qaAdd")}</span>
        </button>
      }
    >
      {pasteOpen && (
        <div className="row" style={{ gap: 8 }}>
          <input
            autoFocus
            className="gp-search grow"
            style={{ width: "auto" }}
            placeholder={t("gpQuickPath")}
            value={path}
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && path.trim()) {
                void run("add", { path: path.trim().replace(/^"|"$/g, "") });
                setPath("");
                setPasteOpen(false);
              } else if (e.key === "Escape") {
                setPasteOpen(false);
              }
            }}
          />
          <button
            className="btn accent"
            disabled={!path.trim()}
            onClick={() => {
              void run("add", { path: path.trim().replace(/^"|"$/g, "") });
              setPath("");
              setPasteOpen(false);
            }}
          >
            {t("qaAdd")}
          </button>
          <button className="btn flat" onClick={() => setPasteOpen(false)}>{t("cancel")}</button>
        </div>
      )}

      {!data ? (
        <Loading />
      ) : items.length === 0 ? (
        <div className="muted" style={{ fontSize: fs(13), lineHeight: 19 / 13 }}>{t("qaNothing")}</div>
      ) : (
        <div className="qa-grid">
          {items.map((q, i) => (
            <button
              key={q.path}
              type="button"
              className={"qa-tile" + (q.exists ? "" : " missing")}
              title={q.path}
              onClick={() => void run("open", { index: i })}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtx({ idx: i, item: q, x: e.clientX, y: e.clientY });
              }}
            >
              <span className="qa-ic" style={{ background: `color-mix(in srgb, ${q.tint} 20%, transparent)`, color: q.tint }}>
                <Glyph code={q.glyph} size={18} />
              </span>
              <span className="col grow" style={{ minWidth: 0, gap: 1, textAlign: "left" }}>
                <b className="ellipsis">{q.label}</b>
                <span className={"qa-type" + (q.exists ? "" : " bad")}>{q.typeLabel}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {suggested.length > 0 && (
        <div className="col" style={{ gap: 8, marginTop: 4 }}>
          <div className="qa-suggested-head">{t("qaSuggested")}</div>
          <div className="qa-suggested">
            {suggested.map((s) => (
              <button
                key={s.path}
                type="button"
                className="qa-chip"
                title={t("qaAdd") + "\n" + s.path}
                onClick={() => {
                  void run("addSuggested", { kind: s.kind, path: s.path, label: s.label });
                  notify.success(s.displayLabel, s.path);
                }}
              >
                <Glyph code={s.glyph} size={13} style={{ color: s.tint }} />
                <span>{s.displayLabel}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {addMenu && (
        <Flyout at={{ x: addMenu.x, y: addMenu.y }} onClose={() => setAddMenu(null)}>
          <FlyItem glyph="E838" onSelect={() => { setAddMenu(null); void run("pickFolder"); }}>{t("qaAddFolder")}</FlyItem>
          <FlyItem glyph="E7FC" onSelect={() => { setAddMenu(null); void run("pickExe"); }}>{t("qaAddExe")}</FlyItem>
          <FlyItem glyph="E8A5" onSelect={() => { setAddMenu(null); void run("pickFile"); }}>{t("qaAddFile")}</FlyItem>
          <FlySep />
          <FlyItem glyph="E71B" onSelect={() => { setAddMenu(null); setPasteOpen(true); }}>{t("qaAddPath")}</FlyItem>
        </Flyout>
      )}

      {ctx && (
        <Flyout at={{ x: ctx.x, y: ctx.y }} onClose={() => setCtx(null)}>
          <FlyItem glyph="E8A7" onSelect={() => { const idx = ctx.idx; setCtx(null); void run("open", { index: idx }); }}>{t("gpOpen")}</FlyItem>
          {ctx.item.kind !== "folder" && (
            <FlyItem glyph="E7AC" onSelect={() => { const idx = ctx.idx; setCtx(null); void run("openWith", { index: idx }); }}>{t("qaOpenWith")}</FlyItem>
          )}
          <FlyItem glyph="E838" onSelect={() => { const idx = ctx.idx; setCtx(null); void run("openFolder", { index: idx }); }}>{t("qaShowFolder")}</FlyItem>
          <FlyItem glyph="E8AC" onSelect={() => { const c = ctx; setCtx(null); setRename({ idx: c.idx, text: c.item.label }); }}>{t("qaRename")}</FlyItem>
          <FlySep />
          {ctx.idx > 0 && (
            <FlyItem glyph="E76B" onSelect={() => { const idx = ctx.idx; setCtx(null); void run("move", { index: idx, by: -1 }); }}>{t("qaMoveLeft")}</FlyItem>
          )}
          {ctx.idx < items.length - 1 && (
            <FlyItem glyph="E76C" onSelect={() => { const idx = ctx.idx; setCtx(null); void run("move", { index: idx, by: 1 }); }}>{t("qaMoveRight")}</FlyItem>
          )}
          <FlyItem glyph="E711" onSelect={() => { const idx = ctx.idx; setCtx(null); void run("remove", { index: idx }); }}>{t("qaRemove")}</FlyItem>
        </Flyout>
      )}

      {rename && createPortal(
        <div
          className="modal-scrim"
          onMouseDown={() => setRename(null)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setRename(null); } }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-label={t("qaRenameTitle")} style={{ maxWidth: 400 }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-title">{t("qaRenameTitle")}</div>
            <div className="modal-body">
              <input
                autoFocus
                className="modal-input"
                maxLength={60}
                value={rename.text}
                onChange={(e) => setRename((r) => (r ? { ...r, text: e.target.value } : null))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    void run("label", { index: rename.idx, label: rename.text });
                    setRename(null);
                  } else if (e.key === "Escape") {
                    setRename(null);
                  }
                }}
              />
            </div>
            <div className="modal-buttons">
              <button className="btn" onClick={() => { void run("label", { index: rename.idx, label: "" }); setRename(null); }}>{t("qaUseFileName")}</button>
              <button className="btn" onClick={() => setRename(null)}>{t("cancel")}</button>
              <button className="btn accent" onClick={() => { void run("label", { index: rename.idx, label: rename.text }); setRename(null); }}>{t("save")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </Card>
  );
}
