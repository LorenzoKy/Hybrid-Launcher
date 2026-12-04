// The game page's Home tab (Overview) in the shadcn/ui style: the same sections and data as pages/game/Dashboard.tsx (the app's
// game.dash / game.section / game.achievements / game.activity calls), drawn with shadcn Card, Button, Tabs and Tailwind classes.
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { call, fire, useStore } from "../bridge";
import { LastSessionPanel } from "../components/PostGameSummary";
import { ReviewsSection } from "../components/ReviewsSection";
import { RequirementsCard } from "../components/RequirementsCard";
import { Glyph, PlatinumTrophy, StoreMark, Trophy } from "../icons";
import { TechTag } from "../components/bits";
import { f, t } from "../strings";
import type { GameState } from "../types";
import { hours, Loading, open, Rich, useSection, type About, type Hltb, type Media, type Reqs, type Reviews } from "../pages/game/tabs";
import { Button, Card, Tabs, TabsList, TabsTrigger, cn } from "./ui";
import { PostReaderHost, readPost } from "./PostReader";
import { VersionHistoryModal, type HistoryUpdateItem, type InstalledBuildInfo } from "./VersionHistory";

interface DashCard { id: string; wide: boolean; name: string; open: boolean }
interface WikiChip { text: string; fg: boolean }
interface WikiPreview { opti: { facts: string; chips: WikiChip[]; note: string | null; tone: string | null } | null; pcgw: { counts: string; chips: WikiChip[]; note: string | null; tone: string | null } | null }
interface LangRow { name: string; yours: boolean; ui: string; audio: string; subs: string; notes: string }
interface LanguagesData { summary: string; rows: LangRow[] }
interface Ev { gid: string; title: string; url: string; kind: string; kindName: string; update: boolean; day: string; summary: string; image: string | null; build: string | null; buildUrl: string | null; version: string | null; outline: { heading: string; first: string }[]; points: string[] }
interface Events { items: Ev[]; spotlight: Ev | null; updates?: HistoryUpdateItem[]; installed?: InstalledBuildInfo | null; history: string | null }
interface ToneRow { name: string; value: string; tone: string; note: string | null; logo: string | null }
interface Controllers { rows: ToneRow[]; features: ToneRow[]; steamInput: string | null; noWiki: string | null }
interface Ach { key: string; name: string; desc: string; unlocked: boolean; icon: string | null; when: string | null; percent: number | null; points: number | null; tier: string }
interface Act { day: string; kind: string; title: string; detail: string | null; picture: string | null; time: string }
interface ScoresData { metascore: number | null; criticVerdict: string; criticReviews: string; userScore: number | null; userRatings: string | null; url: string; notes: string | null }

const scoreColor = (n: number) => (n >= 75 ? "#00CE7A" : n >= 50 ? "#FFBD3F" : "#FF6874");
const TINT: Record<string, string> = {
  spotlight: "#F07F2A", news: "#3D9BFF", activity: "#22B8B0", achievements: "#F2B82E", mods: "#E05CB8", media: "#E5484D",
  about: "#E05CB8", details: "#9A7CFF", controllers: "#3D9BFF", wikis: "#22B8B0", requirements: "#F07F2A", languages: "#22B8B0",
  reviews: "#3D9BFF", game: "#8B94A8", time: "#3FC26A",
};
const GLYPH: Record<string, string> = { media: "E714", spotlight: "E735", news: "E789", about: "E946", requirements: "E7F4", reviews: "E90A", activity: "E81C", mods: "E74C", controllers: "E7FC", time: "E916" };
const KIND_TINT: Record<string, string> = { MajorUpdate: "#F07F2A", Update: "#3D9BFF", SmallUpdate: "#22B8B0", Event: "#E05CB8", News: "#8B94A8" };
const hexA = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

const cap = "text-f11 font-semibold uppercase tracking-[0.08em] text-[var(--text3)]";
const dim = "text-[var(--text3)]";
const linkCls = "text-f14 text-[var(--accentText)] hover:underline";

let dashCache: DashCard[] | null = null;

function Tile({ glyph, tint, size }: { glyph: string; tint: string; size: number }) {
  return <span className="inline-flex items-center justify-center" style={{ width: size, height: size, color: `color-mix(in srgb, ${tint} 82%, white)` }}><Glyph code={glyph} size={Math.round(size * 0.68)} /></span>;
}

