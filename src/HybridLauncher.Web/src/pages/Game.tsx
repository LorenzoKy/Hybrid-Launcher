// The game page (GamePage.xaml): the banner with the launch bar over its foot, the tab row, and the open tab. The state comes
// from Web/GameFeed.cs ("game"); a tab's content is asked for when it opens ("game.section"). The tabs whose steps are flows
// with dialogs (install, mods, Ultra+) open the classic page for now (docs/web-pages.md).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { call, fire, openCustomize, openMenu, openProps, useStore } from "../bridge";
import { Glyph, Heart, HomeGlyph, Path16, StoreMark, playPath, stopPath, downloadPath, TrophyGlyph } from "../icons";
import { Meter, TechTag } from "../components/bits";
import { f, t, tx } from "../strings";
import type { CloudMenuItem, GameCloudState, GameState, GameTabInfo, SubTabInfo } from "../types";
import { Dashboard } from "./game/Dashboard";
import { Achievements, LinksTab, NotesTab, PcgwTab, QuickTab } from "./game/tabs";
import { AutoTab } from "./game/Auto";
import { ModsTab } from "./game/Mods";
import { OptiTab } from "./game/Opti";
import { QuickPanelIcon } from "./game/OptiIni";
import { UltraTab } from "./game/Ultra";
import { sized } from "../components/Cover";
import { BannerAmbient, HeroMedia, isWebmUrl } from "../components/HeroMedia";
import { FlyItem, FlyNote, FlySep, Flyout, useFlyout } from "../components/Flyout";

export function Game({ active }: { active: boolean }) {
  const game = useStore((s) => s.game);
  const routeId = useStore((s) => s.routeId);
  const ref = useRef<HTMLDivElement>(null);
  const shown = !!game && game.id === routeId;

  // A new game opens at the top.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [routeId]);

  return (
    <div className={"page" + (active ? "" : " hidden")} ref={ref}>
      {shown && game ? <GameBody key={game.id} game={game} scrollRef={ref} /> : <div className="center-pad"><div className="spinner" /></div>}
    </div>
  );
}

const allParts = { tags: true, playStats: true, hdr: true, cloud: true, gameFolder: true, saveFolder: true, configFolder: true, ach: true, modsPath: false, barIcons: true, bannerIcons: true };

function getSubTabs(tab: string, game: GameState): SubTabInfo[] {
  if (game.notInstalled) return [];
  return game.tabs.find((x) => x.id === tab)?.subtabs ?? [];
}

