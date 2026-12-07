import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call, fire, openMenu, openProps, useStore } from "../bridge";
import { Glyph, StoreMark, Trophy } from "../icons";
import { lastPointerState } from "../pad";
import { pageZoom, toPage } from "../scale";
import { ftx, t, tx, useTx } from "../strings";
import type { GameTile, PostGameSummaryData, RichLineData } from "../types";
import { LastSessionPanel } from "../components/PostGameSummary";
import { RunCheckBody, type RunCheckData } from "../components/RunCheck";
import { DeckMark } from "../components/DeckMark";
import { TechTag } from "../components/bits";
import { HeroMedia, isWebmUrl, useAnimatedCrossfade } from "../components/HeroMedia";
import { Rich } from "../pages/game/tabs";
import { playBpSound, setBpOwnSounds, setBpTestMuted, warmBpOwnSounds } from "./bpAudio";
import { BpAutoSetup } from "./BpAutoSetup";
import { Head, Note, RowAction } from "./BpRows";
import { BpGameCloudTab, type BpCloudState } from "./BpCloudPanel";
import { BpProfile } from "./BpProfile";
import { BpDownloads } from "./BpDownloads";
import { CrispImg } from "./CrispImg";
import { BpPopups } from "./BpPopups";
import { BpAddGamePicker } from "./BpAddGamePicker";
import { BpSettings, type ConfirmModeState, type SettingsCat } from "./BpSettings";
import {
  bpEnsureFocus,
  bpFocusElement,
  focusedPadActions,
  onBpFocusChange,
  bpScrollElementIntoView,
  onNativeBpPadKey,
  padActions,
  registerBpHandlers,
  subscribeBpPadState,
  setBpPadCapture,
  bpPadCaptured,
  type BpPadStateSnapshot,
} from "./bpPad";
import { detectControllerKind, PadGlyph, PadLogo, PadPrompt, type PadLayout } from "./GamepadGlyphs";
import { QuickAccessMenu, QAM_TABS, type QamTab } from "./QuickAccessMenu";
import "./bp.css";
import "./bp-refresh.css";
import "./bp-about.css";
import "./bp-guide.css";
import "./bp-auto.css";
import "./bp-trophies.css";
import "./bp-read.css";
import "./bp-props.css";
import "./bp-add-game.css";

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
  runCheck?: RunCheckData | null;
  deck?: string;
  deckLabel?: string;
  features?: string[];
  controller?: string | null;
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
  const owned = useStore((s) => s.owned);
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
  const [achFilter, setAchFilter] = useState<AchFilter>("all");
  const [selectedId, setSelectedId] = useState<string>("");
  const [libraryTileFocused, setLibraryTileFocused] = useState(false);
  const [addTileFocused, setAddTileFocused] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingFocusGameId, setPendingFocusGameId] = useState<string | null>(null);
  const [justAddedGameId, setJustAddedGameId] = useState<string | null>(null);
  const pickerBackRef = useRef<(() => void) | null>(null);
  const pickerPageRef = useRef<((dir: -1 | 1) => void) | null>(null);
  const [cards, setCards] = useState<Record<string, BpCardData>>({});
  const [detailsMap, setDetailsMap] = useState<Record<string, BpDetailsData>>({});
  const [feedMap, setFeedMap] = useState<Record<string, BpFeedData>>({});
  const [newsFilter, setNewsFilter] = useState<"all" | "updates" | "news">("all");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [cloudMap, setCloudMap] = useState<Record<string, BpCloudState>>({});
  const [lightbox, setLightbox] = useState<{ items: string[]; index: number } | null>(null);
  const lightboxUrl = lightbox ? lightbox.items[lightbox.index] ?? null : null;
  const [brokenCovers, setBrokenCovers] = useState<Record<string, string>>({});
  const [padTesterOn, setPadTesterOn] = useState(false);
  const [padLive, setPadLive] = useState<BpPadStateSnapshot>({ pressed: [], lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 });
  const [padHoldB, setPadHoldB] = useState(0);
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

  // The user's own sound files (if any), then the opening sound.
  useEffect(() => {
    let live = true;
    void call<{ kinds: string[]; stamp: string }>("bpSounds.list")
      .then((r) => {
        if (!live || !r) return;
        setBpOwnSounds(r.kinds ?? [], r.stamp ?? "");
        warmBpOwnSounds();
      })
      .catch(() => {})
      .finally(() => live && playBpSound("enter"));
    return () => {
      live = false;
      playBpSound("exit");
    };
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

  const homeCarouselGames = useMemo(() => {
    const base = allGames.slice(0, 14);
    if (justAddedGameId && !base.some((g) => g.id === justAddedGameId)) {
      const added = allGames.find((g) => g.id === justAddedGameId);
      if (added) return [...base.slice(0, 13), added];
    }
    return base;
  }, [allGames, justAddedGameId]);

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
    if (pickerOpen) return;
    const id = window.setTimeout(() => {
      if (actionSheetGameId) bpEnsureFocus(".bp-action-sheet button");
      else if (helpOpen) bpEnsureFocus(".bp-help-modal button");
      else if (searchOpen) bpEnsureFocus(".bp-kb-key");
      else if (detailGameId || detailOwnedId) bpEnsureFocus(".bp-play-btn");
      else if (tab === "home") bpEnsureFocus(".bp-strip-card.active, .bp-add-card");
      else if (tab === "library") bpEnsureFocus(".bp-lib-tile, .bp-pill-filter.on");
      else if (tab === "downloads") bpEnsureFocus(".bp-dl2 .bp-ps-cat.on");
      else if (tab === "settings") bpEnsureFocus(".bp-settings-cat.on");
      else bpEnsureFocus();
    }, 16);
    return () => window.clearTimeout(id);
  }, [tab, detailGameId, detailOwnedId, searchOpen, actionSheetGameId, helpOpen, pickerOpen]);

  // Move focus directly onto a newly added local game once the library refresh renders it
  useEffect(() => {
    if (pickerOpen || !pendingFocusGameId) return;
    if (!allGames.some((g) => g.id === pendingFocusGameId)) return;
    const targetId = pendingFocusGameId;
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      if (cancelled) return;
      const el = rootRef.current?.querySelector<HTMLElement>(
        `[data-bp-game="${CSS.escape(targetId)}"]`,
      );
      if (el) {
        bpFocusElement(el, "smooth", document.body.classList.contains("pad-focus"));
        setPendingFocusGameId(null);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [pickerOpen, pendingFocusGameId, allGames, tab]);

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

  // The controller test (Settings → Controller): while it is on, the controller feeds the tester only (setBpPadCapture), so
  // pressing a button or moving a stick shows there and moves nothing else. Holding B for 1.5 s, the Home button, Esc or the
  // mouse on the switch stops it.
  useEffect(() => {
    const active = tab === "settings" && settingsCat === "controller" && padTesterOn && !qamOpen && !searchOpen;
    fire("pad.tester", { on: active });
    if (!active) return;
    const stop = () => {
      setPadTesterOn(false);
      setPadHoldB(0);
      playBpSound("back");
      window.setTimeout(() => bpEnsureFocus(".bp-ps-body [role='switch'][aria-checked='false']"), 40);
    };
    setBpPadCapture((key) => {
      if (key === "Home") stop();
    });
    let bSince = 0;
    const off = subscribeBpPadState((st) => {
      setPadLive(st);
      if (st.pressed.includes("B")) {
        const now = performance.now();
        if (!bSince) bSince = now;
        const f = Math.min(1, (now - bSince) / 1500);
        setPadHoldB(f);
        if (f >= 1) {
          bSince = 0;
          stop();
        }
      } else if (bSince) {
        bSince = 0;
        setPadHoldB(0);
      }
    });
    const onStop = () => stop();
    window.addEventListener("bp-pad-test-stop", onStop);
    return () => {
      off();
      setBpPadCapture(null);
      window.removeEventListener("bp-pad-test-stop", onStop);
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
    setAddTileFocused(false);
    setAchFilter("all");
    setSelectedId(id);
    setDetailOwnedId(null);
    setDetailGameId(id);
    setDetailTab(initialTab);
    rootRef.current?.querySelector(".bp-main")?.scrollTo({ top: 0, behavior: "smooth" });
  }, [allGames, openOwnedView]);

  const openAddGamePicker = useCallback(() => {
    playBpSound("select");
    setPickerOpen(true);
  }, []);

  const handleGameAdded = useCallback((id: string) => {
    setPickerOpen(false);
    setJustAddedGameId(id);
    setPendingFocusGameId(id);
    setLibraryTileFocused(false);
    setAddTileFocused(false);
    setSelectedId(id);
  }, []);

  const handlePickerClose = useCallback(() => {
    setPickerOpen(false);
    window.setTimeout(() => bpEnsureFocus("[data-bp-add-game]"), 30);
  }, []);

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
        if (lightbox) setLightbox(null);
        else if (pickerOpen) pickerBackRef.current?.();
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
        if (pickerOpen || lightbox || actionSheetGameId || helpOpen || searchOpen || qamOpen) return;
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl?.closest("[data-bp-add-game]")) return;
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
        if (pickerOpen || lightbox || actionSheetGameId || helpOpen || searchOpen || qamOpen) return;
        if (anchor?.closest("[data-bp-add-game]")) return;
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
      onDetails: (anchor) => {
        if (pickerOpen || lightbox || actionSheetGameId || helpOpen || searchOpen || qamOpen) return;
        const owned = anchor.dataset.bpOwned;
        if (owned) openOwnedView(owned);
        else if (anchor.dataset.bpGame) openGameHub(anchor.dataset.bpGame, "overview");
      },
      onSearch: () => {
        if (pickerOpen || lightbox || actionSheetGameId || helpOpen || qamOpen) return;
        playBpSound("select");
        setSearchOpen((v) => !v);
      },
      onQam: () => {
        if (pickerOpen || lightbox) return;
        toggleQam();
      },
      onShoulder: (dir) => {
        if (lightbox && lightbox.items.length > 1) {
          playBpSound("tab");
          setLightbox((cur) => (cur ? { ...cur, index: (cur.index + dir + cur.items.length) % cur.items.length } : null));
          return;
        }
        if (lightbox || actionSheetGameId || helpOpen || searchOpen) return;
        if (pickerOpen) {
          pickerPageRef.current?.(dir);
          return;
        }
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
      onSurprise: () => {
        if (pickerOpen || lightbox || actionSheetGameId || helpOpen || searchOpen || qamOpen) return;
        pickSurpriseGame();
      },
      onHelp: () => {
        if (pickerOpen || lightbox || actionSheetGameId || searchOpen || qamOpen) return;
        playBpSound("select");
        setHelpOpen((v) => !v);
      },
    });
    return () => registerBpHandlers(null);
  }, [
    lightbox,
    pickerOpen,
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
    openGameHub,
    openOwnedView,
    cycleMainTab,
    pickSurpriseGame,
  ]);

  // Physical keyboard console controls inside Big Picture (arrows, Enter, Esc, F11/Alt+Enter, Ctrl+2, /)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (bpPadCaptured()) {
        // The controller test holds the controller; the keyboard only stops it.
        if (e.key === "Escape") {
          e.preventDefault();
          window.dispatchEvent(new Event("bp-pad-test-stop"));
          return;
        }
        if (
          e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight"
          || e.key === "PageUp" || e.key === "PageDown" || e.key === "Home" || e.key === "End" || e.key === " "
        ) {
          e.preventDefault();
        }
        return;
      }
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

  const selectCarouselGame = (id: string, scrollFromClickEl?: HTMLElement | null) => {
    setLibraryTileFocused(false);
    setAddTileFocused(false);
    if (selectedId !== id) {
      playBpSound("nav");
      setSelectedId(id);
    }
    if (scrollFromClickEl) bpScrollElementIntoView(scrollFromClickEl);
  };

  const focusLibraryStripTile = () => {
    setAddTileFocused(false);
    if (!libraryTileFocused) {
      playBpSound("nav");
      setLibraryTileFocused(true);
    }
  };

  const focusAddStripTile = () => {
    setLibraryTileFocused(false);
    if (!addTileFocused) {
      playBpSound("nav");
      setAddTileFocused(true);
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

    if (isWebmUrl(heroImageUrl)) {
      commitCrossfade();
      return () => {
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (doneTimer) window.clearTimeout(doneTimer);
      };
    }

    const pre = new Image();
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

  // A game's trophies and pictures, flat on the background as the console's trophy list (3.0.0-rc.10): the progress and the
  // count per tier on one line, the filters as tabs, one row per trophy with its rarity on the right.
  const renderAchievementsPanel = (card?: BpCardData, details?: BpDetailsData) => {
    const all = details?.achievements ?? [];
    const list = all.filter((a) => {
      if (achFilter === "unlocked") return a.unlocked;
      if (achFilter === "locked") return !a.unlocked;
      if (achFilter === "rare") return a.percent !== null && a.percent < 15;
      return true;
    });
    const earned = card?.ach?.unlocked ?? 0;
    return (
      <div className="bp-ps-settings bp-tro">
        <div className="bp-tro-head">
          <div className="bp-trophy-ring bp-tro-ring" style={{ ["--pct" as string]: `${card?.ach?.percent ?? 0}%` }}>
            <div className="bp-trophy-ring-inner">
              <strong>{card?.ach?.percent ?? 0}%</strong>
            </div>
          </div>
          <div className="bp-tro-sum">
            <h2 className="bp-ps-cat-title">{tx("Achievements")}</h2>
            <div className="bp-tro-count">{card?.ach ? ftx("{0} of {1} earned", card.ach.unlocked, card.ach.total) : tx("No achievements for this game yet")}</div>
          </div>
          {card?.ach && (
            <div className="bp-tro-tiers">
              {card.ach.platinum && (
                <span><Trophy size={26} tier="Platinum" /><strong>1</strong></span>
              )}
              <span><Trophy size={26} tier="Gold" /><strong>{card.ach.gold}</strong></span>
              <span><Trophy size={26} tier="Silver" /><strong>{card.ach.silver}</strong></span>
              <span><Trophy size={26} tier="Bronze" /><strong>{card.ach.bronze}</strong></span>
            </div>
          )}
        </div>

        <div className="bp-tro-tabs" role="tablist" data-bp-zone="ach-filters" data-bp-flow="row">
          {([
            ["all", tx("All"), all.length],
            ["unlocked", tx("Earned"), earned],
            ["locked", tx("Not earned"), Math.max(0, all.length - earned)],
            ["rare", tx("Rare"), all.filter((a) => a.percent !== null && a.percent < 15).length],
          ] as [AchFilter, string, number][]).map(([fid, flabel, n]) => (
            <button
              key={fid}
              type="button"
              role="tab"
              aria-selected={achFilter === fid}
              className={"bp-tro-tab" + (achFilter === fid ? " on" : "")}
              onClick={() => {
                playBpSound("tab");
                setAchFilter(fid);
              }}
            >
              {flabel} <span>{n}</span>
            </button>
          ))}
        </div>

        {list.length > 0 ? (
          <div className="bp-tro-list" data-bp-zone="ach-list">
            {list.map((a) => {
              const rarity = a.percent === null ? null
                : a.percent < 5 ? tx("Ultra rare")
                : a.percent < 15 ? tx("Very rare")
                : a.percent < 35 ? tx("Rare")
                : tx("Common");
              return (
                <div key={a.key} tabIndex={0} data-bp-focusable className={"bp-tro-row" + (a.unlocked ? " unlocked" : "")}>
                  <span className="bp-tro-ic">{a.icon ? <img src={a.icon} alt="" /> : <Trophy size={30} tier={a.tier} />}</span>
                  <span className="bp-ps-copy">
                    <span className="bp-ps-label">{a.name}</span>
                    <span className="bp-ps-desc">{a.description || tx("Hidden achievement")}</span>
                  </span>
                  <span className="bp-tro-side">
                    <span className="bp-tro-tier"><Trophy size={20} tier={a.tier} />{a.unlocked ? tx("Earned") : ""}</span>
                    {rarity && <span className="bp-tro-rare">{rarity} · {a.percent}%</span>}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="bp-ps-note bp-tro-none">{all.length === 0 ? tx("This game has no achievements Hybrid Launcher can read.") : tx("No achievements match this filter.")}</p>
        )}
      </div>
    );
  };

  const renderMediaPanel = (details?: BpDetailsData) => (
    <div className="bp-ps-settings bp-tro">
      <h2 className="bp-ps-cat-title">{tx("Screenshots")}</h2>
      {details?.screenshots.length ? (
        <div className="bp-shots-grid bp-tro-shots" data-bp-zone="media-grid" data-bp-flow="grid">
          {details.screenshots.map((sc, i) => (
            <button key={i} type="button" className="bp-shot-card" onClick={() => setLightbox({ items: details.screenshots.map((x) => x.full), index: i })}>
              <img src={sc.thumb} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      ) : (
        <p className="bp-ps-note">{tx("No screenshots for this game.")}</p>
      )}
    </div>
  );

  const hasVideoBackdrop = showHeroBackdrop && (isWebmUrl(bgLayers.base?.url) || isWebmUrl(bgLayers.incoming?.url));

  return (
    <div ref={rootRef} className="bp-root" data-bp-video={hasVideoBackdrop ? "1" : undefined} role="region" aria-label={tx("Big Picture Mode")}>
      {/* Dynamic PS5-inspired Atmospheric Backdrop */}
      {showHeroBackdrop ? (
        <div className="bp-backdrop" aria-hidden>
          {bgLayers.base && (
            <HeroMedia
              key={"base-" + bgLayers.base.url}
              src={bgLayers.base.url}
              className={
                "bp-backdrop-img base"
                + (bgLayers.base.fallback ? " fallback" : "")
                + (bgLayers.base.leaving ? " leaving" : "")
              }
            />
          )}
          {bgLayers.incoming && (
            <HeroMedia
              key={"in-" + bgLayers.incoming.url}
              src={bgLayers.incoming.url}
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
              className={"bp-top-icon" + (searchOpen ? " on" : "")}
              title={tx("Search games (View, /)")}
              aria-label={tx("Search games")}
              onClick={() => {
                playBpSound("select");
                setSearchOpen(true);
              }}
            >
              <BpTopIcon name="search" />
            </button>
            <button
              type="button"
              className={"bp-top-icon" + (qamOpen && qamTab === "notifications" ? " on" : "")}
              title={unread > 0 ? ftx("{0} new alerts", unread) : t("notifications")}
              aria-label={t("notifications")}
              onClick={() => toggleQam("notifications")}
            >
              <BpTopIcon name="bell" />
              {unread > 0 && <span className="bp-dot-badge">{unread > 9 ? "9+" : unread}</span>}
            </button>
            <button
              type="button"
              className={"bp-top-icon" + (qamOpen && qamTab !== "notifications" ? " on" : "")}
              title={tx("Hub (Home, Menu, Ctrl+2)")}
              aria-label={tx("Hub")}
              onClick={() => toggleQam("quick")}
            >
              <BpTopIcon name="hub" />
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
            title={profileChip?.hasProfile ? profileChip.name : tx("Profile")}
            aria-label={profileChip?.hasProfile ? profileChip.name : tx("Profile")}
          >
            <div className="bp-profile-av">
              {profileChip?.hasProfile ? (
                profileChip.avatar ? <img src={profileChip.avatar} alt="" /> : <span>{profileChip.initials}</span>
              ) : (
                <BpTopIcon name="user" />
              )}
              <span className="bp-profile-online" aria-hidden />
            </div>
          </button>

          <div className="bp-sys-pills">
            {padConnected && (
              <span className="bp-sys-pill pad" title={shell?.system?.gamepad.names.join(", ") || tx("Controller connected")}>
                <PadLogo name={shell?.system?.gamepad.names[0]} layout={padLayout} size={22} markOf={(st, sz) => <StoreMark store={st} size={sz} color="#fff" />} />
              </span>
            )}
            {power?.hasBattery && (
              <span className={"bp-sys-pill" + (power.percent <= 15 && !power.charging ? " low" : "")} title={ftx("Battery {0}%", power.percent)}>
                <BpTopIcon name={power.charging ? "charging" : "battery"} level={power.percent} />
                <span>{power.percent}%</span>
              </span>
            )}
            <span className="bp-clock">{clock}</span>
          </div>

          <button
            type="button"
            className="bp-top-icon"
            title={tx("Back to the desktop (F11)")}
            aria-label={tx("Back to the desktop")}
            onClick={() => fire("shell.bigPicture", { on: false })}
          >
            <BpTopIcon name="desktop" />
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
                    <Glyph code={dt.glyph} size={18} />
                    <span>{dt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="bp-detail-body" data-bp-zone="detail-body">
              {detailTab === "overview" && (
                <>
                  {activeCard?.postGame && (
                    <div className="bp-ov-session">
                      <LastSessionPanel bp gameId={activeGame.id} data={activeCard.postGame} onOpenAch={() => setDetailTab("achievements")} />
                    </div>
                  )}
                  <div className="bp-ov">
                  {activeFeed?.spotlight && (() => {
                    const spot = activeFeed.spotlight;
                    const tint = BP_KIND_TINT[spot.kind] ?? "#F07F2A";
                    return (
                      <div className="bp-panel bp-spot-panel bp-ov-spot" data-bp-zone="detail-spotlight" data-bp-flow="grid">
                        <div className="bp-spot-grid">
                          {spot.image && <CrispImg className="bp-spot-pic" src={spot.image} fallback={activeCard?.hasHero ? activeCard.hero : null} />}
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

                  <div className="bp-ov-main">
                  {((activeDetails?.aboutLines?.length ?? 0) > 0 || activeDetails?.shortDesc) && (
                    <section className="bp-ov-sec bp-ov-about" data-bp-zone="detail-about">
                      <div className="bp-ov-head">
                        <h3>{ftx("About {0}", activeGame.title)}</h3>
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
                      {activeDetails?.shortDesc && <p className="bp-ov-lead">{activeDetails.shortDesc}</p>}
                      {(activeDetails?.aboutLines?.length ?? 0) > 0 && (
                        <div className={"bp-ov-rich" + (aboutOpen ? " open" : "")}>
                          <Rich lines={activeDetails!.aboutLines!} />
                        </div>
                      )}
                      {(activeDetails?.aboutLines?.length ?? 0) > 6 && (
                        <button
                          type="button"
                          className="bp-chip-btn bp-ov-more"
                          onClick={() => {
                            playBpSound("select");
                            setAboutOpen((v) => !v);
                          }}
                        >
                          {aboutOpen ? tx("Show less") : tx("Read more")}
                        </button>
                      )}
                    </section>
                  )}
                  {activeFeed && activeFeed.news.length > 0 && (() => {
                    const filtered = activeFeed.news.filter((e) => newsFilter === "all" || e.update === (newsFilter === "updates"));
                    return (
                      <div className="bp-ov-sec" data-bp-zone="detail-news" data-bp-flow="grid">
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
                                  {ev.image && <CrispImg src={ev.image} fallback={activeCard?.hasHero ? activeCard.hero : null} />}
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

                  {activeDetails?.requirements && (activeDetails.requirements.min.length > 0 || activeDetails.requirements.rec.length > 0) && (
                    <div className="bp-ov-sec" data-bp-zone="detail-reqs">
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

                  </div>
                  <aside className="bp-ov-side" data-bp-zone="detail-side" data-bp-flow="grid">
                    {activeDetails?.runCheck && (
                      <section className="bp-ov-card" data-bp-focusable tabIndex={0}>
                        <RunCheckBody data={activeDetails.runCheck} header title={tx("Will it run?")} />
                      </section>
                    )}
                    <section className="bp-ov-card bp-ov-facts">
                      <h3>{tx("Details")}</h3>
                      {!(activeDetails?.developers || activeDetails?.release || activeDetails?.size || activeDetails?.deck || activeDetails?.controller || hasPlayed(activeCard) || activeDetails?.genres) && (
                        <p className="bp-ov-none">{activeDetails ? tx("No store details for this game. Games you add yourself show what Hybrid Launcher knows about them on their other tabs.") : tx("Loading the details…")}</p>
                      )}
                      <dl>
                        {activeDetails?.developers && (<><dt>{tx("Developer")}</dt><dd>{activeDetails.developers}</dd></>)}
                        {activeDetails?.publishers && activeDetails.publishers !== activeDetails.developers && (<><dt>{tx("Publisher")}</dt><dd>{activeDetails.publishers}</dd></>)}
                        {activeDetails?.release && (<><dt>{tx("Released")}</dt><dd>{activeDetails.release}</dd></>)}
                        {activeDetails?.size && (<><dt>{tx("Size")}</dt><dd>{activeDetails.size}</dd></>)}
                        {activeDetails?.deck && (<><dt>{tx("Steam Deck")}</dt><dd><span className={"deck-pill " + activeDetails.deck}><DeckMark />{activeDetails.deckLabel}</span></dd></>)}
                        {activeDetails?.controller && (<><dt>{tx("Controller")}</dt><dd>{activeDetails.controller}</dd></>)}
                        {hasPlayed(activeCard) && (<><dt>{t("gpPlayTime")}</dt><dd>{activeCard!.playTime}{activeCard!.lastPlayed ? <small> · {ftx("Last played {0}", activeCard!.lastPlayed)}</small> : null}</dd></>)}
                        {activeCard?.hltb && (activeCard.hltb.main > 0 || activeCard.hltb.comp > 0) && (
                          <><dt>HowLongToBeat</dt><dd>{tx("Main")} {activeCard.hltb.main || "—"} h · {tx("Extras")} {activeCard.hltb.extra || "—"} h · 100% {activeCard.hltb.comp || "—"} h</dd></>
                        )}
                      </dl>
                      {activeDetails?.genres && (
                        <div className="bp-ov-chips">
                          {activeDetails.genres.split(",").map((g) => g.trim()).filter(Boolean).map((g) => <span key={g}>{g}</span>)}
                        </div>
                      )}
                      {!!activeDetails?.features?.length && (
                        <div className="bp-ov-chips quiet">
                          {activeDetails.features.map((f) => <span key={f}>{f}</span>)}
                        </div>
                      )}
                    </section>
                  {(activeFeed?.reviews || activeFeed?.scores?.metascore != null || activeFeed?.scores?.userScore != null) && (() => {
                    const rev = activeFeed?.reviews;
                    const sc = activeFeed?.scores;
                    const steamPct = rev ? Math.round(rev.share * 100) : 0;
                    const steamColor = bpScoreColor(steamPct);
                    return (
                      <div className="bp-ov-card" data-bp-zone="detail-scores" data-bp-flow="grid">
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

                  </aside>
                </div>
                </>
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
                <div className="bp-ps-settings bp-mods-ps">
                  <div className="bp-ps-body" data-bp-zone="hub-grid">
                    <h2 className="bp-ps-cat-title">{tx("Mods and upscalers")}</h2>
                    <Note>
                      {(activeCard?.mods.length ?? 0) > 0
                        ? ftx((activeCard?.mods.length ?? 0) === 1 ? "{0} mod installed" : "{0} mods installed", activeCard?.mods.length ?? 0)
                        : tx("No mods yet. Auto setup installs OptiScaler, ReShade, RenoDX or Ultra+ for you.")}
                      {activeCard?.api ? `  ·  ${activeCard.api}` : ""}
                    </Note>
                    <div className="bp-ps-group">
                      <RowAction glyph="E9F5" label={tx("Auto setup")} desc={tx("Pick mods for this game and install them in one go")} onClick={() => { playBpSound("select"); setDetailTab("auto"); }} />
                    </div>
                    <div className="bp-ps-group">
                      <Head>{tx("Installed")}</Head>
                      {activeCard?.mods.length ? (
                        activeCard.mods.map((m) => (
                          <RowAction
                            key={m.name}
                            icon={<span className="bp-mods-dot" style={{ background: m.color }} />}
                            label={m.version ? `${m.name}  ${m.version}` : m.name}
                            desc={m.detail}
                            value={tx("Open on the desktop")}
                            onClick={() => openDesktopGamePage(activeGame.id, m.tab)}
                          />
                        ))
                      ) : (
                        <Note>{tx("No mods in this game's folder yet.")}</Note>
                      )}
                    </div>
                    <div className="bp-ps-group">
                      <Head>{tx("Upscalers and frame generation")}</Head>
                      {activeDetails?.tech.length ? (
                        <div className="bp-ps-row bp-ps-info bp-mods-tech">
                          <span className="tech-row" style={{ gap: 8 }}>
                            {activeDetails.tech.map((tc) => <TechTag key={tc.text} text={tc.text} frameGen={tc.frameGen} font={16} padX={10} />)}
                          </span>
                        </div>
                      ) : (
                        <Note>{tx("No upscaler or frame generation files found in the game's folder.")}</Note>
                      )}
                    </div>
                    <div className="bp-ps-group">
                      <Head>{tx("More")}</Head>
                      <RowAction glyph="E713" label="OptiScaler" desc={tx("Its settings on the desktop game page")} onClick={() => openDesktopGamePage(activeGame.id, "opti")} />
                      <RowAction glyph="E8B7" label={tx("Open the game's folder")} onClick={() => fire("game.openFolder", { id: activeGame.id })} />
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
                    <Glyph code={dt.glyph} size={18} />
                    <span>{dt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="bp-detail-body" data-bp-zone="detail-body">
              {detailTab === "overview" && (
                <div className="bp-detail-grid">
                  {ownedCard?.postGame && (
                    <div className="span2">
                      <LastSessionPanel bp gameId={detailOwnedGame.id} data={ownedCard.postGame} onOpenAch={() => setDetailTab("achievements")} />
                    </div>
                  )}
                  {(ownedDetails?.shortDesc || ownedDetails?.developers || ownedDetails?.publishers || ownedDetails?.release || ownedDetails?.genres || ownedDetails?.deckLabel) && (
                  <div className="bp-panel span2">
                    <div className="bp-panel-title" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <span>{ftx("About {0}", detailOwnedGame.name)}</span>
                      {ownedDetails?.deckLabel && (
                        <span className={"deck-pill " + (ownedDetails.deck ?? "")}>
                          <DeckMark size={14} />
                          <span>{ownedDetails.deckLabel}</span>
                        </span>
                      )}
                    </div>
                    {ownedDetails?.shortDesc && <p className="bp-desc">{ownedDetails.shortDesc}</p>}
                    <div className="bp-facts-grid">
                      {ownedDetails?.developers && <div><span>{tx("Developer")}</span><strong>{ownedDetails.developers}</strong></div>}
                      {ownedDetails?.publishers && <div><span>{tx("Publisher")}</span><strong>{ownedDetails.publishers}</strong></div>}
                      {ownedDetails?.release && <div><span>{tx("Released")}</span><strong>{ownedDetails.release}</strong></div>}
                      {ownedDetails?.genres && <div><span>{tx("Genres")}</span><strong>{ownedDetails.genres}</strong></div>}
                    </div>
                  </div>
                  )}

                  {ownedDetails?.runCheck && (
                    <section className="bp-ov-card" data-bp-focusable tabIndex={0}>
                      <RunCheckBody data={ownedDetails.runCheck} header title={tx("Will it run?")} />
                    </section>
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
                  const active = isSelectedGame && !libraryTileFocused && !addTileFocused;
                  const state = live.sessions[g.id];
                  return (
                    <div key={g.id} className={"bp-strip-slot" + (active ? " active" : "")}>
                      <button
                        type="button"
                        data-bp-game={g.id}
                        data-bp-tile=""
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
                          <BpArt
                            key={`${g.cover}|${g.animCover ?? ""}`}
                            src={g.cover}
                            animSrc={g.animCover}
                            animOnly={g.animOnly}
                            animateOnHover={lib?.animateOnHover}
                            active={active}
                            title={g.title}
                            imgClass="bp-strip-img"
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

                <div className={"bp-strip-slot bp-add-slot" + (addTileFocused ? " active" : "")}>
                  <button
                    type="button"
                    data-bp-add-game=""
                    data-bp-active={addTileFocused ? "true" : undefined}
                    className={"bp-strip-card bp-add-card" + (addTileFocused ? " active" : "")}
                    ref={padActions({ a: tx("Add Game") })}
                    onFocus={() => focusAddStripTile()}
                    onClick={() => openAddGamePicker()}
                    title={tx("Add Game")}
                    aria-label={tx("Add Game")}
                  >
                    <svg
                      className="bp-add-plus"
                      viewBox="0 0 48 48"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M24 12v24M12 24h24" />
                    </svg>
                  </button>
                  {addTileFocused && (
                    <span className="bp-ps5-ring" aria-hidden>
                      <span className="bp-ps5-ring-spin" />
                    </span>
                  )}
                  {addTileFocused && <div className="bp-strip-title ellipsis">{tx("Add Game")}</div>}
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

                {/* The game at a glance: four figures in one band, each opens its part of the game hub. */}
                <div className="bp-glance" data-bp-zone="cards" data-bp-flow="row">
                  <button type="button" className="bp-glance-cell" onClick={() => openGameHub(activeGame.id, "overview")}>
                    <span className="bp-glance-lbl">{t("gpPlayTime")}</span>
                    <span className="bp-glance-val">
                      {hasPlayed(activeCard) ? activeCard!.playTime : "—"}
                      {activeSession === "running" && <span className="bp-glance-live">{t("playing")}</span>}
                    </span>
                    <span className="bp-glance-sub">
                      {hasPlayed(activeCard) ? ftx("Last played {0}", activeCard?.lastPlayed || "—") : tx("Not played yet")}
                    </span>
                  </button>

                  <button type="button" className="bp-glance-cell" disabled={!activeCard?.ach} onClick={() => openGameHub(activeGame.id, "achievements")}>
                    <span className="bp-glance-lbl">{tx("Achievements")}</span>
                    {activeCard?.ach ? (
                      <>
                        <span className="bp-glance-val">
                          {activeCard.ach.unlocked}
                          <small>/ {activeCard.ach.total}</small>
                        </span>
                        <span className="bp-glance-bar"><span style={{ width: `${activeCard.ach.percent}%` }} /></span>
                        <span className="bp-glance-tiers">
                          {activeCard.ach.platinum && <span style={{ color: "#8be0ff" }}><Trophy size={14} tier="Platinum" /> 1</span>}
                          <span style={{ color: "#f6c945" }}><Trophy size={14} tier="Gold" /> {activeCard.ach.gold}</span>
                          <span style={{ color: "#c9d4e4" }}><Trophy size={14} tier="Silver" /> {activeCard.ach.silver}</span>
                          <span style={{ color: "#d68d5e" }}><Trophy size={14} tier="Bronze" /> {activeCard.ach.bronze}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="bp-glance-val">—</span>
                        <span className="bp-glance-sub">{tx("This game has none")}</span>
                      </>
                    )}
                  </button>

                  <button type="button" className="bp-glance-cell" onClick={() => openGameHub(activeGame.id, activeCard?.mods.length ? "mods" : "auto")}>
                    <span className="bp-glance-lbl">{tx("Mods")}</span>
                    <span className="bp-glance-val">{activeCard?.mods.length ? activeCard.mods.length : tx("None")}</span>
                    {activeCard?.mods.length ? (
                      <span className="bp-glance-mods">
                        {activeCard.mods.slice(0, 3).map((m) => (
                          <span key={m.name} className="bp-glance-mod">
                            <span className="bp-mod-dot" style={{ background: m.color }} />
                            {m.name}
                            {m.version && <em>{m.version}</em>}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="bp-glance-sub">{tx("Auto-Setup picks them for you")}</span>
                    )}
                  </button>

                  <button type="button" className="bp-glance-cell" onClick={() => openGameHub(activeGame.id, "cloud")}>
                    <span className="bp-glance-lbl">{tx("Cloud saves")}</span>
                    <span className="bp-glance-val">
                      <span className="bp-glance-dot" style={{ background: activeCloud?.status.color || (activeCloud?.cloudOn ? "#4FC3F7" : "rgba(255,255,255,0.3)") }} />
                      {activeCloud?.cloudOn ? (activeCloud.storeName || tx("On")) : tx("Off")}
                    </span>
                    <span className="bp-glance-sub">
                      {activeCloud?.status.text || (activeCloud?.cloudOn ? tx("Saves sync after you play") : tx("Set up a backup of the saves"))}
                    </span>
                  </button>
                </div>

                {activeCard?.postGame && (
                  <div className="bp-home-session">
                    <LastSessionPanel bp gameId={activeGame.id} data={activeCard.postGame} onOpenAch={() => openGameHub(activeGame.id, "achievements")} />
                  </div>
                )}

                {/* News, about and pictures: plain sections on the background, a small title over each. */}
                {(() => {
                  const shots = homeDetails?.screenshots?.slice(0, 5) ?? [];
                  const spot = homeFeed?.spotlight;
                  const homeNews = homeFeed?.news?.slice(0, 3) ?? [];
                  const facts: [string, string | undefined | null][] = [
                    [tx("Developer"), homeDetails?.developers],
                    [tx("Publisher"), homeDetails?.publishers],
                    [tx("Released"), homeDetails?.release],
                    [tx("Genres"), homeDetails?.genres],
                    [tx("Size"), homeDetails?.size],
                  ];

                  return (
                    <div className="bp-deck">
                      {(spot || homeNews.length > 0) && (
                        <section className="bp-deck-sec">
                          <div className="bp-deck-head">
                            <h2>{tx("News")}</h2>
                            <button type="button" className="bp-deck-more" onClick={() => openGameHub(activeGame.id, "overview")}>
                              {tx("All news")}
                              <Glyph code="E76C" size={12} />
                            </button>
                          </div>
                          <div className={"bp-news2" + (spot ? "" : " no-spot")} data-bp-zone="home-news" data-bp-flow="row">
                            {spot && (
                              <button
                                type="button"
                                className="bp-news2-spot"
                                onClick={() => {
                                  playBpSound("select");
                                  fire("game.open", { url: spot.url });
                                }}
                              >
                                {spot.image ? <CrispImg src={spot.image} fallback={activeCard?.hasHero ? activeCard.hero : null} /> : <span className="bp-news2-noimg" />}
                                <span className="bp-news2-shade" />
                                <span className="bp-news2-copy">
                                  <span className="bp-news2-kind" style={{ color: BP_KIND_TINT[spot.kind] ?? "#F07F2A" }}>
                                    {spot.kindName}
                                    <i>{spot.day}</i>
                                  </span>
                                  <span className="bp-news2-title">{spot.title}</span>
                                  {spot.summary && <span className="bp-news2-sum">{spot.summary}</span>}
                                </span>
                              </button>
                            )}
                            {homeNews.length > 0 && (
                              <div className="bp-news2-list">
                                {homeNews.map((ev) => (
                                  <button
                                    key={ev.url + ev.title}
                                    type="button"
                                    className="bp-news2-row"
                                    onClick={() => {
                                      playBpSound("select");
                                      fire("game.open", { url: ev.url });
                                    }}
                                  >
                                    {ev.image ? <CrispImg src={ev.image} fallback={activeCard?.hasHero ? activeCard.hero : null} /> : <span className="bp-news2-noimg" />}
                                    <span className="bp-news2-rcopy">
                                      <span className="bp-news2-kind" style={{ color: BP_KIND_TINT[ev.kind] ?? "#8B94A8" }}>
                                        {ev.kindName}
                                        <i>{ev.day}</i>
                                      </span>
                                      <span className="bp-news2-rtitle">{ev.title}</span>
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </section>
                      )}

                      {homeDetails && (homeDetails.shortDesc || homeDetails.developers || homeDetails.genres) && (
                        <section className="bp-deck-sec">
                          <div className="bp-deck-head">
                            <h2>{tx("About the game")}</h2>
                          </div>
                          <button type="button" className="bp-about2" data-bp-zone="home-about" onClick={() => openGameHub(activeGame.id, "overview")}>
                            <span className="bp-about2-text">
                              {homeDetails.shortDesc && <span className="bp-about2-desc">{homeDetails.shortDesc}</span>}
                              {homeDetails.tech.length > 0 && (
                                <span className="tech-row bp-about2-tech">
                                  {homeDetails.tech.slice(0, 5).map((tc) => <TechTag key={tc.text} text={tc.text} frameGen={tc.frameGen} font={14} padX={8} />)}
                                </span>
                              )}
                            </span>
                            <span className="bp-about2-facts">
                              {homeDetails.metacritic ? (
                                <span className="bp-about2-score" style={{ ["--sc" as string]: bpScoreColor(homeDetails.metacritic) }}>
                                  <b>{homeDetails.metacritic}</b>
                                  <span>Metacritic</span>
                                </span>
                              ) : null}
                              {facts.filter(([, v]) => !!v).map(([k, v]) => (
                                <span key={k} className="bp-about2-fact">
                                  <span>{k}</span>
                                  <b>{v}</b>
                                </span>
                              ))}
                            </span>
                          </button>
                        </section>
                      )}

                      {homeDetails?.runCheck && (
                        <section className="bp-deck-sec">
                          <div className="bp-deck-head">
                            <h2>{tx("Will it run?")}</h2>
                            <button type="button" className="bp-deck-more" onClick={() => openGameHub(activeGame.id, "overview")}>
                              {tx("Details")}
                              <Glyph code="E76C" size={12} />
                            </button>
                          </div>
                          <div className="bp-ov-card" data-bp-zone="home-runcheck" data-bp-focusable tabIndex={0}>
                            <RunCheckBody data={homeDetails.runCheck} header title={tx("Will it run?")} />
                          </div>
                        </section>
                      )}

                      {shots.length > 0 && (
                        <section className="bp-deck-sec">
                          <div className="bp-deck-head">
                            <h2>{tx("Screenshots")}</h2>
                            <button type="button" className="bp-deck-more" onClick={() => openGameHub(activeGame.id, "media")}>
                              {ftx("All {0}", homeDetails!.screenshots.length)}
                              <Glyph code="E76C" size={12} />
                            </button>
                          </div>
                          <div className="bp-shots2" data-bp-zone="home-media" data-bp-flow="row">
                            {shots.map((sc, idx) => (
                              <button
                                key={idx}
                                type="button"
                                className="bp-shots2-item"
                                onClick={() => {
                                  playBpSound("select");
                                  setLightbox({ items: (homeDetails?.screenshots ?? shots).map((x) => x.full), index: idx });
                                }}
                                aria-label={`${activeGame.title} screenshot ${idx + 1}`}
                              >
                                <img src={sc.thumb} alt="" loading="lazy" />
                              </button>
                            ))}
                          </div>
                        </section>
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
                  data-bp-tile=""
                  className="bp-lib-tile bp-lib-owned"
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
              const showAddTile = (libFilter === "all" || libFilter === "installed") && searchText.trim() === "";
              if (filteredGames.length === 0 && !showOwnedInAll && !showAddTile) {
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
                        data-bp-tile=""
                        className="bp-lib-tile"
                        onClick={() => openGameHub(g.id, "overview")}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openMenu({ id: g.id, owned: false, x: e.clientX, y: e.clientY });
                        }}
                      >
                        <div className="bp-lib-art">
                          <BpArt
                            key={`${g.cover}|${g.animCover ?? ""}`}
                            src={g.cover}
                            animSrc={g.animCover}
                            animOnly={g.animOnly}
                            animateOnHover={lib?.animateOnHover}
                            title={g.title}
                          />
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
                  {showAddTile && (
                    <button
                      type="button"
                      data-bp-add-game=""
                      className="bp-lib-tile bp-add-tile"
                      ref={padActions({ a: tx("Add Game") })}
                      onClick={() => openAddGamePicker()}
                      aria-label={tx("Add Game")}
                    >
                      <div className="bp-lib-art">
                        <svg
                          className="bp-add-plus"
                          viewBox="0 0 48 48"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M24 12v24M12 24h24" />
                        </svg>
                      </div>
                      <div className="bp-lib-title ellipsis">{tx("Add Game")}</div>
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        ) : tab === "downloads" ? (
          <BpDownloads onOpenOwned={(id) => openOwnedView(id)} />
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
            padHoldB={padHoldB}
          />
        )}
      </main>

      {/* Screenshot Lightbox */}
      {lightbox && lightboxUrl && createPortal(
        <div
          className="bp-modal-backdrop"
          style={{ zIndex: 20000 }}
          onMouseDown={() => setLightbox(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); setLightbox(null); }
            else if (e.key === "ArrowLeft" && lightbox.items.length > 1) {
              e.preventDefault();
              setLightbox((cur) => (cur ? { ...cur, index: (cur.index - 1 + cur.items.length) % cur.items.length } : null));
            } else if (e.key === "ArrowRight" && lightbox.items.length > 1) {
              e.preventDefault();
              setLightbox((cur) => (cur ? { ...cur, index: (cur.index + 1) % cur.items.length } : null));
            }
          }}
          tabIndex={-1}
        >
          <div className="bp-lightbox" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
            <img src={lightboxUrl} alt="" />
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {lightbox.items.length > 1 && (
                <>
                  <button
                    type="button"
                    className="bp-action-btn"
                    onClick={() => setLightbox((cur) => (cur ? { ...cur, index: (cur.index - 1 + cur.items.length) % cur.items.length } : null))}
                  >
                    <Glyph code="E76B" size={14} />
                  </button>
                  <span style={{ fontVariantNumeric: "tabular-nums", opacity: 0.85 }}>
                    {lightbox.index + 1} / {lightbox.items.length}
                  </span>
                  <button
                    type="button"
                    className="bp-action-btn"
                    onClick={() => setLightbox((cur) => (cur ? { ...cur, index: (cur.index + 1) % cur.items.length } : null))}
                  >
                    <Glyph code="E76C" size={14} />
                  </button>
                </>
              )}
              <button type="button" autoFocus className="bp-action-btn" onClick={() => setLightbox(null)}>{tx("Close")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Controller Virtual Keyboard / Search Modal */}
      {searchOpen && createPortal(
        <div
          className="bp-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="bp-modal bp-search-modal" role="dialog" aria-modal="true" aria-label={tx("Search")}>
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
                  {tx("View in Library").toUpperCase()}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Controller Game Action Sheet (X button) */}
      {actionSheetGameId && (() => {
        const sheetGame = allGames.find((g) => g.id === actionSheetGameId);
        if (!sheetGame) return null;
        const sheetRunning = live.sessions[sheetGame.id] === "running";
        return createPortal(
          <div
            className="bp-modal-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setActionSheetGameId(null);
            }}
          >
            <div className="bp-modal bp-action-sheet" role="dialog" aria-modal="true" aria-label={sheetGame.title} data-bp-zone="action-sheet">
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
          </div>,
          document.body
        );
      })()}

      {/* Controller Shortcuts Guide Modal (R3 button) */}
      {helpOpen && createPortal(
        <div
          className="bp-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
        >
          <div className="bp-modal bp-help-modal" role="dialog" aria-modal="true" aria-label={tx("Controller buttons")} data-bp-zone="help-modal">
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
              <div className="bp-help-row"><PadPrompt size={26} button="A" label={tx("Open, select, switch")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="B" label={tx("Back, close")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="Y" label={tx("Play, stop, install")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="X" label={tx("Game options")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="LB" label={tx("Previous tab, slider down")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="RB" label={tx("Next tab, slider up")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="LT" label={tx("Page Up")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="RT" label={tx("Page Down")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="View" label={tx("Search")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt size={26} button="Menu" label={tx("Hub")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="L3" label={tx("Random game")} layout={padLayout} /></div>
              <div className="bp-help-row"><PadPrompt button="R3" label={tx("Show or hide this guide")} layout={padLayout} /></div>
            </div>

            <div className="row between" style={{ marginTop: 4 }}>
              <span className="muted small">{tx("Left stick or D-pad moves, right stick scrolls")}</span>
              <button type="button" className="bp-chip-btn primary" onClick={() => setHelpOpen(false)}>{tx("Close")}</button>
            </div>
          </div>
        </div>,
        document.body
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
          const map: Record<string, SettingsCat> = { display: "display", controller: "controller", appearance: "sound", achievements: "achievements", hardware: "system", power: "power", cloud: "cloud" };
          setSettingsCat(cat ? map[cat] ?? null : null);
        }}
        padLayout={padLayout}
        glyphPref={glyphPref}
        onGlyphPrefChange={setGlyphMode}
        padName={shell?.system?.gamepad.names[0]}
      />

      {/* Full-screen Big Picture "Add Game" Executable Picker */}
      <BpAddGamePicker
        open={pickerOpen}
        padLayout={padLayout}
        backRef={pickerBackRef}
        pageRef={pickerPageRef}
        onClose={handlePickerClose}
        onAdded={handleGameAdded}
      />

      {/* The bar at the bottom: what the buttons do where the focus is, nothing else (PS5's and Steam's way). */}
      <BpPopups />
      <BpFooter
        layout={padLayout}
        searchOpen={searchOpen}
        overlay={qamOpen || searchOpen || !!lightboxUrl || !!actionSheetGameId || helpOpen || pickerOpen}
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

/** A cover in Big Picture: crossfades smoothly between the still artwork and animated cover on hover/focus. */
function BpArt({ src, animSrc, animOnly, animateOnHover, active, title, imgClass, onError }: {
  src?: string | null;
  animSrc?: string | null;
  animOnly?: boolean;
  animateOnHover?: boolean;
  active?: boolean;
  title: string;
  imgClass?: string;
  onError?: () => void;
}) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const [selfActive, setSelfActive] = useState(false);
  const mayLoop = useStore((s) => s.shell?.window.mayLoop ?? true);
  useEffect(() => {
    if (active !== undefined || !animSrc || animOnly || !(animateOnHover ?? true)) return;
    const host = hostRef.current?.closest("button, [data-bp-tile], [data-bp-game]") as HTMLElement | null;
    if (!host) return;
    const on = () => setSelfActive(true);
    const off = () => setSelfActive(false);
    host.addEventListener("mouseenter", on);
    host.addEventListener("mouseleave", off);
    host.addEventListener("focusin", on);
    host.addEventListener("focusout", off);
    return () => {
      host.removeEventListener("mouseenter", on);
      host.removeEventListener("mouseleave", off);
      host.removeEventListener("focusin", on);
      host.removeEventListener("focusout", off);
    };
  }, [active, animSrc, animOnly, animateOnHover]);

  const isEngaged = active ?? selfActive;
  const showOverlayAnim = !!(animSrc && animSrc !== src && mayLoop && (animOnly || !(animateOnHover ?? true) || isEngaged));
  const animIsVideo = isWebmUrl(animSrc);
  const { renderAnim, animVisible, animVidRef, animImgRef, markReady, markFailed } = useAnimatedCrossfade(showOverlayAnim, animSrc);

  const baseSrc = src || (mayLoop ? animSrc : null);
  const [bad, setBad] = useState(!baseSrc);
  useEffect(() => setBad(!baseSrc), [baseSrc]);
  const cls = imgClass || "bp-lib-art-media";
  if (bad || !baseSrc) return <span ref={hostRef} className="bp-strip-fallback">{title}</span>;
  return (
    <span ref={hostRef} className="bp-cover-stack">
      <HeroMedia
        src={baseSrc}
        className={cls + " bp-cover-still"}
        onError={() => {
          setBad(true);
          onError?.();
        }}
      />
      {renderAnim && animSrc && animSrc !== baseSrc && mayLoop && (animIsVideo ? (
        <video
          ref={animVidRef}
          src={animSrc}
          className={cls + " bp-cover-anim" + (animVisible ? " in" : "")}
          autoPlay
          loop
          muted
          playsInline
          disablePictureInPicture
          onLoadedData={markReady}
          onCanPlay={markReady}
          onError={markFailed}
        />
      ) : (
        <img
          ref={animImgRef}
          src={animSrc}
          decoding="async"
          alt=""
          draggable={false}
          className={cls + " bp-cover-anim" + (animVisible ? " in" : "")}
          onLoad={markReady}
          onError={markFailed}
        />
      ))}
    </span>
  );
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
    return { acts: focusedPadActions(), owned: !!el?.closest("[data-bp-owned]"), tile: !!el?.closest("[data-bp-game]"), gameTile: !!el?.hasAttribute("data-bp-tile") };
  };
  const [f, setF] = useState(read);
  useEffect(() => onBpFocusChange(() => setF(read())), []);
  const acts = f.acts;
  // A game under the focus (a tile anywhere, an owned game to install), else the game the home screen shows.
  const pad = (k: "X" | "Y") => () => onNativeBpPadKey(k);
  // A game tile: A starts it (installs one that is not installed), Y opens its details.
  const tileA = f.gameTile ? (f.owned ? t("install") : p.game?.playLabel ?? t("play")) : null;
  const focusGame = f.gameTile ? { y: tx("Details"), x: t("options") } : f.owned ? { y: t("install"), x: t("options") } : f.tile ? { y: p.game?.playLabel ?? t("play"), x: t("options") } : null;
  const x = p.searchOpen ? { label: t("bpBackspace"), run: p.onBackspace } : acts.x ?? (focusGame ? { label: focusGame.x, run: pad("X") } : p.game ? { label: t("options"), run: p.game.onOptions } : null);
  const y = p.searchOpen ? { label: t("bpSpace"), run: p.onSpace } : acts.y ?? (focusGame ? { label: focusGame.y, run: pad("Y") } : p.game ? { label: p.game.playLabel, run: p.game.onPlay } : null);
  return (
    <footer className="bp-footer">
      <div className="bp-footer-left bp-footer-dock">
        <PadPrompt size={26} button="A" label={tileA ?? acts.a ?? p.defaultA} layout={p.layout} />
        {y && <PadPrompt size={26} button="Y" label={y.label} layout={p.layout} onClick={y.run} />}
        {x && <PadPrompt size={26} button="X" label={x.label} layout={p.layout} onClick={x.run} />}
      </div>
      <div className="bp-footer-right bp-footer-dock">
        {!p.overlay && (
          <span className="bp-prompt bp-prompt-pair">
            <button type="button" className="bp-prompt-glyph" onClick={() => p.onTabs(-1)}><PadGlyph button="LB" layout={p.layout} size={26} /></button>
            <button type="button" className="bp-prompt-glyph" onClick={() => p.onTabs(1)}><PadGlyph button="RB" layout={p.layout} size={26} /></button>
            <span>{t("bpSwitchTab")}</span>
          </span>
        )}
        <PadPrompt size={26} button="Menu" label={t("bpQuick")} layout={p.layout} onClick={p.onQam} />
        <PadPrompt size={26} button="B" label={p.overlay ? t("close") : p.inner ? t("back") : t("bpPower")} layout={p.layout} onClick={() => onNativeBpPadKey("B")} />
      </div>
    </footer>
  );
}

/** The top bar's icons: one drawing style (24 px grid, 1.8 px round strokes), so they read as one set. */
function BpTopIcon({ name, level = 100 }: { name: "search" | "bell" | "hub" | "desktop" | "user" | "battery" | "charging"; level?: number }) {
  const common = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "search":
      return (
        <svg {...common}>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m20 20-4.6-4.6" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M6 16V10.5a6 6 0 0 1 12 0V16l1.5 2h-15z" />
          <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
        </svg>
      );
    case "hub":
      return (
        <svg {...common}>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="3.25" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
        </svg>
      );
    case "desktop":
      return (
        <svg {...common}>
          <rect x="3" y="4.5" width="18" height="12" rx="2" />
          <path d="M9 20h6M12 16.5V20" />
        </svg>
      );
    case "user":
      return (
        <svg {...common}>
          <circle cx="12" cy="8.5" r="3.8" />
          <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
        </svg>
      );
    case "battery":
    case "charging": {
      const w = Math.max(1.5, Math.round((Math.max(0, Math.min(100, level)) / 100) * 13 * 10) / 10);
      return (
        <svg {...common}>
          <rect x="2.5" y="7" width="17" height="10" rx="2.2" />
          <path d="M21.5 10.5v3" />
          {name === "charging" ? <path d="m11.5 8.8-2.3 3.6h3.4l-2.3 3.6" /> : <rect x="4.5" y="9" width={w} height="6" rx="1" fill="currentColor" stroke="none" />}
        </svg>
      );
    }
  }
}