/** A part of the page: a flat section with a hairline in its colour (the wide ones), or a card washed in it (the side ones). */
function Part({ card, title, extra, children, wash, onToggle }: { card: DashCard; title?: string; extra?: ReactNode; children: ReactNode; wash?: string; onToggle?: (open: boolean) => void }) {
  const [isOpen, setOpen] = useState(card.open);
  useEffect(() => { setOpen(card.open); }, [card.open]);
  const flat = card.wide && card.id !== "spotlight";
  const media = card.id === "media";
  const untitled = media || card.id === "about" || card.id === "wikis";
  const tint = TINT[card.id] ?? "#3FC26A";
  const toggle = () => { const next = !isOpen; setOpen(next); card.open = next; onToggle?.(next); fire("game.dashFold", { id: card.id, open: next }); };
  const head = (
    <div className={cn("flex min-h-8 items-center gap-2.5 cursor-pointer rounded-md px-1 transition-colors hover:bg-white/[.04]", untitled && "min-h-6", media && "justify-end mx-auto w-full max-w-[min(860px,calc(54vh*16/9))]")} onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest("[data-extra]")) toggle(); }}>
      {!untitled && (card.id === "achievements" && !flat ? <Trophy size={24} /> : flat && GLYPH[card.id] ? <Tile glyph={GLYPH[card.id]} tint={tint} size={26} /> : null)}
      {!untitled && <span className={cn("grow truncate", flat ? "text-f20 font-semibold" : "text-f19 font-semibold")}>{title ?? card.name}</span>}
      {extra && <span data-extra className="flex items-center">{extra}</span>}
      <span className={cn("text-[var(--text3)] transition-[opacity,transform] duration-150", (media && !isOpen) ? "opacity-75" : "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100", isOpen && "rotate-180")} title={t("dashFold")}><Glyph code="E70D" size={11} /></span>
    </div>
  );
  const body = isOpen && <div className="flex flex-col gap-2">{children}</div>;
  if (flat)
    return (
      <section id={`sec-overview-${card.id}`} className={cn("group/card flex scroll-mt-[120px] flex-col", media ? "gap-1.5" : "gap-2.5")}>
        {!media && <div className="mb-0.5 h-px" style={{ background: `linear-gradient(90deg, ${tint}, var(--divider) 55%, transparent)` }} />}
        {head}{body}
      </section>
    );
  const top = card.id === "achievements" ? 0.12 : 0.08;
  const w = wash ?? tint;
  if (card.id === "spotlight") {
    return (
      <Card
        id={`sec-overview-${card.id}`}
        className="group/card flex scroll-mt-[120px] flex-col overflow-hidden rounded-[6px] border border-white/[0.09] p-0 shadow-[0_12px_28px_rgba(0,0,0,0.34)]"
        style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.032) 0%, rgba(12,15,22,0.28) 100%), var(--dashFill)" }}
      >
        <div
          className="flex cursor-pointer items-center justify-between px-4 py-[7px]"
          style={{
            background: "linear-gradient(90deg, color-mix(in srgb, var(--accent) 62%, #29364a) 0%, color-mix(in srgb, var(--accent) 28%, #222c3c) 46%, rgba(28, 35, 46, 0.72) 100%)",
            boxShadow: "inset 0 -1px 0 rgba(255,255,255,0.08)",
          }}
          onClick={toggle}
        >
          <span className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white/95">
            {title ?? card.name}
          </span>
          <span className={cn("text-white/75 opacity-0 transition-[opacity,transform] duration-150 group-hover/card:opacity-100 group-focus-within/card:opacity-100", isOpen && "rotate-180")} title={t("dashFold")}><Glyph code="E70D" size={11} /></span>
        </div>
        {isOpen && <div className="p-4">{children}</div>}
      </Card>
    );
  }
  return (
    <Card id={`sec-overview-${card.id}`} className="group/card flex scroll-mt-[120px] flex-col gap-2.5 rounded-[10px] border-0 p-4" style={{ background: `linear-gradient(150deg, ${hexA(w, top)} 0%, ${hexA(w, top * 0.55)} 52%, ${hexA(w, top * 0.22)} 100%), var(--dashFill)` }}>
      {head}{body}
    </Card>
  );
}

// ---------- main column ----------