function GameBody({ game, scrollRef }: { game: GameState; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  // The tab open now; the app keeps it (the next game opens on it too, as the classic page does).
  const [tab, setTab] = useState(game.tab);
  const [stuck, setStuck] = useState(false);
  const [activeSec, setActiveSec] = useState("");
  const jumpLockUntil = useRef(0);
  const tabsWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => setTab(game.tab), [game.tab]);
  const info = game.tabs.find((x) => x.id === tab) ?? game.tabs[0];
  const activeTabId = info?.id ?? tab;
  const subtabs = getSubTabs(activeTabId, game);

  useEffect(() => { setActiveSec(""); }, [game.id, activeTabId]);

  const jumpToSec = (base: string, sec: string) => {
    setActiveSec(sec);
    jumpLockUntil.current = performance.now() + 550;
    window.setTimeout(() => {
      const el = document.getElementById(`sec-${base}-${sec}`) ?? document.getElementById(`${base}-${sec}`);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };

  const open = (id: string) => {
    const [base, sec] = id.includes("/") ? id.split("/", 2) : [id, ""];
    setTab(base);
    fire("game.tab", { tab: base, remember: true });
    if (sec) jumpToSec(base, sec);
    else setActiveSec("");
  };

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      const top = scroller.scrollTop;
      setStuck(top > 280);
      if (subtabs.length > 0 && performance.now() >= jumpLockUntil.current) {
        const threshold = scroller.getBoundingClientRect().top + 148;
        const resolveEl = (id: string) => document.getElementById(`sec-${activeTabId}-${id}`) ?? document.getElementById(`${activeTabId}-${id}`);
        const visible = subtabs.filter((st) => resolveEl(st.id));
        if (visible.length > 0) {
          let current = visible[0].id;
          for (const st of visible) {
            const el = resolveEl(st.id);
            if (el && el.getBoundingClientRect().top <= threshold) current = st.id;
          }
          if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 24) {
            current = visible[visible.length - 1].id;
          }
          setActiveSec(current);
        }
      }
    };
    const onScroll = () => { if (!raf) raf = window.requestAnimationFrame(check); };
    check();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => { scroller.removeEventListener("scroll", onScroll); if (raf) window.cancelAnimationFrame(raf); };
  }, [scrollRef, activeTabId, subtabs.length]);

  return (
    <div className="gp-root">
      <BannerAmbient hero={game.hero} hasHero={game.hasHero} />
      <Hero game={game} onOpenTab={open} />
      <div className={"gp-tabs-wrap gp-tabs-shade" + (stuck ? " stuck" : "")} ref={tabsWrapRef}>
        <TabRow
          tabs={game.tabs}
          tab={activeTabId}
          tabColored={game.tabColored !== false}
          showTabIcons={game.showTabIcons !== false}
          showSubIcons={game.showSubIcons !== false}
          onOpen={open}
          stuck={stuck}
          onTop={() => scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
          subtabs={subtabs}
          activeSec={activeSec || subtabs[0]?.id || ""}
          onPickSec={(sec) => jumpToSec(activeTabId, sec)}
        />
      </div>
      <div className="gp-content">
        {!info ? null : info.id === "overview" ? <Dashboard game={game} onOpenTab={open} />
          : info.id === "auto" ? <AutoTab game={game} info={info} onOpenTab={open} />
          : info.id === "ach" ? <Achievements game={game} />
          : info.id === "links" ? <LinksTab game={game} />
          : info.id === "pcgw" ? <PcgwTab game={game} />
          : info.id === "notes" ? <NotesTab game={game} />
          : info.id === "quick" ? <QuickTab game={game} />
          : info.id === "opti" ? <OptiTab game={game} info={info} />
          : info.id === "mods" ? <ModsTab game={game} info={info} onOpenTab={open} />
          : info.id === "ultra" ? <UltraTab game={game} />
          : <ClassicTab info={info} />}
      </div>
    </div>
  );
}

/** A tab whose steps are not on the web pages yet: what it does, and the classic page on it. */
function ClassicTab({ info }: { info: GameTabInfo }) {
  return (
    <div className="gp-card gp-classic">
      <span className="gp-tab-badge" style={{ color: info.tint }}><TabIcon glyph={info.glyph} size={22} /></span>
      <div className="grow">
        <div className="gp-h">{info.name}</div>
        <div className="muted">{info.info}</div>
        <div className="muted small" style={{ marginTop: 6 }}>{t("gpClassicNote")}</div>
      </div>
      <button className="btn accent" onClick={() => fire("game.classic", { tab: info.id })}>{t("gpOpenClassic")}</button>
    </div>
  );
}

// ---------- the banner ----------

