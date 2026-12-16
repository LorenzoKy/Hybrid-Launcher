// Spike: the game page in the shadcn/ui style (Radix + Tailwind), drawn after the WinUI page: the banner with the badges and links,
// the tags, the launch bar (smoked glass over the foot of the banner), the tab row and the Home tab. Same state as the Game page;
// the colours are the app's own variables (--accent, --play, --text...), so the page's palette follows the game as before.
import { useEffect, useRef, useState } from "react";
import { fire, openCustomize, openMenu, openProps, useStore } from "../bridge";
import { GI } from "../components/LIcon";
import { Meter, TechTag, chipMetrics, groupTech } from "../components/bits";
import { Glyph, Heart, Path16, StoreMark, TabIcon, Trophy, downloadPath, playPath, stopPath } from "../icons";
import { f, t } from "../strings";
import type { GameState, GameTabInfo, SubTabInfo } from "../types";
import { Button, Tabs, TabsList, TabsTrigger, Tip, TooltipProvider, cn } from "../shadcn/ui";
import "../shadcn/shadcn.css";
import { ShadcnDashboard } from "../shadcn/Dashboard";
import { Achievements, LinksTab, NotesTab, PcgwTab, QuickTab } from "./game/tabs";
import { ShadcnAuto } from "../shadcn/Auto";
import { ModsTab } from "./game/Mods";
import { OptiTab } from "./game/Opti";
import { UltraTab } from "./game/Ultra";
import { QuickPanelIcon } from "./game/OptiIni";
import { BannerAmbient, HeroMedia, HeroMirror, isWebmUrl } from "../components/HeroMedia";
import { CloudBtn, HdrButton, Pop, barFlat } from "../shadcn/BarMenus";

export function GameShadcn({ active }: { active: boolean }) {
  const game = useStore((s) => s.game);
  const routeId = useStore((s) => s.routeId);
  const ref = useRef<HTMLDivElement>(null);
  const shown = !!game && game.id === routeId;
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; }, [routeId]);
  return (
    <div className={"page" + (active ? "" : " hidden")} ref={ref}>
      <TooltipProvider>
        <div className="sh-root min-h-full select-none" style={{ containerType: "inline-size", containerName: "gp" }}>
          {shown && game ? <Body key={game.id} game={game} scrollRef={ref} /> : <div className="center-pad"><div className="spinner" /></div>}
        </div>
      </TooltipProvider>
    </div>
  );
}