function MediaLightbox({
  shots,
  index,
  onChange,
  onClose,
}: {
  shots: { thumb: string; full: string }[];
  index: number;
  onChange: (next: number) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      else if (e.key === "ArrowLeft" && shots.length > 1) { e.preventDefault(); onChange((index - 1 + shots.length) % shots.length); }
      else if (e.key === "ArrowRight" && shots.length > 1) { e.preventDefault(); onChange((index + 1) % shots.length); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, shots.length, onChange, onClose]);

  const shot = shots[index];
  if (!shot) return null;

  return (
    <div
      className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/80 p-6 backdrop-blur-md sm:p-10"
      role="dialog"
      aria-modal="true"
      aria-label={t("gpScreenshots")}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative flex max-h-[84vh] max-w-[min(88vw,1340px)] flex-col items-center gap-3 rounded-2xl border border-white/15 bg-[#12131a]/92 p-3 shadow-[0_28px_72px_rgba(0,0,0,0.72)]">
        <div className="relative flex max-h-[calc(84vh-68px)] w-full items-center justify-center overflow-hidden rounded-xl bg-black/40">
          <img
            src={shot.full}
            alt=""
            draggable={false}
            className="max-h-[calc(84vh-68px)] max-w-full rounded-xl object-contain select-none"
          />
          {shots.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous screenshot"
                onClick={() => onChange((index - 1 + shots.length) % shots.length)}
                className="absolute left-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition hover:bg-black/85"
              >
                <Glyph code="E76B" size={16} />
              </button>
              <button
                type="button"
                aria-label="Next screenshot"
                onClick={() => onChange((index + 1) % shots.length)}
                className="absolute right-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition hover:bg-black/85"
              >
                <Glyph code="E76C" size={16} />
              </button>
            </>
          )}
        </div>
        <div className="flex w-full items-center justify-between px-2 text-f13 text-white/75">
          <span>{t("gpScreenshots")}</span>
          <div className="flex items-center gap-3">
            <span>{index + 1} / {shots.length}</span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/10 px-3 py-1 text-f12_5 font-medium text-white transition hover:bg-white/20"
            >
              <Glyph code="E711" size={11} /> {t("close") || "Close"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MediaViewer({ media }: { media: Media }) {
  type Item = { kind: "movie"; thumb: string; hls: string | null; url: string; name: string } | { kind: "shot"; thumb: string; full: string; shotIdx: number };
  const items: Item[] = [
    ...media.movies.map((m) => ({ kind: "movie" as const, thumb: m.thumb, hls: m.hls ?? null, url: m.url, name: m.name })),
    ...media.shots.map((s, shotIdx) => ({ kind: "shot" as const, thumb: s.thumb, full: s.full, shotIdx })),
  ];
  const first = Math.max(0, items.findIndex((i) => i.kind === "shot"));
  const [at, setAt] = useState(first);
  const [playing, setPlaying] = useState(false);
  const [lightboxAt, setLightboxAt] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const cur = items[at];
  if (!cur) return null;
  const pick = (i: number) => { setAt(i); setPlaying(items[i].kind === "movie"); };
  return (
    <div className="flex flex-col gap-2">
      <div className="relative mx-auto aspect-video w-full max-w-[min(860px,calc(54vh*16/9))] overflow-hidden rounded-xl bg-black/25 shadow-[0_18px_40px_-22px_rgba(0,0,0,0.75)]">
        {cur.kind === "movie" && playing && cur.hls ? (
          <video
            className="ls-media-video h-full w-full object-cover"
            key={cur.hls}
            src={cur.hls}
            autoPlay
            controls
            playsInline
            onError={() => { setPlaying(false); open(cur.url); }}
          />
        ) : cur.kind === "shot" ? (
          <button
            type="button"
            className="group/shot relative block h-full w-full cursor-zoom-in overflow-hidden p-0 text-left"
            title={t("gpScreenshots")}
            onClick={() => setLightboxAt(cur.shotIdx)}
          >
            <img className="h-full w-full object-cover transition-transform duration-300 group-hover/shot:scale-[1.015]" key={cur.full} decoding="async" src={cur.full} alt="" draggable={false} />
            <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/60 px-2.5 py-1 text-f12 text-white opacity-0 backdrop-blur-md transition-opacity group-hover/shot:opacity-100">
              <Glyph code="E740" size={12} />
            </span>
          </button>
        ) : (
          <>
            <img className="h-full w-full object-cover" key={cur.thumb} decoding="async" src={cur.thumb} alt="" draggable={false} />
            <Button variant="glass" size="icon" className="absolute left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full" onClick={() => (cur.hls ? setPlaying(true) : open(cur.url))}><Glyph code="E768" size={28} /></Button>
          </>
        )}
      </div>
      <div className="relative mx-auto w-full max-w-[min(860px,calc(54vh*16/9))]">
        <div ref={strip} className="flex gap-2 overflow-x-auto px-1 py-1.5">
          {items.map((it, i) => (
            <button key={i} className={cn("relative h-[52px] w-[92px] shrink-0 overflow-hidden rounded-lg opacity-72 transition hover:opacity-100", i === at && "opacity-100 ring-2 ring-[var(--accent)]")} onClick={() => pick(i)} title={it.kind === "movie" ? it.name : undefined}>
              <img className="h-full w-full object-cover" decoding="async" loading="lazy" src={it.thumb} alt="" draggable={false} />
              {it.kind === "movie" && <span className="absolute inset-0 flex items-center justify-center bg-black/35"><Glyph code="E768" size={14} /></span>}
            </button>
          ))}
        </div>
        <Button variant="glass" size="icon" className="absolute right-0 top-3.5 size-8 rounded-full" onClick={() => strip.current?.scrollBy({ left: strip.current.clientWidth * 0.8, behavior: "smooth" })}><Glyph code="E76C" size={12} /></Button>
      </div>
      {lightboxAt !== null && media.shots.length > 0 && (
        <MediaLightbox
          shots={media.shots}
          index={lightboxAt}
          onChange={setLightboxAt}
          onClose={() => setLightboxAt(null)}
        />
      )}
    </div>
  );
}

/** The Spotlight modeled after Steam's "In evidenza": gradient top bar, 16:9 capsule beside uppercase metadata, crisp title & calm summary. */
function Spotlight({ spot, feed }: { spot: Ev; feed: Ev[] }) {
  const tint = KIND_TINT[spot.kind] ?? "#8B94A8";
  const major = spot.kind === "MajorUpdate";
  const read = (section?: string) => readPost(feed.map((e) => ({ gid: e.gid, title: e.title })), spot.gid, section);
  const tiles = spot.outline.slice(0, 6);
  return (
    <div className="flex flex-col gap-3.5 [container-type:inline-size]">
      <div className="grid cursor-pointer grid-cols-1 gap-4 [@container(min-width:640px)]:[grid-template-columns:minmax(0,304px)_minmax(0,1fr)] [@container(min-width:640px)]:gap-x-5" onClick={() => read()}>
        {spot.image && <img className="aspect-video w-full self-start rounded-[2px] border border-white/[0.08] bg-black/50 object-cover shadow-[0_6px_18px_rgba(0,0,0,0.48)]" decoding="async" src={spot.image} alt="" draggable={false} />}
        <div className="flex min-w-0 flex-col justify-start gap-1.5 pt-0.5 text-[var(--text)]">
          <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text3)]">
            <span>{spot.kindName}</span>
            <span>-</span>
            <span>{spot.day}</span>
          </div>
          <div className={cn("line-clamp-2 font-semibold text-white/95", major ? "text-f22 leading-[1.26]" : "text-f20 leading-[1.28]")}>{spot.title}</div>
          {spot.summary && <div className="mt-0.5 line-clamp-3 text-f14 leading-[21px] text-[var(--text2)]">{spot.summary}</div>}
          <div className="mt-2 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
            <button className="rounded-[5px] border border-white/[0.10] bg-white/[.08] px-3 py-1.5 text-f13 font-semibold text-[var(--text)] transition-colors hover:bg-white/[.15]" onClick={() => read()}>{spot.update ? t("dashReadNotes") : t("dashReadPost")}</button>
            {spot.buildUrl && <button className="inline-flex items-center gap-1.5 rounded-[5px] border border-white/[0.08] bg-white/[.04] px-3 py-1.5 text-f13 font-normal text-[var(--text2)] transition-colors hover:bg-white/[.11] hover:text-[var(--text)]" onClick={() => open(spot.buildUrl)}>{f("dashBuild", spot.build ?? "")}<Glyph code="E8A7" size={11} /></button>}
          </div>
        </div>
      </div>
      {tiles.length > 0 ? (
        <>
          <div className="mt-1 text-f12 font-semibold tracking-[0.05em] text-[var(--text2)]">{t("dashWhatChanges")}</div>
          <div className="grid grid-cols-2 gap-2 [@container(min-width:760px)]:grid-cols-3">
            {tiles.map((o) => (
              <button key={o.heading} className="flex min-w-0 flex-col gap-[3px] rounded-[8px] border border-[var(--rowStrokeSoft)] bg-white/[.045] px-3 pb-2.5 pt-[9px] text-left transition-colors hover:bg-white/[.085]" title={f("dashReadSection", o.heading)} onClick={() => read(o.heading)}>
                <b className="truncate text-f14_5 font-semibold">{o.heading}</b>
                <span className="line-clamp-2 text-f13_5 leading-5 opacity-75">{o.first}</span>
              </button>
            ))}
          </div>
        </>
      ) : spot.points.length > 0 ? (
        <div className="flex flex-col gap-[5px]">{spot.points.map((p) => <div key={p} className="flex gap-2.5 text-f14_5 leading-[22px] opacity-90"><i className="mt-[9px] size-1.5 shrink-0 rounded-full" style={{ background: tint }} /><span className="line-clamp-2">{p}</span></div>)}</div>
      ) : null}
    </div>
  );
}

function NewsList({ events, filter }: { events: Events; filter: "all" | "updates" | "news" }) {
  const [shown, setShown] = useState(4);
  const list = events.items.filter((e) => filter === "all" || e.update === (filter === "updates"));
  return (
    <div className="flex flex-col gap-2.5 [container-type:inline-size]">
      {list.length === 0 ? <div className={dim}>{t("dashNoPosts")}</div> : (
        <div className="grid grid-cols-1 gap-2.5 [@container(min-width:780px)]:grid-cols-2">
          {list.slice(0, shown).map((e) => {
            const bullets = e.points.length > 0 ? e.points.slice(0, 3) : e.outline.length > 0 ? e.outline.slice(0, 3).map((o) => o.heading) : [];
            const tint = KIND_TINT[e.kind] ?? "var(--accentText)";
            return (
              <button key={e.url} className="flex min-w-0 gap-3 rounded-lg bg-white/[.04] p-2.5 text-left transition-colors hover:bg-white/[.08]" onClick={() => readPost(events.items.map((x) => ({ gid: x.gid, title: x.title })), e.gid)}>
                {e.image && <img className="aspect-video w-32 shrink-0 self-start rounded-md object-cover" decoding="async" loading="lazy" src={e.image} alt="" draggable={false} />}
                <div className="min-w-0 grow">
                  <div className="flex items-center gap-2"><span className="text-f11 font-semibold tracking-wider" style={{ color: tint }}>{e.kindName.toUpperCase()}</span><span className={cn("text-f12", dim)}>{e.day}</span></div>
                  <div className="line-clamp-2 text-f14 font-semibold leading-snug">{e.title}</div>
                  {e.summary && <div className="mt-0.5 line-clamp-2 text-f12_5 text-[var(--text2)]">{e.summary}</div>}
                  {bullets.map((pt) => <div key={pt} className="flex items-center gap-1.5 text-f12 text-[var(--text2)]"><i className="size-1.5 shrink-0 rounded-full" style={{ background: tint }} /><span className="truncate">{pt}</span></div>)}
                  {bullets.length === 0 && e.version && <div className="flex items-center gap-1.5 text-f12"><i className="size-1.5 rounded-full" style={{ background: tint }} />{e.version}</div>}
                </div>
              </button>
            );
          })}
        </div>
      )}
      <div className="flex gap-4">
        {list.length > shown && <button className={linkCls} onClick={() => setShown(shown + 6)}>{f("dashShowMore", Math.min(6, list.length - shown))}</button>}
        {shown > 4 && list.length > 4 && <button className={linkCls} onClick={() => setShown(4)}>{t("showFewer")}</button>}
      </div>
    </div>
  );
}

// ---------- side column ----------

function Img({ src, fallback, className }: { src?: string | null; fallback: ReactNode; className?: string }) {
  const [dead, setDead] = useState(false);
  useEffect(() => setDead(false), [src]);
  if (!src || dead) return <>{fallback}</>;
  return <img className={className} decoding="async" loading="lazy" src={src} alt="" draggable={false} onError={() => setDead(true)} />;
}

const TIER_TINT: Record<string, string> = { Gold: "#F2B82E", Silver: "#B8C2D4", Bronze: "#D98B52", Platinum: "#8FD3F4" };

/** One achievement as a row: its picture, the name, the text and the date or how rare it is, on a flat lift of the card (WinUI's tile). */
function AchPreview({ a, when, rarity, big }: { a: Ach; when?: string | null; rarity?: boolean; big?: boolean }) {
  const tint = TIER_TINT[a.tier] ?? TIER_TINT.Gold;
  return (
    <div className="group flex items-center gap-3.5 rounded-xl bg-white/[.08] p-3 transition-colors hover:bg-white/[.12]" title={a.desc ? `${a.name}\n${a.desc}` : a.name}>
      <span className={cn("flex shrink-0 items-center justify-center transition-shadow group-hover:shadow-[0_0_14px_var(--t)]", big ? "size-16" : "size-14")} style={{ ["--t" as string]: hexA(tint, 0.5) }}><Img src={a.icon} className="size-full object-contain" fallback={<Trophy size={big ? 44 : 36} tier={a.tier} />} /></span>
      <div className="min-w-0 grow">
        <div className="truncate text-f15 font-semibold">{a.name}</div>
        {a.desc && <div className="line-clamp-2 text-f14 leading-snug">{a.desc}</div>}
        {rarity && a.percent != null ? (
          <div className="mt-1 flex items-center gap-1.5 text-f13 opacity-80"><Trophy size={14} tier={a.tier} />{f("dashOfPlayers", a.percent.toLocaleString(undefined, { maximumFractionDigits: 1 }))}</div>
        ) : when ? <div className="mt-1 text-f13 opacity-65">{when}</div> : null}
      </div>
    </div>
  );
}

const capSoft = "text-f12 font-semibold tracking-[0.05em] text-[var(--text2)]";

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
  const R = 35, C = 2 * Math.PI * R;
  return (
    <>
      <div className="flex items-center gap-4">
        <div className="relative size-[80px] shrink-0">
          <svg width={80} height={80} viewBox="0 0 80 80">
            <defs><linearGradient id="achring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFD86B" /><stop offset="1" stopColor="#E8962A" /></linearGradient></defs>
            <circle cx={40} cy={40} r={R} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={6} />
            <circle cx={40} cy={40} r={R} fill="none" stroke="url(#achring)" strokeWidth={6} strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} transform="rotate(-90 40 40)" />
          </svg>
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-f20 font-semibold leading-none tabular-nums">
            <span className="inline-flex items-baseline gap-[1px]">{Math.round(pct)}<small className="text-f12 font-semibold leading-none">%</small></span>
          </span>
        </div>
        <div className="min-w-0">
          <div className="text-f24 font-semibold leading-none">{got}<span className="text-f16 font-normal text-[var(--text2)]"> / {total}</span></div>
          <div className="mt-1 text-f14 text-[var(--text2)]">{got === total ? t("dashAllUnlocked") : f("dashLeft", total - got)}</div>
          {allPoints > 0 && <div className={cn("mt-0.5 text-f12_5", dim)}>{f("dashGamerscore", points, allPoints)}</div>}
          {game.ach.platinum && <div className={cn("mt-0.5 flex items-center gap-1.5 text-f13", dim)}><PlatinumTrophy size={15} />{t("dashPlatinum")}</div>}
        </div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${Math.max(pct, 1.5)}%`, background: "linear-gradient(90deg, #E8962A, #FFD86B)" }} /></div>
      {Object.keys(tiers).length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {["Platinum", "Gold", "Silver", "Bronze"].filter((k) => tiers[k]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5 rounded-lg bg-white/[.09] px-2.5 py-1 text-f13" title={k === "Gold" ? t("dashTierGold") : k === "Silver" ? t("dashTierSilver") : k === "Bronze" ? t("dashTierBronze") : t("dashPlatinum")}><Trophy size={15} tier={k} />{tiers[k]}</span>
          ))}
        </div>
      )}
      {un.length > 0 && (
        <>
          <div className={cn(capSoft, "mt-0.5")}>{t("dashLatest")}</div>
          <AchPreview a={un[0]} when={un[0].when} />
          {before.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-0.5">
              {before.slice(0, shown).map((a) => (
                <span key={a.key} className="flex size-12 cursor-default items-center justify-center" title={`${a.name}\n${a.desc}`}><Img src={a.icon} className="size-full object-contain" fallback={<Trophy size={28} tier={a.tier} />} /></span>
              ))}
              {before.length > shown && <button className="flex h-9 items-center justify-center rounded-lg bg-white/[.09] px-3.5 text-f14 transition-colors hover:bg-white/[.16]" onClick={() => onOpenTab("ach")} title={t("dashAllAch")}>+{before.length - shown}</button>}
            </div>
          )}
        </>
      )}
      {rare && (<><div className={cn(capSoft, "mt-0.5")}>{t("dashRarest")}</div><AchPreview a={rare} rarity /></>)}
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
      {data.elsewhere && <div className={dim}>{data.elsewhere}</div>}
      {data.items.length === 0 ? <div className={dim}>{t("dashActivityEmpty")}</div> : data.items.slice(0, shown).map((e, i) => {
        const head = e.day !== day ? (day = e.day) : null;
        return (
          <div key={i} className="flex flex-col gap-1.5">
            {head && <div className={cap}>{head}</div>}
            <div className="flex items-center gap-2.5">
              <Img src={e.picture} className={e.kind === "ach" ? "size-9 shrink-0 object-contain" : "size-9 shrink-0 rounded-md object-cover"} fallback={e.kind === "ach" ? <span className="flex size-9 items-center justify-center"><Trophy size={18} /></span> : <Tile glyph="E7FC" tint="#3FC26A" size={26} />} />
              <div className="min-w-0 grow"><div className="truncate font-medium">{e.title}</div>{e.detail && <div className={cn("truncate text-f12", dim)}>{e.detail}</div>}</div>
              <span className={cn("text-f12", dim)}>{e.time}</span>
            </div>
          </div>
        );
      })}
      {data.items.length > shown && <button className={cn(linkCls, "self-start")} onClick={() => setShown(shown + 6)}>{f("dashShowMore", Math.min(6, data.items.length - shown))}</button>}
    </>
  );
}

function ModsCard({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  return (
    <>
      {game.badges.length === 0 ? <div className={dim}>{t("dashNoMods")}</div> : game.badges.map((b) => (
        <button key={b.name} className="flex items-center gap-2.5 rounded-lg bg-white/[.05] px-3 py-2 text-left hover:bg-white/10" onClick={() => onOpenTab(b.tab)}>
          <i className="size-2 rounded-full" style={{ background: b.color }} /><b className="truncate">{b.name}</b><span className={cn("truncate text-f14", dim)}>{b.detail}</span>
        </button>
      ))}
      {game.modProblems > 0 && <div className="flex items-center gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-f14 text-amber-300"><Glyph code="E7BA" size={14} /> {f("gpModProblems", game.modProblems)}</div>}
      <div className="flex items-center justify-between">
        <Button size="sm" variant="secondary" onClick={() => onOpenTab("mods")}><Glyph code="E710" size={11} />{t("dashAddMod")}</Button>
        <button className={linkCls} onClick={() => onOpenTab("mods")}>{t("dashModsTab")}</button>
      </div>
    </>
  );
}

const Pill = ({ text, tone }: { text: string; tone: string }) => <span className="rounded-full px-2.5 py-0.5 text-f12 font-semibold" style={{ background: `color-mix(in srgb, var(--${tone === "accent" ? "accent" : tone}) 25%, transparent)` }}>{text}</span>;

function ControllersCard({ c }: { c: Controllers }) {
  return (
    <>
      {c.rows.map((r) => (
        <div key={r.name} className="flex items-center justify-between"><span className="flex items-center gap-2"><StoreMark store={r.logo === "ps" ? "PlayStation" : "Xbox"} size={14} />{r.name}</span><Pill text={r.value} tone={r.tone} /></div>
      ))}
      <div className={cap}>{t("dashDsFeatures")}</div>
      {c.features.map((r) => <div key={r.name} className="flex items-center justify-between" title={r.note ?? undefined}><span>{r.name}</span><Pill text={r.value} tone={r.tone} /></div>)}
      {c.noWiki && <div className={dim}>{c.noWiki}</div>}
    </>
  );
}

function WikisCard({ data, onOpenTab }: { data: WikiPreview | null | undefined; onOpenTab: (id: string) => void }) {
  if (data === undefined) return <Loading />;
  if (!data) return null;
  const col = (glyph: string, tint: string, title: string, tab: string, chips: WikiChip[] | undefined, text: string | undefined, note: string | null | undefined, tone: string | null | undefined, none: string) => (
    <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl bg-white/[.04] p-3">
      <div className="flex items-center gap-2"><Tile glyph={glyph} tint={tint} size={24} /><b className="grow">{title}</b><button className={linkCls} onClick={() => onOpenTab(tab)}>{t("open")}</button></div>
      {chips ? (
        <>
          {text && <div className={cn("text-f14", dim)}>{text}</div>}
          {chips.length > 0 && <div className="flex flex-wrap gap-1.5">{chips.map((c, i) => <TechTag key={i} text={c.text} frameGen={c.fg} font={11} padX={6} />)}</div>}
          {note && <div className="rounded-md px-2.5 py-1.5 text-f14" style={{ background: `color-mix(in srgb, var(--${tone ?? "accent"}) 18%, transparent)` }}>{note}</div>}
        </>
      ) : <div className={cn("text-f14", dim)}>{none}</div>}
    </div>
  );
  return (
    <div className="flex gap-3 max-[900px]:flex-col">
      {col("E736", "#22B8B0", t("dashWikisOpti"), "opti/wiki", data.opti?.chips, data.opti?.facts, data.opti?.note, data.opti?.tone, t("dashWikisNoOpti"))}
      {col("E774", "#3D9BFF", t("dashWikisPcgw"), "pcgw", data.pcgw?.chips, data.pcgw?.counts, data.pcgw?.note, data.pcgw?.tone, t("dashWikisNoPcgw"))}
    </div>
  );
}

function LangMark({ state }: { state: string }) {
  if (state === "true") return <Glyph code="E73E" size={12} style={{ color: "var(--good)" }} />;
  if (state === "false") return <Glyph code="E711" size={12} style={{ color: "var(--text3)", opacity: 0.55 }} />;
  if (state === "limited") return <Glyph code="E7BA" size={12} style={{ color: "var(--partial)" }} />;
  return <span className="opacity-35">·</span>;
}

function LanguagesCard({ data }: { data: LanguagesData }) {
  const [more, setMore] = useState(false);
  const shown = more ? data.rows : data.rows.slice(0, 10);
  const row = "grid grid-cols-[1fr_44px_44px_44px] items-center gap-1 px-2 py-1 text-f14";
  return (
    <>
      <div className={cn("text-f14", dim)}>{data.summary}</div>
      <div className="flex flex-col">
        <div className={cn(row, cap)}><span /><span className="text-center">{t("dashLangUi")}</span><span className="text-center">{t("dashLangAudio")}</span><span className="text-center">{t("dashLangSubs")}</span></div>
        {shown.map((r) => (
          <div key={r.name} className={cn(row, "rounded-md", r.yours && "bg-white/[.07]")} title={r.notes || undefined}>
            <span className="truncate">{r.name}{r.yours && <b className="ml-2 rounded bg-[var(--accent)] px-1.5 text-f10 text-[var(--onAccent)]">{t("dashLangYours")}</b>}</span>
            {[r.ui, r.audio, r.subs].map((s, i) => <span key={i} className="flex justify-center"><LangMark state={s} /></span>)}
          </div>
        ))}
      </div>
      {data.rows.length > 10 && <div><button className={linkCls} onClick={() => setMore(!more)}>{more ? t("dashLangShowLess") : t("dashLangShowMore")}</button></div>}
    </>
  );
}

function ScoreBox({ color, badge, round, k, v, sub, onClick, wide }: { color: string; badge: string; round?: boolean; k: string; v: string; sub?: string; onClick: () => void; wide?: boolean }) {
  return (
    <button type="button" className="flex min-w-0 items-center gap-3 rounded-xl p-3 text-left hover:brightness-110" style={{ background: `linear-gradient(${wide ? "90deg" : "135deg"}, ${hexA(color, 0.16)}, ${hexA(color, 0.04)})` }} onClick={onClick}>
      <span className={cn("flex h-11 min-w-11 items-center justify-center px-1.5 text-f16 font-semibold text-black", round ? "rounded-full" : "rounded-lg")} style={{ background: color }}>{badge}</span>
      <span className="flex min-w-0 grow flex-col"><span className={cap}>{k}</span><b className="truncate" style={{ color }}>{v}</b>{sub && <span className={cn("truncate text-f12", dim)}>{sub}</span>}</span>
    </button>
  );
}

// ---------- the page ----------

export const ShadcnDashboard = memo(function ShadcnDashboard({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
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
        if (media === undefined) return <Part key={c.id} card={c}><div className="ls-media-slot"><div className="mx-auto aspect-video w-full max-w-[min(860px,calc(54vh*16/9))] animate-pulse rounded-xl bg-white/5" /></div></Part>;
        return media && (media.shots.length > 0 || media.movies.length > 0) ? <Part key={c.id} card={c}><div className="ls-media-slot"><MediaViewer media={media} /></div></Part> : null;
      case "spotlight":
        return events?.spotlight ? <Part key={c.id} card={c} wash={KIND_TINT[events.spotlight.kind]}><Spotlight spot={events.spotlight} feed={events.items} /></Part> : null;
      case "news": {
        if (events === undefined) return <Part key={c.id} card={c}><Loading /></Part>;
        if (!events || events.items.length === 0) return null;
        const updateList = events.updates ?? [];
        const updateCount = updateList.length > 0 ? updateList.length : (events.items.filter((x) => x.update).length || events.items.length);
        return (
          <Part key={c.id} card={c} extra={
            <div className="flex items-center gap-2.5">
              <Tabs value={newsFilter} onValueChange={(v) => setNewsFilter(v as typeof newsFilter)}>
                <TabsList>{(["all", "updates", "news"] as const).map((k) => <TabsTrigger key={k} value={k} className="h-7 rounded-md px-2.5 text-f12">{k === "all" ? t("dashAll") : k === "updates" ? t("dashUpdates") : t("gpNews")}</TabsTrigger>)}</TabsList>
              </Tabs>
              {(updateList.length > 0 || events.history) && (
                <button
                  type="button"
                  title={f("gpVersionHistoryTip", updateCount)}
                  onClick={() => (updateList.length > 0 ? setHistoryOpen(true) : open(events.history))}
                  className="inline-flex h-8 items-center gap-2 rounded-[8px] border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-3 text-f13 font-semibold text-[var(--text)] transition-colors hover:bg-[var(--accent)]/25"
                >
                  <Glyph code="E81C" size={14} style={{ color: "var(--accentText)" }} />
                  <span>{t("gpVersionHistory")}</span>
                  <span className="rounded-[8px] bg-[var(--accent)]/25 px-1.5 py-[1px] text-f12 font-semibold">{updateCount}</span>
                </button>
              )}
            </div>
          }>
            <NewsList events={events} filter={newsFilter} />
          </Part>
        );
      }
      case "about": {
        if (!about || !(about.short || about.lines.length > 0)) return null;
        return (
          <Part key={c.id} card={c} extra={about.storeUrl ? <Button size="sm" variant="secondary" onClick={() => open(about.storeUrl)}>Steam store page<Glyph code="E8A7" size={11} /></Button> : null}>
            <div className="flex flex-col gap-2">
              {about.short && <p className="m-0 select-text text-f14 leading-relaxed text-[var(--text2)]">{about.short}</p>}
              {about.lines.length > 0 && (
                <>
                  <div className={cn("relative overflow-hidden", !more && "max-h-[250px] [mask-image:linear-gradient(#000_72%,transparent)]")}><Rich lines={about.lines} /></div>
                  <div><button className={linkCls} onClick={() => setMore(!more)}>{more ? t("showFewer") : t("gpReadMore")}</button></div>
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
          <Part key={c.id} card={c} extra={<button className={linkCls} onClick={() => open(reviews.url)}>{t("gpOpenReviews")}</button>}>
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
        return ctrl ? <Part key={c.id} card={c} extra={ctrl.steamInput ? <Button size="sm" variant="secondary" onClick={() => open(ctrl.steamInput)}>Steam Input<Glyph code="E8A7" size={11} /></Button> : null}><ControllersCard c={ctrl} /></Part> : null;
      case "time":
        return hltb && (hltb.main > 0 || hltb.extra > 0 || hltb.complete > 0) ? (
          <Part key={c.id} card={c}>
            <div className="flex flex-col gap-2">
              {([[t("gpMainStory"), hltb.main, "#22B8B0"], [t("gpMainExtra"), hltb.extra, "#5FA8FF"], [t("gpCompletionist"), hltb.complete, "#F2B82E"]] as const).map(([label, h, tint]) => h > 0 ? (
                <div key={label} className="flex items-center justify-between rounded-lg px-3 py-2.5" style={{ background: `linear-gradient(90deg, ${hexA(tint, 0.08)}, ${hexA(tint, 0.22)})` }}>
                  <span className="text-f14">{label}</span><span className="text-f18 font-semibold" style={{ color: tint }}>{hours(h)}</span>
                </div>
              ) : null)}
            </div>
            {hltb.foot && <div className={cn("text-f14", dim)}>{hltb.foot}</div>}
            {hltb.url && <div><Button size="sm" variant="secondary" onClick={() => open(hltb.url)}>{t("dashOpenHltb")}</Button></div>}
          </Part>
        ) : null;
      case "game": {
        const meta = scores?.metascore ?? about?.metacritic ?? null;
        const userScore = scores?.userScore ?? null;
        const hasSteam = !!reviews && (reviews.up + reviews.down) >= 10;
        if (!hasSteam && meta == null && userScore == null) return null;
        const steamPct = reviews ? Math.round(reviews.share * 100) : 0;
        return (
          <Part key={c.id} card={c}>
            <div className="flex flex-col gap-2">
              {hasSteam && reviews && <ScoreBox wide color={scoreColor(steamPct)} badge={`${steamPct}%`} k="STEAM" v={reviews.label} sub={reviews.recentLabel ? f("dashLately", reviews.recentLabel) : `${(reviews.up + reviews.down).toLocaleString()} reviews`} onClick={() => open(reviews.url)} />}
              {(meta != null || userScore != null) && (
                <div className={cn("grid gap-2", meta != null && userScore != null ? "grid-cols-2" : "grid-cols-1")}>
                  {meta != null && <ScoreBox color={scoreColor(meta)} badge={String(meta)} k={t("dashMetascore").toUpperCase()} v={scores?.criticVerdict ?? "Critics"} sub={scores?.criticReviews ?? "Metacritic"} onClick={() => open(scores?.url)} />}
                  {userScore != null && <ScoreBox round color={scoreColor(Math.round(userScore * 10))} badge={userScore.toFixed(1)} k={t("dashUserScore").toUpperCase()} v={t("dashPlayers")} sub={scores?.userRatings ?? undefined} onClick={() => open(scores?.url)} />}
                </div>
              )}
              {scores?.notes && <div className={cn("text-f14", dim)}>{scores.notes}</div>}
            </div>
          </Part>
        );
      }
      case "runcheck":
        // Unified inside System requirements.
        return null;
      case "details":
        return about && (about.developers || about.publishers || about.genres || about.release || about.website) ? (
          <Part key={c.id} card={c}>
            <div className="flex flex-col gap-2.5">
              {([[t("gpDeveloper"), about.developers], [t("gpPublisher"), about.publishers], [t("gpReleased"), about.release]] as const).map(([k, v]) => v ? (
                <div key={k} className="flex flex-col gap-0.5"><span className={cap}>{k.toUpperCase()}</span><span className="select-text">{v}</span></div>
              ) : null)}
              {about.genres && (
                <div className="flex flex-col gap-1"><span className={cap}>{t("gpGenres").toUpperCase()}</span>
                  <div className="flex flex-wrap gap-1.5">{about.genres.split(",").map((g) => g.trim()).filter(Boolean).map((g) => <span key={g} className="rounded-md bg-white/[.08] px-2 py-0.5 text-f12">{g}</span>)}</div>
                </div>
              )}
              {about.website && <div className="flex flex-col gap-0.5"><span className={cap}>{t("gpWebsite").toUpperCase()}</span><button className={cn(linkCls, "truncate text-left")} title={about.website} onClick={() => open(about.website)}>{about.website.replace(/^https?:\/\/(www\.)?/, "")}</button></div>}
            </div>
          </Part>
        ) : null;
      case "languages":
        return langs && langs.rows.length > 0 ? <Part key={c.id} card={c}><LanguagesCard data={langs} /></Part> : null;
      default:
        return null;
    }
  };

  const wideCards = cards.filter((c) => c.wide);
  const mediaCard = wideCards[0]?.id === "media" ? wideCards[0] : null;
  const hasMedia = !!mediaCard && (media === undefined || (!!media && (media.shots.length > 0 || media.movies.length > 0)));
  const topMediaEl = hasMedia ? part(mediaCard) : null;
  const restWide = mediaCard && hasMedia ? wideCards.slice(1) : wideCards;

  return (
    <div className="ls-dash-wrap">
      <div className="sh-dash">
        <div className="sh-left-session">
          <LastSessionPanel floating gameId={game.id} data={game.postGame} onOpenAch={() => onOpenTab("ach")} />
        </div>
        {topMediaEl && <div className="sh-center-media">{topMediaEl}</div>}
        <div className="sh-main-flow">{restWide.map(part)}</div>
        <div className="sh-side">
          {cards.filter((c) => !c.wide).map(part)}
        </div>
        <VersionHistoryModal
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          updates={events?.updates ?? []}
          installed={events?.installed}
          steamDbUrl={events?.history}
          feed={(events?.items ?? []).map((e) => ({ gid: e.gid, title: e.title }))}
        />
        <PostReaderHost gameId={game.id} />
      </div>
    </div>
  );
});
