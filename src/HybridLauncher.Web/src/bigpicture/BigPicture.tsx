import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call, fire, openMenu, openProps, useStore } from "../bridge";
import { Glyph, StoreMark, Trophy } from "../icons";
import { lastPointerState } from "../pad";
import { pageZoom, toPage } from "../scale";
import { ftx, t, tx, useTx } from "../strings";
import type { GameTile, PostGameSummaryData, RichLineData } from "../types";
import { BpPostGameCard } from "../components/PostGameSummary";
import { TechTag } from "../components/bits";
import { Rich } from "../pages/game/tabs";
import { playBpSound, setBpTestMuted } from "./bpAudio";
import { BpAutoSetup } from "./BpAutoSetup";
import { BpGameCloudTab, type BpCloudState } from "./BpCloudPanel";
import { BpProfile } from "./BpProfile";
import { BpSettings, type ConfirmModeState, type SettingsCat } from "./BpSettings";
import {
  bpEnsureFocus,
  focusedPadActions,
  padActions,
  onBpFocusChange,
  bpScrollElementIntoView,
  onNativeBpPadKey,
  registerBpHandlers,
  subscribeBpPadState,
  type BpPadStateSnapshot,
} from "./bpPad";
import { detectControllerKind, PadGlyph, PadLogo, PadPrompt, type PadLayout } from "./GamepadGlyphs";
import { QuickAccessMenu, QAM_TABS, type QamTab } from "./QuickAccessMenu";
import "./bp.css";

type BpTab = "home" | "library" | "downloads" | "profile" | "settings";
type LibFilter = "all" | "installed" | "notInstalled" | "favs" | "modded";
type LibSort = "recent" | "alpha" | "playtime";
type DetailTab = "overview" | "auto" | "mods" | "cloud" | "achievements" | "media";
type AchFilter = "all" | "unlocked" | "locked" | "rare";

interface BpCardData {
  id: string;
  title?: string;
  hero: string;
  hasHero: boolean;
  logo: string | null;
  playTime: string;
  lastPlayed: string;
  minutes: number;
  mods: { short: string; name: string; color: string; detail: string; tab: string; version?: string | null }[];
  ach: {
    unlocked: number;
    total: number;
    percent: number;
    bronze: number;
    silver: number;
    gold: number;
    platinum: boolean;
  } | null;
  api: string;
  storeLabel: string;
  fav: boolean;
  notInstalled: boolean;
  installing: boolean;
  hltb?: { main: number; extra: number; comp: number } | null;
  postGame?: PostGameSummaryData | null;
}

interface BpAchItem {
  key: string;
  name: string;
  description: string;
  unlocked: boolean;
  percent: number | null;
  tier: "Bronze" | "Silver" | "Gold";
  icon: string | null;
}

interface BpDetailsData {
  id: string;
  shortDesc: string;
  aboutLines?: RichLineData[];
  requirements?: { min: { name: string; value: string }[]; rec: { name: string; value: string }[] };
  storeUrl?: string;
  developers: string;
  publishers: string;
  genres: string;
  release: string;
  metacritic: number | null;
  size: string;
  screenshots: { thumb: string; full: string }[];
  achievements: BpAchItem[];
  tech: { text: string; frameGen: boolean }[];
}

interface BpEvent {
  gid?: string;
  title: string;
  url: string;
  kind: string;
  kindName: string;
  update: boolean;
  day: string;
  summary: string;
  image: string | null;
  build: string | null;
  buildUrl: string | null;
  version: string | null;
  outline: { heading: string; first: string }[];
  points: string[];
}

interface BpScoresData {
  metascore: number | null;
  criticVerdict: string;
  criticReviews: string;
  userScore: number | null;
  userRatings: string | null;
  url: string;
  notes: string | null;
}

interface BpReviewsData {
  label: string;
  recentLabel: string;
  up: number;
  down: number;
  share: number;
  url: string;
}

interface BpFeedData {
  id: string;
  spotlight: BpEvent | null;
  news: BpEvent[];
  history: string | null;
  scores: BpScoresData | null;
  reviews: BpReviewsData | null;
}

const BP_KIND_TINT: Record<string, string> = {
  MajorUpdate: "#F07F2A",
  Update: "#3D9BFF",
  SmallUpdate: "#22B8B0",
  Event: "#E05CB8",
  News: "#8B94A8",
};
const bpScoreColor = (n: number) => (n >= 75 ? "#00CE7A" : n >= 50 ? "#FFBD3F" : "#FF6874");

const BP_TABS: { id: BpTab; label: string; glyph: string }[] = [
  { id: "home", get label() { return tx("Games"); }, glyph: "E80F" },
  { id: "library", get label() { return tx("Library"); }, glyph: "E8F1" },
  { id: "downloads", get label() { return tx("Downloads"); }, glyph: "E896" },
  { id: "profile", get label() { return tx("Profile"); }, glyph: "E77B" },
  { id: "settings", get label() { return tx("Settings"); }, glyph: "E713" },
];

const DETAIL_TABS: { id: DetailTab; label: string; glyph: string }[] = [
  { id: "overview", get label() { return tx("Overview"); }, glyph: "E946" },
  { id: "auto", get label() { return tx("Auto-Setup"); }, glyph: "E9F5" },
  { id: "mods", get label() { return tx("Mods"); }, glyph: "E90F" },
  { id: "cloud", get label() { return tx("Cloud Saves"); }, glyph: "E753" },
  { id: "achievements", get label() { return tx("Achievements"); }, glyph: "trophy" },
  { id: "media", get label() { return tx("Media"); }, glyph: "EB9F" },
];



const KB_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M"],
];