function Hero({ game, onOpenTab }: { game: GameState; onOpenTab: (id: string) => void }) {
  const [logoOk, setLogoOk] = useState(true);
  const [heroOk, setHeroOk] = useState(true);
  const [linkCtx, setLinkCtx] = useState<{ kind: string; label: string; x: number; y: number } | null>(null);
  const [eyeCtx, setEyeCtx] = useState<{ x: number; y: number } | null>(null);
  const [badgeCtx, setBadgeCtx] = useState<{ name: string; tab: string; x: number; y: number } | null>(null);
  useEffect(() => { setLogoOk(true); }, [game.logo]);
  useEffect(() => { setHeroOk(true); }, [game.hero]);
  useEffect(() => {
    if (!linkCtx && !eyeCtx && !badgeCtx) return;
    const close = () => { setLinkCtx(null); setEyeCtx(null); setBadgeCtx(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", onKey); };
  }, [linkCtx, eyeCtx, badgeCtx]);
  const showLinksArea = !game.notInstalled && game.linksPartShown !== false;
  return (
    <div className="gp-hero" data-hero-video={isWebmUrl(game.hero) ? "1" : undefined}>
      <div className="gp-art">
        {game.hasHero && heroOk && (
          <HeroMedia
            className="gp-hero-img"
            src={isWebmUrl(game.hero) ? game.hero : sized(game.hero, window.innerWidth)}
            onError={() => setHeroOk(false)}
          />
        )}
        <div className="gp-art-shade" />
        <div className="gp-art-corner" />
      </div>

      {showLinksArea && (
        <div className="gp-links-area">
          <button
            className={"gp-links-eye" + (game.linksHidden ? " hidden-state" : "")}
            title={game.linksHidden ? t("gpShowLinks") : t("gpHideLinksTip")}
            onClick={() => fire("game.toggleLinks")}
            onContextMenu={(e) => {
              e.preventDefault();
              setLinkCtx(null);
              setBadgeCtx(null);
              setEyeCtx({ x: Math.min(e.clientX, window.innerWidth - 220), y: e.clientY + 4 });
            }}
          >
            <Glyph code={game.linksHidden ? "E7B3" : "ED1A"} size={13} />
          </button>
          {game.links.length > 0 && (
            <div className="gp-links">
              {game.links.map((l) => (
                <button
                  key={l.kind}
                  className="gp-link"
                  title={l.menuLabel ?? l.label}
                  onClick={() => fire("game.link", { kind: l.kind })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setEyeCtx(null);
                    setBadgeCtx(null);
                    setLinkCtx({ kind: l.kind, label: l.menuLabel ?? l.label, x: Math.min(e.clientX, window.innerWidth - 220), y: e.clientY + 4 });
                  }}
                >
                  {l.icon ? <img className={l.wordmark ? "gp-link-word" : "gp-link-ic"} src={l.icon} alt="" draggable={false} /> : null}
                  <span>{l.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!game.notInstalled && (game.badges.length > 0 || game.modProblems > 0 || game.badgesHidden) ? (
        <div className="gp-badges">
          {game.modProblems > 0 && (
            <button className="gp-badge warn" title={f("gpModProblems", game.modProblems)} onClick={() => onOpenTab("mods/installed")}>
              <Glyph code="E7BA" size={12} /> <span>{f("gpModProblems", game.modProblems)}</span>
            </button>
          )}
          {game.badges.map((b) => (
            <button
              key={b.name}
              className="gp-badge"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setLinkCtx(null);
                setEyeCtx(null);
                setBadgeCtx({ name: b.name, tab: b.tab, x: r.left, y: r.bottom + 4 });
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setLinkCtx(null);
                setEyeCtx(null);
                setBadgeCtx({ name: b.name, tab: b.tab, x: Math.min(e.clientX, window.innerWidth - 240), y: e.clientY + 4 });
              }}
              title={b.name + " " + b.detail}
            >
              <i style={{ background: b.color }} />
              <b>{b.name}</b>
              <span className="ellipsis">{b.detail}</span>
            </button>
          ))}
          <button
            className="gp-badge-hide"
            title={game.badgesHidden ? t("gpShowTags") : t("gpHideTags")}
            onClick={() => fire("game.toggleBadges")}
          >
            <Glyph code={game.badgesHidden ? "E7B3" : "ED1A"} size={11} />
          </button>
        </div>
      ) : null}

      {linkCtx && (
        <Flyout at={{ x: linkCtx.x, y: linkCtx.y }} onClose={() => setLinkCtx(null)}>
          <FlyItem glyph="ED1A" onSelect={() => { fire("game.hideLink", { kind: linkCtx.kind }); setLinkCtx(null); }}>{f("gpHideOneLink", linkCtx.label)}</FlyItem>
        </Flyout>
      )}

      {eyeCtx && (game.allLinks ?? []).length > 0 && (
        <Flyout at={{ x: eyeCtx.x, y: eyeCtx.y }} onClose={() => setEyeCtx(null)}>
          {(game.allLinks ?? []).map((l) => (
            <FlyItem key={l.kind} checked={!!l.shown} keepOpen onSelect={() => fire("game.toggleBannerLink", { kind: l.kind })}>{l.label}</FlyItem>
          ))}
        </Flyout>
      )}

      {badgeCtx && (
        <Flyout at={{ x: badgeCtx.x, y: badgeCtx.y }} onClose={() => setBadgeCtx(null)}>
          <FlyItem glyph="E8A7" onSelect={() => { onOpenTab(badgeCtx.tab); setBadgeCtx(null); }}>{f("gpOpenMod", badgeCtx.name)}</FlyItem>
          <FlyItem glyph="E8FD" onSelect={() => { onOpenTab("mods/installed"); setBadgeCtx(null); }}>{t("gpAllInstalledMods")}</FlyItem>
          <FlySep />
          <FlyItem glyph="ED1A" onSelect={() => { fire("game.hideBadges"); setBadgeCtx(null); }}>{t("gpHideTags")}</FlyItem>
        </Flyout>
      )}

      <div className="gp-titleblock">
        {game.logo && logoOk ? <img className="gp-logo" src={game.logo} alt={game.title} draggable={false} onError={() => setLogoOk(false)} /> : <h1 className="gp-title">{game.title}</h1>}
        {(game.parts ?? allParts).tags && <div className="gp-tags">
          <button className="gp-chip" title={game.storeTip} onClick={() => fire("game.store")}>
            {(game.parts ?? allParts).bannerIcons && <StoreMark store={game.store} size={10} />}
            <b>{game.storeLabel}</b>
            <Glyph code="E8A7" size={9} style={{ opacity: 0.7 }} />
          </button>
          {game.api && <span className="gp-chip api" title={game.apiTip}>{(game.parts ?? allParts).bannerIcons && <Glyph code="E7F4" size={9} />}<b>{game.api}</b></span>}
          {(game.tech ?? []).length > 0 && (
            <span className="gp-techs">
              {game.tech!.map((x) => <TechTag key={x.text} text={x.text} frameGen={x.frameGen} font={11} padX={6} title={x.tip} />)}
            </span>
          )}
          {game.meta && <span className="gp-meta ellipsis">{game.meta}</span>}
        </div>}
      </div>

      <LaunchBar game={game} onOpenTab={onOpenTab} />
    </div>
  );
}

function PlayButton({ game }: { game: GameState }) {
  const m = game.mode;
  const word = m === "play" ? t("play") : m === "starting" ? t("starting") : m === "running" ? t("stop") : m === "stopping" ? t("closing")
    : m === "updating" ? t("updating") : m === "downloading" ? t("installing") : t("gpDownload");
  const stop = m === "running";
  const blue = m === "updating" || m === "downloading";
  const busy = m === "starting" || m === "stopping";
  const click = () => {
    if (m === "downloading" || m === "updating") fire("game.openDownloads");
    else fire("game.play", { id: game.id });
  };
  return (
    <button data-tour="play" className={"gp-play" + (stop ? " stop" : "") + (blue ? " blue" : "") + (busy ? " busy" : "")} onClick={click} disabled={m === "stopping"}>
      {busy ? <span className="spinner small" /> : <Path16 d={m === "install" || m === "downloading" ? downloadPath : stop ? stopPath : playPath} size={blue ? 18 : 24} />}
      <span className="gp-play-word">{word}</span>
    </button>
  );
}

export function LaunchBar({ game, onOpenTab, flow }: { game: GameState; onOpenTab: (id: string) => void; flow?: boolean }) {
  const dl = game.download;
  const p = game.parts ?? allParts;
  const ic = p.barIcons;
  const [args, setArgs] = useState(game.args);
  useEffect(() => setArgs(game.args), [game.args]);
  const sunClass = game.hdr.smart ? "smart" : game.hdr.windowsOn ? "on" : "";
  const hdrActive = game.hdr.smart || game.hdr.windowsOn;
  const achPct = game.ach && game.ach.total > 0 ? Math.min(100, Math.round((game.ach.unlocked / game.ach.total) * 100)) : 0;

  const hasToggles = !game.notInstalled && (p.hdr || p.cloud);
  const hasFolders = !!game.folder && (p.gameFolder || (!!game.folder.saves && p.saveFolder) || (!!game.folder.config && p.configFolder));
  const hasAch = !dl && !!game.ach && p.ach;

  return (
    <div className={"gp-bar" + (flow ? " flow" : "")}>
      <div className="gp-bar-row">
        {/* Left Island: Play + Update + Telemetry (or active Download) + HDR & Cloud + Launch Args */}
        <div className="gp-island gp-island-left">
          <div className="gp-bar-left">
            <PlayButton game={game} />
            {game.update && (
              <button className="gp-update" title={game.updateTip} onClick={() => fire("game.update")}>
                <span className="gp-update-disc"><Glyph code="E74A" size={14} /></span>
                <span><b>{t("gpUpdate")}</b><small>{t("gpNewVersion")}</small></span>
              </button>
            )}
          </div>

          {dl ? (
            <div className="gp-dl" title={dl.tip}>
              <div className="row"><b className="grow ellipsis">{dl.state}</b><span className="gp-dim">{dl.left}</span></div>
              <div className="row" style={{ gap: 8 }}>
                <div className="grow"><Meter value={dl.fraction} tone={dl.error ? "bad" : dl.paused ? "partial" : "accent"} height={5} busy={dl.indeterminate} /></div>
                {dl.canPause && <button className="gp-round" title={dl.pauseTip} onClick={() => fire("game.pause")}><Glyph code={dl.pauseGlyph} size={11} /></button>}
              </div>
              {dl.detail && <div className="gp-dim ellipsis" title={dl.detail}>{dl.detail}</div>}
            </div>
          ) : p.playStats ? (
            <div className="gp-stats" title={game.playTip}>
              <div className="gp-stat-cell">
                <small>{t("gpPlayTime")}</small>
                <b>{game.playTime}</b>
              </div>
              <div className="gp-stat-cell">
                <small>{t("gpLastPlayed")}</small>
                <b>{game.lastPlayed}</b>
              </div>
            </div>
          ) : null}

          {hasToggles && (
            <div className="gp-toggles">
              {p.hdr && (
                <button
                  data-tour="hdr"
                  className={"gp-flat tone-hdr" + (hdrActive ? " active" : "") + (game.hdr.smart ? " smart" : "")}
                  disabled={!game.hdr.enabled}
                  title={game.hdr.tip}
                  onClick={() => fire("game.hdr", { on: !game.hdr.smart })}
                >
                  {ic && <span className={"gp-sun " + sunClass}><Glyph code="E706" size={22} /></span>}
                  <span className="gp-flat-text">
                    <b>{t("gpHdr")}</b>
                    <small className={sunClass}>{game.hdr.smart ? t("gpSmart") : game.hdr.windowsOn ? t("onLabel") : t("offLabel")}</small>
                  </span>
                </button>
              )}
              {p.cloud && <CloudButton cloud={game.cloud} icons={ic} />}
            </div>
          )}

          {game.argsShown && (
            <input
              className="gp-args"
              value={args}
              disabled={!game.argsOk}
              placeholder={t("gpLaunchArgs")}
              onChange={(e) => setArgs(e.target.value)}
              onBlur={() => fire("game.args", { text: args })}
              onKeyDown={(e) => { if (e.key === "Enter") { fire("game.args", { text: args }); fire("game.play", { id: game.id }); } }}
            />
          )}
        </div>

        {/* Right Island: Folders + Achievements + Favorite & Settings */}
        <div className="gp-island gp-island-right">
          {hasFolders && game.folder && (
            <div className="gp-folders">
              {p.gameFolder && (
                <button className="gp-flat tone-game" title={game.folder.tip} onClick={() => fire("game.folder", { kind: "install" })}>
                  {ic && <span className="gp-ic" style={{ color: "var(--tintAmber)" }}><Glyph code="E838" size={22} /></span>}
                  <span className="gp-flat-text"><b>{tx("Game")}</b><small>{game.folder.size}</small></span>
                </button>
              )}
              {game.folder.saves && p.saveFolder && (
                <button className="gp-flat tone-saves" title={game.folder.saves.tip} onClick={() => fire("game.folder", { kind: "saves" })}>
                  {ic && <span className="gp-ic" style={{ color: "var(--tintBlue)" }}><Glyph code="E74E" size={22} /></span>}
                  <span className="gp-flat-text"><b>{tx("Saves")}</b><small>{game.folder.saves.size}</small></span>
                </button>
              )}
              {game.folder.config && p.configFolder && (
                <button className="gp-flat tone-config" title={game.folder.config.tip} onClick={() => fire("game.folder", { kind: "config" })}>
                  {ic && <span className="gp-ic" style={{ color: "var(--tintViolet)" }}><Glyph code="E90F" size={22} /></span>}
                  <span className="gp-flat-text"><b>{tx("Config")}</b><small>{game.folder.config.size}</small></span>
                </button>
              )}
            </div>
          )}

          {hasAch && game.ach && (
            <button
              className={"gp-stat-cell gp-ach-cell" + (game.ach.platinum ? " plat" : "")}
              title={game.ach.platinum ? t("gpPlatinum") : t("gpAchievements")}
              onClick={() => onOpenTab("ach")}
            >
              <small>{t("gpAchievements")}</small>
              <span className="gp-ach-val">
                <b>{game.ach.unlocked} / {game.ach.total}</b>
                <span className="gp-ach-track" aria-hidden>
                  <span className="gp-ach-fill" style={{ width: `${achPct}%` }} />
                </span>
              </span>
            </button>
          )}

          <div className="gp-actions">
            {!game.notInstalled && (
              <button className="gp-icon-btn" title={game.fav ? t("gpUnfavorite") : t("gpFavorite")} onClick={() => fire("game.fav")}>
                <Heart on={!!game.fav} size={24} />
              </button>
            )}
            <button
              className="gp-icon-btn"
              data-tour="more"
              title={t("gpGameSettings")}
              onClick={() => openProps({ id: game.id, page: "general" })}
              onContextMenu={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); openMenu({ id: game.id, owned: false, x: r.left, y: r.bottom }); }}
            >
              <Glyph code="E713" size={21} />
            </button>
          </div>
        </div>
      </div>

      {game.exeLine && p.modsPath && (
        <div className={"gp-exe selectable ellipsis" + (game.exeAlert ? " alert" : "")} title={game.exeLine}>
          {game.exeLine}
        </div>
      )}
    </div>
  );
}

// ---------- the tab row ----------

function TabRow({ tabs, tab, tabColored, showTabIcons, showSubIcons, onOpen, stuck, onTop, subtabs, activeSec, onPickSec }: {
  tabs: GameTabInfo[]; tab: string; tabColored: boolean; showTabIcons: boolean; showSubIcons: boolean; onOpen: (id: string) => void;
  stuck: boolean; onTop: () => void; subtabs: SubTabInfo[]; activeSec: string; onPickSec: (sec: string) => void;
}) {
  const firstOther = tabs.findIndex((x) => !x.home);
  const activeTabObj = tabs.find((x) => x.id === tab);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ item: GameTabInfo; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", onKey); };
  }, [menu]);

  const canDrop = (fromId: string | null, to: GameTabInfo) => {
    if (!fromId || fromId === to.id || fromId === "overview" || to.id === "overview") return false;
    const from = tabs.find((x) => x.id === fromId);
    return !!from && from.home === to.home;
  };

  const dropOn = (to: GameTabInfo) => {
    if (!canDrop(dragId, to)) return;
    const fromIdx = tabs.findIndex((x) => x.id === dragId);
    const toIdx = tabs.findIndex((x) => x.id === to.id);
    if (fromIdx < 0 || toIdx < 0) return;
    const before = fromIdx < toIdx ? (tabs[toIdx + 1]?.id ?? "") : to.id;
    fire("game.moveTab", { id: dragId, before });
    setDragId(null);
    setOverId(null);
  };

  return (
    <div className={"gp-tabs-bar-shell" + (stuck ? " stuck" : "")}>
      {stuck && (
        <div className="gp-stuck-side">
          <button className="gp-stuck-top" title="Scroll to top" onClick={onTop}><Glyph code="E74A" size={14} /></button>
        </div>
      )}
      <div className="gp-tabs-center">
        <div className="gp-tabs" role="tablist" data-tour="tabs">
          <span className="gp-tabs-lead" />
          {tabs.map((x, i) => (
            <span key={x.id} className="row" style={{ gap: 4 }}>
              {i === firstOther && i > 0 && <span className="gp-tabs-rule" />}
              <button
                role="tab"
                aria-selected={x.id === tab}
                draggable={x.id !== "overview"}
                className={"gp-tab" + (x.id === tab ? " on" : "") + (x.id === "overview" ? " home" : "") + (overId === x.id ? " over" : "")}
                title={x.name + "\n" + x.info + "\n" + t("gpTabsDragTip")}
                onClick={() => onOpen(x.id)}
                onDragStart={(e) => { if (x.id === "overview") { e.preventDefault(); return; } setDragId(x.id); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (canDrop(dragId, x)) { e.preventDefault(); if (overId !== x.id) setOverId(x.id); } }}
                onDrop={(e) => { e.preventDefault(); dropOn(x); }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ item: x, x: e.clientX, y: e.clientY }); }}
              >
                {(showTabIcons || x.id === "overview") && (
                  <span className="gp-tab-ic" style={tabColored ? { color: x.tint } : undefined}>
                    <TabIcon glyph={x.glyph} size={x.id === "overview" ? 22 : 16} />
                  </span>
                )}
                {x.id !== "overview" && <span className="gp-tab-name">{x.name}</span>}
                <i className="gp-tab-mark" />
              </button>
            </span>
          ))}
          <span className="gp-tabs-lead" />
          <button className="gp-tab gear" title={t("gpTabsTip")} onClick={() => openCustomize(tab === "overview" ? "dash" : "tabs")}><Glyph code="E713" size={14} /></button>
        </div>
        {subtabs.length > 0 && (
          <div className="gp-subtabs">
            <div className="gp-subtabs-track">
              {activeTabObj && <span className="gp-subtabs-prefix">{activeTabObj.name} &rsaquo;</span>}
              {subtabs.map((s) => (
                <button key={s.id} className={"gp-subtab" + (activeSec === s.id ? " on" : "")} title={s.info ?? s.label} onClick={() => onPickSec(s.id)}>
                  {showSubIcons && (
                    s.id === "quickpanel" ? (
                      <QuickPanelIcon size={14} color={tabColored ? s.tint : undefined} />
                    ) : <Glyph code={s.glyph} size={13} style={tabColored ? { color: s.tint } : undefined} />
                  )}
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {stuck && <div className="gp-stuck-side" />}
      {menu && (
        <Flyout at={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)}>
          <FlyItem glyph="ED1A" onSelect={() => { setMenu(null); fire("game.hideTab", { id: menu.item.id, everywhere: false }); }}>{f("gpTabsHideHere", menu.item.name)}</FlyItem>
          <FlyItem glyph="E8F4" onSelect={() => { setMenu(null); fire("game.hideTab", { id: menu.item.id, everywhere: true }); }}>{f("gpTabsHideEverywhere", menu.item.name)}</FlyItem>
          <FlySep />
          <FlyItem glyph="E713" onSelect={() => { setMenu(null); openCustomize("tabs"); }}>{t("gpTabsCustomize")}</FlyItem>
        </Flyout>
      )}
    </div>
  );
}

/** A tab's icon as TabStrip draws it (Icons.Make): a Segoe Fluent glyph, the custom Home hub mark, or the trophy path. */
export function TabIcon({ glyph, size }: { glyph: string; size: number }) {
  if (glyph === "trophy") return <TrophyGlyph size={size} />;
  if (glyph === "\uE80F") return <HomeGlyph size={size} />;
  // A fixed size: the tab strip's glyphs stay at 16 / 22 under Windows' text size (measured on the XAML strip at 130 %).
  return <Glyph code={glyph.codePointAt(0)!.toString(16)} size={size} style={{ fontSize: size }} />;
}

/** The launch bar's Cloud button and its menu (GamePage.Cloud: CloudButton, CloudButton_Click). */
export function CloudButton({ cloud, icons }: { cloud: GameCloudState | null; icons: boolean }) {
  const [items, setItems] = useState<CloudMenuItem[] | null>(null);
  const m = useFlyout();
  const show = async () => {
    if (m.open) { m.close(); return; }
    const res = await call<CloudMenuItem[] | null>("game.cloudMenu", {}).catch(() => null);
    if (!res) return;
    setItems(res); m.setOpen(true);
  };
  const c = cloud;
  return (
    <span style={{ position: "relative", display: "flex" }}>
      <button ref={m.ref} className={"gp-flat tone-cloud" + (c?.synced ? " active" : "")} title={c?.tip} onClick={() => void show()}>
        {icons && <span className="gp-ic gp-cloud-ic">
          {c?.busy ? <span className="spinner" style={{ color: "var(--tintCyan)" }} /> : <span style={{ color: c?.color }}><Glyph code={(c?.glyph ?? "").codePointAt(0)!.toString(16)} size={22} /></span>}
        </span>}
        <span className="gp-flat-text">
          <b className="gp-cloud-word">{t("gpCloud")}</b>
          {c && c.text && <small className={c.synced ? "synced" : ""} style={{ opacity: c.synced || c.lit || c.busy ? 1 : 0.75 }}>{c.text}</small>}
        </span>
      </button>
      {m.open && items && <Flyout anchor={m.ref} onClose={m.close} placement="top-start">{cloudRows(items)}</Flyout>}
    </span>
  );
}

/** The Cloud menu's rows (items from the app's "game.cloudMenu"), sub menus included. */
export function cloudRows(items: CloudMenuItem[]): React.ReactNode {
  return items.map((it, i) =>
    it.sep ? <FlySep key={i} />
    : it.note ? <FlyNote key={i}>{it.text}</FlyNote>
    : (
      <FlyItem
        key={i}
        glyph={(it.glyph ?? "").codePointAt(0)?.toString(16) ?? ""}
        disabled={!it.enabled}
        sub={it.sub && it.enabled ? cloudRows(it.sub) : undefined}
        onSelect={() => it.act && fire("game.cloudDo", { act: it.act, arg: it.arg ?? "" })}
      >
        {it.text}
      </FlyItem>
    ));
}

/** The reflection under the banner: FloorMirror's own picture (C#), for the banner's shape now (aspect in 0.05 steps). */
export function Floor({ game }: { game: GameState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<{ a: number; f: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const hero = el?.previousElementSibling as HTMLElement | null;
    if (!el || !hero) return;
    const measure = () => {
      const w = hero.offsetWidth, h = hero.offsetHeight;
      if (w <= 0 || h <= 0) return;
      const a = Math.round(w / h / 0.05) * 0.05, f = Math.round((el.offsetHeight / h) * 1000) / 1000;
      setShape((old) => (old && old.a === a && old.f === f ? old : { a, f }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(hero);
    return () => ro.disconnect();
  }, []);
  const src = shape && !isWebmUrl(game.hero) ? game.hero.replace("/hero/", "/floor/") + (game.hero.includes("?") ? "&" : "?") + `a=${shape.a.toFixed(2)}&f=${shape.f.toFixed(3)}` : null;
  return (
    <div className="gp-floor" ref={ref} aria-hidden>
      {src && <img decoding="async" src={src} alt="" draggable={false} />}
    </div>
  );
}
