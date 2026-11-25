// A news post or patch notes read in the app, as DashboardView.ShowPost does it on WinUI: the picture, kind, date and build, the
// developers' summary, the sections as chips that jump to them, then the whole text (headings, the changes as a list, paragraphs,
// pictures, videos as links); Steam and SteamDB stay a click away, and the arrows walk the game's feed.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call } from "../bridge";
import { Glyph } from "../icons";
import { f, t } from "../strings";
import { open } from "../pages/game/tabs";
import { cn } from "./ui";

export interface PostRef { gid: string; title: string }
interface Block { k: "Heading" | "Paragraph" | "Item" | "Picture" | "Video"; t: string; l: number }
interface Post {
  gid: string; title: string; summary: string; excerpt: string; url: string; buildUrl: string | null; kind: string; kindName: string; update: boolean;
  when: string; image: string | null; build: string | null; mine: boolean; changes: number; minRead: number; yourCopy: string; yourTone: string;
  headings: string[]; blocks: Block[]; empty: string; feed?: PostRef[];
}

const KIND_TINT: Record<string, string> = { MajorUpdate: "#F07F2A", Update: "#3D9BFF", SmallUpdate: "#22B8B0", Event: "#E05CB8", News: "#8B94A8" };

/** WinUI's Contrast.On: dark ink on a bright fill, white on a deep one. */
function inkOn(hex: string) {
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) > 0.3 ? "#121216" : "#fff";
}