function Body({ game, scrollRef }: { game: GameState; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const [tab, setTab] = useState(game.tab);
  const [sec, setSec] = useState("");
  const jumpLockUntil = useRef(0);
  useEffect(() => setTab(game.tab), [game.tab]);
  const info = game.tabs.find((x) => x.id === tab) ?? game.tabs[0];
  const activeTabId = info?.id ?? tab;
  const subtabs: SubTabInfo[] = game.notInstalled ? [] : game.tabs.find((x) => x.id === activeTabId)?.subtabs ?? [];

  useEffect(() => { setSec(""); }, [game.id, activeTabId]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || subtabs.length === 0) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      if (performance.now() < jumpLockUntil.current) return;
      const scRect = scroller.getBoundingClientRect();
      const threshold = scRect.top + 148;
      const resolveEl = (id: string) => document.getElementById(`sec-${activeTabId}-${id}`) ?? document.getElementById(`${activeTabId}-${id}`);
      const visible = subtabs.filter((st) => resolveEl(st.id));
      if (visible.length === 0) return;
      let current = visible[0].id;
      for (const st of visible) {
        const el = resolveEl(st.id);
        if (el && el.getBoundingClientRect().top <= threshold) current = st.id;
      }
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 24) {
        current = visible[visible.length - 1].id;
      }
      setSec(current);
    };
    const onScroll = () => { if (!raf) raf = window.requestAnimationFrame(check); };
    check();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => { scroller.removeEventListener("scroll", onScroll); if (raf) window.cancelAnimationFrame(raf); };
  }, [scrollRef, game.id, activeTabId, subtabs.length]);

  const jump = (base: string, s: string) => {
    setSec(s);
    jumpLockUntil.current = performance.now() + 550;
    window.setTimeout(() => (document.getElementById(`sec-${base}-${s}`) ?? document.getElementById(`${base}-${s}`))?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const open = (id: string) => {
    const [base, s] = id.includes("/") ? id.split("/", 2) : [id, ""];
    setTab(base);
    fire("game.tab", { tab: base, remember: true });
    if (s) jump(base, s); else setSec("");
  };

  // Tabs move by dragging, as on the classic page: Home stays first, and a tab only goes among its own kind (home / other).
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [ctx, setCtx] = useState<{ item: GameTabInfo; x: number; y: number } | null>(null);
  const canDrop = (to: GameTabInfo) => {
    if (!dragId || dragId === to.id || dragId === "overview" || to.id === "overview") return false;
    const from = game.tabs.find((x) => x.id === dragId);
    return !!from && from.home === to.home;
  };
  const dropOn = (to: GameTabInfo) => {
    if (!canDrop(to)) return;
    const fromIdx = game.tabs.findIndex((x) => x.id === dragId);
    const toIdx = game.tabs.findIndex((x) => x.id === to.id);
    if (fromIdx < 0 || toIdx < 0) return;
    fire("game.moveTab", { id: dragId, before: fromIdx < toIdx ? (game.tabs[toIdx + 1]?.id ?? "") : to.id });
    setDragId(null);
    setOverId(null);
  };

  const colored = game.tabColored !== false;
  const mirrorOn = game.bannerMirror !== false;
  return (
    <div className="relative flex min-h-full w-full flex-col">
      <Hero game={game} onOpenTab={open} />
      <div className="gp-steam-body relative flex flex-1 flex-col gap-3 pb-8">
        {mirrorOn && <BannerAmbient hero={game.hero} hasHero={game.hasHero} />}
        {mirrorOn && <HeroMirror hero={game.hero} hasHero={game.hasHero} />}
        {mirrorOn && <div className="gp-steam-glass" aria-hidden />}
        <div className="gp-steam-tabs sticky top-0 z-30 px-5 pt-1">
          <div className="mx-auto flex max-w-[1840px] flex-col items-center gap-[5px]">
            <div className="relative flex w-full items-center">
              <Tabs className="mx-auto" value={info?.id ?? tab} onValueChange={open} data-tour="tabs">
                <TabsList className="gap-0.5">
                  {game.tabs.map((x, i) => (
                    <span key={x.id} className="inline-flex items-center gap-0.5">
                      {i > 0 && !x.home && game.tabs[i - 1].home && <span className="mx-[12px] h-[18px] w-px bg-white/[.18]" />}
                      <TabsTrigger value={x.id} title={x.name + "\n" + x.info + "\n" + t("gpTabsDragTip")}
                        style={{ ["--tab-tint" as string]: colored && x.tint ? x.tint : "var(--accent)" }}
                        className={cn("gp-steam-tab", x.id === "overview" && "px-[13px]", dragId === x.id && "opacity-50", overId === x.id && "bg-white/[.12] shadow-[inset_0_0_0_1.5px_var(--accent)]")}
                        draggable={x.id !== "overview"}
                        onContextMenu={(e) => { if (x.id === "overview") return; e.preventDefault(); setCtx({ item: x, x: e.clientX, y: e.clientY }); }}
                        onDragStart={(e) => { if (x.id === "overview") { e.preventDefault(); return; } setDragId(x.id); e.dataTransfer.effectAllowed = "move"; }}
                        onDragOver={(e) => { if (canDrop(x)) { e.preventDefault(); if (overId !== x.id) setOverId(x.id); } }}
                        onDrop={(e) => { e.preventDefault(); dropOn(x); }}
                        onDragEnd={() => { setDragId(null); setOverId(null); }}>
                        {(game.showTabIcons !== false || x.id === "overview") && <span style={colored ? { color: x.tint } : undefined} className="inline-flex"><TabIcon glyph={x.glyph} size={x.id === "overview" ? 22 : 16} /></span>}
                        {x.id !== "overview" && x.name}
                      </TabsTrigger>
                    </span>
                  ))}
                </TabsList>
              </Tabs>
              {ctx && <Pop at={ctx} close={() => setCtx(null)} rows={[
                { text: f("gpTabsHideHere", ctx.item.name), glyph: "ed1a", onSelect: () => fire("game.hideTab", { id: ctx.item.id, everywhere: false }) },
                { text: f("gpTabsHideEverywhere", ctx.item.name), glyph: "e8f4", onSelect: () => fire("game.hideTab", { id: ctx.item.id, everywhere: true }) },
                { sep: true },
                { text: t("gpTabsCustomize"), glyph: "e713", onSelect: () => openCustomize("tabs") },
              ]} />}
            </div>
            {subtabs.length > 0 && (
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 rounded-[9px] border border-white/[0.06] bg-[rgba(4,5,8,0.40)] p-1 backdrop-blur-[12px]">
                <span className="pl-2 pr-1.5 text-f12_5 font-semibold text-[var(--accentText)]">{info?.name} &rsaquo;</span>
                {subtabs.map((s) => (
                  <button key={s.id} title={s.info ?? s.label} onClick={() => jump(info.id, s.id)} className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-f12_5 text-white/80 transition-colors hover:bg-white/[.10] hover:text-white", (sec || subtabs[0].id) === s.id && "bg-[var(--accent)]/20 font-semibold text-white")}>
                    {game.showSubIcons !== false && (
                      s.id === "quickpanel"
                        ? <QuickPanelIcon size={14} color={colored ? s.tint : undefined} />
                        : <GI code={s.glyph} size={13} style={colored ? { color: s.tint } : undefined} />
                    )}{s.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="relative z-[1] flex flex-col gap-3 px-5">
          {!info ? null : info.id === "overview" ? <ShadcnDashboard game={game} onOpenTab={open} />
            : info.id === "auto" ? <ShadcnAuto game={game} info={info} onOpenTab={open} />
            : info.id === "ach" ? <Achievements game={game} />
            : info.id === "links" ? <LinksTab game={game} />
            : info.id === "pcgw" ? <PcgwTab game={game} />
            : info.id === "notes" ? <NotesTab game={game} />
            : info.id === "quick" ? <QuickTab game={game} />
            : info.id === "opti" ? <div className="tool-w"><OptiTab game={game} info={info} /></div>
            : info.id === "mods" ? <div className="tool-w"><ModsTab game={game} info={info} onOpenTab={open} /></div>
            : info.id === "ultra" ? <div className="tool-w"><UltraTab game={game} /></div>
            : <div className="gp-card"><div className="muted">{info.name}</div><button className="btn accent" onClick={() => fire("game.classic", { tab: info.id })}>{t("gpOpenClassic")}</button></div>}
        </div>
      </div>
    </div>
  );
}

// ---------- the banner: art, badges (top left), links (top right), title and tags ----------

// Slim pixel-snapped banner chips matching WinUI's crisp cap-height-centered pills.
const chip = "inline-flex items-center gap-1.5 rounded-[4px] font-semibold tracking-[0.06em] text-white";

function Hero({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  const [logoOk, setLogoOk] = useState(true);
  useEffect(() => setLogoOk(true), [game.logo]);
  const p = game.parts ?? { tags: true, bannerIcons: true, playStats: true, hdr: true, cloud: true, gameFolder: true, saveFolder: true, configFolder: true, ach: true, modsPath: false, barIcons: true };
  const showLinks = !game.notInstalled && game.linksPartShown !== false;
  // WinUI's banner (GamePage.ApplyLayout): the art's 3.1:1 shape between 340 (380 under 760 wide) and 640 high.
  return (
    <div
      className="gp-hero-wrap relative z-[2] -mx-0 flex h-[clamp(340px,32.258cqw,640px)] flex-col justify-end overflow-hidden [@container(max-width:759px)]:h-[clamp(380px,32.258cqw,640px)]"
      data-hero-video={isWebmUrl(game.hero) ? "1" : undefined}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-[#1b1330]/75 via-[#0b0a14]/55 to-transparent" />
        {game.hasHero && <HeroMedia className="absolute inset-0 h-full w-full object-cover" src={game.hero} />}
        <div className="absolute inset-0 bg-gradient-to-b from-black/[.04] via-transparent via-45% to-black/45" />
        <div className="absolute inset-0 bg-gradient-to-tr from-black/30 to-transparent to-45%" />
      </div>

      {showLinks && (
        <div className="group/links absolute right-0 top-0 z-[2] flex min-h-11 min-w-11 items-center gap-1.5 px-4 py-3.5">
          <Tip text={game.linksHidden ? t("gpShowLinks") : t("gpHideLinksTip")}>
            <button className="flex size-7 items-center justify-center rounded-lg bg-[rgba(14,16,22,0.56)] text-white opacity-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.11)] backdrop-blur-[18px] transition-opacity hover:bg-[rgba(34,38,48,0.82)] group-hover/links:opacity-85 hover:!opacity-100" onClick={() => fire("game.toggleLinks")}>
              <Glyph code={game.linksHidden ? "E7B3" : "ED1A"} size={13} />
            </button>
          </Tip>
          {game.links.length > 0 && (
            <div className="flex gap-0.5 rounded-[10px] bg-[rgba(14,16,22,0.56)] p-[3px] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.11)] backdrop-blur-[18px]">
              {game.links.map((l) => (
                <Button key={l.kind} variant="ghost" title={l.menuLabel ?? l.label} className="h-auto gap-1.5 rounded-[7px] pb-1 pl-2 pr-2 pt-1 text-f12 font-semibold text-white hover:bg-white/[.13] hover:text-white" onClick={() => fire("game.link", { kind: l.kind })}>
                  {l.icon ? (
                    <img className={l.wordmark ? "h-2.5 w-auto" : "size-3.5"} src={l.icon} alt="" draggable={false} />
                  ) : l.kind === "optiwiki" ? (
                    <svg className="size-3.5 shrink-0 opacity-90" viewBox="0 0 16 16" fill="none" aria-hidden>
                      <path d="M2.25 3.75C2.25 3.2 2.7 2.75 3.25 2.75H5.75C6.85 2.75 7.75 3.55 8 4.6C8.25 3.55 9.15 2.75 10.25 2.75H12.75C13.3 2.75 13.75 3.2 13.75 3.75V11.75C13.75 12.3 13.3 12.75 12.75 12.75H10C9 12.75 8.2 13.15 8 13.75C7.8 13.15 7 12.75 6 12.75H3.25C2.7 12.75 2.25 12.3 2.25 11.75V3.75Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
                      <path d="M8 4.6V13.4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                    </svg>
                  ) : null}
                  <span>{l.label}</span>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {!game.notInstalled && (game.badges.length > 0 || game.modProblems > 0 || game.badgesHidden) && (
        <div className="group/badges absolute left-5 top-3.5 z-[2] flex min-h-7 min-w-8 flex-col items-start gap-1">
          {game.modProblems > 0 && (
            <button className="inline-flex items-center gap-1.5 rounded-[7px] bg-[rgba(175,108,18,0.66)] px-2.5 py-[3px] text-f11 font-medium text-white shadow-[inset_0_0_0_1px_rgba(255,205,120,0.25)] backdrop-blur-[18px] transition-colors hover:bg-[rgba(205,128,24,0.86)]" onClick={() => onOpenTab("mods/installed")}>
              <Glyph code="E7BA" size={12} /><span>{f("gpModProblems", game.modProblems)}</span>
            </button>
          )}
          {game.badges.map((b) => (
            <button key={b.name} title={b.name + " " + b.detail} className="inline-flex max-w-[420px] items-center gap-1.5 rounded-[7px] bg-[rgba(14,16,22,0.56)] py-[3px] pl-2 pr-2.5 text-f11 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.11)] backdrop-blur-[18px] transition-colors hover:bg-[rgba(26,30,40,0.78)]" onClick={() => onOpenTab(b.tab)}>
              <i className="size-1.5 shrink-0 rounded-full" style={{ background: b.color }} /><b>{b.name}</b><span className="truncate text-white/75">{b.detail}</span>
            </button>
          ))}
          <button className="flex h-5 w-6 items-center justify-center rounded-[7px] bg-[rgba(14,16,22,0.56)] text-white opacity-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.11)] backdrop-blur-[18px] transition-opacity hover:!opacity-100 hover:bg-[rgba(26,30,40,0.82)] group-hover/badges:opacity-75" title={game.badgesHidden ? t("gpShowTags") : t("gpHideTags")} onClick={() => fire("game.toggleBadges")}>
            <Glyph code={game.badgesHidden ? "E7B3" : "ED1A"} size={11} />
          </button>
        </div>
      )}

      <div className="relative z-[2] mx-6 mb-4 flex flex-col gap-1.5">
        {game.logo && logoOk
          ? <img className="mb-1.5 h-[clamp(176px,18.5cqw,310px)] w-auto max-w-[clamp(380px,64cqw,960px)] [@container(max-width:759px)]:h-[clamp(160px,21cqw,240px)] object-left-bottom self-start object-contain drop-shadow-[0_6px_22px_rgba(0,0,0,0.58)]" src={game.logo} alt={game.title} draggable={false} onError={() => setLogoOk(false)} />
          : <h1 className="m-0 line-clamp-2 text-f40 font-semibold leading-[52px] text-white [font-family:var(--font-display)] [text-shadow:0_2px_12px_rgba(0,0,0,0.5)]">{game.title}</h1>}
        {p.tags && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button style={chipMetrics(11, 4, 6)} className={cn(chip, "cursor-pointer gap-1 bg-[rgba(16,18,24,0.82)] transition-colors hover:bg-[rgba(54,60,78,0.92)]")} title={game.storeTip} onClick={() => fire("game.store")}>
              {p.bannerIcons && <StoreMark store={game.store} size={10} />}<b className="[font-weight:inherit]">{game.storeLabel}</b><Glyph code="E8A7" size={9} style={{ opacity: 0.72 }} />
            </button>
            {game.api && <span style={chipMetrics(11, 4, 6)} className={cn(chip, "gap-1 bg-[rgba(16,18,24,0.82)]")} title={game.apiTip}>{p.bannerIcons && <Glyph code="E7F4" size={9} />}<b className="[font-weight:inherit]">{game.api}</b></span>}
            {(game.tech ?? []).length > 0 && <span className="flex items-center gap-[5px]">{groupTech(game.tech!.map((x) => x.text)).map((g) => <TechTag key={g.text} text={g.text} frameGen={g.frameGen} title={game.tech!.find((x) => x.text === g.text)?.tip ?? g.title} font={12} padX={7} />)}</span>}
            {game.meta && <span className="truncate text-f11 tracking-[0.05em] text-white/80">{game.meta}</span>}
          </div>
        )}
      </div>

      <LaunchBar game={game} onOpenTab={onOpenTab} p={p} />
    </div>
  );
}

// ---------- the launch bar: smoked glass over the foot of the banner (rc.10) ----------

const flat = barFlat;
const glass = "inline-flex h-auto min-h-[56px] min-w-[44px] cursor-pointer items-center justify-center self-stretch rounded-[9px] bg-white/[.08] p-0 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.09)] transition-[background-color,box-shadow] duration-150 ease-out hover:bg-white/[.17] hover:text-white hover:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)] active:bg-white/[.10]";

function Flat({ icon, title, sub, subClass, onClick, disabled, tip }: { icon?: React.ReactNode; title: string; sub?: string; subClass?: string; onClick: () => void; disabled?: boolean; tip?: string }) {
  return (
    <button type="button" className={cn("inline-flex cursor-pointer", flat)} title={tip} disabled={disabled} onClick={onClick}>
      {icon && <span className="flex h-[34px] w-[26px] items-center justify-center [&_svg]:!size-[26px]">{icon}</span>}
      <span className="flex flex-col"><b className="text-f13 font-semibold">{title}</b>{sub && <small className={cn("text-f11 opacity-70", subClass)}>{sub}</small>}</span>
    </button>
  );
}

function LaunchBar({ game, onOpenTab, p }: { game: GameState; onOpenTab: (id: string) => void; p: NonNullable<GameState["parts"]> }) {
  const m = game.mode;
  const word = m === "play" ? t("play") : m === "starting" ? t("starting") : m === "running" ? t("stop") : m === "stopping" ? t("closing") : m === "updating" ? t("updating") : m === "downloading" ? t("installing") : t("gpDownload");
  const stop = m === "running", blue = m === "updating" || m === "downloading", busy = m === "starting" || m === "stopping";
  const dl = game.download;
  const ic = p.barIcons;
  const [args, setArgs] = useState(game.args);
  useEffect(() => setArgs(game.args), [game.args]);
  return (
    <div className="relative z-[2] mx-4 mb-3 flex flex-col gap-1.5 text-white" style={{ ["--text" as string]: "#fff", ["--text2" as string]: "rgba(255,255,255,0.85)" }}>
      <div className="relative flex min-h-12 flex-wrap items-center justify-between gap-3">
        {/* Left detached group: Play → Cloud (+ launch args) */}
        <div className="gp-play-pill flex flex-wrap items-stretch gap-2.5 rounded-[16px] px-3.5 py-2.5">
          <div className="flex items-stretch gap-2.5">
            <Button
              data-tour="play" disabled={m === "stopping"}
              className={cn("group/play h-auto min-h-14 min-w-[192px] gap-3.5 rounded-[9px] bg-[var(--play)] px-[26px] text-f24 font-medium uppercase tracking-[0.04em] text-[var(--onPlay)] shadow-[0_1px_2px_rgba(0,0,0,0.3)] [font-family:var(--font-display)] [&_svg]:size-[22px] [&_svg]:transition-transform [&_svg]:duration-300 [&_svg]:ease-[cubic-bezier(0.22,1,0.36,1)] transition-[background-color,box-shadow,transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-px hover:bg-[color-mix(in_srgb,var(--play)_88%,var(--onPlay))] hover:shadow-[0_10px_22px_-10px_color-mix(in_srgb,var(--play)_75%,transparent)] active:translate-y-0 active:scale-[.985] active:bg-[color-mix(in_srgb,var(--play)_80%,var(--onPlay))] active:shadow-[0_1px_2px_rgba(0,0,0,0.3)] active:duration-100 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-0", !stop && !blue && !busy && "hover:[&_svg]:translate-x-[3px]", stop && "bg-[var(--stop)] text-[var(--onStop)] hover:bg-[color-mix(in_srgb,var(--stop)_88%,var(--onStop))] hover:shadow-[0_10px_22px_-10px_color-mix(in_srgb,var(--stop)_75%,transparent)] active:bg-[color-mix(in_srgb,var(--stop)_80%,var(--onStop))]", blue && "min-w-0 bg-[#2f8cf0] px-5 text-f16 text-white [&_svg]:size-4 hover:bg-[#4799f3] hover:shadow-[0_10px_22px_-10px_rgba(47,140,240,0.8)] active:bg-[#2a7fdc]", busy && "opacity-70")}
              onClick={() => (m === "downloading" || m === "updating" ? fire("game.openDownloads") : fire("game.play", { id: game.id }))}
            >
              {busy ? <span className="spinner small" /> : <Path16 d={m === "install" || m === "downloading" ? downloadPath : stop ? stopPath : playPath} size={blue ? 16 : 22} />}
              <span>{word}</span>
            </Button>
            {game.update && (
              <Button className="h-auto gap-[11px] rounded-[9px] bg-gradient-to-b from-[#3c97f5] to-[#1f6fd6] pl-3.5 pr-[18px] text-left text-white transition-[filter,box-shadow] hover:brightness-110 hover:shadow-[0_0_14px_1px_rgba(60,151,245,0.5)]" title={game.updateTip} onClick={() => fire("game.update")}>
                <span className="flex size-7 items-center justify-center rounded-full bg-white/20"><Glyph code="E74A" size={13} /></span>
                <span className="flex flex-col"><b className="text-f15 leading-tight">{t("gpUpdate")}</b><small className="text-f11 font-normal text-white/85">{t("gpNewVersion")}</small></span>
              </Button>
            )}
          </div>

          {dl ? (
            <div className="mx-2 ml-3 flex w-[220px] flex-col justify-center gap-1.5 text-f12" title={dl.tip}>
              <div className="flex"><b className="grow truncate">{dl.state}</b><span className="opacity-70">{dl.left}</span></div>
              <div className="flex items-center gap-2">
                <div className="grow"><Meter value={dl.fraction} tone={dl.error ? "bad" : dl.paused ? "partial" : "accent"} height={5} busy={dl.indeterminate} /></div>
                {dl.canPause && <Button variant="ghost" size="icon" className="size-6 rounded-full hover:bg-white/20" title={dl.pauseTip} onClick={() => fire("game.pause")}><Glyph code={dl.pauseGlyph} size={11} /></Button>}
              </div>
              {dl.detail && <div className="truncate opacity-70" title={dl.detail}>{dl.detail}</div>}
            </div>
          ) : p.playStats ? (
            <div className="mx-2 ml-3 flex items-center gap-6" title={game.playTip}>
              {([["E787", t("gpLastPlayed"), game.lastPlayed], ["E823", t("gpPlayTime"), game.playTime]] as const).map(([g, k, v]) => (
                <div key={k} className="flex items-center gap-2.5">{ic && <span className="opacity-55"><Glyph code={g} size={20} /></span>}<div><small className="block text-f11 font-semibold tracking-[0.08em] opacity-60">{k}</small><b className="block text-f15 font-semibold">{v}</b></div></div>
              ))}
            </div>
          ) : null}

          {!game.notInstalled && (p.hdr || p.cloud) && (
            <div className="flex items-stretch gap-2">
              {p.cloud && <CloudBtn cloud={game.cloud} icons={ic} />}
              {p.hdr && <HdrButton game={game} icons={ic} />}
            </div>
          )}

          {game.argsShown && (
            <input className="h-8 min-w-[150px] max-w-[240px] select-text self-center rounded-md border-0 border-b border-white/30 bg-white/[.08] px-2.5" value={args} disabled={!game.argsOk} placeholder={t("gpLaunchArgs")}
              onChange={(e) => setArgs(e.target.value)} onBlur={() => fire("game.args", { text: args })}
              onKeyDown={(e) => { if (e.key === "Enter") { fire("game.args", { text: args }); fire("game.play", { id: game.id }); } }} />
          )}
        </div>

        {/* Right detached group: Game folder → Options */}
        <div className="gp-play-pill flex flex-wrap items-stretch gap-2 rounded-[16px] px-3.5 py-2.5">
          {game.folder && (
            <div className="flex items-stretch gap-2">
              {p.gameFolder && <Flat icon={ic ? <span style={{ color: "var(--tintAmber)" }}><Glyph code="E838" size={20} /></span> : undefined} title={t("gpGameFolder")} sub={game.folder.size} tip={game.folder.tip} onClick={() => fire("game.folder", { kind: "install" })} />}
              {game.folder.saves && p.saveFolder && <Flat icon={ic ? <span style={{ color: "var(--tintBlue)" }}><Glyph code="E74E" size={20} /></span> : undefined} title={t("gpSavesFolder")} sub={game.folder.saves.size} tip={game.folder.saves.tip} onClick={() => fire("game.folder", { kind: "saves" })} />}
              {game.folder.config && p.configFolder && <Flat icon={ic ? <span style={{ color: "var(--tintViolet)" }}><Glyph code="E90F" size={20} /></span> : undefined} title={t("gpConfigFolder")} sub={game.folder.config.size} tip={game.folder.config.tip} onClick={() => fire("game.folder", { kind: "config" })} />}
            </div>
          )}
          {game.ach && p.ach && <Flat icon={ic ? <Trophy size={22} tier={game.ach.platinum ? "Platinum" : "Gold"} /> : undefined} title={`${game.ach.unlocked} / ${game.ach.total}`} tip={game.ach.platinum ? t("gpPlatinum") : t("gpAchievements")} onClick={() => onOpenTab("ach")} />}

          {!game.notInstalled && (
            <button type="button" className={glass} title={game.fav ? t("gpUnfavorite") : t("gpFavorite")} onClick={() => fire("game.fav")}>
              <span className="flex size-6 items-center justify-center [&_.glyph]:!leading-none"><Heart on={!!game.fav} /></span>
            </button>
          )}
          <button type="button" data-tour="more" className={glass} title={t("gpGameSettings")} onClick={() => openProps({ id: game.id, page: "general" })} onContextMenu={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); openMenu({ id: game.id, owned: false, x: r.left, y: r.bottom }); }}><span className="flex size-6 items-center justify-center [&_.glyph]:!leading-none"><Glyph code="E713" size={17} /></span></button>
        </div>
      </div>
      {game.exeLine && p.modsPath && <div className={cn("relative select-text truncate px-1 text-f12 text-white/70", game.exeAlert && "text-[#ffcf6b]")} title={game.exeLine}>{game.exeLine}</div>}
    </div>
  );
}
