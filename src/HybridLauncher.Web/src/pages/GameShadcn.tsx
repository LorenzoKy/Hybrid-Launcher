// Spike: the game page in the shadcn/ui style (Radix + Tailwind), drawn after the WinUI page: the banner with the badges and links,
// the tags, the launch bar (smoked glass over the foot of the banner), the tab row and the Home tab. Same state as the Game page;
// the colours are the app's own variables (--accent, --play, --text...), so the page's palette follows the game as before.
import { useEffect, useRef, useState } from "react";
import { fire, openCustomize, useStore } from "../bridge";
import { GI } from "../components/LIcon";
import { TechTag, chipMetrics, groupTech } from "../components/bits";
import { Glyph, StoreMark } from "../icons";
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
import { LaunchBar as DualLaunchBar, TabIcon } from "./Game";
import { BannerAmbient, HeroMedia, isWebmUrl } from "../components/HeroMedia";
import { Pop } from "../shadcn/BarMenus";

export function GameShadcn({ active }: { active: boolean }) {
  const game = useStore((s) => s.game);
  const routeId = useStore((s) => s.routeId);
  const ref = useRef<HTMLDivElement>(null);
  const shown = !!game && game.id === routeId;
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; }, [routeId]);
  return (
    <div className={"page" + (active ? "" : " hidden")} ref={ref}>
      <TooltipProvider>
        <div className="sh-root min-h-full select-none pb-8" style={{ containerType: "inline-size", containerName: "gp" }}>
          {shown && game ? <Body game={game} scrollRef={ref} /> : <div className="center-pad"><div className="spinner" /></div>}
        </div>
      </TooltipProvider>
    </div>
  );
}

function Body({ game, scrollRef }: { game: GameState; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const [tab, setTab] = useState(game.tab);
  const [sec, setSec] = useState("");
  const [stuck, setStuck] = useState(false);
  useEffect(() => setTab(game.tab), [game.tab]);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const check = () => { raf = 0; setStuck(scroller.scrollTop > 280); };
    const onScroll = () => { if (!raf) raf = window.requestAnimationFrame(check); };
    check();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => { scroller.removeEventListener("scroll", onScroll); if (raf) window.cancelAnimationFrame(raf); };
  }, [scrollRef]);
  const info = game.tabs.find((x) => x.id === tab) ?? game.tabs[0];
  const subtabs: SubTabInfo[] = game.notInstalled ? [] : game.tabs.find((x) => x.id === (info?.id ?? tab))?.subtabs ?? [];

  const jump = (base: string, s: string) => {
    setSec(s);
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
  return (
    <div className="relative mx-auto flex max-w-[2600px] flex-col gap-3">
      <BannerAmbient hero={game.hero} hasHero={game.hasHero} />
      <Hero game={game} onOpenTab={open} />
      <div className={cn("gp-tabs-shade sticky top-0 z-30 mt-1 px-5 transition-[background-color,border-color] duration-150", stuck && "border-b border-[var(--divider)] bg-[color-mix(in_srgb,var(--solidBase,#202020)_86%,transparent)] pt-1.5 backdrop-blur-[20px]")}>
        <div className="flex flex-col items-center">
          <div className={cn("relative flex w-full items-center border-b border-[var(--divider)]", stuck && "border-b-transparent")}>
            <Tabs className="mx-auto" value={info?.id ?? tab} onValueChange={open} data-tour="tabs">
              <TabsList className="gap-0.5">
                {game.tabs.map((x, i) => (
                  <span key={x.id} className="inline-flex items-center gap-0.5">
                    {i > 0 && !x.home && game.tabs[i - 1].home && <span className="mx-3 h-[18px] w-px bg-[var(--divider)]" />}
                    <TabsTrigger value={x.id} title={x.name + "\n" + x.info + "\n" + t("gpTabsDragTip")}
                      className={cn("h-[42px]", x.id === "overview" && "px-[12px]", dragId === x.id && "opacity-50", overId === x.id && "bg-[var(--subtle2)] shadow-[inset_0_0_0_1.5px_var(--accent)]")}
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
            <Tip text={t("gpTabsTip")}><Button variant="ghost" size="icon" className="absolute right-0 top-1/2 size-9 -translate-y-1/2 text-[var(--text2)] hover:bg-[var(--subtle2)] hover:text-[var(--text)]" onClick={() => openCustomize(tab === "overview" ? "dash" : "tabs")}><Glyph code="E713" size={14} /></Button></Tip>
          </div>
          {subtabs.length > 0 && (
            <div className={cn("flex w-full flex-wrap items-center justify-center gap-1 py-1.5", stuck && "border-t border-[var(--divider)]")}>
              <span className="pr-1.5 text-f12_5 font-semibold text-[var(--text3)]">{info?.name} &rsaquo;</span>
              {subtabs.map((s) => (
                <button key={s.id} title={s.info ?? s.label} onClick={() => jump(info.id, s.id)} className={cn("inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-f12_5 font-medium text-[var(--text2)] transition-colors hover:bg-[var(--subtle2)] hover:text-[var(--text)]", (sec || subtabs[0].id) === s.id && "bg-[color-mix(in_srgb,var(--accent)_16%,var(--subtle2))] font-semibold text-[var(--text)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_34%,transparent)]")}>
                  {game.showSubIcons !== false && <GI code={s.glyph} size={13} style={colored ? { color: s.tint } : undefined} />}{s.label}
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
  );
}

// ---------- the banner: art, badges (top left), links (top right), title and tags ----------

// Slim pixel-snapped banner chips matching WinUI's crisp cap-height-centered pills.
const chip = "inline-flex items-center gap-1.5 rounded-[4px] font-semibold tracking-[0.06em] text-white antialiased";

function Hero({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  const [logoOk, setLogoOk] = useState(true);
  useEffect(() => setLogoOk(true), [game.logo]);
  const p = game.parts ?? { tags: true, bannerIcons: true, playStats: true, hdr: true, cloud: true, gameFolder: true, saveFolder: true, configFolder: true, ach: true, modsPath: false, barIcons: true };
  const showLinks = !game.notInstalled && game.linksPartShown !== false;
  // WinUI's banner (GamePage.ApplyLayout): the art's 3.1:1 shape between 340 (380 under 760 wide) and 640 high.
  return (
    <div
      className="gp-hero-wrap relative z-[1] -mx-0 flex h-[clamp(340px,32.258cqw,640px)] flex-col justify-end overflow-visible [@container(max-width:759px)]:h-[clamp(380px,32.258cqw,640px)]"
      data-hero-video={isWebmUrl(game.hero) ? "1" : undefined}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 -bottom-[84px]"
        style={{
          WebkitMaskImage: "linear-gradient(180deg, #000 0%, #000 44%, rgba(0,0,0,0.72) 66%, rgba(0,0,0,0.20) 84%, transparent 98%)",
          maskImage: "linear-gradient(180deg, #000 0%, #000 44%, rgba(0,0,0,0.72) 66%, rgba(0,0,0,0.20) 84%, transparent 98%)",
        }}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-[#1b1330]/75 via-[#0b0a14]/55 to-transparent" />
        {game.hasHero && <HeroMedia className="absolute inset-0 h-full w-full object-cover" src={game.hero} />}
        <div className="absolute inset-0 bg-gradient-to-b from-black/[.04] via-transparent via-40% to-black/35" />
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
                  {l.icon ? <img className={l.wordmark ? "h-2.5 w-auto" : "size-3.5"} src={l.icon} alt="" draggable={false} /> : null}<span>{l.label}</span>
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

      <DualLaunchBar game={game} onOpenTab={onOpenTab} flow />
    </div>
  );
}