function lighten(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16), c = (v: number) => Math.round(v + (255 - v) * k);
  return `rgb(${c(n >> 16)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}

let show: ((s: { posts: PostRef[]; gid: string; section?: string }) => void) | null = null;
/** Opens the reader on a post of the list (the order of the News list is the order the arrows walk). */
export function readPost(posts: PostRef[], gid: string, section?: string) { show?.({ posts, gid, section }); }

/** Mounted once on the page: shows the reader when readPost asks for it. */
export function PostReaderHost({ gameId }: { gameId: string }) {
  const [s, setS] = useState<{ posts: PostRef[]; gid: string; section?: string } | null>(null);
  useEffect(() => { show = setS; return () => { if (show === setS) show = null; }; }, []);
  useEffect(() => setS(null), [gameId]);
  return s ? <Reader key="reader" posts={s.posts} start={s.gid} section={s.section} close={() => setS(null)} /> : null;
}

const cache = new Map<string, Post | null>();

function Reader({ posts, start, section, close }: { posts: PostRef[]; start: string; section?: string; close: () => void }) {
  const [gid, setGid] = useState(start);
  const [post, setPost] = useState<Post | null | undefined>(cache.get(start));
  const scroller = useRef<HTMLDivElement>(null);
  const marks = useRef(new Map<string, HTMLElement>());
  const list = post?.feed && post.feed.length > 0 ? post.feed : posts;
  const at = list.findIndex((p) => p.gid === gid);

  useEffect(() => {
    let alive = true;
    if (cache.has(gid)) setPost(cache.get(gid)); else setPost(undefined);
    if (!cache.has(gid))
      call<Post | null>("game.section", { section: "post:" + gid }).then((r) => { if (cache.size > 60) cache.clear(); cache.set(gid, r ?? null); if (alive) setPost(r ?? null); }).catch(() => alive && setPost(null));
    return () => { alive = false; };
  }, [gid]);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [gid, post]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  const jump = (h: string) => {
    const m = marks.current, el = m.get(h) ?? [...m.entries()].find(([k]) => k.toLowerCase().startsWith(h.toLowerCase()) || h.toLowerCase().startsWith(k.toLowerCase()))?.[1];
    if (el && scroller.current) scroller.current.scrollTo({ top: Math.max(0, el.offsetTop - scroller.current.offsetTop - 4), behavior: "smooth" });
  };
  useEffect(() => { if (post && section) window.setTimeout(() => jump(section), 80); }, [post]); // eslint-disable-line react-hooks/exhaustive-deps

  const tint = KIND_TINT[post?.kind ?? "News"] ?? "#8B94A8";
  const go = (i: number) => { if (list[i]) setGid(list[i].gid); };
  marks.current.clear();
  const arrow = "inline-flex min-h-[30px] min-w-[30px] items-center justify-center rounded-[7px] border-0 bg-[var(--control)] px-[9px] py-1.5 text-[var(--text)] transition-colors hover:bg-[var(--control2)] disabled:pointer-events-none disabled:opacity-35";
  const foot = "h-8 flex-1 rounded-[7px] border-0 bg-[var(--control)] text-f14 text-[var(--text)] transition-colors hover:bg-[var(--control2)]";
  return createPortal(
    <div className="sh-root fixed inset-0 z-[1100] flex items-center justify-center bg-black/55 p-5" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="flex max-h-full w-[clamp(468px,calc(100vw-112px),908px)] max-h-[calc(100vh-40px)] flex-col overflow-hidden rounded-[10px] border border-[var(--flyoutStrokeSoft)] bg-[var(--flyoutBg)] backdrop-blur-[22px] text-[var(--text)] shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
        {post === undefined ? <div className="grid h-64 place-items-center"><div className="spinner" /></div>
          : post === null ? <div className="p-8 text-center text-[var(--text2)]">{t("dashNoPosts")}</div> : (
          <div className="flex min-h-0 flex-col gap-2.5 overflow-hidden px-6 pt-6">
            <div className="flex gap-[18px]">
              {post.image && <img className="aspect-[214/120] w-[214px] shrink-0 self-start rounded-md object-cover max-[700px]:hidden" src={post.image} alt="" draggable={false} />}
              <div className="flex min-w-0 grow flex-col justify-center gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-[5px] px-2 pb-[3px] pt-0.5 text-f11 font-semibold uppercase tracking-[0.05em]" style={{ background: tint, color: inkOn(tint) }}>{post.kindName}</span>
                  <span className="grow text-f13_5 opacity-70">{post.when}</span>
                  {at >= 0 && list.length > 1 && (
                    <span className="flex items-center gap-1">
                      <span className="mr-1.5 text-f12 opacity-60">{f("dashPostOf", at + 1, list.length)}</span>
                      <button className={arrow} disabled={at <= 0} title={at > 0 ? f("dashPostNewer", list[at - 1].title) : t("dashPostNewest")} onClick={() => go(at - 1)}><Glyph code="E76B" size={12} /></button>
                      <button className={arrow} disabled={at >= list.length - 1} title={at < list.length - 1 ? f("dashPostOlder", list[at + 1].title) : t("dashPostOldest")} onClick={() => go(at + 1)}><Glyph code="E76C" size={12} /></button>
                    </span>
                  )}
                </div>
                <div className="select-text text-f23 font-semibold leading-[30px]">{post.title}</div>
                {post.summary && <div className="select-text text-f14_5 leading-6 opacity-85">{post.summary}</div>}
              </div>
            </div>
            {(post.build || post.changes > 0 || post.minRead > 0 || post.yourCopy) && (
              <div className="flex flex-wrap gap-1.5">
                {post.build && <Chip tone={post.mine ? "good" : ""}>{post.mine ? f("dashPostBuildMine", post.build) : f("dashPostBuild", post.build)}</Chip>}
                {post.changes > 0 && <Chip>{post.changes === 1 ? f("dashPostChange", post.changes) : f("dashPostChanges", post.changes)}</Chip>}
                {post.minRead > 0 && <Chip>{f("dashPostRead", post.minRead)}</Chip>}
                {post.yourCopy && <Chip tone={post.yourTone}>{post.yourCopy}</Chip>}
              </div>
            )}
            {post.headings.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {post.headings.map((h) => <button key={h} className="min-h-8 rounded-[4px] border-0 bg-[var(--control)] px-[11px] pb-[5px] pt-1 text-f13 text-[var(--text)] transition-colors hover:bg-[var(--control2)]" onClick={() => jump(h)}>{h}</button>)}
              </div>
            )}
            <div ref={scroller} className="relative -mr-3 min-h-0 flex-1 overflow-y-auto pb-3 pr-[10px] pt-1" style={{ minHeight: 120 }}>
              {post.blocks.length === 0 && <div className="select-text text-f15 leading-[26px]">{post.empty}</div>}
              <div className="flex flex-col gap-2.5">
                {post.blocks.map((b, i) => {
                  if (b.k === "Heading")
                    return (
                      <div key={i} ref={(el) => { if (el && !marks.current.has(b.t)) marks.current.set(b.t, el); }} className={cn("flex flex-col gap-[7px]", i > 0 && "mt-5", "mb-0.5")}>
                        <div className="text-f20 font-semibold leading-7" style={{ color: lighten(tint, 0.25) }}>{b.t}</div>
                        <div className="h-px" style={{ background: tint + "48" }} />
                      </div>
                    );
                  if (b.k === "Item")
                    return (
                      <div key={i} className="flex select-text gap-3 text-f15 leading-[25px] opacity-95" style={{ marginLeft: 6 + 24 * Math.min(b.l, 3) }}>
                        <i className="mt-[10px] size-1.5 shrink-0 rounded-full" style={{ background: b.l > 0 ? tint + "99" : tint }} /><span>{b.t}</span>
                      </div>
                    );
                  if (b.k === "Picture") return <img key={i} className="my-1 max-h-[460px] max-w-full self-start rounded-md object-contain" src={b.t} alt="" loading="lazy" draggable={false} />;
                  if (b.k === "Video")
                    return (
                      <button key={i} className="group relative my-1 h-[236px] w-[420px] max-w-full self-start overflow-hidden rounded-lg text-left" title={t("dashPostWatchTip")} onClick={() => open(`https://www.youtube.com/watch?v=${b.t}`)}>
                        <img className="size-full object-cover" src={`https://i.ytimg.com/vi/${b.t}/hqdefault.jpg`} alt="" draggable={false} />
                        <span className="absolute inset-0 grid place-items-center bg-black/35 transition-colors group-hover:bg-black/25"><Glyph code="E768" size={44} /></span>
                        <span className="absolute bottom-2 left-3 text-f13 font-semibold text-white">{t("dashPostWatch")}</span>
                      </button>
                    );
                  return <p key={i} className="m-0 select-text py-0.5 text-f15 leading-[26px] opacity-90">{b.t}</p>;
                })}
              </div>
            </div>
          </div>
        )}
        <div className="flex gap-2 border-t border-white/[.06] bg-black/25 px-6 pb-5 pt-6">
          <button className={foot} onClick={() => post && open(post.url)}>{t("dashPostSteam")}</button>
          {post?.buildUrl && <button className={foot} onClick={() => open(post.buildUrl!)}>{t("dashPostSteamDb")}</button>}
          <button className="h-8 flex-1 rounded-[4px] bg-[var(--accent)] text-f14 text-[var(--onAccent)] transition-[filter] hover:brightness-110 active:brightness-90" onClick={close}>{t("close")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: string }) {
  const c = tone === "good" ? "bg-[#2ea043]/25 text-[#8ee59d]" : tone === "partial" ? "bg-[#d29922]/25 text-[#f0c35c]" : "bg-black/35 text-white";
  return <span className={cn("rounded-[4px] px-2 py-[3px] text-f12 font-semibold", c)}>{children}</span>;
}
