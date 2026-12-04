// The game page's Dashboard, as DashboardView lays it out: the main column (the media viewer that opens the page, the
// Spotlight, news and updates, the description, requirements, reviews) beside the side column of coloured cards
// (Achievements, Activity, Mods, Controllers, How long to beat, Scores, Details), in the user's order with the hidden cards
// out (Customize stays the XAML dialog behind the tab gear) and each card folding as it did, remembered in CollapsedCards.
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { call, fire, useStore } from "../../bridge";
import { Glyph, PlatinumTrophy, StoreMark, Trophy } from "../../icons";
import { TechTag } from "../../components/bits";
import { fs } from "../../scale";
import { f, t, tx } from "../../strings";
import { RequirementsCard } from "../../components/RequirementsCard";
import { DeckMark } from "../../components/DeckMark";
import { LastSessionPanel } from "../../components/PostGameSummary";
import { ReviewsSection } from "../../components/ReviewsSection";
import type { GameState } from "../../types";
import { hours, Loading, open, Rich, useSection, type About, type Hltb, type Media, type Reqs, type Reviews } from "./tabs";
import { VersionHistoryModal, type HistoryUpdateItem, type InstalledBuildInfo } from "../../shadcn/VersionHistory";

interface DashCard { id: string; wide: boolean; name: string; open: boolean }
interface WikiChip { text: string; fg: boolean }
interface WikiPreview { opti: { facts: string; chips: WikiChip[]; note: string | null; tone: string | null } | null; pcgw: { counts: string; chips: WikiChip[]; note: string | null; tone: string | null } | null }
interface LangRow { name: string; yours: boolean; ui: string; audio: string; subs: string; notes: string }
interface LanguagesData { summary: string; rows: LangRow[] }
interface Ev { gid?: string; title: string; url: string; kind: string; kindName: string; update: boolean; day: string; summary: string; image: string | null; build: string | null; buildUrl: string | null; version: string | null; outline: { heading: string; first: string }[]; points: string[] }
interface Events { items: Ev[]; spotlight: Ev | null; updates?: HistoryUpdateItem[]; installed?: InstalledBuildInfo | null; history: string | null }
interface ToneRow { name: string; value: string; tone: string; note: string | null; logo: string | null }
interface Controllers { rows: ToneRow[]; features: ToneRow[]; steamInput: string | null; noWiki: string | null }
interface Ach { key: string; name: string; desc: string; unlocked: boolean; icon: string | null; when: string | null; percent: number | null; points: number | null; tier: string }
interface Act { day: string; kind: string; title: string; detail: string | null; picture: string | null; time: string }
interface ScoresData { metascore: number | null; criticVerdict: string; criticReviews: string; userScore: number | null; userRatings: string | null; url: string; notes: string | null }

const scoreColor = (n: number) => (n >= 75 ? "#00CE7A" : n >= 50 ? "#FFBD3F" : "#FF6874");