function useClock(): string {
  const fmt = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const [now, setNow] = useState(fmt);
  useEffect(() => {
    const id = window.setInterval(() => setNow(fmt()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function gameHeroFallback(id: string) {
  return `https://hl.files/hero/${encodeURIComponent(id)}`;
}

export function BigPicture() {
  useTx();
  const shell = useStore((s) => s.shell);
  const lib = useStore((s) => s.library);
  const extras = useStore((s) => s.extras);
  const live = useStore((s) => s.live);
  const downloads = useStore((s) => s.downloads);
  const owned = useStore((s) => s.owned);
  const hw = useStore((s) => s.hardware);
  const profile = useStore((s) => s.profile);
  const artAt = useStore((s) => s.artAt);

  const [tab, setTab] = useState<BpTab>("home");
  const [detailGameId, setDetailGameId] = useState<string | null>(null);
  const [detailOwnedId, setDetailOwnedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [settingsCat, setSettingsCat] = useState<SettingsCat | null>(null);
  const settingsBackRef = useRef<(() => boolean) | null>(null);
  const [qamOpen, setQamOpen] = useState(false);
  const [qamTab, setQamTab] = useState<QamTab>("quick");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [libFilter, setLibFilter] = useState<LibFilter>("all");
  const [libSort, setLibSort] = useState<LibSort>("recent");
  const [actionSheetGameId, setActionSheetGameId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dlTab, setDlTab] = useState<"queue" | "storage" | "catalog">("queue");
  const [dlStore, setDlStore] = useState<string>("all");
  const [dlSearch, setDlSearch] = useState("");
  const [achFilter, setAchFilter] = useState<AchFilter>("all");
  const [selectedId, setSelectedId] = useState<string>("");
  const [libraryTileFocused, setLibraryTileFocused] = useState(false);
  const [cards, setCards] = useState<Record<string, BpCardData>>({});
  const [detailsMap, setDetailsMap] = useState<Record<string, BpDetailsData>>({});
  const [feedMap, setFeedMap] = useState<Record<string, BpFeedData>>({});
  const [newsFilter, setNewsFilter] = useState<"all" | "updates" | "news">("all");
  const [cloudMap, setCloudMap] = useState<Record<string, BpCloudState>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [brokenCovers, setBrokenCovers] = useState<Record<string, string>>({});
  const [padTesterOn, setPadTesterOn] = useState(false);
  const [padLive, setPadLive] = useState<BpPadStateSnapshot>({ pressed: [], lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 });
  const [confirmMode, setConfirmMode] = useState<ConfirmModeState | null>(null);
  setBpTestMuted(!!shell?.system?.mutedForTests);

  const [glyphPref, setGlyphPref] = useState<"auto" | PadLayout>(() => {
    try {
      const v = window.localStorage.getItem("hl.bp.glyphs");
      if (v === "xbox" || v === "playstation") return v;
    } catch {}
    return "auto";
  });

  const clock = useClock();
  const rootRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const [startupFade, setStartupFade] = useState(true);

  useEffect(() => {
    const id = window.setTimeout(() => setStartupFade(false), 780);
    return () => window.clearTimeout(id);
  }, []);

  // Composited Big Picture cursor: always visible on mouse activity (immune to AMD/DWM hardware cursor bugs),
  // hides instantaneously when any controller input arrives, and restores native cursor on exit.
  useEffect(() => {
    document.body.classList.add("in-bp");
    const el = cursorRef.current;
    let visible = !document.body.classList.contains("pad-focus") && lastPointerState.active && lastPointerState.x >= 0;

    const sync = (x: number, y: number, show: boolean, hoverTarget?: HTMLElement | null) => {
      if (!el) return;
      const z = pageZoom() || 1;
      el.style.transform = `translate3d(${toPage(x)}px, ${toPage(y)}px, 0) scale(${1 / z})`;
      el.style.opacity = show ? "1" : "0";
      const target = hoverTarget ?? (document.elementFromPoint(x, y) as HTMLElement | null);
      const clickable = !!target?.closest(
        "button, a, select, input, label, [role='button'], [role='tab'], .menu-item, .aw-tile, .aw-frame, .props-nav, .combo",
      );
      el.classList.toggle("pointer", clickable);
    };

    if (visible && el) sync(lastPointerState.x, lastPointerState.y, true);

    const onWake = (ev: Event) => {
      const detail = (ev as CustomEvent<{ x: number; y: number }>).detail;
      if (!detail) return;
      visible = true;
      sync(detail.x, detail.y, true);
    };

    const onPad = () => {
      if (!visible) return;
      visible = false;
      if (el) el.style.opacity = "0";
    };

    const onHoverMove = (e: MouseEvent) => {
      if (!el || !visible) return;
      sync(e.clientX, e.clientY, true, e.target as HTMLElement | null);
    };

    window.addEventListener("hl-pointer-wake", onWake);
    window.addEventListener("hl-pad-input", onPad);
    window.addEventListener("mousemove", onHoverMove, { passive: true });
    return () => {
      document.body.classList.remove("in-bp");
      window.removeEventListener("hl-pointer-wake", onWake);
      window.removeEventListener("hl-pad-input", onPad);
      window.removeEventListener("mousemove", onHoverMove);
    };
  }, []);

  const setGlyphMode = (v: "auto" | PadLayout) => {
    setGlyphPref(v);
    try {
      window.localStorage.setItem("hl.bp.glyphs", v);
    } catch {}
  };

  const detectedKind: PadLayout = shell?.system?.gamepad.kind === "playstation" ? "playstation" : "xbox";
  const padLayout: PadLayout = glyphPref === "auto" ? detectedKind : glyphPref;
  const controllerKind = detectControllerKind(shell?.system?.gamepad.names[0], padLayout);

  // Ordered installed/recent games list from library + shell
  const allGames = useMemo<GameTile[]>(() => {
    const out: GameTile[] = [];
    const seen = new Set<string>();
    const addId = (id: string) => {
      if (!id || seen.has(id)) return;
      const g = lib?.games[id];
      if (g) {
        seen.add(id);
        out.push(g);
      }
    };
    if (lib?.recent?.id) addId(lib.recent.id);
    for (const s of lib?.sections ?? []) {
      if (s.kind === "pinned") s.games.forEach(addId);
    }
    for (const s of lib?.sections ?? []) s.games.forEach(addId);
    if (out.length === 0 && shell?.sidebar.flatGames.length) {
      for (const sg of shell.sidebar.flatGames) {
        if (seen.has(sg.id)) continue;
        seen.add(sg.id);
        out.push({
          id: sg.id,
          title: sg.title,
          label: sg.storeLabel,
          store: sg.store,
          cover: sg.icon,
          installing: sg.installing,
          pinned: false,
        });
      }
    }
    return out;
  }, [lib, shell?.sidebar.flatGames]);

  const homeCarouselGames = useMemo(() => allGames.slice(0, 14), [allGames]);

  useEffect(() => {
    if (!selectedId || !allGames.some((g) => g.id === selectedId)) {
      const next = allGames[0]?.id ?? "";
      if (next) setSelectedId(next);
    }
  }, [allGames, selectedId]);

  // Preload uninstalled owned catalog so uninstalled games appear directly in Big Picture
  useEffect(() => {
    fire("dl.owned");
  }, []);

  // Initial console focus when entering Big Picture or switching top-level views / overlays
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (actionSheetGameId) bpEnsureFocus(".bp-action-sheet button");
      else if (helpOpen) bpEnsureFocus(".bp-help-modal button");
      else if (searchOpen) bpEnsureFocus(".bp-kb-key");
      else if (detailGameId || detailOwnedId) bpEnsureFocus(".bp-play-btn");
      else if (tab === "home") bpEnsureFocus(".bp-strip-card.active");
      else if (tab === "library") bpEnsureFocus(".bp-lib-tile, .bp-pill-filter.on");
      else if (tab === "downloads") bpEnsureFocus(".bp-dl-subtab.on, .bp-dl-live-card button, .bp-dl-hero button");
      else if (tab === "settings") bpEnsureFocus(".bp-settings-cat.on");
      else bpEnsureFocus();
    }, 16);
    return () => window.clearTimeout(id);
  }, [tab, detailGameId, detailOwnedId, searchOpen, actionSheetGameId, helpOpen]);

  // Ensure controller focus is always restored cleanly whenever WebView2 regains focus (e.g., after Game Bar closes)
  useEffect(() => {
    const onWinFocus = () => window.setTimeout(() => bpEnsureFocus(), 40);
    window.addEventListener("focus", onWinFocus);
    return () => window.removeEventListener("focus", onWinFocus);
  }, []);

  // Fetch rich card metadata (hero, logo, mods, trophies, HLTB) for the active game; refresh whenever artwork changes.
  const targetGameId = detailOwnedId ?? detailGameId ?? selectedId;
  useEffect(() => {
    if (!targetGameId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      call<BpCardData>("game.bpCard", { id: targetGameId })
        .then((res) => {
          if (!cancelled && res) setCards((prev) => ({ ...prev, [targetGameId]: res }));
        })
        .catch(() => {});
    }, cards[targetGameId] && !artAt ? 0 : 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [targetGameId, artAt]);

  // Prefetch metadata (hero, logo, trophies, mods, HLTB) for carousel items so scrolling updates seamlessly without flicker.
  useEffect(() => {
    if (tab !== "home" || homeCarouselGames.length === 0) return;
    let cancelled = false;
    const missing = homeCarouselGames.slice(0, 10).map((g) => g.id).filter((id) => !cards[id]);
    const timers = missing.map((id, idx) =>
      window.setTimeout(() => {
        if (cancelled) return;
        call<BpCardData>("game.bpCard", { id })
          .then((res) => {
            if (!cancelled && res) setCards((prev) => (prev[id] ? prev : { ...prev, [id]: res }));
          })
          .catch(() => {});
      }, 140 + idx * 90),
    );
    return () => {
      cancelled = true;
      timers.forEach((tid) => window.clearTimeout(tid));
    };
  }, [tab, homeCarouselGames]);

  // Fetch deep details (description, full achievement list, screenshots, upscaler tech) for Game Hub & active Home spotlight
  const detailsTargetId = detailOwnedId ?? detailGameId ?? (tab === "home" ? selectedId : "");
  const isHomeDetailsFetch = !detailOwnedId && !detailGameId && tab === "home";
  useEffect(() => {
    if (!detailsTargetId || detailsMap[detailsTargetId]) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      call<BpDetailsData>("game.bpDetails", { id: detailsTargetId })
        .then((res) => {
          if (!cancelled && res) setDetailsMap((prev) => ({ ...prev, [detailsTargetId]: res }));
        })
        .catch(() => {});
    }, isHomeDetailsFetch ? 180 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detailsTargetId, isHomeDetailsFetch]);

  // Fetch Spotlight, News, Steam Reviews and Metacritic Scores for active Home preview & Game Hub
  useEffect(() => {
    if (!detailsTargetId || feedMap[detailsTargetId]) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      call<BpFeedData>("game.bpFeed", { id: detailsTargetId })
        .then((res) => {
          if (!cancelled && res) setFeedMap((prev) => ({ ...prev, [detailsTargetId]: res }));
        })
        .catch(() => {});
    }, isHomeDetailsFetch ? 200 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detailsTargetId, isHomeDetailsFetch]);

  const refreshBpCloud = useCallback((id: string) => {
    if (!id) return;
    call<BpCloudState | null>("bp.gameCloud", { id })
      .then((res) => {
        if (res?.id) setCloudMap((prev) => ({ ...prev, [res.id]: res }));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!targetGameId) return;
    refreshBpCloud(targetGameId);
  }, [targetGameId, detailTab, refreshBpCloud]);

  useEffect(() => {
    const onCloud = (ev: Event) => {
      const c = (ev as CustomEvent<BpCloudState | null>).detail;
      if (c?.id) setCloudMap((prev) => ({ ...prev, [c.id]: c }));
    };
    const onOpenSettings = () => {
      setDetailGameId(null);
      setSettingsCat("cloud");
      setTab("settings");
    };
    const onOpenHelp = () => {
      playBpSound("select");
      setHelpOpen(true);
    };
    window.addEventListener("bp-cloud", onCloud);
    window.addEventListener("bp-open-cloud-settings", onOpenSettings);
    window.addEventListener("bp-open-help", onOpenHelp);
    return () => {
      window.removeEventListener("bp-cloud", onCloud);
      window.removeEventListener("bp-open-cloud-settings", onOpenSettings);
      window.removeEventListener("bp-open-help", onOpenHelp);
    };
  }, []);

  // Preload section data when navigating tabs
  useEffect(() => {
    if (tab === "library") {
      if (allGames.length > 0) fire("library.extras", { ids: allGames.slice(0, 60).map((g) => g.id) });
      fire("dl.owned");
    } else if (tab === "downloads") {
      fire("dl.reload");
      fire("dl.owned");
      fire("hw.refresh");
    } else if (tab === "settings") {
      fire("hw.refresh");
    }
  }, [tab, allGames.length]);

  // Live Controller Input Tester subscription (only active when Settings -> Controller Tester is open)
  useEffect(() => {
    const active = tab === "settings" && settingsCat === "controller" && padTesterOn && !qamOpen && !searchOpen;
    fire("pad.tester", { on: active });
    if (!active) return;
    const off = subscribeBpPadState(setPadLive);
    return () => {
      off();
      fire("pad.tester", { on: false });
    };
  }, [tab, settingsCat, padTesterOn, qamOpen, searchOpen]);

  // Display mode countdown revert timer inside Settings
  useEffect(() => {
    if (!confirmMode) return;
    if (confirmMode.seconds <= 0) {
      fire("hw.revertMode", { gdi: confirmMode.gdi, ...confirmMode.before });
      setConfirmMode(null);
      return;
    }
    const id = window.setTimeout(() => setConfirmMode((c) => (c ? { ...c, seconds: c.seconds - 1 } : null)), 1000);
    return () => window.clearTimeout(id);
  }, [confirmMode]);

  const activeGame = useMemo(
    () => allGames.find((g) => g.id === (detailGameId ?? selectedId)) ?? allGames[0] ?? null,
    [allGames, detailGameId, selectedId],
  );
  const activeCard = activeGame ? cards[activeGame.id] : undefined;
  const activeCloud = activeGame ? cloudMap[activeGame.id] : undefined;
  const activeDetails = detailGameId ? detailsMap[detailGameId] : undefined;
  const homeDetails = activeGame ? detailsMap[activeGame.id] : undefined;
  const activeFeed = detailGameId ? feedMap[detailGameId] : undefined;
  const homeFeed = activeGame ? feedMap[activeGame.id] : undefined;
  const activeSession = activeGame ? live.sessions[activeGame.id] : undefined;

  const toggleQam = useCallback((forcedTab?: QamTab) => {
    setQamOpen((prev) => {
      const next = forcedTab ? true : !prev;
      if (forcedTab) setQamTab(forcedTab);
      playBpSound(next ? "qamOpen" : "qamClose");
      if (!next) window.setTimeout(() => bpEnsureFocus(), 60);
      return next;
    });
  }, []);

  const launchGame = useCallback((id: string) => {
    playBpSound("launch");
    fire("library.launch", { id });
  }, []);

  const openDesktopGamePage = useCallback((id: string, tabId?: string) => {
    playBpSound("select");
    fire("shell.bigPicture", { on: false });
    fire("library.open", { id });
    if (tabId) window.setTimeout(() => fire("game.tab", { tab: tabId }), 140);
  }, []);

  const openOwnedView = useCallback((id: string, initialTab: DetailTab = "overview") => {
    playBpSound("select");
    setDetailGameId(null);
    setAchFilter("all");
    setDetailTab(initialTab);
    setDetailOwnedId(id);
    rootRef.current?.querySelector(".bp-main")?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openGameHub = useCallback((id: string, initialTab: DetailTab = "overview") => {
    if (!allGames.some((g) => g.id === id)) {
      openOwnedView(id, initialTab);
      return;
    }
    playBpSound("select");
    setLibraryTileFocused(false);
    setAchFilter("all");
    setSelectedId(id);
    setDetailOwnedId(null);
    setDetailGameId(id);
    setDetailTab(initialTab);
    rootRef.current?.querySelector(".bp-main")?.scrollTo({ top: 0, behavior: "smooth" });
  }, [allGames, openOwnedView]);

  const pickSurpriseGame = useCallback(() => {
    if (allGames.length === 0) return;
    const pool = allGames.filter((g) => g.id !== selectedId && !g.installing);
    const chosen = (pool.length > 0 ? pool : allGames)[Math.floor(Math.random() * (pool.length > 0 ? pool.length : allGames.length))];
    if (chosen) {
      playBpSound("select");
      setSelectedId(chosen.id);
      setDetailGameId(null);
      setDetailOwnedId(null);
      setTab("home");
      rootRef.current?.querySelector(".bp-main")?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [allGames, selectedId]);

  const cycleMainTab = useCallback((dir: -1 | 1) => {
    playBpSound("tab");
    setDetailGameId(null);
    setDetailOwnedId(null);
    setTab((cur) => {
      const idx = BP_TABS.findIndex((x) => x.id === cur);
      return BP_TABS[(idx + dir + BP_TABS.length) % BP_TABS.length].id;
    });
  }, []);

  // Register native console button handlers (called by C# Windows.Gaming.Input + physical keyboard)
  useEffect(() => {
    registerBpHandlers({
      onBack: () => {
        if (lightboxUrl) setLightboxUrl(null);
        else if (actionSheetGameId) {
          setActionSheetGameId(null);
          window.setTimeout(() => bpEnsureFocus(), 40);
        } else if (helpOpen) {
          setHelpOpen(false);
          window.setTimeout(() => bpEnsureFocus(), 40);
        } else if (searchOpen) setSearchOpen(false);
        else if (qamOpen) setQamOpen(false);
        else if (tab === "settings" && settingsBackRef.current?.()) return;
        else if (detailGameId) setDetailGameId(null);
        else if (detailOwnedId) setDetailOwnedId(null);
        else if (tab !== "home") setTab("home");
        else toggleQam("power");
      },
      onPlay: () => {
        const activeEl = document.activeElement as HTMLElement | null;
        const ownedTile = activeEl?.closest<HTMLElement>("[data-bp-owned]");
        if (ownedTile?.dataset.bpOwned) {
          playBpSound("launch");
          fire("owned.install", { id: ownedTile.dataset.bpOwned });
          return;
        }
        const focusedGameEl = activeEl?.closest<HTMLElement>("[data-bp-game]");
        const id = focusedGameEl?.dataset.bpGame ?? activeGame?.id;
        if (id) launchGame(id);
      },
      onOptions: (anchor) => {
        if (tab !== "home" && tab !== "library" && tab !== "downloads" && !detailGameId && !detailOwnedId) return;
        const ownedEl = anchor?.closest<HTMLElement>("[data-bp-owned]");
        if (ownedEl?.dataset.bpOwned) {
          openOwnedView(ownedEl.dataset.bpOwned);
          return;
        }
        const focusedGameEl = anchor?.closest<HTMLElement>("[data-bp-game]");
        const id = focusedGameEl?.dataset.bpGame ?? activeGame?.id;
        if (!id) return;
        playBpSound("select");
        setActionSheetGameId(id);
      },
      onSearch: () => {
        playBpSound("select");
        setSearchOpen((v) => !v);
      },
      onQam: () => {
        toggleQam();
      },
      onShoulder: (dir) => {
        if (qamOpen) {
          playBpSound("tab");
          const i = QAM_TABS.findIndex((q) => q.id === qamTab);
          setQamTab(QAM_TABS[(i + dir + QAM_TABS.length) % QAM_TABS.length].id);
          return;
        }
        if (detailOwnedId) {
          const ownedTabs: DetailTab[] = ["overview", "achievements", "media"];
          playBpSound("tab");
          const i = Math.max(0, ownedTabs.indexOf(detailTab));
          setDetailTab(ownedTabs[(i + dir + ownedTabs.length) % ownedTabs.length]);
          return;
        }
        if (detailGameId) {
          playBpSound("tab");
          const i = DETAIL_TABS.findIndex((d) => d.id === detailTab);
          setDetailTab(DETAIL_TABS[(i + dir + DETAIL_TABS.length) % DETAIL_TABS.length].id);
          return;
        }
        cycleMainTab(dir);
      },
      onSurprise: pickSurpriseGame,
      onHelp: () => {
        playBpSound("select");
        setHelpOpen((v) => !v);
      },
    });
    return () => registerBpHandlers(null);
  }, [
    lightboxUrl,
    actionSheetGameId,
    helpOpen,
    searchOpen,
    qamOpen,
    qamTab,
    detailGameId,
    detailOwnedId,
    detailTab,
    tab,
    activeGame?.id,
    toggleQam,
    launchGame,
    cycleMainTab,
    pickSurpriseGame,
  ]);

  // Physical keyboard console controls inside Big Picture (arrows, Enter, Esc, F11/Alt+Enter, Ctrl+2, /)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11" || (e.altKey && e.key === "Enter")) {
        e.preventDefault();
        fire("shell.bigPicture", { on: false });
        return;
      }
      if (e.ctrlKey && e.key === "2") {
        e.preventDefault();
        toggleQam();
        return;
      }
      const inInput = document.activeElement instanceof HTMLInputElement && document.activeElement.type !== "range";
      if (inInput) {
        if (e.key === "Escape") {
          e.preventDefault();
          onNativeBpPadKey("B");
        }
        return;
      }
      switch (e.key) {
        case "ArrowUp": e.preventDefault(); onNativeBpPadKey("Up"); break;
        case "ArrowDown": e.preventDefault(); onNativeBpPadKey("Down"); break;
        case "ArrowLeft": e.preventDefault(); onNativeBpPadKey("Left"); break;
        case "ArrowRight": e.preventDefault(); onNativeBpPadKey("Right"); break;
        case "Enter": e.preventDefault(); onNativeBpPadKey("A"); break;
        case "Escape": e.preventDefault(); onNativeBpPadKey("B"); break;
        case "/": e.preventDefault(); onNativeBpPadKey("View"); break;
        case "[": e.preventDefault(); onNativeBpPadKey("LB"); break;
        case "]": e.preventDefault(); onNativeBpPadKey("RB"); break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleQam]);

  const filteredGames = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = allGames.filter((g) => {
      if (q && !g.title.toLowerCase().includes(q) && !g.label.toLowerCase().includes(q)) return false;
      if (libFilter === "favs") return g.pinned;
      if (libFilter === "installed") return !g.installing;
      if (libFilter === "modded") {
        const ex = extras[g.id];
        return !!ex && ex.mods.length > 0;
      }
      return true;
    });
    if (libSort === "alpha") return [...list].sort((a, b) => a.title.localeCompare(b.title));
    if (libSort === "playtime") return [...list].sort((a, b) => (extras[b.id]?.minutes ?? 0) - (extras[a.id]?.minutes ?? 0));
    return list;
  }, [allGames, searchText, libFilter, libSort, extras]);

  const uninstalledLibrary = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const source = (owned?.items?.length ?? 0) > 0 ? owned!.items : Object.values(lib?.owned ?? {});
    return source.filter((g) => !g.installed && (!q || g.name.toLowerCase().includes(q)));
  }, [owned?.items, lib?.owned, searchText]);

  const downloadableOwned = useMemo(() => {
    const q = dlSearch.trim().toLowerCase();
    return (owned?.items ?? []).filter((g) =>
      !g.installed
      && (dlStore === "all" || g.store === dlStore)
      && (!q || g.name.toLowerCase().includes(q)),
    );
  }, [owned?.items, dlStore, dlSearch]);

  const selectCarouselGame = (id: string, scrollFromClickEl?: HTMLElement | null) => {
    setLibraryTileFocused(false);
    if (selectedId !== id) {
      playBpSound("nav");
      setSelectedId(id);
    }
    if (scrollFromClickEl) bpScrollElementIntoView(scrollFromClickEl);
  };

  const focusLibraryStripTile = () => {
    if (!libraryTileFocused) {
      playBpSound("nav");
      setLibraryTileFocused(true);
    }
  };

  const setDisplayMode = async (gdi: string, curW: number, curH: number, curHz: number, w: number, h: number, hz: number) => {
    const before = { w: curW, h: curH, hz: curHz };
    const res = await call<{ ok?: boolean }>("hw.setMode", { gdi, w, h, hz }).catch(() => null);
    if (res?.ok) setConfirmMode({ gdi, before, wanted: { w, h, hz }, seconds: 15 });
  };

  const unread = shell?.title.unread ?? 0;
  const dlActive = shell?.sidebar.downloadsActive ?? 0;
  const power = shell?.system?.power;
  const padConnected = shell?.system?.gamepad.connected ?? false;
  const profileChip = shell?.sidebar.profile;
  const detailOwnedGame = useMemo(() => {
    if (!detailOwnedId) return null;
    const fromOwned = (owned?.items ?? []).find((x) => x.id === detailOwnedId);
    if (fromOwned) return fromOwned;
    const fromLib = lib?.owned?.[detailOwnedId];
    if (fromLib) {
      return {
        id: fromLib.id,
        name: fromLib.name,
        store: fromLib.store,
        cover: fromLib.cover,
        installed: false,
      };
    }
    const card = cards[detailOwnedId];
    const mp = profile?.mostPlayed.find((x) => x.id === detailOwnedId);
    if (mp) {
      return {
        id: mp.id,
        name: mp.title,
        store: card?.storeLabel?.toLowerCase() ?? "steam",
        cover: mp.cover,
        installed: false,
      };
    }
    const unl = profile?.unlocks.find((u) => u.gameId === detailOwnedId);
    if (unl) {
      return {
        id: unl.gameId,
        name: card?.title || unl.game,
        store: card?.storeLabel?.toLowerCase() ?? "steam",
        cover: card?.hero || "",
        installed: false,
      };
    }
    if (card) {
      return {
        id: detailOwnedId,
        name: card.title || detailOwnedId,
        store: card.storeLabel?.toLowerCase() ?? "steam",
        cover: card.hero || "",
        installed: false,
      };
    }
    return {
      id: detailOwnedId,
      name: detailOwnedId,
      store: "steam",
      cover: "",
      installed: false,
    };
  }, [detailOwnedId, owned?.items, lib?.owned, profile?.mostPlayed, profile?.unlocks, cards]);
  const ownedCard = detailOwnedGame ? cards[detailOwnedGame.id] : undefined;
  const ownedDetails = detailOwnedGame ? detailsMap[detailOwnedGame.id] : undefined;
  const heroImageUrl = detailOwnedGame
    ? (ownedCard?.hasHero && ownedCard.hero ? ownedCard.hero : detailOwnedGame.cover)
    : activeGame
      ? (activeCard?.hasHero === false ? activeGame.cover : (activeCard?.hero || gameHeroFallback(activeGame.id)))
      : "";
  const showHeroBackdrop = !!heroImageUrl && (!!detailOwnedGame || (!!activeGame && (tab === "home" || !!detailGameId)));
  const fallbackBackdrop = detailOwnedGame
    ? !(ownedCard?.hasHero && ownedCard.hero)
    : activeCard?.hasHero === false;

  // Preload incoming backdrop off-screen before crossfading so switching games never flashes or leaves stale after-images.
  const [bgLayers, setBgLayers] = useState<{
    base: { url: string; fallback: boolean; leaving: boolean } | null;
    incoming: { url: string; fallback: boolean; ready: boolean } | null;
  }>({ base: null, incoming: null });
  const activeBgUrlRef = useRef("");

  useEffect(() => {
    if (!showHeroBackdrop || !heroImageUrl) {
      activeBgUrlRef.current = "";
      setBgLayers({ base: null, incoming: null });
      return;
    }
    if (activeBgUrlRef.current === heroImageUrl) {
      setBgLayers((s) => (s.base && s.base.url === heroImageUrl && s.base.fallback !== fallbackBackdrop
        ? { ...s, base: { ...s.base, fallback: fallbackBackdrop } }
        : s));
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let doneTimer = 0;
    const pre = new Image();

    const commitCrossfade = () => {
      if (cancelled) return;
      activeBgUrlRef.current = heroImageUrl;
      setBgLayers((s) => ({
        base: s.base ? { ...s.base, leaving: true } : null,
        incoming: { url: heroImageUrl, fallback: fallbackBackdrop, ready: false },
      }));
      rafId = requestAnimationFrame(() => {
        if (cancelled) return;
        setBgLayers((s) => (s.incoming ? { ...s, incoming: { ...s.incoming, ready: true } } : s));
      });
      doneTimer = window.setTimeout(() => {
        if (cancelled) return;
        setBgLayers({
          base: { url: heroImageUrl, fallback: fallbackBackdrop, leaving: false },
          incoming: null,
        });
      }, 280);
    };

    pre.onload = () => {
      if (typeof pre.decode === "function") pre.decode().then(commitCrossfade, commitCrossfade);
      else commitCrossfade();
    };
    pre.onerror = commitCrossfade;
    pre.src = heroImageUrl;
    if (pre.complete) {
      if (typeof pre.decode === "function") pre.decode().then(commitCrossfade, commitCrossfade);
      else commitCrossfade();
    }

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (doneTimer) window.clearTimeout(doneTimer);
    };
  }, [showHeroBackdrop, heroImageUrl, fallbackBackdrop]);

  const renderAchievementsPanel = (card?: BpCardData, details?: BpDetailsData) => (
    <div className="bp-ach-hub">
      <div className="bp-trophy-banner">
        <div className="bp-trophy-ring" style={{ ["--pct" as string]: `${card?.ach?.percent ?? 0}%` }}>
          <div className="bp-trophy-ring-inner">
            <strong>{card?.ach?.percent ?? 0}%</strong>
          </div>
        </div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="bp-panel-title" style={{ marginBottom: 4 }}>{tx("Achievements")}</div>
          <div className="muted">
            {card?.ach
              ? `${card.ach.unlocked} of ${card.ach.total} trophies earned`
              : tx("No achievements for this game yet")}
          </div>
          <div className="bp-filter-pills" style={{ marginTop: 12 }}>
            {([
              ["all", `All (${details?.achievements.length ?? 0})`],
              ["unlocked", `Earned (${card?.ach?.unlocked ?? 0})`],
              ["locked", `Locked (${Math.max(0, (details?.achievements.length ?? 0) - (card?.ach?.unlocked ?? 0))})`],
              ["rare", "Rare (<15%)"],
            ] as [AchFilter, string][]).map(([fid, flabel]) => (
              <button
                key={fid}
                type="button"
                className={"bp-pill-filter" + (achFilter === fid ? " on" : "")}
                onClick={() => {
                  playBpSound("tab");
                  setAchFilter(fid);
                }}
              >
                {flabel}
              </button>
            ))}
          </div>
        </div>

        {card?.ach && (
          <div className="bp-tier-cards">
            {card.ach.platinum && (
              <div className="bp-tier-box plat">
                <Trophy size={22} tier="Platinum" />
                <div><strong>1</strong><span>{tx("Platinum")}</span></div>
              </div>
            )}
            <div className="bp-tier-box gold">
              <Trophy size={22} tier="Gold" />
              <div><strong>{card.ach.gold}</strong><span>{tx("Gold")}</span></div>
            </div>
            <div className="bp-tier-box silver">
              <Trophy size={22} tier="Silver" />
              <div><strong>{card.ach.silver}</strong><span>{tx("Silver")}</span></div>
            </div>
            <div className="bp-tier-box bronze">
              <Trophy size={22} tier="Bronze" />
              <div><strong>{card.ach.bronze}</strong><span>{tx("Bronze")}</span></div>
            </div>
          </div>
        )}
      </div>

      {(() => {
        const list = (details?.achievements ?? []).filter((a) => {
          if (achFilter === "unlocked") return a.unlocked;
          if (achFilter === "locked") return !a.unlocked;
          if (achFilter === "rare") return a.percent !== null && a.percent < 15;
          return true;
        });
        return list.length > 0 ? (
          <div className="bp-ach-grid">
            {list.map((a) => {
              const rarityLabel = a.percent === null ? null
                : a.percent < 5 ? tx("Ultra rare")
                : a.percent < 15 ? tx("Very rare")
                : a.percent < 35 ? "Rare"
                : "Common";
              return (
                <div key={a.key} className={"bp-ach-row" + (a.unlocked ? " unlocked" : "") + " tier-" + a.tier.toLowerCase()}>
                  <div className="bp-ach-ic">
                    {a.icon ? <img src={a.icon} alt="" /> : <Trophy size={24} tier={a.tier} />}
                  </div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="bp-ach-name">{a.name}</div>
                    <div className="bp-ach-desc">{a.description || "Hidden trophy details"}</div>
                    <div className="bp-ach-badges">
                      <span className="row" style={{ gap: 5, color: a.tier === "Gold" ? "#f6c945" : a.tier === "Silver" ? "#c9d4e4" : "#d68d5e" }}>
                        <Trophy size={12} tier={a.tier} />
                        <span>{a.tier}</span>
                      </span>
                      {rarityLabel && <span className="bp-ach-rarity">{rarityLabel} · {a.percent}%</span>}
                      {a.unlocked && <span className="bp-ach-earned">{tx("Unlocked")}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bp-panel bp-empty">{tx("No achievements match this filter.")}</div>
        );
      })()}
    </div>
  );

  const renderMediaPanel = (details?: BpDetailsData) => (
    <div className="bp-panel">
      <div className="bp-panel-title">{tx("Screenshots")}</div>
      {details?.screenshots.length ? (
        <div className="bp-shots-grid">
          {details.screenshots.map((sc, i) => (
            <button key={i} type="button" className="bp-shot-card" onClick={() => setLightboxUrl(sc.full)}>
              <img src={sc.thumb} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      ) : (
        <div className="bp-empty">{tx("No screenshots available for this title.")}</div>
      )}
    </div>
  );

  return (
    <div ref={rootRef} className="bp-root" role="region" aria-label={tx("Big Picture Mode")}>
      {/* Dynamic PS5-inspired Atmospheric Backdrop */}
      {showHeroBackdrop ? (
        <div className="bp-backdrop" aria-hidden>
          {bgLayers.base && (
            <img
              key={"base-" + bgLayers.base.url}
              src={bgLayers.base.url}
              alt=""
              className={
                "bp-backdrop-img base"
                + (bgLayers.base.fallback ? " fallback" : "")
                + (bgLayers.base.leaving ? " leaving" : "")
              }
            />
          )}
          {bgLayers.incoming && (
            <img
              key={"in-" + bgLayers.incoming.url}
              src={bgLayers.incoming.url}
              alt=""
              className={
                "bp-backdrop-img incoming"
                + (bgLayers.incoming.fallback ? " fallback" : "")
                + (bgLayers.incoming.ready ? " ready" : "")
              }
            />
          )}
          <div className="bp-backdrop-glow" />
          <div className="bp-backdrop-scrim" />
        </div>
      ) : (
        <div className="bp-backdrop-solid" aria-hidden />
      )}

      {startupFade && (
        <div className="bp-startup-veil" aria-hidden>
          <div className="bp-startup-badge">
            <span className="neon-logo">
              <span className="neon-word">HYBRID</span>
              <span className="neon-bar" />
            </span>
          </div>
        </div>
      )}

      {/* Console Top Bar */}
      <header className="bp-topbar" data-bp-zone="topbar" data-bp-flow="row">
        <div className="bp-top-left">
          <div className="bp-brand">
            <span className="neon-logo">
              <span className="neon-word">HYBRID</span>
              <span className="neon-bar" />
            </span>
          </div>

          <nav className="bp-nav" aria-label={tx("Sections")}>
            {BP_TABS.map((item) => {
              const on = !detailGameId && !detailOwnedId && tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-bp-active={on ? "true" : undefined}
                  className={"bp-nav-tab" + (on ? " on" : "")}
                  onClick={() => {
                    playBpSound("tab");
                    setDetailGameId(null);
                    setDetailOwnedId(null);
                    setTab(item.id);
                  }}
                >
                  <span>{item.label}</span>
                  {item.id === "downloads" && dlActive > 0 && <span className="bp-tab-badge">{dlActive}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="bp-top-right">
          <div className="bp-top-actions">
            <button
              type="button"
              className="bp-status-btn"
              title={tx("Search games (View, /)")}
              aria-label={tx("Search games")}
              onClick={() => {
                playBpSound("select");
                setSearchOpen(true);
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.0" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.8-3.8" />
              </svg>
            </button>

            <button
              type="button"
              className={"bp-status-btn" + (qamOpen && qamTab === "notifications" ? " on" : "")}
              title={t("notifications")}
              aria-label={t("notifications")}
              onClick={() => toggleQam("notifications")}
            >
              <Glyph code="EA8F" size={17} />
              {unread > 0 && <span className="bp-dot-badge">{unread > 9 ? "9+" : unread}</span>}
            </button>

            <button
              type="button"
              className={"bp-status-btn" + (qamOpen && qamTab === "theme" ? " on" : "")}
              title={tx("Theme")}
              aria-label={tx("Theme")}
              onClick={() => toggleQam("theme")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="13.5" cy="6.5" r="1.1" fill="currentColor" />
                <circle cx="17.5" cy="10.5" r="1.1" fill="currentColor" />
                <circle cx="8.5" cy="7.5" r="1.1" fill="currentColor" />
                <circle cx="6.5" cy="12.5" r="1.1" fill="currentColor" />
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6z" />
              </svg>
            </button>

            <button
              type="button"
              className={"bp-status-btn" + (qamOpen && qamTab !== "theme" && qamTab !== "notifications" ? " on" : "")}
              title={tx("Quick access (Home, Menu, Ctrl+2)")}
              aria-label={tx("Quick access")}
              onClick={() => toggleQam()}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <line x1="4" x2="20" y1="7" y2="7" />
                <circle cx="9" cy="7" r="2.2" fill="currentColor" />
                <line x1="4" x2="20" y1="17" y2="17" />
                <circle cx="15" cy="17" r="2.2" fill="currentColor" />
              </svg>
            </button>
          </div>

          <button
            type="button"
            className="bp-profile-chip"
            onClick={() => {
              playBpSound("tab");
              setDetailGameId(null);
              setTab("profile");
            }}
            title={profileChip?.hasProfile ? profileChip.name : "Profile"}
            aria-label={profileChip?.hasProfile ? profileChip.name : "Profile"}
          >
            <div className="bp-profile-av">
              {profileChip?.hasProfile ? (
                profileChip.avatar ? <img src={profileChip.avatar} alt="" /> : <span>{profileChip.initials}</span>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                </svg>
              )}
              <span className="bp-profile-online" aria-hidden />
            </div>
            {profileChip?.hasProfile && <span className="bp-profile-name">{profileChip.name}</span>}
          </button>

          <div className="bp-sys-pills">
            {padConnected && (
              <span className="bp-sys-pill pad" title={shell?.system?.gamepad.names.join(", ") || "Controller connected"}>
                <PadLogo name={shell?.system?.gamepad.names[0]} layout={padLayout} size={17} markOf={(st, sz) => <StoreMark store={st} size={sz} color="#fff" />} />
              </span>
            )}
            {power?.hasBattery && (
              <span className="bp-sys-pill" title={`Battery ${power.percent}%`}>
                <Glyph code={power.charging ? "E83E" : "E854"} size={14} />
                <span>{power.percent}%</span>
              </span>
            )}
            <span className="bp-clock">{clock}</span>
          </div>

          <button
            type="button"
            className="bp-exit-btn"
            title={tx("Back to the desktop (F11)")}
            aria-label={tx("Back to the desktop")}
            onClick={() => fire("shell.bigPicture", { on: false })}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.0" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="2" y="4" width="20" height="13" rx="2.5" />
              <path d="M8 20h8" />
              <path d="M12 17v3" />
            </svg>
            <span>{tx("Desktop")}</span>
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="bp-main">
        {/* ---------- Integrated Game Hub View (inside Big Picture!) ---------- */}
        {detailGameId && activeGame ? (
          <div className="bp-detail">
            <div className="bp-detail-top" data-bp-zone="detail-top" data-bp-flow="row">
              <span className="bp-meta-pill"><StoreMark store={activeGame.store} size={13} /> {activeCard?.storeLabel ?? activeGame.label}</span>
              {activeCard?.api && <span className="bp-meta-pill">{activeCard.api}</span>}
              {activeDetails?.size && <span className="bp-meta-pill">{activeDetails.size}</span>}
              {activeDetails?.metacritic && (
                <span className="bp-meta-pill score">Metacritic {activeDetails.metacritic}</span>
              )}
            </div>

            <div className="bp-hero-identity">
              {activeCard?.logo ? (
                <img src={activeCard.logo} alt={activeGame.title} className="bp-hero-logo" />
              ) : (
                <h1 className="bp-hero-title">{activeGame.title}</h1>
              )}

              <div className="bp-hero-actions" data-bp-zone="detail-actions" data-bp-flow="row">
                <button
                  type="button"
                  data-bp-game={activeGame.id}
                  data-bp-active="true"
                  className={"bp-play-btn" + (activeSession === "running" ? " running" : "")}
                  onClick={() => launchGame(activeGame.id)}
                >
                  <Glyph code={activeSession === "running" ? "E71A" : "E768"} size={17} />
                  <span>{activeSession === "running" ? tx("Stop the game") : activeSession === "starting" ? "Starting…" : t("play")}</span>
                </button>

                <button
                  type="button"
                  className="bp-action-btn"
                  onClick={() => {
                    playBpSound("select");
                    openProps({ id: activeGame.id, page: "custom" });
                  }}
                >
                  <Glyph code="E790" size={16} />
                  <span>{tx("Artwork")}</span>
                </button>

                <button
                  type="button"
                  className="bp-action-circle"
                  title={tx("Options")}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    openMenu({ id: activeGame.id, owned: false, x: r.left, y: r.bottom + 8 });
                  }}
                >
                  <Glyph code="E712" size={16} />
                </button>
              </div>
            </div>

            <div className="bp-detail-tabs" role="tablist" data-bp-zone="detail-tabs" data-bp-flow="row" data-bp-wrap="1">
              {DETAIL_TABS.map((dt) => {
                const on = detailTab === dt.id;
                return (
                  <button
                    key={dt.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    data-bp-active={on ? "true" : undefined}
                    className={"bp-detail-tab" + (on ? " on" : "")}
                    onClick={() => {
                      playBpSound("tab");
                      setDetailTab(dt.id);
                    }}
                  >
                    <Glyph code={dt.glyph} size={14} />
                    <span>{dt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="bp-detail-body" data-bp-zone="detail-body">
              {detailTab === "overview" && (
                <div className="bp-detail-grid">
                  {activeCard?.postGame && (
                    <div className="span2">
                      <BpPostGameCard
                        gameId={activeGame.id}
                        data={activeCard.postGame}
                        onOpenAch={() => setDetailTab("achievements")}
                      />
                    </div>
                  )}
                  {activeFeed?.spotlight && (() => {
                    const spot = activeFeed.spotlight;
                    const tint = BP_KIND_TINT[spot.kind] ?? "#F07F2A";
                    return (
                      <div className="bp-panel bp-spot-panel span2" data-bp-zone="detail-spotlight" data-bp-flow="grid">
                        <div className="bp-spot-grid">
                          {spot.image && <img className="bp-spot-pic" src={spot.image} alt="" loading="lazy" />}
                          <div className="bp-spot-copy">
                            <div className="row" style={{ gap: 10 }}>
                              <span className="bp-kind-pill" style={{ background: tint }}>{spot.kindName}</span>
                              <span className="muted small">{spot.day}</span>
                            </div>
                            <div className="bp-spot-title">{spot.title}</div>
                            {spot.summary && <p className="bp-spot-summary">{spot.summary}</p>}
                            <div className="row wrap" style={{ gap: 8, marginTop: 4 }}>
                              <button
                                type="button"
                                className="bp-chip-btn primary"
                                onClick={() => {
                                  playBpSound("select");
                                  fire("game.open", { url: spot.url });
                                }}
                              >
                                <Glyph code="E8A7" size={13} />
                                <span>{spot.update ? t("dashReadNotes") : t("dashReadPost")}</span>
                              </button>
                              {spot.buildUrl && (
                                <button
                                  type="button"
                                  className="bp-chip-btn"
                                  onClick={() => {
                                    playBpSound("select");
                                    fire("game.open", { url: spot.buildUrl! });
                                  }}
                                >
                                  <span>{spot.build}</span>
                                  <Glyph code="E8A7" size={12} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                        {spot.outline.length > 0 ? (
                          <div className="bp-spot-outline">
                            {spot.outline.slice(0, 6).map((o) => (
                              <button
                                key={o.heading}
                                type="button"
                                className="bp-spot-tile"
                                onClick={() => {
                                  playBpSound("select");
                                  fire("game.open", { url: spot.url });
                                }}
                              >
                                <strong className="ellipsis">{o.heading}</strong>
                                <span>{o.first}</span>
                              </button>
                            ))}
                          </div>
                        ) : spot.points.length > 0 ? (
                          <div className="bp-spot-points">
                            {spot.points.map((pt) => (
                              <div key={pt} className="bp-spot-point"><i style={{ background: tint }} /><span>{pt}</span></div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}

                  {activeFeed && activeFeed.news.length > 0 && (() => {
                    const filtered = activeFeed.news.filter((e) => newsFilter === "all" || e.update === (newsFilter === "updates"));
                    return (
                      <div className="bp-panel span2" data-bp-zone="detail-news" data-bp-flow="grid">
                        <div className="bp-news-head">
                          <div className="bp-panel-title" style={{ marginBottom: 0 }}>{tx("News")}</div>
                          <div className="bp-news-tabs" role="tablist">
                            {(["all", "updates", "news"] as const).map((k) => (
                              <button
                                key={k}
                                type="button"
                                role="tab"
                                aria-selected={newsFilter === k}
                                className={"bp-chip-btn" + (newsFilter === k ? " primary" : "")}
                                onClick={() => {
                                  playBpSound("tab");
                                  setNewsFilter(k);
                                }}
                              >
                                {k === "all" ? t("dashAll") : k === "updates" ? t("dashUpdates") : t("gpNews")}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="bp-news-list">
                          {filtered.length === 0 ? (
                            <div className="muted">{t("dashNoPosts")}</div>
                          ) : (
                            filtered.slice(0, 5).map((ev) => {
                              const tint = BP_KIND_TINT[ev.kind] ?? "#8B94A8";
                              const pts = ev.points.length > 0 ? ev.points.slice(0, 3) : ev.outline.slice(0, 3).map((o) => o.heading);
                              return (
                                <button
                                  key={ev.url + ev.title}
                                  type="button"
                                  className="bp-news-item"
                                  onClick={() => {
                                    playBpSound("select");
                                    fire("game.open", { url: ev.url });
                                  }}
                                >
                                  {ev.image && <img src={ev.image} alt="" loading="lazy" />}
                                  <div className="bp-news-copy">
                                    <div className="row" style={{ gap: 8 }}>
                                      <span className="bp-news-kind" style={{ color: tint }}>{ev.kindName}</span>
                                      <span className="muted small">{ev.day}</span>
                                    </div>
                                    <div className="bp-news-title">{ev.title}</div>
                                    {ev.summary && <div className="bp-news-sum">{ev.summary}</div>}
                                    {pts.length > 0 && (
                                      <div className="bp-news-pts">
                                        {pts.map((pt) => <span key={pt} className="ellipsis"><i style={{ background: tint }} />{pt}</span>)}
                                      </div>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {((activeDetails?.aboutLines?.length ?? 0) > 0 || activeDetails?.shortDesc || activeDetails?.developers || activeDetails?.publishers || activeDetails?.release || activeDetails?.genres) && (
                  <div className="bp-panel span2" data-bp-zone="detail-about">
                    <div className="row between" style={{ marginBottom: 12 }}>
                      <div className="bp-panel-title" style={{ marginBottom: 0 }}>{ftx("About {0}", activeGame.title)}</div>
                      {activeDetails?.storeUrl && (
                        <button
                          type="button"
                          className="bp-chip-btn"
                          onClick={() => {
                            playBpSound("select");
                            fire("game.open", { url: activeDetails.storeUrl! });
                          }}
                        >
                          <span>{activeCard?.storeLabel ?? activeGame.label}</span>
                          <Glyph code="E8A7" size={12} />
                        </button>
                      )}
                    </div>
                    {(activeDetails?.aboutLines?.length ?? 0) > 0 ? (
                      <div className="bp-rich-wrap">
                        {activeDetails?.shortDesc && <p className="bp-desc">{activeDetails.shortDesc}</p>}
                        <Rich lines={activeDetails!.aboutLines!} />
                      </div>
                    ) : activeDetails?.shortDesc ? (
                      <p className="bp-desc">{activeDetails.shortDesc}</p>
                    ) : null}
                    <div className="bp-facts-grid">
                      {activeDetails?.developers && <div><span>{tx("Developer")}</span><strong>{activeDetails.developers}</strong></div>}
                      {activeDetails?.publishers && <div><span>{tx("Publisher")}</span><strong>{activeDetails.publishers}</strong></div>}
                      {activeDetails?.release && <div><span>{tx("Released")}</span><strong>{activeDetails.release}</strong></div>}
                      {activeDetails?.genres && <div><span>{tx("Genres")}</span><strong>{activeDetails.genres}</strong></div>}
                    </div>
                  </div>
                  )}

                  {(activeFeed?.reviews || activeFeed?.scores?.metascore != null || activeFeed?.scores?.userScore != null) && (() => {
                    const rev = activeFeed?.reviews;
                    const sc = activeFeed?.scores;
                    const steamPct = rev ? Math.round(rev.share * 100) : 0;
                    const steamColor = bpScoreColor(steamPct);
                    return (
                      <div className="bp-panel" data-bp-zone="detail-scores" data-bp-flow="grid">
                        <div className="bp-panel-title">{tx("Scores")}</div>
                        <div className="bp-scores-stack">
                          {rev && (
                            <button
                              type="button"
                              className="bp-score-card"
                              style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${steamColor} 18%, transparent), rgba(255,255,255,0.03))` }}
                              onClick={() => {
                                playBpSound("select");
                                fire("game.open", { url: rev.url });
                              }}
                            >
                              <span className="bp-score-num" style={{ background: steamColor }}>{steamPct}%</span>
                              <span className="bp-score-copy">
                                <small>STEAM</small>
                                <strong style={{ color: steamColor }}>{rev.label}</strong>
                                <span className="muted small ellipsis">
                                  {rev.recentLabel ? ftx("Recent: {0}", rev.recentLabel) : `${(rev.up + rev.down).toLocaleString()} reviews`}
                                </span>
                              </span>
                            </button>
                          )}
                          <div className="bp-scores-row">
                            {sc?.metascore != null && (
                              <button
                                type="button"
                                className="bp-score-card"
                                style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${bpScoreColor(sc.metascore)} 18%, transparent), rgba(255,255,255,0.03))` }}
                                onClick={() => {
                                  playBpSound("select");
                                  fire("game.open", { url: sc.url });
                                }}
                              >
                                <span className="bp-score-num" style={{ background: bpScoreColor(sc.metascore) }}>{sc.metascore}</span>
                                <span className="bp-score-copy">
                                  <small>{t("dashMetascore")}</small>
                                  <strong style={{ color: bpScoreColor(sc.metascore) }}>{sc.criticVerdict}</strong>
                                  <span className="muted small ellipsis">{sc.criticReviews}</span>
                                </span>
                              </button>
                            )}
                            {sc?.userScore != null && (
                              <button
                                type="button"
                                className="bp-score-card"
                                style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${bpScoreColor(Math.round(sc.userScore * 10))} 18%, transparent), rgba(255,255,255,0.03))` }}
                                onClick={() => {
                                  playBpSound("select");
                                  fire("game.open", { url: sc.url });
                                }}
                              >
                                <span className="bp-score-num round" style={{ background: bpScoreColor(Math.round(sc.userScore * 10)) }}>{sc.userScore.toFixed(1)}</span>
                                <span className="bp-score-copy">
                                  <small>{t("dashUserScore")}</small>
                                  <strong style={{ color: bpScoreColor(Math.round(sc.userScore * 10)) }}>{t("dashPlayers")}</strong>
                                  {sc.userRatings && <span className="muted small ellipsis">{sc.userRatings}</span>}
                                </span>
                              </button>
                            )}
                          </div>
                          {sc?.notes && <div className="muted small">{sc.notes}</div>}
                        </div>
                      </div>
                    );
                  })()}

                  {activeDetails?.requirements && (activeDetails.requirements.min.length > 0 || activeDetails.requirements.rec.length > 0) && (
                    <div className="bp-panel span2" data-bp-zone="detail-reqs">
                      <div className="bp-panel-title">{tx("System requirements")}</div>
                      <div className="bp-reqs-cols">
                        {([
                          [t("gpMinimum"), activeDetails.requirements.min],
                          [t("gpRecommended"), activeDetails.requirements.rec],
                        ] as const).map(([label, list]) =>
                          list.length > 0 ? (
                            <div key={label} className="bp-reqs-col">
                              <div className="bp-reqs-head">{label}</div>
                              <div className="bp-reqs-rows">
                                {list.map((r) => (
                                  <div key={r.name} className="bp-reqs-row">
                                    <span className="muted">{r.name}</span>
                                    <strong>{r.value}</strong>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : null,
                        )}
                      </div>
                    </div>
                  )}

                  <div className="bp-panel">
                    <div className="bp-panel-title">{tx("Activity")}</div>
                    {hasPlayed(activeCard) ? (
                      <>
                        <div className="bp-info-big">{activeCard!.playTime}</div>
                        {activeCard!.lastPlayed && <div className="muted small">{ftx("Last played: {0}", activeCard!.lastPlayed)}</div>}
                      </>
                    ) : (
                      <div className="muted">{tx("Not played yet")}</div>
                    )}
                  </div>

                  {activeCard?.hltb && (
                    <div className="bp-panel">
                      <div className="bp-panel-title">HowLongToBeat</div>
                      <div className="bp-hltb-grid">
                        <div><div className="muted small">{tx("Main")}</div><strong>{activeCard.hltb.main || "—"} h</strong></div>
                        <div><div className="muted small">{tx("Extras")}</div><strong>{activeCard.hltb.extra || "—"} h</strong></div>
                        <div><div className="muted small">100%</div><strong>{activeCard.hltb.comp || "—"} h</strong></div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {detailTab === "auto" && <BpAutoSetup gameId={activeGame.id} />}

              {detailTab === "cloud" && (
                <BpGameCloudTab
                  gameId={activeGame.id}
                  cloud={activeCloud}
                  onRefresh={() => refreshBpCloud(activeGame.id)}
                  onOpenCloudSettings={() => {
                    setDetailGameId(null);
                    setSettingsCat("cloud");
                    setTab("settings");
                  }}
                />
              )}

              {detailTab === "achievements" && renderAchievementsPanel(activeCard, activeDetails)}

              {detailTab === "mods" && (
                <div className="bp-mod-hub">
                  <div className="bp-mod-hub-head">
                    <div>
                      <div className="bp-panel-title" style={{ marginBottom: 4 }}>{tx("Mods and upscalers")}</div>
                      <div className="muted">
                        {(activeCard?.mods.length ?? 0) > 0
                          ? ftx((activeCard?.mods.length ?? 0) === 1 ? "{0} mod installed" : "{0} mods installed", activeCard?.mods.length ?? 0)
                          : tx("No mods. Auto-Setup installs OptiScaler, ReShade, RenoDX or Ultra+.")}
                      </div>
                      <div className="bp-hero-meta" style={{ marginTop: 10 }}>
                        {activeCard?.api && <span className="bp-meta-pill">API · {activeCard.api}</span>}
                        {activeDetails?.tech.some((x) => x.frameGen) && <span className="bp-meta-pill score">{tx("Frame generation")}</span>}
                        
                      </div>
                    </div>
                    <div className="row wrap" style={{ gap: 10 }} data-bp-zone="hub-actions" data-bp-flow="row">
                      <button
                        type="button"
                        className="bp-play-btn"
                        onClick={() => {
                          playBpSound("select");
                          setDetailTab("auto");
                        }}
                      >
                        <Glyph code="E9F5" size={16} />
                        <span>{tx("Auto-Setup")}</span>
                      </button>
                      <button type="button" className="bp-action-btn" onClick={() => openDesktopGamePage(activeGame.id, "opti")}>
                        <Glyph code="E713" size={15} />
                        <span>OptiScaler</span>
                      </button>
                      <button type="button" className="bp-action-btn" onClick={() => fire("game.openFolder", { id: activeGame.id })}>
                        <Glyph code="E8B7" size={15} />
                        <span>{tx("Folder")}</span>
                      </button>
                    </div>
                  </div>

                  <div className="bp-detail-grid" data-bp-zone="hub-grid" data-bp-flow="grid">
                    <div className="bp-panel">
                      <div className="bp-panel-title">{tx("Installed Mods")}</div>
                      {activeCard?.mods.length ? (
                        <div className="bp-mods-list">
                          {activeCard.mods.map((m) => (
                            <button
                              key={m.name}
                              type="button"
                              className="bp-mod-card"
                              style={{ ["--mod-c" as string]: m.color }}
                              onClick={() => openDesktopGamePage(activeGame.id, m.tab)}
                            >
                              <span className="bp-mod-bar" style={{ background: m.color }} />
                              <div className="grow" style={{ minWidth: 0 }}>
                                <div className="row" style={{ gap: 8 }}>
                                  <strong>{m.name}</strong>
                                  {m.version && <span className="bp-mod-ver">{m.version}</span>}
                                </div>
                                <div className="muted small ellipsis">{m.detail}</div>
                              </div>
                              <span className="bp-chip-btn">{tx("Configure")} <Glyph code="E76C" size={11} /></span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="bp-empty">{tx("No mods installed in this game's folder yet.")}</div>
                      )}
                    </div>

                    <div className="bp-panel">
                      <div className="bp-panel-title">{tx("Upscalers and frame generation")}</div>
                      {activeDetails?.tech.length ? (
                        <div className="tech-row" style={{ gap: 6 }}>
                          {activeDetails.tech.map((tc) => <TechTag key={tc.text} text={tc.text} frameGen={tc.frameGen} font={14} padX={9} />)}
                        </div>
                      ) : (
                        <div className="bp-empty">{tx("No upscaler or frame generation DLLs scanned in the game folder.")}</div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {detailTab === "media" && renderMediaPanel(activeDetails)}
            </div>
          </div>
        ) : detailOwnedGame ? (
          /* ---------- Uninstalled Game View (Big Picture PS5 Detail) ---------- */
          <div className="bp-detail">
            <div className="bp-detail-top" data-bp-zone="detail-top" data-bp-flow="row">
              <span className="bp-meta-pill">
                <StoreMark store={detailOwnedGame.store} size={13} /> {ownedCard?.storeLabel ?? detailOwnedGame.store.toUpperCase()}
              </span>
              <span className="bp-meta-pill">{t("notInstalled")}</span>
              {ownedDetails?.metacritic && (
                <span className="bp-meta-pill score">Metacritic {ownedDetails.metacritic}</span>
              )}
            </div>

            <div className="bp-owned-detail">
              <div className="bp-owned-cover" style={{ position: "relative" }}>
                {detailOwnedGame.cover ? (
                  <img src={detailOwnedGame.cover} alt={detailOwnedGame.name} />
                ) : (
                  <span className="bp-strip-fallback">{detailOwnedGame.name}</span>
                )}
              </div>

              <div className="bp-hero-identity grow" style={{ minWidth: 260 }}>
                {ownedCard?.logo ? (
                  <img src={ownedCard.logo} alt={detailOwnedGame.name} className="bp-hero-logo" />
                ) : (
                  <h1 className="bp-hero-title">{detailOwnedGame.name}</h1>
                )}

                <div className="bp-hero-actions" data-bp-zone="detail-actions" data-bp-flow="row">
                  <button
                    type="button"
                    data-bp-owned={detailOwnedGame.id}
                    data-bp-active="true"
                    className="bp-play-btn"
                    onClick={() => {
                      playBpSound("launch");
                      fire("owned.install", { id: detailOwnedGame.id });
                    }}
                  >
                    <Glyph code="E896" size={17} />
                    <span>{t("install")}</span>
                  </button>

                  <button
                    type="button"
                    className="bp-action-btn"
                    onClick={() => {
                      playBpSound("select");
                      fire("owned.open", { id: detailOwnedGame.id });
                    }}
                  >
                    <Glyph code="E8A7" size={16} />
                    <span>{tx("Store Page")}</span>
                  </button>

                  <button
                    type="button"
                    className="bp-action-btn"
                    onClick={() => {
                      playBpSound("select");
                      setDetailOwnedId(null);
                      setTab("downloads");
                    }}
                  >
                    <Glyph code="E896" size={16} />
                    <span>{tx("Downloads")}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="bp-detail-tabs" role="tablist" data-bp-zone="detail-tabs" data-bp-flow="row" data-bp-wrap="1">
              {DETAIL_TABS.filter((dt) => dt.id === "overview" || dt.id === "achievements" || dt.id === "media").map((dt) => {
                const on = detailTab === dt.id;
                return (
                  <button
                    key={dt.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    data-bp-active={on ? "true" : undefined}
                    className={"bp-detail-tab" + (on ? " on" : "")}
                    onClick={() => {
                      playBpSound("tab");
                      setDetailTab(dt.id);
                    }}
                  >
                    <Glyph code={dt.glyph} size={14} />
                    <span>{dt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="bp-detail-body" data-bp-zone="detail-body">
              {detailTab === "overview" && (
                <div className="bp-detail-grid">
                  {activeCard?.postGame && (
                    <div className="span2">
                      <BpPostGameCard
                        gameId={activeGame.id}
                        data={activeCard.postGame}
                        onOpenAch={() => setDetailTab("achievements")}
                      />
                    </div>
                  )}
                  {(ownedDetails?.shortDesc || ownedDetails?.developers || ownedDetails?.publishers || ownedDetails?.release || ownedDetails?.genres) && (
                  <div className="bp-panel span2">
                    <div className="bp-panel-title">{ftx("About {0}", detailOwnedGame.name)}</div>
                    {ownedDetails?.shortDesc && <p className="bp-desc">{ownedDetails.shortDesc}</p>}
                    <div className="bp-facts-grid">
                      {ownedDetails?.developers && <div><span>{tx("Developer")}</span><strong>{ownedDetails.developers}</strong></div>}
                      {ownedDetails?.publishers && <div><span>{tx("Publisher")}</span><strong>{ownedDetails.publishers}</strong></div>}
                      {ownedDetails?.release && <div><span>{tx("Released")}</span><strong>{ownedDetails.release}</strong></div>}
                      {ownedDetails?.genres && <div><span>{tx("Genres")}</span><strong>{ownedDetails.genres}</strong></div>}
                    </div>
                  </div>
                  )}

                  {ownedCard?.hltb && (
                    <div className="bp-panel">
                      <div className="bp-panel-title">HowLongToBeat</div>
                      <div className="bp-hltb-grid">
                        <div><div className="muted small">{tx("Main")}</div><strong>{ownedCard.hltb.main || "—"} h</strong></div>
                        <div><div className="muted small">{tx("Extras")}</div><strong>{ownedCard.hltb.extra || "—"} h</strong></div>
                        <div><div className="muted small">100%</div><strong>{ownedCard.hltb.comp || "—"} h</strong></div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {detailTab === "achievements" && renderAchievementsPanel(ownedCard, ownedDetails)}
              {detailTab === "media" && renderMediaPanel(ownedDetails)}
            </div>
          </div>
        ) : tab === "home" ? (
          /* ---------- PS5 / Hydra Console Home ---------- */
          <div className="bp-home">
            <section className="bp-carousel-wrap" aria-label={tx("Recent Games")} data-bp-zone="carousel" data-bp-flow="row">
              <div className="bp-carousel">
                {homeCarouselGames.map((g) => {
                  const isSelectedGame = activeGame?.id === g.id;
                  const active = isSelectedGame && !libraryTileFocused;
                  const state = live.sessions[g.id];
                  return (
                    <div key={g.id} className={"bp-strip-slot" + (active ? " active" : "")}>
                      <button
                        type="button"
                        data-bp-game={g.id}
                        data-bp-active={active ? "true" : undefined}
                        className={"bp-strip-card" + (active ? " active" : "")}
                        onFocus={() => selectCarouselGame(g.id)}
                        onClick={(e) => {
                          if (active) openGameHub(g.id);
                          else selectCarouselGame(g.id, e.currentTarget);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openMenu({ id: g.id, owned: false, x: e.clientX, y: e.clientY });
                        }}
                      >
                        {brokenCovers[g.id] === g.cover ? (
                          <span className="bp-strip-fallback">{g.title}</span>
                        ) : (
                          <img
                            src={g.cover}
                            alt={g.title}
                            className="bp-strip-img"
                            onError={() => setBrokenCovers((prev) => ({ ...prev, [g.id]: g.cover }))}
                          />
                        )}
                        <span className="bp-strip-store"><StoreMark store={g.store} size={13} /></span>
                        {state === "running" && <span className="bp-strip-run">{tx("Running")}</span>}
                        {g.pinned && <span className="bp-strip-fav"><Glyph code="EB52" size={11} /></span>}
                        {active && (
                          <span className="bp-ps5-shimmer-clip" aria-hidden>
                            <span className="bp-ps5-shimmer" />
                          </span>
                        )}
                      </button>
                      {active && (
                        <span className="bp-ps5-ring" aria-hidden>
                          <span className="bp-ps5-ring-spin" />
                        </span>
                      )}
                      {active && <div className="bp-strip-title ellipsis">{g.title}</div>}
                    </div>
                  );
                })}

                <div className={"bp-strip-slot" + (libraryTileFocused ? " active" : "")}>
                  <button
                    type="button"
                    data-bp-active={libraryTileFocused ? "true" : undefined}
                    className={"bp-strip-card bp-strip-all" + (libraryTileFocused ? " active" : "")}
                    onFocus={() => focusLibraryStripTile()}
                    onClick={() => {
                      playBpSound("select");
                      setTab("library");
                    }}
                    title={tx("Game library")}
                    aria-label={tx("Game library")}
                  >
                    <svg width="88" height="88" viewBox="0 0 64 64" fill="none" aria-hidden>
                      <rect x="8" y="10" width="12" height="12" rx="2.5" fill="currentColor" opacity="0.72" />
                      <rect x="24" y="10" width="12" height="12" rx="2.5" fill="currentColor" opacity="0.72" />
                      <rect x="40" y="10" width="12" height="12" rx="2.5" fill="currentColor" opacity="0.72" />
                      <rect x="8" y="25" width="12" height="12" rx="2.5" fill="currentColor" opacity="0.72" />
                      <path
                        d="M27.5 31h17c4.2 0 7.6 3.1 8.8 7.5l2.2 8.2c.8 3-.9 5.5-3.4 5.5-1.5 0-2.8-.8-4-2.2l-3.4-4H27.3l-3.4 4c-1.2 1.4-2.5 2.2-4 2.2-2.5 0-4.2-2.5-3.4-5.5l2.2-8.2C19.9 34.1 23.3 31 27.5 31z"
                        fill="currentColor"
                      />
                    </svg>
                  </button>
                  {libraryTileFocused && (
                    <span className="bp-ps5-ring" aria-hidden>
                      <span className="bp-ps5-ring-spin" />
                    </span>
                  )}
                  {libraryTileFocused && <div className="bp-strip-lib-label">{tx("Game library")}</div>}
                </div>
              </div>
            </section>

            {activeGame ? (
              <section className="bp-hero-stage">
                <div className="bp-ps5-hero-row">
                  <div className="bp-hero-identity">
                    {activeCard?.logo ? (
                      <img key={activeGame.id} src={activeCard.logo} alt={activeGame.title} className="bp-hero-logo bp-logo-fade" />
                    ) : (
                      <h1 key={activeGame.id} className="bp-hero-title bp-logo-fade">{activeGame.title}</h1>
                    )}

                    <div className="bp-hero-meta">
                      <span className="bp-meta-pill"><StoreMark store={activeGame.store} size={13} /> {activeCard?.storeLabel ?? activeGame.label}</span>
                      {activeCard?.api && <span className="bp-meta-pill">{activeCard.api}</span>}
                      {activeCard?.mods.map((m) => (
                        <button
                          key={m.name}
                          type="button"
                          className="bp-mod-pill"
                          style={{ borderColor: `color-mix(in srgb, ${m.color} 45%, transparent)` }}
                          onClick={() => openGameHub(activeGame.id, "mods")}
                          title={m.detail}
                        >
                          <span className="bp-mod-dot" style={{ background: m.color }} />
                          <span>{m.name}{m.version ? ` ${m.version}` : ""}</span>
                        </button>
                      ))}
                    </div>

                    <div className="bp-hero-actions" data-bp-zone="actions" data-bp-flow="row">
                      <button
                        type="button"
                        data-bp-game={activeGame.id}
                        data-bp-active="true"
                        className={"bp-play-btn" + (activeSession === "running" ? " running" : "")}
                        onClick={() => launchGame(activeGame.id)}
                      >
                        <span className="bp-ps5-shimmer-clip" aria-hidden>
                          <span className="bp-ps5-shimmer" />
                        </span>
                        <Glyph code={activeSession === "running" ? "E71A" : "E768"} size={17} />
                        <span>
                          {activeSession === "running"
                            ? tx("Stop the game")
                            : activeSession === "starting"
                              ? "Starting…"
                              : t("play")}
                        </span>
                      </button>

                      <button
                        type="button"
                        className="bp-action-btn"
                        onClick={() => openGameHub(activeGame.id, "overview")}
                      >
                        <Glyph code="E946" size={16} />
                        <span>{tx("Game hub")}</span>
                      </button>

                      <button
                        type="button"
                        className="bp-action-circle"
                        title={tx("Game options (X)")}
                        onClick={() => {
                          playBpSound("select");
                          setActionSheetGameId(activeGame.id);
                        }}
                      >
                        <Glyph code="E712" size={16} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Console Info Visualizer Cards Row */}
                <div className="bp-info-cards" data-bp-zone="cards" data-bp-flow="grid">
                  <button type="button" className="bp-info-card" onClick={() => openGameHub(activeGame.id, "auto")}>
                    <div className="bp-info-head">
                      <Glyph code="E9F5" size={17} style={{ color: "var(--accentText)" }} />
                      <span>{tx("Mods")}</span>
                      <span className={"bp-viz-badge" + (activeCard?.mods.length ? " accent" : "")}>
                        {activeCard?.mods.length ? String(activeCard.mods.length) : "0"}
                      </span>
                    </div>
                    {activeCard?.mods.length ? (
                      <div className="bp-viz-mod-list">
                        {activeCard.mods.slice(0, 3).map((m) => (
                          <div key={m.name} className="bp-viz-mod-row">
                            <span className="bp-mod-dot" style={{ background: m.color }} />
                            <strong className="ellipsis">{m.name}</strong>
                            {m.version && <span className="bp-viz-mod-ver ellipsis">{m.version}</span>}
                          </div>
                        ))}
                        {activeCard.mods.length > 3 && (
                          <div className="muted small">+{activeCard.mods.length - 3}</div>
                        )}
                      </div>
                    ) : (
                      <div className="bp-viz-status">
                        <div className="bp-viz-status-title muted">{tx("No mods installed")}</div>
                        <div className="bp-viz-status-sub">{tx("Open Auto-Setup")}</div>
                      </div>
                    )}
                  </button>

                  <button type="button" className="bp-info-card" onClick={() => openGameHub(activeGame.id, "cloud")}>
                    <div className="bp-info-head">
                      <Glyph code={activeCloud?.status.glyph || "E753"} size={17} style={{ color: activeCloud?.status.color || "#4FC3F7" }} />
                      <span>{tx("Cloud Saves")}</span>
                      <span
                        className="bp-viz-badge"
                        style={activeCloud?.status.color
                          ? {
                              background: `color-mix(in srgb, ${activeCloud.status.color} 18%, rgba(255,255,255,0.06))`,
                              color: activeCloud.status.color,
                            }
                          : undefined}
                      >
                        {activeCloud?.cloudOn ? (activeCloud.storeName || tx("On")) : tx("Off")}
                      </span>
                    </div>
                    <div className="bp-viz-status">
                      <div className="bp-viz-status-title">
                        <span
                          className="bp-viz-dot"
                          style={{ background: activeCloud?.status.color || (activeCloud?.cloudOn ? "#4FC3F7" : "rgba(255,255,255,0.34)") }}
                        />
                        <span className="ellipsis">
                          {activeCloud?.status.text || (activeCloud?.cloudOn ? tx("Ready") : tx("Not set up"))}
                        </span>
                      </div>
                      <div className="bp-viz-status-sub ellipsis">
                        {activeCloud?.status.synced
                          ? tx("Synced across your devices")
                          : activeCloud?.cloudOn
                            ? tx("Syncs saves automatically")
                            : tx("Set up cloud backup")}
                      </div>
                    </div>
                  </button>

                  <button type="button" className="bp-info-card" onClick={() => openGameHub(activeGame.id, "overview")}>
                    <div className="bp-info-head">
                      <Glyph code="E823" size={17} style={{ color: "#68b5ff" }} />
                      <span>{tx("Play time")}</span>
                      {activeSession === "running" && (
                        <span className="bp-viz-badge live">{t("playing")}</span>
                      )}
                    </div>
                    <div className="bp-playtime-pair">
                      <div className="bp-playtime-stat">
                        <Glyph code="E787" size={16} />
                        <div className="bp-playtime-copy">
                          <small>{t("gpLastPlayed")}</small>
                          <b className="ellipsis">{hasPlayed(activeCard) ? (activeCard?.lastPlayed || "—") : tx("Not played yet")}</b>
                        </div>
                      </div>
                      <div className="bp-playtime-stat">
                        <Glyph code="E823" size={16} />
                        <div className="bp-playtime-copy">
                          <small>{t("gpPlayTime")}</small>
                          <b className="ellipsis">{hasPlayed(activeCard) ? activeCard!.playTime : "—"}</b>
                        </div>
                      </div>
                    </div>
                  </button>

                  {activeCard?.ach && (
                    <button
                      type="button"
                      className="bp-info-card bp-info-ach"
                      onClick={() => openGameHub(activeGame.id, "achievements")}
                    >
                      <div className="bp-ps5-trophy-wrap">
                        <div className="bp-ps5-trophy-ring" style={{ ["--pct" as string]: `${activeCard.ach.percent}%` }}>
                          <div className="bp-ps5-trophy-ring-inner">{activeCard.ach.percent}%</div>
                        </div>
                        <div className="bp-ps5-trophy-main">
                          <div className="row between" style={{ gap: 8 }}>
                            <span style={{ fontSize: 15, fontWeight: 700, color: "#fff" }}>{tx("Achievements")}</span>
                            <span className="muted small" style={{ fontVariantNumeric: "tabular-nums" }}>
                              {activeCard.ach.unlocked} / {activeCard.ach.total}
                            </span>
                          </div>
                          <div className="bp-meter" style={{ height: 6 }}>
                            <div style={{ width: `${activeCard.ach.percent}%`, background: "linear-gradient(90deg, #f6c945, #ffe27a)" }} />
                          </div>
                          <div className="bp-ps5-tier-grid">
                            <span className={"bp-ps5-tier-item" + (activeCard.ach.platinum ? "" : " dim")} style={{ color: "#8be0ff" }}>
                              <Trophy size={13} tier="Platinum" /> {activeCard.ach.platinum ? 1 : 0}
                            </span>
                            <span className={"bp-ps5-tier-item" + (activeCard.ach.gold > 0 ? "" : " dim")} style={{ color: "#f6c945" }}>
                              <Trophy size={13} tier="Gold" /> {activeCard.ach.gold}
                            </span>
                            <span className={"bp-ps5-tier-item" + (activeCard.ach.silver > 0 ? "" : " dim")} style={{ color: "#c9d4e4" }}>
                              <Trophy size={13} tier="Silver" /> {activeCard.ach.silver}
                            </span>
                            <span className={"bp-ps5-tier-item" + (activeCard.ach.bronze > 0 ? "" : " dim")} style={{ color: "#d68d5e" }}>
                              <Trophy size={13} tier="Bronze" /> {activeCard.ach.bronze}
                            </span>
                          </div>
                        </div>
                      </div>
                    </button>
                  )}
                </div>

                {activeCard?.postGame && (
                  <BpPostGameCard
                    gameId={activeGame.id}
                    data={activeCard.postGame}
                    onOpenAch={() => openGameHub(activeGame.id, "achievements")}
                  />
                )}

                {/* Lower-Stage PS5 Game Dossier, Spotlight, News & Media Strip */}
                {(() => {
                  const shots = homeDetails?.screenshots?.slice(0, 6) ?? [];
                  const spot = homeFeed?.spotlight;
                  const homeNews = homeFeed?.news?.slice(0, 3) ?? [];

                  return (
                    <div className="bp-home-deck">
                      {spot && (
                        <button
                          type="button"
                          className="bp-deck-card bp-spot-card span-all"
                          data-bp-zone="home-spotlight"
                          onClick={() => {
                            playBpSound("select");
                            fire("game.open", { url: spot.url });
                          }}
                        >
                          <div className="bp-spot-grid">
                            {spot.image && <img className="bp-spot-pic" src={spot.image} alt="" loading="lazy" />}
                            <div className="bp-spot-copy">
                              <div className="row" style={{ gap: 10 }}>
                                <span className="bp-kind-pill" style={{ background: BP_KIND_TINT[spot.kind] ?? "#F07F2A" }}>{spot.kindName}</span>
                                <span className="muted small">{spot.day}</span>
                              </div>
                              <div className="bp-spot-title">{spot.title}</div>
                              {spot.summary && <p className="bp-spot-summary">{spot.summary}</p>}
                              {spot.outline.length > 0 && (
                                <div className="bp-spot-chips">
                                  {spot.outline.slice(0, 3).map((o) => (
                                    <span key={o.heading} className="bp-viz-chip">{o.heading}</span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </button>
                      )}

                      {homeNews.length > 0 && (
                        <div className="bp-deck-card span-all" data-bp-zone="home-news" data-bp-flow="grid">
                          <div className="row between" style={{ marginBottom: 2 }}>
                            <div className="bp-info-head">
                              <Glyph code="E789" size={17} style={{ color: "#3D9BFF" }} />
                              <span>{tx("News")}</span>
                            </div>
                            <button
                              type="button"
                              className="bp-chip-btn"
                              onClick={() => openGameHub(activeGame.id, "overview")}
                            >
                              <span>{tx("Game hub")}</span>
                              <Glyph code="E76C" size={11} />
                            </button>
                          </div>
                          <div className="bp-home-news-grid">
                            {homeNews.map((ev) => {
                              const tint = BP_KIND_TINT[ev.kind] ?? "#8B94A8";
                              return (
                                <button
                                  key={ev.url + ev.title}
                                  type="button"
                                  className="bp-home-news-card"
                                  onClick={() => {
                                    playBpSound("select");
                                    fire("game.open", { url: ev.url });
                                  }}
                                >
                                  {ev.image && <img src={ev.image} alt="" loading="lazy" />}
                                  <div className="bp-home-news-body">
                                    <div className="row" style={{ gap: 8 }}>
                                      <span className="bp-news-kind" style={{ color: tint }}>{ev.kindName}</span>
                                      <span className="muted small">{ev.day}</span>
                                    </div>
                                    <div className="bp-home-news-title">{ev.title}</div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {(homeDetails?.shortDesc || (homeDetails?.aboutLines?.length ?? 0) > 0) && (
                      <button
                        type="button"
                        className="bp-deck-card about span-all"
                        data-bp-zone="home-about"
                        onClick={() => openGameHub(activeGame.id, "overview")}
                      >
                        {(homeDetails?.metacritic || homeDetails?.size) && (
                          <div className="bp-deck-top">
                            <div className="bp-deck-badges">
                              {homeDetails?.metacritic && (
                                <span className="bp-viz-badge live">MC {homeDetails.metacritic}</span>
                              )}
                              {homeDetails?.size && (
                                <span className="bp-viz-badge">{homeDetails.size}</span>
                              )}
                            </div>
                          </div>
                        )}

                        <p className="bp-deck-desc">
                          {homeDetails?.shortDesc
                            || (!homeDetails
                              ? tx("Loading…")
                              : `${activeGame.title} · ${activeCard?.storeLabel ?? activeGame.label}`)}
                        </p>

                        <div className="bp-deck-specs">
                          {homeDetails?.developers && (
                            <div className="bp-deck-spec">
                              <span>{tx("Developer")}</span>
                              <strong>{homeDetails.developers}</strong>
                            </div>
                          )}
                          {homeDetails?.publishers && (
                            <div className="bp-deck-spec">
                              <span>{tx("Publisher")}</span>
                              <strong>{homeDetails.publishers}</strong>
                            </div>
                          )}
                          {homeDetails?.release && (
                            <div className="bp-deck-spec">
                              <span>{tx("Released")}</span>
                              <strong>{homeDetails.release}</strong>
                            </div>
                          )}
                          {homeDetails?.genres && (
                            <div className="bp-deck-spec">
                              <span>{tx("Genres")}</span>
                              <strong>{homeDetails.genres}</strong>
                            </div>
                          )}
                        </div>

                        {(homeDetails?.tech.length ?? 0) > 0 && (
                          <div className="tech-row" style={{ marginTop: 2, gap: 5 }}>
                            {homeDetails!.tech.slice(0, 5).map((tc) => <TechTag key={tc.text} text={tc.text} frameGen={tc.frameGen} font={12} padX={7} />)}
                          </div>
                        )}
                      </button>
                      )}

                      {shots.length > 0 && (
                        <div className="bp-deck-card bp-deck-media" data-bp-zone="home-media" data-bp-flow="row">
                          <div className="row between" style={{ marginBottom: 4 }}>
                            <div className="bp-info-head">
                              <Glyph code="EB9F" size={17} style={{ color: "#7cc8ff" }} />
                              <span>{tx("Screenshots")}</span>
                            </div>
                            <button
                              type="button"
                              className="bp-chip-btn"
                              onClick={() => openGameHub(activeGame.id, "media")}
                            >
                              <span>View all ({homeDetails!.screenshots.length})</span>
                              <Glyph code="E76C" size={11} />
                            </button>
                          </div>
                          <div className="bp-deck-shots">
                            {shots.map((sc, idx) => (
                              <button
                                key={idx}
                                type="button"
                                className="bp-deck-shot"
                                onClick={() => {
                                  playBpSound("select");
                                  setLightboxUrl(sc.full);
                                }}
                                aria-label={`${activeGame.title} screenshot ${idx + 1}`}
                              >
                                <img src={sc.thumb} alt="" loading="lazy" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            ) : (
              <div className="bp-empty">{tx("No installed games found yet.")}</div>
            )}
          </div>
        ) : tab === "library" ? (
          /* ---------- Console Library Grid ---------- */
          <div className="bp-lib">
            <div className="bp-lib-bar" data-bp-zone="filters" data-bp-flow="row">
              <div className="bp-filter-pills">
                {([
                  ["all", `${tx("All games")} (${allGames.length + uninstalledLibrary.length})`],
                  ["installed", tx("Installed")],
                  ["notInstalled", `${tx("Not installed")} (${owned ? owned.items.filter((x) => !x.installed).length : "…"})`],
                  ["favs", tx("Favorites")],
                  ["modded", tx("Modded")],
                ] as [LibFilter, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={"bp-pill-filter" + (libFilter === id ? " on" : "")}
                    onClick={() => {
                      playBpSound("tab");
                      setLibFilter(id);
                      if (id === "notInstalled") fire("dl.owned");
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="bp-lib-tools">
                <div className="bp-sort-pills">
                  {([
                    ["recent", tx("Recent")],
                    ["alpha", "A–Z"],
                    ["playtime", tx("Play time")],
                  ] as [LibSort, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={"bp-chip-btn" + (libSort === id ? " primary" : "")}
                      onClick={() => {
                        playBpSound("tab");
                        setLibSort(id);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="bp-lib-search">
                  <Glyph code="E721" size={14} />
                  <input
                    type="search"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={tx("Filter games…")}
                  />
                  {searchText && (
                    <button type="button" className="bp-icon-btn" onClick={() => setSearchText("")} title={tx("Clear")}>
                      <Glyph code="E711" size={11} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="bp-chip-btn"
                    onClick={() => {
                      playBpSound("select");
                      setSearchOpen(true);
                    }}
                  >
                    <Glyph code="E765" size={13} /> {tx("Keyboard")}
                  </button>
                </div>
              </div>
            </div>

            {(() => {
              const renderOwnedTile = (g: (typeof uninstalledLibrary)[number]) => (
                <button
                  key={`owned:${g.id}`}
                  type="button"
                  data-bp-owned={g.id}
                  className="bp-lib-tile bp-lib-owned"
                  ref={padActions({ a: tx("Details"), y: { label: t("install"), run: () => fire("owned.install", { id: g.id }) } })}
                  onClick={() => openOwnedView(g.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenu({ id: g.id, owned: true, x: e.clientX, y: e.clientY });
                  }}
                >
                  <div className="bp-lib-art">
                    <BpArt key={g.cover} src={g.cover} title={g.name} />
                    <span className="bp-strip-store"><StoreMark store={g.store} size={13} /></span>
                    <span className="bp-lib-install-tag">
                      <Glyph code="E896" size={11} /> {t("install")}
                    </span>
                  </div>
                  <div className="bp-lib-title ellipsis">{g.name}</div>
                  <div className="bp-lib-sub muted small ellipsis">{BP_STORE_NAMES[g.store] ?? g.store}</div>
                </button>
              );

              if (libFilter === "notInstalled") {
                if (!owned?.loaded) return <div className="bp-empty"><div className="spinner" /></div>;
                if (uninstalledLibrary.length === 0) {
                  return (
                    <div className="bp-empty">
                      {owned.anyLinked ? t("emptyAllInstalled") : t("emptyNoLink")}
                    </div>
                  );
                }
                return (
                  <div className="bp-lib-grid" data-bp-zone="grid" data-bp-flow="grid">
                    {uninstalledLibrary.map(renderOwnedTile)}
                  </div>
                );
              }

              const showOwnedInAll = libFilter === "all" && uninstalledLibrary.length > 0;
              if (filteredGames.length === 0 && !showOwnedInAll) {
                return <div className="bp-empty">{tx("No games match this filter.")}</div>;
              }
              return (
                <div className="bp-lib-grid" data-bp-zone="grid" data-bp-flow="grid">
                  {filteredGames.map((g) => {
                    const ex = extras[g.id];
                    const running = live.sessions[g.id] === "running";
                    return (
                      <button
                        key={g.id}
                        type="button"
                        data-bp-game={g.id}
                        className="bp-lib-tile"
                        onClick={() => openGameHub(g.id, "overview")}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openMenu({ id: g.id, owned: false, x: e.clientX, y: e.clientY });
                        }}
                      >
                        <div className="bp-lib-art">
                          <BpArt key={g.cover} src={g.cover} title={g.title} />
                          <span className="bp-strip-store"><StoreMark store={g.store} size={13} /></span>
                          {running && <span className="bp-strip-run">{tx("Running")}</span>}
                          {ex?.timeShort && <span className="bp-lib-time">{ex.timeShort}</span>}
                          {ex && ex.mods.length > 0 && (
                            <div className="bp-lib-mods">
                              {ex.mods.slice(0, 3).map((m) => (
                                <span key={m.short} style={{ background: m.color }}>{m.short}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="bp-lib-title ellipsis">{g.title}</div>
                        <div className="bp-lib-sub muted small ellipsis">{g.label}</div>
                      </button>
                    );
                  })}
                  {showOwnedInAll && uninstalledLibrary.map(renderOwnedTile)}
                </div>
              );
            })()}
          </div>
        ) : tab === "downloads" ? (
          /* ---------- Console Downloads, Updates & Storage Hub ---------- */
          <div className="bp-section-page" ref={padActions({ y: { label: tx("Refresh"), run: () => { fire("dl.reload"); fire("dl.owned"); } } })}>
            <div className="bp-dl-hero" data-bp-zone="dl-head" data-bp-flow="row">
              <div>
                <h2>{tx("Downloads and storage")}</h2>
                <div className="muted" style={{ fontSize: 15.5 }}>
                  {(downloads?.live.length ?? 0) > 0
                    ? `${ftx(downloads!.live.length === 1 ? "{0} download" : "{0} downloads", downloads!.live.length)} · ${downloads?.count ?? ""}`
                    : (downloads?.count ?? tx("Downloads, updates and drives"))}
                </div>
              </div>
              <div className="row wrap" style={{ gap: 12 }}>
                <button
                  type="button"
                  className="bp-action-btn"
                  disabled={downloads?.loading}
                  onClick={() => {
                    playBpSound("select");
                    fire("dl.reload");
                  }}
                >
                  <Glyph code="E72C" size={16} className={downloads?.loading ? "spin-icon" : undefined} />
                  <span>{downloads?.loading ? tx("Refreshing…") : tx("Refresh")}</span>
                </button>
                {downloads?.canCheck && (
                  <button
                    type="button"
                    className="bp-action-btn"
                    disabled={downloads.checking}
                    onClick={() => {
                      playBpSound("select");
                      fire("dl.check");
                    }}
                  >
                    <Glyph code="E895" size={16} />
                    <span>{downloads.checking ? tx("Checking…") : tx("Check for updates")}</span>
                  </button>
                )}
                {(downloads?.pending.length ?? 0) > 1 && (
                  <button
                    type="button"
                    className="bp-play-btn"
                    onClick={() => {
                      playBpSound("launch");
                      fire("dl.updateAll");
                    }}
                  >
                    <span>{ftx("Update all ({0})", downloads?.pending.length ?? 0)}</span>
                  </button>
                )}
              </div>
            </div>

            {(() => {
              const liveJobs = downloads?.live ?? [];
              const pendingJobs = downloads?.pending ?? [];
              const doneJobs = downloads?.done ?? [];
              const readyCount = (owned?.items ?? []).filter((g) => !g.installed).length;
              const drives = hw?.drives ?? [];
              const topDrive = drives[0];
              const activeSpeed = liveJobs.find((j) => j.speed)?.speed || (liveJobs.length > 0 ? liveJobs[0].stateText : tx("Nothing downloading"));
              const queueCount = liveJobs.length + pendingJobs.length;
              const linkedCount = downloads?.accounts.filter((a) => a.linked).length ?? 0;

              return (
                <>
                  <div className="bp-dl-subtabs" data-bp-zone="dl-tabs" data-bp-flow="row">
                    <button
                      type="button"
                      className={"bp-dl-subtab" + (dlTab === "queue" ? " on" : "")}
                      onClick={() => {
                        playBpSound("tab");
                        setDlTab("queue");
                      }}
                    >
                      <Glyph code="E896" size={18} />
                      <span>{tx("Queue & Updates")}</span>
                      {queueCount > 0 && <span className="bp-dl-subtab-pill">{queueCount}</span>}
                    </button>
                    <button
                      type="button"
                      className={"bp-dl-subtab" + (dlTab === "storage" ? " on" : "")}
                      onClick={() => {
                        playBpSound("tab");
                        setDlTab("storage");
                      }}
                    >
                      <Glyph code="EDA2" size={18} />
                      <span>{tx("Storage and accounts")}</span>
                      <span className="bp-dl-subtab-pill">{drives.length}</span>
                    </button>
                    <button
                      type="button"
                      className={"bp-dl-subtab" + (dlTab === "catalog" ? " on" : "")}
                      onClick={() => {
                        playBpSound("tab");
                        setDlTab("catalog");
                      }}
                    >
                      <Glyph code="E8F1" size={18} />
                      <span>{tx("Not installed")}</span>
                      <span className="bp-dl-subtab-pill">{owned?.loaded ? readyCount : "…"}</span>
                    </button>
                  </div>

                  {dlTab === "queue" ? (
                    <>
                      <div className="bp-dl-stats">
                        <div className={"bp-dl-stat" + (liveJobs.length > 0 ? " active" : "")}>
                          <div className="bp-dl-stat-head">
                            <Glyph code="E896" size={16} />
                            <span>{tx("Downloading")}</span>
                          </div>
                          <div className="bp-dl-stat-val">{liveJobs.length}</div>
                          <div className="muted small ellipsis">{activeSpeed}</div>
                        </div>
                        <div className={"bp-dl-stat" + (pendingJobs.length > 0 ? " active" : "")}>
                          <div className="bp-dl-stat-head">
                            <Glyph code="E895" size={16} />
                            <span>{tx("Updates")}</span>
                          </div>
                          <div className="bp-dl-stat-val">{pendingJobs.length}</div>
                          <div className="muted small">{pendingJobs.length > 0 ? tx("Ready to update") : tx("Up to date")}</div>
                        </div>
                        <div className="bp-dl-stat">
                          <div className="bp-dl-stat-head">
                            <Glyph code="EDA2" size={16} />
                            <span>{tx("Storage")}</span>
                          </div>
                          <div className="bp-dl-stat-val" style={{ fontSize: 20 }}>
                            {topDrive ? topDrive.title : tx("Checking…")}
                          </div>
                          {topDrive ? (
                            <>
                              <div className="bp-meter" style={{ height: 7 }}><div style={{ width: `${Math.round(topDrive.ratio * 100)}%` }} /></div>
                              <div className="muted small ellipsis">{topDrive.detail}</div>
                            </>
                          ) : (
                            <div className="muted small">{tx("Checking free space")}</div>
                          )}
                        </div>
                        <div className="bp-dl-stat">
                          <div className="bp-dl-stat-head">
                            <Glyph code="E77B" size={16} />
                            <span>{tx("Linked Stores")}</span>
                          </div>
                          <div className="bp-dl-stat-val">{linkedCount}</div>
                          <div className="muted small">{ftx("{0} games ready to install", readyCount)}</div>
                        </div>
                      </div>

                      {liveJobs.map((job) => (
                        <div
                          key={job.id}
                          className="bp-dl-live-card"
                          data-bp-zone={`dl-live-${job.id}`}
                          data-bp-flow="row"
                          ref={job.direct ? padActions({
                            x: job.queued ? { label: tx("Start Now"), run: () => fire("dl.startNow", { id: job.id }) }
                              : job.state === "paused" ? { label: tx("Resume"), run: () => fire("dl.resume", { id: job.id }) }
                              : { label: tx("Pause"), run: () => fire("dl.pause", { id: job.id }) },
                          }) : undefined}
                        >
                          {job.cover && <img src={job.cover} alt="" className="bp-dl-cover lg" />}
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="row between wrap" style={{ gap: 12 }}>
                              <strong style={{ fontSize: 22 }}>{job.name}</strong>
                              <span className="bp-viz-badge accent">{job.percent} · {job.speed || job.stateText}</span>
                            </div>
                            <div className="bp-meter bp-dl-meter" style={{ margin: "14px 0" }}>
                              <div style={{ width: `${Math.round(job.fraction * 100)}%` }} />
                            </div>
                            <div className="row between muted" style={{ gap: 12, fontSize: 14 }}>
                              <span>{job.words}</span>
                              {job.left && <span>{ftx("{0} left", job.left)}</span>}
                            </div>
                          </div>
                          {job.direct && (
                            <div className="row wrap" style={{ gap: 10 }}>
                              {job.queued ? (
                                <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("select"); fire("dl.startNow", { id: job.id }); }}>{tx("Start Now")}</button>
                              ) : job.state === "paused" ? (
                                <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("select"); fire("dl.resume", { id: job.id }); }}>{tx("Resume")}</button>
                              ) : (
                                <button type="button" className="bp-chip-btn" onClick={() => { playBpSound("select"); fire("dl.pause", { id: job.id }); }}>{tx("Pause")}</button>
                              )}
                              <button type="button" className="bp-chip-btn" onClick={() => { playBpSound("back"); fire("dl.cancel", { id: job.id }); }}>{tx("Cancel")}</button>
                            </div>
                          )}
                        </div>
                      ))}

                      {pendingJobs.length > 0 && (
                        <>
                          <div className="bp-widgets-head">{ftx("Updates ({0})", pendingJobs.length)}</div>
                          <div className="bp-pending-grid" data-bp-zone="dl-pending" data-bp-flow="grid">
                            {pendingJobs.map((p) => (
                              <div key={p.id} className="bp-dl-card compact" ref={padActions({ y: { label: tx("Update"), run: () => fire("dl.update", { id: p.id }) } })}>
                                {p.cover && <img src={p.cover} alt="" className="bp-dl-cover sm" />}
                                <div className="grow ellipsis" style={{ fontSize: 16.5 }}><strong>{p.name}</strong></div>
                                <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("launch"); fire("dl.update", { id: p.id }); }}>{tx("Update")}</button>
                              </div>
                            ))}
                          </div>
                        </>
                      )}

                      {liveJobs.length === 0 && pendingJobs.length === 0 && (
                        <div className="bp-dl-empty-hero" data-bp-zone="dl-empty" data-bp-flow="row">
                          <div style={{ maxWidth: 640 }}>
                            <h3>{tx("Every installed game is up to date")}</h3>
                            <div className="muted" style={{ fontSize: 15.5 }}>
                              {downloads?.idle || "No active downloads or queued updates right now. Browse your owned catalog to install more games or inspect storage capacity."}
                            </div>
                          </div>
                          <div className="row wrap" style={{ gap: 12 }}>
                            <button
                              type="button"
                              className="bp-play-btn"
                              onClick={() => {
                                playBpSound("select");
                                setDlTab("catalog");
                              }}
                            >
                              <Glyph code="E8F1" size={16} />
                              <span>Browse Install Catalog ({readyCount})</span>
                            </button>
                            <button
                              type="button"
                              className="bp-action-btn"
                              onClick={() => {
                                playBpSound("select");
                                setDlTab("storage");
                              }}
                            >
                              <Glyph code="EDA2" size={16} />
                              <span>{tx("Manage Storage")}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {doneJobs.length > 0 && (
                        <>
                          <div className="bp-widgets-head">{tx("Finished")}</div>
                          <div className="bp-pending-grid" data-bp-zone="dl-done" data-bp-flow="grid">
                            {doneJobs.slice(0, 6).map((j) => (
                              <div key={j.id} className="bp-dl-card compact">
                                {j.cover && <img src={j.cover} alt="" className="bp-dl-cover sm" />}
                                <div className="grow ellipsis">
                                  <strong style={{ fontSize: 16 }}>{j.name}</strong>
                                  <div className="muted small">{j.stateText}</div>
                                </div>
                                {j.canPlay && (
                                  <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("launch"); fire("dl.play", { id: j.id }); }}>{t("play")}</button>
                                )}
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </>
                  ) : dlTab === "storage" ? (
                    <>
                      <div className="bp-widgets-head">{tx("Drives")}</div>
                      <div className="bp-dl-drive-grid" data-bp-zone="dl-drives" data-bp-flow="grid">
                        {drives.map((d) => (
                          <div key={d.title} className="bp-dl-drive-card">
                            <div className="row between" style={{ gap: 12 }}>
                              <strong style={{ fontSize: 19 }}>{d.title}</strong>
                              <span className="bp-viz-badge accent">{Math.round(d.ratio * 100)}% used</span>
                            </div>
                            <div className="bp-meter" style={{ height: 12 }}>
                              <div style={{ width: `${Math.round(d.ratio * 100)}%` }} />
                            </div>
                            <div className="muted" style={{ fontSize: 14.5 }}>{d.detail}</div>
                          </div>
                        ))}
                        {drives.length === 0 && (
                          <div className="bp-panel muted" style={{ fontSize: 15 }}>Scanning storage volumes…</div>
                        )}
                      </div>

                      {(downloads?.roots.length ?? 0) > 0 && (
                        <>
                          <div className="bp-widgets-head">{tx("Install folders")}</div>
                          <div className="bp-dl-catalog-list" data-bp-zone="dl-roots">
                            {downloads!.roots.map((r) => (
                              <div key={r.store} className="bp-dl-root-row">
                                <div className="row" style={{ gap: 12, minWidth: 0 }}>
                                  <StoreMark store={r.store} size={20} />
                                  <div className="grow" style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 16.5, fontWeight: 700 }}>{r.label}</div>
                                    <div className="muted small ellipsis">{r.path}</div>
                                  </div>
                                </div>
                                <span className={"bp-mod-ver" + (r.chosen ? " good" : "")}>
                                  {r.chosen ? tx("Your folder") : tx("The store's folder")}
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      )}

                      {(downloads?.accounts.length ?? 0) > 0 && (
                        <>
                          <div className="bp-widgets-head">{tx("Store accounts")}</div>
                          <div className="bp-dl-catalog-list" data-bp-zone="dl-accounts">
                            {downloads!.accounts.map((acc) => (
                              <div key={acc.store} className="bp-dl-root-row">
                                <div className="row" style={{ gap: 12, minWidth: 0 }}>
                                  <StoreMark store={acc.store} size={20} />
                                  <div className="grow" style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 16.5, fontWeight: 700 }}>{acc.label}</div>
                                    <div className="muted small ellipsis">{acc.signedLine || acc.detail}</div>
                                  </div>
                                </div>
                                <span className={"bp-mod-ver" + (acc.linked || acc.signedIn ? " good" : "")}>
                                  {acc.signedIn ? tx("Signed in") : acc.linked ? tx("Linked") : tx("Not linked")}
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="bp-lib-bar" data-bp-zone="dl-filters" data-bp-flow="row">
                        <div className="bp-filter-pills">
                          <button
                            type="button"
                            className={"bp-pill-filter" + (dlStore === "all" ? " on" : "")}
                            onClick={() => { playBpSound("tab"); setDlStore("all"); }}
                          >
                            All ({readyCount})
                          </button>
                          {(owned?.stores ?? []).map((st) => (
                            <button
                              key={st.store}
                              type="button"
                              className={"bp-pill-filter" + (dlStore === st.store ? " on" : "")}
                              onClick={() => { playBpSound("tab"); setDlStore(st.store); }}
                            >
                              <StoreMark store={st.store} size={13} /> {st.label}
                            </button>
                          ))}
                        </div>
                        <div className="bp-lib-search">
                          <Glyph code="E721" size={15} />
                          <input
                            type="search"
                            value={dlSearch}
                            onChange={(e) => setDlSearch(e.target.value)}
                            placeholder={tx("Filter installable games…")}
                          />
                          {dlSearch && (
                            <button type="button" className="bp-icon-btn" onClick={() => setDlSearch("")} title={tx("Clear")}>
                              <Glyph code="E711" size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      {!owned?.loaded ? (
                        <div className="bp-empty"><div className="spinner" /></div>
                      ) : downloadableOwned.length > 0 ? (
                        <div className="bp-dl-catalog-list" data-bp-zone="dl-owned">
                          {downloadableOwned.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              data-bp-owned={g.id}
                              className="bp-dl-catalog-row"
                              onClick={() => openOwnedView(g.id)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                openMenu({ id: g.id, owned: true, x: e.clientX, y: e.clientY });
                              }}
                            >
                              <img src={g.cover} alt={g.name} loading="lazy" className="bp-dl-cover sm" />
                              <div className="grow" style={{ minWidth: 0 }}>
                                <div className="bp-dl-catalog-title ellipsis">{g.name}</div>
                                <div className="row muted small" style={{ gap: 8, marginTop: 4 }}>
                                  <StoreMark store={g.store} size={13} />
                                  <span>{tx("In your store library")}</span>
                                </div>
                              </div>
                              <span className="bp-chip-btn primary">
                                <Glyph code="E896" size={13} />
                                <span>{t("install")}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="bp-empty">
                          {!owned.anyLinked ? t("emptyNoLink") : dlSearch ? t("emptySearch") : t("emptyAllInstalled")}
                        </div>
                      )}
                    </>
                  )}
                </>
              );
            })()}
          </div>
        ) : tab === "profile" ? (
          /* ---------- Console Profile View & Customizer ---------- */
          <BpProfile onOpenGame={(id, tab) => openGameHub(id, tab ?? "overview")} />
        ) : (
          <BpSettings
            cat={settingsCat}
            setCat={setSettingsCat}
            backRef={settingsBackRef}
            confirmMode={confirmMode}
            setConfirmMode={setConfirmMode}
            setDisplayMode={(gdi, cw, ch, chz, w, h, hz) => void setDisplayMode(gdi, cw, ch, chz, w, h, hz)}
            glyphPref={glyphPref}
            setGlyphMode={setGlyphMode}
            controllerKind={controllerKind}
            padLayout={padLayout}
            padTesterOn={padTesterOn}
            setPadTesterOn={setPadTesterOn}
            padLive={padLive}
          />
        )}
      </main>

      {/* Screenshot Lightbox */}
      {lightboxUrl && (
        <div className="bp-modal-backdrop" onMouseDown={() => setLightboxUrl(null)}>
          <div className="bp-lightbox" onMouseDown={(e) => e.stopPropagation()}>
            <img src={lightboxUrl} alt="" />
            <button type="button" className="bp-action-btn" onClick={() => setLightboxUrl(null)}>{tx("Close")}</button>
          </div>
        </div>
      )}

      {/* Controller Virtual Keyboard / Search Modal */}
      {searchOpen && (
        <div
          className="bp-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="bp-modal bp-search-modal">
            <div className="bp-search-top">
              <Glyph code="E721" size={18} />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={tx("Type, or use the keyboard on screen")}
              />
              {searchText && (
                <button type="button" className="bp-chip-btn" onClick={() => setSearchText("")}>{tx("Clear")}</button>
              )}
              <button type="button" className="bp-chip-btn primary" onClick={() => setSearchOpen(false)}>{tx("Done")}</button>
            </div>

            <div className="bp-search-results" data-bp-zone="kb-hits">
              {(() => {
                const q = searchText.trim().toLowerCase();
                const instHits = allGames
                  .filter((g) => !q || g.title.toLowerCase().includes(q))
                  .slice(0, 6);
                const ownedHits = (owned?.items ?? [])
                  .filter((g) => !g.installed && (!q || g.name.toLowerCase().includes(q)))
                  .slice(0, Math.max(0, 6 - instHits.length));
                return (
                  <>
                    {instHits.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        className="bp-search-hit"
                        onClick={() => {
                          openGameHub(g.id, "overview");
                          setSearchOpen(false);
                        }}
                      >
                        <img src={g.cover} alt="" />
                        <span className="ellipsis">{g.title}</span>
                      </button>
                    ))}
                    {ownedHits.map((g) => (
                      <button
                        key={`owned:${g.id}`}
                        type="button"
                        className="bp-search-hit"
                        onClick={() => {
                          openOwnedView(g.id);
                          setSearchOpen(false);
                        }}
                      >
                        <img src={g.cover} alt="" />
                        <span className="ellipsis">{g.name} · {t("notInstalled")}</span>
                      </button>
                    ))}
                  </>
                );
              })()}
            </div>

            <div className="bp-kb" data-bp-zone="kb">
              {KB_ROWS.map((row, idx) => (
                <div key={idx} className="bp-kb-row">
                  {row.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      className="bp-kb-key"
                      onClick={() => {
                        playBpSound("nav");
                        setSearchText((s) => s + ch.toLowerCase());
                      }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              ))}
              <div className="bp-kb-row">
                <button type="button" data-bp-kb-space className="bp-kb-key wide" onClick={() => setSearchText((s) => s + " ")}>{tx("SPACE")}</button>
                <button type="button" data-bp-kb-backspace className="bp-kb-key wide" onClick={() => setSearchText((s) => s.slice(0, -1))}>{tx("BACKSPACE")}</button>
                <button
                  type="button"
                  className="bp-kb-key wide accent"
                  onClick={() => {
                    setDetailGameId(null);
                    setTab("library");
                    setSearchOpen(false);
                  }}
                >
                  VIEW IN LIBRARY
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Controller Game Action Sheet (X button) */}
      {actionSheetGameId && (() => {
        const sheetGame = allGames.find((g) => g.id === actionSheetGameId);
        if (!sheetGame) return null;
        const sheetRunning = live.sessions[sheetGame.id] === "running";
        return (
          <div
            className="bp-modal-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setActionSheetGameId(null);
            }}
          >
            <div className="bp-modal bp-action-sheet" data-bp-zone="action-sheet">
              <div className="bp-action-sheet-head">
                <img src={sheetGame.cover} alt="" />
                <div className="grow min-0">
                  <div className="bp-action-sheet-title ellipsis">{sheetGame.title}</div>
                  <div className="muted small">{sheetGame.label}</div>
                </div>
                <button type="button" className="bp-icon-btn" onClick={() => setActionSheetGameId(null)} title={t("close")}>
                  <Glyph code="E8BB" size={12} />
                </button>
              </div>

              <div className="bp-action-sheet-list">
                <button
                  type="button"
                  className="bp-power-btn primary"
                  onClick={() => {
                    setActionSheetGameId(null);
                    launchGame(sheetGame.id);
                  }}
                >
                  <Glyph code={sheetRunning ? "E71A" : "E768"} size={17} />
                  <span>{sheetRunning ? tx("Stop the game") : t("play")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    setActionSheetGameId(null);
                    openGameHub(sheetGame.id, "overview");
                  }}
                >
                  <Glyph code="E946" size={17} />
                  <span>{tx("Game hub and mods")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    setActionSheetGameId(null);
                    openGameHub(sheetGame.id, "auto");
                  }}
                >
                  <Glyph code="E9F5" size={17} />
                  <span>{tx("Auto-Setup")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    setActionSheetGameId(null);
                    openGameHub(sheetGame.id, "cloud");
                  }}
                >
                  <Glyph code="E753" size={17} />
                  <span>{tx("Cloud Saves")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    playBpSound("select");
                    fire("shell.menuAction", { id: sheetGame.id, owned: false, action: "fav" });
                    setActionSheetGameId(null);
                  }}
                >
                  <Glyph code="EB52" size={17} />
                  <span>{sheetGame.pinned ? tx("Remove from favorites") : tx("Add to favorites")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    setActionSheetGameId(null);
                    openProps({ id: sheetGame.id, page: "custom" });
                  }}
                >
                  <Glyph code="E790" size={17} />
                  <span>{tx("Artwork")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    setActionSheetGameId(null);
                    openProps({ id: sheetGame.id, page: "properties" });
                  }}
                >
                  <Glyph code="E713" size={17} />
                  <span>{t("properties")}</span>
                </button>
                <button
                  type="button"
                  className="bp-power-btn"
                  onClick={() => {
                    playBpSound("select");
                    fire("shell.menuAction", { id: sheetGame.id, owned: false, action: "openFolder" });
                    setActionSheetGameId(null);
                  }}
                >
                  <Glyph code="E8B7" size={17} />
                  <span>{tx("Open Install Folder")}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Controller Shortcuts Guide Modal (R3 button) */}
      {helpOpen && (
        <div
          className="bp-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
        >
          <div className="bp-modal bp-help-modal" data-bp-zone="help-modal">
            <div className="row between">
              <div>
                <div className="bp-panel-title" style={{ marginBottom: 2 }}>{tx("Controller buttons")}</div>
                <div className="muted small">Layout: {padLayout === "playstation" ? "PlayStation" : "Xbox / XInput"}</div>
              </div>
              <button type="button" className="bp-icon-btn" onClick={() => setHelpOpen(false)} title={t("close")}>
                <Glyph code="E8BB" size={12} />
              </button>
            </div>

            <div className="bp-help-grid">
              <div className="bp-help-row"><PadPrompt button="A" label={tx("Open, select, switch")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="B" label={tx("Back, close")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="Y" label={tx("Play, stop, install")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="X" label={tx("Game options")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="LB" label={tx("Previous tab, slider down")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="RB" label={tx("Next tab, slider up")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="LT" label={tx("Page Up")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="RT" label={tx("Page Down")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="View" label={tx("Search")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="Menu" label={tx("Quick access")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="L3" label={tx("Random game")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="R3" label={tx("Show or hide this guide")} layout={padLayout} /></div>
            </div>

            <div className="row between" style={{ marginTop: 4 }}>
              <span className="muted small">{tx("Left stick or D-pad moves, right stick scrolls")}</span>
              <button type="button" className="bp-chip-btn primary" onClick={() => setHelpOpen(false)}>{tx("Close")}</button>
            </div>
          </div>
        </div>
      )}

      {/* Steam Big Picture Quick Access Menu */}
      <QuickAccessMenu
        open={qamOpen}
        tab={qamTab}
        onTabChange={setQamTab}
        onClose={() => {
          playBpSound("qamClose");
          setQamOpen(false);
        }}
        onOpenSettings={(cat) => {
          setDetailGameId(null);
          setTab("settings");
          const map: Record<string, SettingsCat> = { display: "display", controller: "controller", appearance: "sound", hardware: "system", power: "power", cloud: "cloud" };
          setSettingsCat(cat ? map[cat] ?? null : null);
        }}
        padLayout={padLayout}
        glyphPref={glyphPref}
        onGlyphPrefChange={setGlyphMode}
        padName={shell?.system?.gamepad.names[0]}
      />

      {/* The bar at the bottom: what the buttons do where the focus is, nothing else (PS5's and Steam's way). */}
      <BpFooter
        layout={padLayout}
        searchOpen={searchOpen}
        overlay={qamOpen || searchOpen || !!lightboxUrl || !!actionSheetGameId || helpOpen}
        inner={!!detailGameId || tab !== "home"}
        defaultA={searchOpen ? t("bpKey") : detailGameId ? t("bpSelect") : tab === "home" ? t("bpGameHub") : tab === "settings" ? t("bpSelect") : t("open")}
        game={!searchOpen && activeGame && (tab === "home" || !!detailGameId) ? { playLabel: activeSession === "running" ? t("stop") : t("play"), onPlay: () => launchGame(activeGame.id), onOptions: () => setActionSheetGameId(activeGame.id) } : null}
        onSpace={() => setSearchText((s) => s + " ")}
        onBackspace={() => setSearchText((s) => s.slice(0, -1))}
        onTabs={(d) => cycleMainTab(d)}
        onSearch={() => setSearchOpen(true)}
        onQam={() => toggleQam()}
      />
      {typeof document !== "undefined" &&
        createPortal(
          <div ref={cursorRef} className="bp-soft-cursor" aria-hidden="true">
            <svg className="cur-arrow" width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 2L4 19L8.6 14.8L11.8 21L14.2 19.8L11 13.6L17.2 13.6L4 2Z"
                fill="#0b0e14"
                stroke="#ffffff"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
            <svg className="cur-hand" width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M9 3.5C9 2.7 9.7 2 10.5 2C11.3 2 12 2.7 12 3.5V10.5C12.3 10.2 12.8 10 13.3 10C14 10 14.6 10.4 14.9 11C15.2 10.7 15.7 10.5 16.2 10.5C16.9 10.5 17.5 10.9 17.8 11.5C18.1 11.3 18.4 11.2 18.8 11.2C19.6 11.2 20.3 11.9 20.3 12.7V16.6C20.3 19.6 17.9 22 14.9 22H12.2C10.5 22 9.1 21.2 8.1 19.9L5.2 16C4.7 15.3 4.8 14.3 5.5 13.8C6.1 13.3 7.1 13.4 7.6 14L9 15.6V3.5Z"
                fill="#0b0e14"
                stroke="#ffffff"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** A game with play time to show (the card says "—" for none). */
function hasPlayed(c: { playTime?: string; minutes?: number } | null | undefined): boolean {
  return !!c && !!c.playTime && c.playTime !== "—" && (c.minutes ?? 1) > 0;
}

const BP_STORE_NAMES: Record<string, string> = { steam: "Steam", epic: "Epic Games", gog: "GOG", xbox: "Xbox", ea: "EA app", ubisoft: "Ubisoft Connect", battlenet: "Battle.net" };

/** A cover in Big Picture: the picture, or the game's name on the tile when there is none or it fails to load. */
function BpArt({ src, title }: { src?: string | null; title: string }) {
  const [bad, setBad] = useState(!src);
  return bad ? <span className="bp-strip-fallback">{title}</span> : <img src={src!} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />;
}


export { PadGlyph };


/** The bottom bar: A, then X and Y as the focused element or the game in focus defines them, the shoulders once, then the
 * console's own buttons. It follows the focus (bpPad.onBpFocusChange). */
function BpFooter(p: {
  layout: PadLayout;
  searchOpen: boolean;
  overlay: boolean;
  inner: boolean;
  defaultA: string;
  game: { playLabel: string; onPlay: () => void; onOptions: () => void } | null;
  onSpace: () => void;
  onBackspace: () => void;
  onTabs: (dir: -1 | 1) => void;
  onSearch: () => void;
  onQam: () => void;
}) {
  const read = () => {
    const el = document.activeElement as HTMLElement | null;
    return { acts: focusedPadActions(), owned: !!el?.closest("[data-bp-owned]"), tile: !!el?.closest("[data-bp-game]") };
  };
  const [f, setF] = useState(read);
  useEffect(() => onBpFocusChange(() => setF(read())), []);
  const acts = f.acts;
  // A game under the focus (a tile anywhere, an owned game to install), else the game the home screen shows.
  const pad = (k: "X" | "Y") => () => onNativeBpPadKey(k);
  const focusGame = f.owned ? { y: t("install"), x: t("options") } : f.tile ? { y: p.game?.playLabel ?? t("play"), x: t("options") } : null;
  const x = p.searchOpen ? { label: t("bpBackspace"), run: p.onBackspace } : acts.x ?? (focusGame ? { label: focusGame.x, run: pad("X") } : p.game ? { label: t("options"), run: p.game.onOptions } : null);
  const y = p.searchOpen ? { label: t("bpSpace"), run: p.onSpace } : acts.y ?? (focusGame ? { label: focusGame.y, run: pad("Y") } : p.game ? { label: p.game.playLabel, run: p.game.onPlay } : null);
  return (
    <footer className="bp-footer">
      <div className="bp-footer-left bp-footer-dock">
        <PadPrompt button="A" label={acts.a ?? p.defaultA} layout={p.layout} />
        {y && <PadPrompt button="Y" label={y.label} layout={p.layout} onClick={y.run} />}
        {x && <PadPrompt button="X" label={x.label} layout={p.layout} onClick={x.run} />}
      </div>
      <div className="bp-footer-right bp-footer-dock">
        {!p.overlay && (
          <span className="bp-prompt bp-prompt-pair">
            <button type="button" className="bp-prompt-glyph" onClick={() => p.onTabs(-1)}><PadGlyph button="LB" layout={p.layout} size={18} /></button>
            <button type="button" className="bp-prompt-glyph" onClick={() => p.onTabs(1)}><PadGlyph button="RB" layout={p.layout} size={18} /></button>
            <span>{t("bpSwitchTab")}</span>
          </span>
        )}
        <PadPrompt button="Menu" label={t("bpQuick")} layout={p.layout} onClick={p.onQam} />
        <PadPrompt button="B" label={p.overlay ? t("close") : p.inner ? t("back") : t("bpPower")} layout={p.layout} onClick={() => onNativeBpPadKey("B")} />
      </div>
    </footer>
  );
}