// The app's tints (Ui.Gold, Ui.Blue...), as DashboardView.TintOf gives each card its own.
const TINT: Record<string, string> = {
  spotlight: "#F07F2A", news: "#3D9BFF", activity: "#22B8B0", achievements: "#F2B82E", mods: "#E05CB8", media: "#E5484D",
  about: "#E05CB8", details: "#9A7CFF", controllers: "#3D9BFF", wikis: "#22B8B0", requirements: "#F07F2A", languages: "#22B8B0",
  reviews: "#3D9BFF", game: "#8B94A8", time: "#3FC26A", runcheck: "#3FC26A",
};
const GLYPH: Record<string, string> = { media: "E714", spotlight: "E735", news: "E789", about: "E946", requirements: "E7F4", reviews: "E90A", activity: "E81C", mods: "E74C", controllers: "E7FC", time: "E916" };
const KIND_TINT: Record<string, string> = { MajorUpdate: "#F07F2A", Update: "#3D9BFF", SmallUpdate: "#22B8B0", Event: "#E05CB8", News: "#8B94A8" };
const hexA = (hex: string, alpha: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${alpha})`;

let dashCache: DashCard[] | null = null;

/** The glyph alone in its colour, lifted a little (IconTile since 1.4.0-rc.8). */
function Badge({ glyph, tint, size }: { glyph: string; tint: string; size: number }) {
  return <span className="dash-badge" style={{ width: size, height: size, color: `color-mix(in srgb, ${tint} 82%, white)` }}><Glyph code={glyph} size={Math.round(size * 0.68)} /></span>;
}

/** One part of the page (DashboardView.MakeCard): a flat section with a hairline in its colour, or a side card washed in it. */
function Part({ card, title, extra, children, wash }: { card: DashCard; title?: string; extra?: ReactNode; children: ReactNode; wash?: string }) {
  const [isOpen, setOpen] = useState(card.open);
  const flat = card.wide && card.id !== "spotlight";
  const media = card.id === "media";
  const untitled = media || card.id === "about" || card.id === "wikis";
  const tint = TINT[card.id] ?? "#3FC26A";
  const toggle = () => {
    setOpen(!isOpen);
    card.open = !isOpen;
    fire("game.dashFold", { id: card.id, open: !isOpen });
  };
  const head = (
    <div className={"dash-head" + (flat ? " flat" : "") + (media ? " media" : "")} onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest(".dash-extra")) toggle(); }}>
      {!untitled && (card.id === "achievements" && !flat ? <Trophy size={24} /> : flat && GLYPH[card.id] ? <Badge glyph={GLYPH[card.id]} tint={tint} size={26} /> : null)}
      <span className="dash-title">{untitled ? "" : title ?? card.name}</span>
      {extra && <span className="dash-extra">{extra}</span>}
      <span className={"dash-chev" + (isOpen ? " open" : "")} title={t("dashFold")}><Glyph code="E70D" size={11} /></span>
    </div>
  );
  const body = isOpen && <div className="dash-body">{children}</div>;
  if (flat)
    return (
      <section id={`sec-overview-${card.id}`} className={"dash-flat" + (media ? " media" : "")}>
        {!media && <div className="dash-rule" style={{ background: `linear-gradient(90deg, ${tint}, var(--divider) 55%, transparent)` }} />}
        {head}
        {body}
      </section>
    );
  const strength = card.id === "achievements" ? 0.25 : 0.15;
  const w = wash ?? tint;
  if (card.id === "spotlight") {
    return (
      <section id={`sec-overview-${card.id}`} className="dash-card spot steam-spot">
        <div className="steam-spot-bar" onClick={toggle}>
          <span>{title ?? card.name}</span>
          <span className={"dash-chev" + (isOpen ? " open" : "")} title={t("dashFold")}><Glyph code="E70D" size={11} /></span>
        </div>
        {isOpen && <div className="steam-spot-body">{children}</div>}
      </section>
    );
  }
  return (
    <section id={`sec-overview-${card.id}`} className="dash-card"
      style={{ background: `linear-gradient(140deg, ${hexA(w, strength)}, ${hexA(w, strength / 3)} 45%, transparent 100%), var(--dashFill)` }}>
      {head}
      {body}
    </section>
  );
}

// ---------- the main column ----------

/** The trailer and screenshots: one large picture (or the trailer playing) over a strip of thumbnails. */
function MediaViewer({ media }: { media: Media }) {
  type Item = { kind: "movie"; thumb: string; hls: string | null; url: string; name: string } | { kind: "shot"; thumb: string; full: string; shotIdx: number };
  const items: Item[] = [
    ...media.movies.map((m) => ({ kind: "movie" as const, thumb: m.thumb, hls: m.hls ?? null, url: m.url, name: m.name })),
    ...media.shots.map((s, shotIdx) => ({ kind: "shot" as const, thumb: s.thumb, full: s.full, shotIdx })),
  ];
  // The first screenshot opens the viewer (as XAML shows the picture until the trailer is asked for).
  const first = Math.max(0, items.findIndex((i) => i.kind === "shot"));
  const [at, setAt] = useState(first);
  const [playing, setPlaying] = useState(false);
  const [lightboxAt, setLightboxAt] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const cur = items[at];
  useEffect(() => {
    if (lightboxAt === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setLightboxAt(null); }
      else if (e.key === "ArrowLeft" && media.shots.length > 1) { e.preventDefault(); setLightboxAt((lightboxAt - 1 + media.shots.length) % media.shots.length); }
      else if (e.key === "ArrowRight" && media.shots.length > 1) { e.preventDefault(); setLightboxAt((lightboxAt + 1) % media.shots.length); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxAt, media.shots.length]);
  if (!cur) return null;
  const pick = (i: number) => { setAt(i); setPlaying(items[i].kind === "movie"); };
  return (
    <div className="dash-media">
      <div className="dash-stage">
        {cur.kind === "movie" && playing && cur.hls ? (
          <video key={cur.hls} src={cur.hls} autoPlay controls playsInline onError={() => { setPlaying(false); open(cur.url); }} />
        ) : cur.kind === "shot" ? (
          <button type="button" className="dash-shot-btn" title={t("gpScreenshots")} onClick={() => setLightboxAt(cur.shotIdx)}>
            <img key={cur.full} decoding="async" src={cur.full} alt="" draggable={false} />
            <span className="dash-shot-zoom"><Glyph code="E740" size={12} /></span>
          </button>
        ) : (
          <>
            <img key={cur.thumb} decoding="async" src={cur.thumb} alt="" draggable={false} />
            <button className="dash-stage-play" onClick={() => setPlaying(true)}><Glyph code="E768" size={28} /></button>
          </>
        )}
      </div>
      <div className="dash-strip-wrap">
        <div className="dash-strip" ref={strip}>
          {items.map((it, i) => (
            <button key={i} className={"dash-thumb" + (i === at ? " on" : "")} onClick={() => pick(i)} title={it.kind === "movie" ? it.name : undefined}>
              <img decoding="async" loading="lazy" src={it.thumb} alt="" draggable={false} />
              {it.kind === "movie" && <span className="dash-thumb-play"><Glyph code="E768" size={14} /></span>}
            </button>
          ))}
        </div>
        <button className="dash-strip-next" onClick={() => strip.current?.scrollBy({ left: strip.current.clientWidth * 0.8, behavior: "smooth" })}><Glyph code="E76C" size={12} /></button>
      </div>
      {lightboxAt !== null && media.shots[lightboxAt] && (
        <div className="dash-lightbox" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) setLightboxAt(null); }}>
          <div className="dash-lightbox-box">
            <div className="dash-lightbox-img-wrap">
              <img src={media.shots[lightboxAt].full} alt="" draggable={false} />
              {media.shots.length > 1 && (
                <>
                  <button type="button" className="dash-lightbox-nav prev" onClick={() => setLightboxAt((lightboxAt - 1 + media.shots.length) % media.shots.length)}><Glyph code="E76B" size={16} /></button>
                  <button type="button" className="dash-lightbox-nav next" onClick={() => setLightboxAt((lightboxAt + 1) % media.shots.length)}><Glyph code="E76C" size={16} /></button>
                </>
              )}
            </div>
            <div className="dash-lightbox-foot">
              <span>{t("gpScreenshots")}</span>
              <span className="row" style={{ gap: 10 }}>
                <span>{lightboxAt + 1} / {media.shots.length}</span>
                <button type="button" className="btn small" onClick={() => setLightboxAt(null)}><Glyph code="E711" size={11} /> {t("close") || "Close"}</button>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Spotlight({ spot }: { spot: Ev }) {
  const tint = KIND_TINT[spot.kind] ?? "#8B94A8";
  return (
    <>
      <div className="spot-grid">
        {spot.image && <img className="spot-pic" decoding="async" src={spot.image} alt="" draggable={false} />}
        <div className="spot-text">
          <div className="steam-spot-meta">
            <span>{spot.kindName}</span>
            <span>-</span>
            <span>{spot.day}</span>
          </div>
          <div className={"spot-title" + (spot.kind === "MajorUpdate" ? " major" : "")}>{spot.title}</div>
          {spot.summary && <div className="spot-lead">{spot.summary}</div>}
          <div className="row" style={{ gap: 8, marginTop: 6 }}>
            <button className="btn" onClick={() => open(spot.url)}>{spot.update ? t("dashReadNotes") : t("dashReadPost")}</button>
            {spot.buildUrl && <button className="btn flat" onClick={() => open(spot.buildUrl)}>{f("dashBuild", spot.build ?? "")} <Glyph code="E8A7" size={11} /></button>}
          </div>
        </div>
      </div>
      {spot.outline.length > 0 ? (
        <>
          <div className="group-header dash-cap">{t("dashWhatChanges")}</div>
          <div className="spot-tiles">
            {spot.outline.slice(0, 6).map((o) => (
              <button key={o.heading} className="spot-tile" onClick={() => open(spot.url)}>
                <b className="ellipsis">{o.heading}</b>
                <span>{o.first}</span>
              </button>
            ))}
          </div>
        </>
      ) : spot.points.length > 0 ? (
        <div className="dash-bullets">{spot.points.map((p) => <div key={p}><i style={{ background: tint }} />{p}</div>)}</div>
      ) : null}
    </>
  );
}

function NewsList({ events, filter }: { events: Events; filter: "all" | "updates" | "news" }) {
  const [shown, setShown] = useState(3);
  const list = events.items.filter((e) => filter === "all" || e.update === (filter === "updates"));
  return (
    <>
      {list.length === 0 ? <div className="muted">{t("dashNoPosts")}</div> : list.slice(0, shown).map((e) => {
        const bullets = e.points.length > 0 ? e.points.slice(0, 4) : e.outline.length > 0 ? e.outline.slice(0, 4).map((o) => o.heading) : [];
        return (
          <button key={e.url} className="dash-news" onClick={() => open(e.url)}>
            {e.image && <img decoding="async" loading="lazy" src={e.image} alt="" draggable={false} />}
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}>
                <span className="dash-kind" style={{ color: KIND_TINT[e.kind] ?? "var(--text2)" }}>{e.kindName.toUpperCase()}</span>
                <span className="gp-dim">{e.day}</span>
              </div>
              <div className="dash-news-title">{e.title}</div>
              {e.summary && <div className="dash-news-ex">{e.summary}</div>}
              {bullets.length > 0 ? (
                <div className="dash-news-pts">
                  {bullets.map((pt) => <div key={pt} className="dash-news-ver"><i style={{ background: KIND_TINT[e.kind] ?? "var(--accentText)" }} /><span className="ellipsis">{pt}</span></div>)}
                </div>
              ) : e.version ? <div className="dash-news-ver"><i style={{ background: KIND_TINT[e.kind] ?? "var(--accentText)" }} /><span>{e.version}</span></div> : null}
            </div>
          </button>
        );
      })}
      <div className="row" style={{ gap: 16 }}>
        {list.length > shown && <button className="link" onClick={() => setShown(shown + 5)}>{f("dashShowMore", Math.min(5, list.length - shown))}</button>}
        {shown > 3 && list.length > 3 && <button className="link" onClick={() => setShown(3)}>{t("showFewer")}</button>}
      </div>
    </>
  );
}

// ---------- the side column ----------

function DashImg({ src, fallback, className }: { src?: string | null; fallback: ReactNode; className?: string }) {
  const [dead, setDead] = useState(false);
  useEffect(() => setDead(false), [src]);
  if (!src || dead) return <>{fallback}</>;
  return <img className={className} decoding="async" loading="lazy" src={src} alt="" draggable={false} onError={() => setDead(true)} />;
}

function AchPreview({ a, when, rarity }: { a: Ach; when?: string | null; rarity?: boolean }) {
  return (
    <div className="ach-prev" title={a.desc ? `${a.name}\n${a.desc}` : a.name}>
      <span className="ach-prev-glow" />
      <span className="ach-prev-icon"><DashImg src={a.icon} fallback={<Trophy size={40} tier={a.tier} />} /></span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="ach-prev-name ellipsis">{a.name}</div>
        {a.desc && <div className="ach-prev-desc">{a.desc}</div>}
        {rarity && a.percent != null ? (
          <div className="row" style={{ gap: 6, marginTop: 3, fontSize: fs(12.5), opacity: 0.85 }}><Trophy size={16} tier={a.tier} />{f("dashOfPlayers", a.percent.toLocaleString(undefined, { maximumFractionDigits: 1 }))}</div>
        ) : when ? <div style={{ fontSize: fs(12.5), opacity: 0.7, marginTop: 2 }}>{when}</div> : null}
      </div>
    </div>
  );
}

function AchievementsCard({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  const [items, setItems] = useState<Ach[] | null>(null);
  const stamp = game.ach ? `${game.ach.unlocked}/${game.ach.total}` : "";
  useEffect(() => {
    let alive = true;
    if (stamp) call<{ items: Ach[] }>("game.achievements").then((r) => alive && setItems(r.items)).catch(() => {});
    return () => { alive = false; };
  }, [game.id, stamp]);
  if (!game.ach) return null;
  const { unlocked: got, total } = game.ach;
  const pct = total > 0 ? (100 * got) / total : 0;
  const un = (items ?? []).filter((a) => a.unlocked);
  const tiers: Record<string, number> = {};
  for (const a of un) if (a.percent != null) tiers[a.tier] = (tiers[a.tier] ?? 0) + 1;
  const rare = un.filter((a) => a.percent != null).sort((x, y) => (x.percent ?? 0) - (y.percent ?? 0))[0];
  const points = un.reduce((s, a) => s + (a.points ?? 0), 0), allPoints = (items ?? []).reduce((s, a) => s + (a.points ?? 0), 0);
  const before = un.slice(1);
  const shown = before.length > 6 ? 5 : before.length;
  const R = 39, C = 2 * Math.PI * R;
  return (
    <>
      <div className="ach-top">
        <div className="ach-ring">
          <svg width={86} height={86} viewBox="0 0 86 86">
            <circle cx={43} cy={43} r={R} fill="none" stroke="rgba(128,128,128,0.19)" strokeWidth={4} />
            <circle cx={43} cy={43} r={R} fill="none" stroke="var(--tintGold)" strokeWidth={4} strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} transform="rotate(-90 43 43)" />
          </svg>
          <span className="ach-ring-num"><span className="ach-ring-pct">{Math.round(pct)}<small>%</small></span></span>
        </div>
        <div>
          <div className="ach-count">{got}<span> / {total}</span></div>
          <div className="muted">{got === total ? t("dashAllUnlocked") : f("dashLeft", total - got)}</div>
          {allPoints > 0 && <div className="muted">{f("dashGamerscore", points, allPoints)}</div>}
          {game.ach.platinum && <div className="row muted" style={{ gap: 6 }}><PlatinumTrophy size={16} />{t("dashPlatinum")}</div>}
        </div>
      </div>
      <div className="gold-bar"><div style={{ width: `${Math.max(pct > 0 ? 2 : 0, pct)}%` }} /></div>
      {Object.keys(tiers).length > 0 && (
        <div className="row" style={{ gap: 8 }}>
          {["Gold", "Silver", "Bronze"].filter((k) => tiers[k]).map((k) => (
            <span key={k} className="tier-pill" title={k === "Gold" ? t("dashTierGold") : k === "Silver" ? t("dashTierSilver") : t("dashTierBronze")}><Trophy size={16} tier={k} /><b>{tiers[k]}</b></span>
          ))}
        </div>
      )}
      {un.length > 0 && (
        <>
          <div className="group-header dash-cap">{t("dashLatest")}</div>
          <AchPreview a={un[0]} when={un[0].when} />
          {before.length > 0 && (
            <div className="ach-icons">
              {before.slice(0, shown).map((a) => (
                <span key={a.key} className="ach-tile" title={`${a.name}\n${a.desc}`}><DashImg src={a.icon} fallback={<Trophy size={26} tier={a.tier} />} /></span>
              ))}
              {before.length > shown && <button className="ach-tile more" onClick={() => onOpenTab("ach")} title={t("dashAllAch")}>+{before.length - shown}</button>}
            </div>
          )}
        </>
      )}
      {rare && (
        <>
          <div className="group-header dash-cap">{t("dashRarest")}</div>
          <AchPreview a={rare} rarity />
        </>
      )}
    </>
  );
}

function ActivityCard({ game }: { game: GameState }) {
  const [data, setData] = useState<{ items: Act[]; elsewhere: string | null } | null>(null);
  const [shown, setShown] = useState(4);
  const stamp = `${game.playTime}|${game.ach?.unlocked ?? ""}`;
  useEffect(() => {
    let alive = true;
    call<{ items: Act[]; elsewhere: string | null }>("game.activity").then((r) => alive && setData(r)).catch(() => {});
    return () => { alive = false; };
  }, [game.id, stamp]);
  if (!data) return <Loading />;
  let day = "";
  return (
    <>
      {data.elsewhere && <div className="muted">{data.elsewhere}</div>}
      {data.items.length === 0 ? <div className="muted">{t("dashActivityEmpty")}</div> : data.items.slice(0, shown).map((e, i) => {
        const head = e.day !== day ? (day = e.day) : null;
        return (
          <div key={i} className="act-wrap">
            {head && <div className="group-header dash-day">{head}</div>}
            <div className="act-row">
              <DashImg
                src={e.picture}
                className="act-pic"
                fallback={e.kind === "ach" ? <span className="act-lead"><Trophy size={18} /></span> : <Badge glyph="E7FC" tint="#3FC26A" size={26} />}
              />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="act-title ellipsis">{e.title}</div>
                {e.detail && <div className="act-detail ellipsis">{e.detail}</div>}
              </div>
              <span className="act-time">{e.time}</span>
            </div>
          </div>
        );
      })}
      {data.items.length > shown && <button className="link" onClick={() => setShown(shown + 6)}>{f("dashShowMore", Math.min(6, data.items.length - shown))}</button>}
    </>
  );
}

function ModsCard({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  return (
    <>
      {game.badges.length === 0 ? <div className="muted">{t("dashNoMods")}</div> : game.badges.map((b) => (
        <button key={b.name} className="mod-row" onClick={() => onOpenTab(b.tab)}>
          <i style={{ background: b.color }} /><b className="ellipsis">{b.name}</b><span className="gp-dim ellipsis">{b.detail}</span>
        </button>
      ))}
      {game.modProblems > 0 && <div className="gp-callout"><Glyph code="E7BA" size={14} /> {f("gpModProblems", game.modProblems)}</div>}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button className="btn small" onClick={() => onOpenTab("mods")}><Glyph code="E710" size={11} /> {t("dashAddMod")}</button>
        <button className="link" onClick={() => onOpenTab("mods")}>{t("dashModsTab")}</button>
      </div>
    </>
  );
}

function TonePill({ text, tone }: { text: string; tone: string }) {
  return <span className="tone-pill" style={{ background: `color-mix(in srgb, var(--${tone === "accent" ? "accent" : tone}) 25%, transparent)` }}>{text}</span>;
}

function ControllersCard({ c }: { c: Controllers }) {
  return (
    <>
      {c.rows.map((r) => (
        <div key={r.name} className="tone-row">
          <span className="row" style={{ gap: 8 }}><span style={{ opacity: 0.85, display: "inline-flex" }}><StoreMark store={r.logo === "ps" ? "PlayStation" : "Xbox"} size={14} /></span>{r.name}</span>
          <TonePill text={r.value} tone={r.tone} />
        </div>
      ))}
      <div className="group-header dash-cap">{t("dashDsFeatures")}</div>
      {c.features.map((r) => (
        <div key={r.name} className="tone-row" title={r.note ?? undefined}><span>{r.name}</span><TonePill text={r.value} tone={r.tone} /></div>
      ))}
      {c.noWiki && <div className="muted">{c.noWiki}</div>}
    </>
  );
}

function WikisCard({ data, onOpenTab }: { data: WikiPreview | null | undefined; onOpenTab: (id: string) => void }) {
  if (data === undefined) return <Loading />;
  if (!data) return null;
  return (
    <div className="dash-wikis">
      <div className="dash-wiki-col">
        <div className="dash-wiki-head">
          <span className="dash-badge" style={{ width: 24, height: 24, color: "#22B8B0" }}><Glyph code="E736" size={16} /></span>
          <b className="grow">{t("dashWikisOpti")}</b>
          <button className="link" onClick={() => onOpenTab("opti/wiki")}>{t("open")} <Glyph code="E76C" size={10} /></button>
        </div>
        {data.opti ? (
          <>
            {data.opti.facts && <div className="muted small">{data.opti.facts}</div>}
            {data.opti.chips.length > 0 && <div className="row wrap" style={{ gap: 5 }}>{data.opti.chips.map((c, i) => <TechTag key={i} text={c.text} frameGen={c.fg} font={11} padX={6} />)}</div>}
            {data.opti.note && <div className={"dash-wiki-note " + (data.opti.tone ?? "accent")}>{data.opti.note}</div>}
          </>
        ) : <div className="muted small">{t("dashWikisNoOpti")}</div>}
      </div>
      <div className="dash-wiki-col">
        <div className="dash-wiki-head">
          <span className="dash-badge" style={{ width: 24, height: 24, color: "#3D9BFF" }}><Glyph code="E774" size={16} /></span>
          <b className="grow">{t("dashWikisPcgw")}</b>
          <button className="link" onClick={() => onOpenTab("pcgw")}>{t("open")} <Glyph code="E76C" size={10} /></button>
        </div>
        {data.pcgw ? (
          <>
            {data.pcgw.chips.length > 0 && <div className="row wrap" style={{ gap: 5 }}>{data.pcgw.chips.map((c, i) => <TechTag key={i} text={c.text} frameGen={c.fg} font={11} padX={6} />)}</div>}
            {data.pcgw.counts && <div className="muted small">{data.pcgw.counts}</div>}
            {data.pcgw.note && <div className={"dash-wiki-note " + (data.pcgw.tone ?? "good")}>{data.pcgw.note}</div>}
          </>
        ) : <div className="muted small">{t("dashWikisNoPcgw")}</div>}
      </div>
    </div>
  );
}

function LangMark({ state }: { state: string }) {
  if (state === "true") return <Glyph code="E73E" size={12} style={{ color: "var(--good)" }} />;
  if (state === "false") return <Glyph code="E711" size={12} style={{ color: "var(--text3)", opacity: 0.55 }} />;
  if (state === "limited") return <Glyph code="E7BA" size={12} style={{ color: "var(--partial)" }} />;
  return <span style={{ opacity: 0.35 }}>·</span>;
}

function LanguagesCard({ data }: { data: LanguagesData }) {
  const [more, setMore] = useState(false);
  const shown = more ? data.rows : data.rows.slice(0, 10);
  return (
    <>
      <div className="muted small">{data.summary}</div>
      <div className="dash-lang-table">
        <div className="dash-lang-row head group-header">
          <span />
          <span>{t("dashLangUi")}</span>
          <span>{t("dashLangAudio")}</span>
          <span>{t("dashLangSubs")}</span>
        </div>
        {shown.map((r) => (
          <div key={r.name} className={"dash-lang-row" + (r.yours ? " yours" : "")} title={r.notes || undefined}>
            <span className="dash-lang-name ellipsis">
              {r.name}
              {r.yours && <b className="dash-lang-badge">{t("dashLangYours")}</b>}
            </span>
            <span className="dash-lang-cell"><LangMark state={r.ui} /></span>
            <span className="dash-lang-cell"><LangMark state={r.audio} /></span>
            <span className="dash-lang-cell"><LangMark state={r.subs} /></span>
          </div>
        ))}
      </div>
      {data.rows.length > 10 && (
        <div><button className="link" onClick={() => setMore(!more)}>{more ? t("dashLangShowLess") : t("dashLangShowMore")}</button></div>
      )}
    </>
  );
}

// ---------- the page ----------

export const Dashboard = memo(function Dashboard({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  const dashAt = useStore((s) => s.dashAt);
  const [cards, setCards] = useState<DashCard[] | null>(dashCache);
  useEffect(() => { call<{ cards: DashCard[] }>("game.dash").then((r) => { dashCache = r.cards; setCards(r.cards); }).catch(() => {}); }, [game.id, dashAt]);
  const about = useSection<About>(game.id, "about");
  const media = useSection<Media>(game.id, "media");
  const events = useSection<Events>(game.id, "events");
  const wikis = useSection<WikiPreview>(game.id, "wikis");
  const langs = useSection<LanguagesData>(game.id, "languages");
  const reqs = useSection<Reqs>(game.id, "requirements");
  const reviews = useSection<Reviews>(game.id, "reviews");
  const scores = useSection<ScoresData>(game.id, "scores");
  const hltb = useSection<Hltb>(game.id, "hltb");
  const ctrl = useSection<Controllers>(game.id, "controllers");
  const [more, setMore] = useState(false);
  const [newsFilter, setNewsFilter] = useState<"all" | "updates" | "news">("all");
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => { setMore(false); setHistoryOpen(false); }, [game.id]);
  if (!cards) return <Loading />;

  const part = (c: DashCard): ReactNode => {
    switch (c.id) {
      case "media":
        if (media === undefined) return <Part key={c.id} card={c}><div className="dash-stage skeleton" /></Part>;
        return media && (media.shots.length > 0 || media.movies.length > 0) ? <Part key={c.id} card={c}><MediaViewer media={media} /></Part> : null;
      case "spotlight":
        return events?.spotlight ? <Part key={c.id} card={c} wash={KIND_TINT[events.spotlight.kind]}><Spotlight spot={events.spotlight} /></Part> : null;
      case "news": {
        if (events === undefined) return <Part key={c.id} card={c}><Loading /></Part>;
        if (!events || events.items.length === 0) return null;
        const updateList = events.updates ?? [];
        const updateCount = updateList.length > 0 ? updateList.length : (events.items.filter((x) => x.update).length || events.items.length);
        return (
          <Part
            key={c.id}
            card={c}
            extra={
              <div className="dash-news-controls">
                <div className="dash-tabs" role="tablist">
                  {(["all", "updates", "news"] as const).map((k) => (
                    <button key={k} role="tab" aria-selected={newsFilter === k} className={"dash-tab" + (newsFilter === k ? " on" : "")} onClick={() => setNewsFilter(k)}>
                      {k === "all" ? t("dashAll") : k === "updates" ? t("dashUpdates") : t("gpNews")}
                    </button>
                  ))}
                </div>
                {(updateList.length > 0 || events.history) && (
                  <button
                    className="dash-history-pill"
                    title={f("gpVersionHistoryTip", updateCount)}
                    onClick={() => (updateList.length > 0 ? setHistoryOpen(true) : open(events.history))}
                  >
                    <Glyph code="E81C" size={12} />
                    <span>{t("gpVersionHistory")}</span>
                    <span className="dash-history-count">{updateCount}</span>
                  </button>
                )}
              </div>
            }
          >
            <NewsList events={events} filter={newsFilter} />
          </Part>
        );
      }
      case "about": {
        if (!about || !(about.short || about.lines.length > 0)) return null;
        return (
          <Part key={c.id} card={c} extra={about.storeUrl ? <button className="btn small" onClick={() => open(about.storeUrl)}>Steam store page <Glyph code="E8A7" size={11} /></button> : null}>
            <div className="dash-about">
              {about.short && <p className="gp-rich selectable" style={{ marginBottom: about.lines.length > 0 ? 10 : 0 }}>{about.short}</p>}
              {about.lines.length > 0 && (
                <>
                  <div className={"gp-more" + (more ? " open" : "")}><Rich lines={about.lines} /></div>
                  <div style={{ marginTop: 10 }}><button className="link" onClick={() => setMore(!more)}>{more ? t("showFewer") : t("gpReadMore")}</button></div>
                </>
              )}
            </div>
          </Part>
        );
      }
      case "wikis":
        return wikis === undefined || wikis?.opti || wikis?.pcgw ? <Part key={c.id} card={c}><WikisCard data={wikis} onOpenTab={onOpenTab} /></Part> : null;
      case "requirements": {
        const hasReqs = !!reqs && (reqs.min.length > 0 || reqs.rec.length > 0);
        const hasRun = !!about?.runCheck;
        if (!hasReqs && !hasRun) return null;
        return (
          <Part key={c.id} card={c}>
            <RequirementsCard reqs={reqs} runCheck={about?.runCheck} />
          </Part>
        );
      }
      case "reviews":
        return reviews ? (
          <Part key={c.id} card={c} extra={<button className="link" onClick={() => open(reviews.url)}>{t("gpOpenReviews")}</button>}>
            <ReviewsSection gameId={game.id} reviews={reviews} />
          </Part>
        ) : null;
      case "achievements":
        return game.ach ? <Part key={c.id} card={c}><AchievementsCard game={game} onOpenTab={onOpenTab} /></Part> : null;
      case "activity":
        return <Part key={c.id} card={c}><ActivityCard game={game} /></Part>;
      case "mods":
        return game.notInstalled ? null : <Part key={c.id} card={c}><ModsCard game={game} onOpenTab={onOpenTab} /></Part>;
      case "controllers":
        return ctrl ? <Part key={c.id} card={c} extra={ctrl.steamInput ? <button className="btn small" onClick={() => open(ctrl.steamInput)}>Steam Input <Glyph code="E8A7" size={11} /></button> : null}><ControllersCard c={ctrl} /></Part> : null;
      case "time":
        return hltb && (hltb.main > 0 || hltb.extra > 0 || hltb.complete > 0) ? (
          <Part key={c.id} card={c}>
            <div className="col" style={{ gap: 8 }}>
              {([
                [t("gpMainStory"), hltb.main, "#22B8B0"],
                [t("gpMainExtra"), hltb.extra, "#5FA8FF"],
                [t("gpCompletionist"), hltb.complete, "#F2B82E"],
              ] as const).map(([label, h, tint]) => h > 0 ? (
                <div key={label} className="hltb-tile" style={{ background: `linear-gradient(90deg, ${hexA(tint, 0.08)}, ${hexA(tint, 0.22)})` }}>
                  <span className="hltb-lbl">{label}</span>
                  <span className="hltb-val" style={{ color: tint }}>{hours(h)}</span>
                </div>
              ) : null)}
            </div>
            {hltb.foot && <div className="muted small">{hltb.foot}</div>}
            {hltb.url && (
              <div><button className="btn small" onClick={() => open(hltb.url)}>{t("dashOpenHltb")}</button></div>
            )}
          </Part>
        ) : null;
      case "game": {
        const meta = scores?.metascore ?? about?.metacritic ?? null;
        const userScore = scores?.userScore ?? null;
        const hasSteam = !!reviews && (reviews.up + reviews.down) >= 10;
        if (!hasSteam && meta == null && userScore == null) return null;
        const steamPct = reviews ? Math.round(reviews.share * 100) : 0;
        const steamColor = scoreColor(steamPct);
        return (
          <Part key={c.id} card={c}>
            <div className="col" style={{ gap: 8 }}>
              {hasSteam && reviews && (
                <button
                  type="button"
                  className="score-box wide"
                  style={{ background: `linear-gradient(90deg, ${hexA(steamColor, 0.16)}, ${hexA(steamColor, 0.04)})` }}
                  onClick={() => open(reviews.url)}
                >
                  <span className="score-badge" style={{ background: steamColor }}>{steamPct}%</span>
                  <span className="col grow min-0" style={{ gap: 1, textAlign: "left" }}>
                    <span className="score-k">STEAM</span>
                    <b className="score-v" style={{ color: steamColor }}>{reviews.label}</b>
                    <span className="muted small ellipsis">{reviews.recentLabel ? f("dashLately", reviews.recentLabel) : `${(reviews.up + reviews.down).toLocaleString()} reviews`}</span>
                  </span>
                </button>
              )}
              {(meta != null || userScore != null) && (
                <div className={"score-grid" + (meta != null && userScore != null ? " two" : "")}>
                  {meta != null && (
                    <button
                      type="button"
                      className="score-box"
                      style={{ background: `linear-gradient(135deg, ${hexA(scoreColor(meta), 0.16)}, ${hexA(scoreColor(meta), 0.04)})` }}
                      onClick={() => open(scores?.url)}
                    >
                      <span className="score-badge" style={{ background: scoreColor(meta) }}>{meta}</span>
                      <span className="col grow min-0" style={{ gap: 1, textAlign: "left" }}>
                        <span className="score-k">{t("dashMetascore").toUpperCase()}</span>
                        <b className="score-v ellipsis" style={{ color: scoreColor(meta) }}>{scores?.criticVerdict ?? "Critics"}</b>
                        <span className="muted small ellipsis">{scores?.criticReviews ?? "Metacritic"}</span>
                      </span>
                    </button>
                  )}
                  {userScore != null && (
                    <button
                      type="button"
                      className="score-box"
                      style={{ background: `linear-gradient(135deg, ${hexA(scoreColor(Math.round(userScore * 10)), 0.16)}, ${hexA(scoreColor(Math.round(userScore * 10)), 0.04)})` }}
                      onClick={() => open(scores?.url)}
                    >
                      <span className="score-badge round" style={{ background: scoreColor(Math.round(userScore * 10)) }}>{userScore.toFixed(1)}</span>
                      <span className="col grow min-0" style={{ gap: 1, textAlign: "left" }}>
                        <span className="score-k">{t("dashUserScore").toUpperCase()}</span>
                        <b className="score-v ellipsis" style={{ color: scoreColor(Math.round(userScore * 10)) }}>{t("dashPlayers")}</b>
                        {scores?.userRatings && <span className="muted small ellipsis">{scores.userRatings}</span>}
                      </span>
                    </button>
                  )}
                </div>
              )}
              {scores?.notes && <div className="muted small">{scores.notes}</div>}
            </div>
          </Part>
        );
      }
      case "runcheck":
        return null;
      case "details":
        return about && (about.developers || about.publishers || about.genres || about.release || about.website || about.deck || about.features?.length) ? (
          <Part key={c.id} card={c}>
            <div className="dash-details">
              {about.developers && <div className="dash-detail-row"><span className="dash-detail-k">{t("gpDeveloper").toUpperCase()}</span><span className="dash-detail-v selectable">{about.developers}</span></div>}
              {about.publishers && <div className="dash-detail-row"><span className="dash-detail-k">{t("gpPublisher").toUpperCase()}</span><span className="dash-detail-v selectable">{about.publishers}</span></div>}
              {about.release && <div className="dash-detail-row"><span className="dash-detail-k">{t("gpReleased").toUpperCase()}</span><span className="dash-detail-v selectable">{about.release}</span></div>}
              {about.genres && (
                <div className="dash-detail-row">
                  <span className="dash-detail-k">{t("gpGenres").toUpperCase()}</span>
                  <div className="row wrap" style={{ gap: 5 }}>
                    {about.genres.split(",").map((g) => g.trim()).filter(Boolean).map((g) => (
                      <span key={g} className="au-fact neutral">{g}</span>
                    ))}
                  </div>
                </div>
              )}
              {about.deck !== undefined && about.appId && (
                <div className="dash-detail-row">
                  <span className="dash-detail-k">{tx("Steam Deck").toUpperCase()}</span>
                  <span className={"deck-pill " + (about.deck || "unknown")}>
                    <DeckMark />
                    {about.deckLabel}
                  </span>
                </div>
              )}
              {about.controller && <div className="dash-detail-row"><span className="dash-detail-k">{tx("Controller").toUpperCase()}</span><span className="dash-detail-v">{about.controller}</span></div>}
              {!!about.features?.length && (
                <div className="dash-detail-row">
                  <span className="dash-detail-k">{tx("Features").toUpperCase()}</span>
                  <div className="row wrap" style={{ gap: 5 }}>
                    {about.features.map((f) => (
                      <span key={f} className="au-fact neutral">{f}</span>
                    ))}
                  </div>
                </div>
              )}
              {!!about.languages && <div className="dash-detail-row"><span className="dash-detail-k">{tx("Languages").toUpperCase()}</span><span className="dash-detail-v">{about.languages}</span></div>}
              {about.size && <div className="dash-detail-row"><span className="dash-detail-k">{tx("Size on disk").toUpperCase()}</span><span className="dash-detail-v">{about.size}</span></div>}
              {about.folder && (
                <div className="dash-detail-row">
                  <span className="dash-detail-k">{tx("Folder").toUpperCase()}</span>
                  <button type="button" className="link dash-url ellipsis" title={about.folder} onClick={() => fire("game.folder", { kind: "install" })}>
                    {about.folder}
                  </button>
                </div>
              )}
              {about.website && (
                <div className="dash-detail-row">
                  <span className="dash-detail-k">{t("gpWebsite").toUpperCase()}</span>
                  <button
                    type="button"
                    className="link dash-url ellipsis"
                    title={about.website}
                    onClick={() => open(about.website)}
                  >
                    {about.website.replace(/^https?:\/\/(www\.)?/, "")}
                  </button>
                </div>
              )}
            </div>
          </Part>
        ) : null;
      case "languages":
        return langs && langs.rows.length > 0 ? <Part key={c.id} card={c}><LanguagesCard data={langs} /></Part> : null;
      default:
        return null;
    }
  };

  return (
    <>
      <div className="dash">
        <div className="dash-main">{cards.filter((c) => c.wide).map(part)}</div>
        <div className="dash-side">
          <LastSessionPanel sidebar gameId={game.id} data={game.postGame} onOpenAch={() => onOpenTab("ach")} />
          {cards.filter((c) => !c.wide).map(part)}
        </div>
        <VersionHistoryModal
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          updates={events?.updates ?? []}
          installed={events?.installed}
          steamDbUrl={events?.history}
          feed={(events?.items ?? []).filter((e): e is Ev & { gid: string } => !!e.gid).map((e) => ({ gid: e.gid, title: e.title }))}
        />
      </div>
    </>
  );
});
