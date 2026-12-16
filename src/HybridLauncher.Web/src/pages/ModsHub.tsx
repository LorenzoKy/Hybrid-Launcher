import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call, fire, useStore } from "../bridge";
import { Combo, FlyHead, FlyItem, FlyoutHere } from "../components/Flyout";
import { sized } from "../components/Cover";
import { Glyph } from "../icons";
import { fs } from "../scale";
import { t } from "../strings";
import "./mods-hub.css";

interface ModItem {
  key: string;
  short: string;
  name: string;
  version: string;
  detail: string;
  tab: string;
  color: string;
  removable?: boolean;
}

interface ConflictItem {
  gameId?: string;
  gameTitle?: string;
  id: string;
  title: string;
  detail: string;
  tab: string;
}

interface HubGame {
  id: string;
  title: string;
  storeLabel: string;
  cover: string;
  canInstall: boolean;
  hasOpti: boolean;
  optiVersion: string;
  dll: string;
  rule: string;
  mods: ModItem[];
  conflicts: ConflictItem[];
  tracked: { renodx: boolean; luma: boolean };
}

interface HubData {
  running: boolean;
  skipUninstallConfirm?: boolean;
  summary: {
    totalGames: number;
    moddedGames: number;
    totalMods: number;
    optiCount: number;
    trackedCount: number;
    conflictCount: number;
    conflictGames: number;
    families: { name: string; count: number }[];
  };
  conflicts: ConflictItem[];
  games: HubGame[];
}

interface ReleaseEntry {
  version: string;
  title: string;
  date: string;
  notes: string;
  url: string;
}

interface ModReleaseSection {
  id: string;
  name: string;
  category: string;
  color: string;
  subtitle: string;
  pageUrl: string;
  usedCount: number;
  globalTrackable?: boolean;
  globalTracked?: boolean;
  latestVersion: string;
  latestDate: string;
  releases: ReleaseEntry[];
}

interface TrackedRow {
  gameId: string;
  gameTitle: string;
  cover: string;
  kind: "renodx" | "luma";
  modName: string;
  installed: string;
  latest: string;
  updateAvailable: boolean;
  date: string;
  tab: string;
  sectionId: string;
}

interface UpdateItem {
  gameId: string;
  gameTitle: string;
  cover: string;
  modKey: string;
  modName: string;
  installed: string;
  latest: string;
  color: string;
  tab: string;
}

interface CatalogData {
  sections: ModReleaseSection[];
  tracked: TrackedRow[];
  updates?: UpdateItem[];
}

interface BatchProgress {
  running: boolean;
  current: number;
  total: number;
  gameTitle: string;
  stage: string;
  results: { id: string; title: string; ok: boolean; text: string }[];
}

type HubTab = "library" | "releases" | "batch";
type FilterMode = "all" | "modded" | "unmodded" | "conflicts";
type RelViewMode = "showcase" | "grid" | "timeline";
type RelCategory = "all" | "upscaling" | "post" | "translation";
type BatchModKey = "opti" | "rs" | "rdx" | "dxvk";
type TrackKind = "renodx" | "luma";

function classifySection(sec: ModReleaseSection): RelCategory {
  if (sec.id.startsWith("opti-")) return "upscaling";
  if (sec.id === "reshade" || sec.id === "renodx" || sec.id === "luma") return "post";
  return "translation";
}

const BATCH_MOD_INFO: { key: BatchModKey; label: string; desc: string; color: string }[] = [
  { key: "opti", label: "OptiScaler", desc: "Upscaling & Frame Gen using each game's saved DLL and GPU rules.", color: "#5FD07A" },
  { key: "rs", label: "ReShade", desc: "Direct install (Full Add-on). Automatically chains via OptiScaler if present.", color: "#F2A13C" },
  { key: "rdx", label: "RenoDX", desc: "Auto-matches each game on the RenoDX wiki and installs its HDR snapshot.", color: "#4FD1C5" },
  { key: "dxvk", label: "DXVK", desc: "D3D11-to-Vulkan translation layer; safely skips games with DLL blockers.", color: "#E84A5F" },
];

/** Renders both static cover images and animated .webm covers cleanly. */
function CoverThumb({ src, title, size = "md" }: { src: string; title: string; size?: "sm" | "md" | "lg" }) {
  const mayLoop = useStore((s) => s.shell?.window.mayLoop ?? true);
  const [failed, setFailed] = useState(false);
  const vidRef = useRef<HTMLVideoElement>(null);
  const isVideo = /\.webm(\?|&|$)/i.test(src);

  useEffect(() => { setFailed(false); }, [src]);
  useEffect(() => {
    const v = vidRef.current;
    if (!v) return;
    if (mayLoop) void v.play().catch(() => {});
    else v.pause();
  }, [mayLoop, isVideo, src]);

  const cls = `mh-cover ${size}`;
  const reqW = size === "sm" ? 48 : size === "lg" ? 96 : 72;
  if (!src || failed) {
    return <div className={cls + " empty"} aria-hidden>{title.slice(0, 2).toUpperCase()}</div>;
  }
  if (isVideo) {
    return (
      <video
        ref={vidRef}
        className={cls}
        src={src}
        autoPlay={mayLoop}
        loop
        muted
        playsInline
        disablePictureInPicture
        onError={() => setFailed(true)}
      />
    );
  }
  return <img className={cls} src={sized(src, reqW)} alt="" decoding="async" onError={() => setFailed(true)} />;
}

/** Clean formatted markdown release notes renderer (headings, bullets, paragraphs). */
function ReleaseNotesView({ text }: { text: string }) {
  if (!text.trim()) return <div className="muted small">No changelog notes published for this build.</div>;
  const lines = text.split("\n");
  return (
    <div className="mh-rn-lines selectable">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="mh-rn-gap" />;
        const hMatch = line.match(/^#{1,4}\s+(.+)$/);
        if (hMatch) return <div key={i} className="mh-rn-h">{hMatch[1].replace(/\*\*/g, "")}</div>;
        const bMatch = line.match(/^[-*•]\s+(.+)$/);
        if (bMatch) return <div key={i} className="mh-rn-li"><i /><span>{bMatch[1].replace(/\*\*/g, "")}</span></div>;
        return <p key={i} className="mh-rn-p">{line.replace(/\*\*/g, "")}</p>;
      })}
    </div>
  );
}

const SECTION_TO_BATCH: Record<string, { mod: BatchModKey; channel?: "Nightly" | "Stable" }> = {
  "opti-nightly": { mod: "opti", channel: "Nightly" },
  "opti-stable": { mod: "opti", channel: "Stable" },
  reshade: { mod: "rs" },
  renodx: { mod: "rdx" },
  dxvk: { mod: "dxvk" },
};

const isDirectInstallSection = (id: string) =>
  id === "opti-nightly" || id === "opti-stable" || id === "reshade" || id === "dxvk" || id === "dxvk-gplasync" || id === "vkd3d" || id === "renodx" || id.startsWith("opti-fork:");

/** Right-side detailed Release Inspector inside the Showcase Release Center. */
function ReleaseInspector({
  sec,
  games,
  installingKey,
  onDirectInstall,
  onDeploy,
  onToggleGlobal,
}: {
  sec: ModReleaseSection;
  games: { id: string; title: string }[];
  installingKey: string | null;
  onDirectInstall: (gameId: string, secId: string, version: string) => void;
  onDeploy: (secId: string) => void;
  onToggleGlobal: (secId: string, nextOn: boolean) => void;
}) {
  const [idx, setIdx] = useState(0);
  const [targetGame, setTargetGame] = useState(() => games[0]?.id ?? "");
  useEffect(() => { setIdx(0); }, [sec.id]);
  useEffect(() => {
    if (games.length === 0) {
      if (targetGame) setTargetGame("");
    } else if (!games.some((g) => g.id === targetGame)) {
      setTargetGame(games[0].id);
    }
  }, [games, targetGame]);

  const rel = sec.releases[idx] ?? sec.releases[0] ?? null;
  const canDeploy = !!SECTION_TO_BATCH[sec.id];
  const canDirect = isDirectInstallSection(sec.id) && games.length > 0;
  const isBusy = installingKey === `${sec.id}:${rel?.version ?? ""}`;

  return (
    <section className="mh-insp" style={{ ["--sec-c" as string]: sec.color }}>
      <div className="mh-insp-head">
        <div className="mh-insp-id">
          <span className="mh-sec-stripe" aria-hidden />
          <div className="min-0 grow">
            <div className="mh-sec-title-row">
              <h2 className="mh-sec-name">{sec.name}</h2>
              <span className="mh-sec-cat">{sec.category}</span>
              {sec.usedCount > 0 && (
                <span className="mh-sec-used">{sec.usedCount} {sec.usedCount === 1 ? "game" : "games"}</span>
              )}
            </div>
            <div className="muted small mh-sec-sub">{sec.subtitle}</div>
          </div>
        </div>
        <div className="mh-insp-actions">
          {sec.globalTrackable && (
            <button
              type="button"
              className={"mh-alert-btn" + (sec.globalTracked ? " on" : "")}
              title="Notify when a new release of this mod drops"
              onClick={() => onToggleGlobal(sec.id, !sec.globalTracked)}
            >
              <Glyph code={sec.globalTracked ? "EA8F" : "ED28"} size={12} />
              <span>{sec.globalTracked ? "Alerts · On" : "Alerts · Off"}</span>
            </button>
          )}
          {canDeploy && (
            <button className="btn small" onClick={() => onDeploy(sec.id)}>
              <Glyph code="E896" size={12} /> Batch…
            </button>
          )}
          {sec.pageUrl && (
            <button className="btn small" onClick={() => fire("modsHub.openUrl", { url: sec.pageUrl })}>
              GitHub / Web <Glyph code="E8A7" size={11} />
            </button>
          )}
        </div>
      </div>

      {sec.releases.length === 0 ? (
        <div className="mh-empty muted">No release notes fetched yet. Click Check updates to refresh.</div>
      ) : (
        <>
          <div className="mh-ver-strip" role="listbox" aria-label={`${sec.name} versions`}>
            {sec.releases.map((r, i) => (
              <button
                key={`${r.version}-${i}`}
                type="button"
                role="option"
                aria-selected={i === idx}
                className={"mh-ver-pill" + (i === idx ? " on" : "")}
                onClick={() => setIdx(i)}
              >
                <span>{r.version}</span>
                {i === 0 && <i className="mh-ver-dot" title="Latest" />}
              </button>
            ))}
          </div>

          {canDirect && rel && (
            <div className="mh-quick-install">
              <span className="muted small" style={{ fontWeight: 500 }}>Quick install to game:</span>
              <Combo
                className="compact mh-quick-combo"
                value={targetGame}
                options={games.map((g) => ({ value: g.id, label: g.title }))}
                onChange={(v) => setTargetGame(String(v))}
              />
              <button
                type="button"
                className="btn accent small"
                disabled={!targetGame || !!installingKey}
                onClick={() => onDirectInstall(targetGame, sec.id, rel.version)}
              >
                <Glyph code="E896" size={12} />
                <span>{isBusy ? "Installing…" : `Install ${rel.version}`}</span>
              </button>
            </div>
          )}

          {rel && (
            <div className="mh-insp-notes">
              <div className="mh-rel-head">
                <div className="mh-rel-title-wrap">
                  <span className="mh-rel-title">{rel.title}</span>
                  {rel.date && <span className="muted small">· {rel.date}</span>}
                </div>
                {rel.url && (
                  <button className="btn flat small" onClick={() => fire("modsHub.openUrl", { url: rel.url })}>
                    Release page <Glyph code="E8A7" size={10} />
                  </button>
                )}
              </div>
              <div className="mh-insp-notes-scroll">
                <ReleaseNotesView text={rel.notes} />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ModsHub({ active }: { active: boolean }) {
  const [tab, setTab] = useState<HubTab>("library");
  const [data, setData] = useState<HubData | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Tab 1: Library Mods
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [family, setFamily] = useState("all");
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [busyChip, setBusyChip] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<{ gameId: string; gameTitle: string; modKey: string; modName: string } | null>(null);
  useEffect(() => {
    if (!confirmRemove) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setConfirmRemove(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmRemove]);

  // Tab 2: All Mod Releases Center & Tracked Watchlist
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [relCategory, setRelCategory] = useState<RelCategory>("all");
  const [relView, setRelView] = useState<RelViewMode>("showcase");
  const [selectedRelId, setSelectedRelId] = useState<string>("opti-nightly");
  const [relSearch, setRelSearch] = useState("");
  const [trackSearch, setTrackSearch] = useState("");
  const [trackPickerOpen, setTrackPickerOpen] = useState(false);

  // Tab 3: Guided 3-step Batch Manager
  const [batchAction, setBatchAction] = useState<"install" | "uninstall">("install");
  const [batchMods, setBatchMods] = useState<Set<BatchModKey>>(() => new Set<BatchModKey>(["opti"]));
  const [channel, setChannel] = useState<"Nightly" | "Stable">("Nightly");
  const [batchSearch, setBatchSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [batch, setBatch] = useState<BatchProgress | null>(null);
  const [resultsOpen, setResultsOpen] = useState(true);

  const [loadError, setLoadError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await call<HubData>("modsHub.load", {});
      if (res) setData(res);
    } catch (ex) {
      setLoadError(ex instanceof Error ? ex.message : "Could not load Mods Hub.");
    } finally {
      setLoading(false);
    }
  };

  const loadCatalog = async (force = false) => {
    setCatalogLoading(true);
    try {
      const res = await call<CatalogData>("modsHub.catalog", { family: "all", force });
      if (res) setCatalog(res);
    } catch {
      /* keep previous catalog or empty state without unhandled rejection */
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    if (active) {
      void load();
      if (!catalog && !catalogLoading) void loadCatalog(false);
    }
  }, [active]);

  useEffect(() => {
    const onProgress = (ev: Event) => {
      const next = (ev as CustomEvent<BatchProgress>).detail;
      if (!next) return;
      setBatch(next);
      if (!next.running) {
        setSelected(new Set());
        void load();
        void loadCatalog(false);
      }
    };
    window.addEventListener("mods-hub-progress", onProgress);
    return () => window.removeEventListener("mods-hub-progress", onProgress);
  }, []);

  const [openInstallFor, setOpenInstallFor] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const list = data.games.filter((g) => {
      if (q && !g.title.toLowerCase().includes(q) && !g.mods.some((m) => m.name.toLowerCase().includes(q))) return false;
      if (filter === "modded" && g.mods.length === 0) return false;
      if (filter === "unmodded" && g.mods.length > 0) return false;
      if (filter === "conflicts" && g.conflicts.length === 0) return false;
      if (family !== "all" && !g.mods.some((m) => m.name === family)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const am = a.mods.length > 0 ? 1 : 0;
      const bm = b.mods.length > 0 ? 1 : 0;
      if (am !== bm) return bm - am;
      return a.title.localeCompare(b.title);
    });
  }, [data, search, filter, family]);

  const visibleSections = useMemo(() => {
    if (!catalog) return [];
    const q = relSearch.trim().toLowerCase();
    return catalog.sections.filter((sec) => {
      if (relCategory !== "all" && classifySection(sec) !== relCategory) return false;
      if (!q) return true;
      return (
        sec.name.toLowerCase().includes(q) ||
        sec.category.toLowerCase().includes(q) ||
        sec.subtitle.toLowerCase().includes(q) ||
        sec.releases.some((r) => r.version.toLowerCase().includes(q) || r.title.toLowerCase().includes(q) || r.notes.toLowerCase().includes(q))
      );
    });
  }, [catalog, relCategory, relSearch]);

  useEffect(() => {
    if (visibleSections.length > 0 && !visibleSections.some((s) => s.id === selectedRelId)) {
      setSelectedRelId(visibleSections[0].id);
    }
  }, [visibleSections, selectedRelId]);

  const activeReleaseSec = visibleSections.find((s) => s.id === selectedRelId) ?? visibleSections[0] ?? null;

  const flatTimeline = useMemo(() => {
    const entries: { sec: ModReleaseSection; rel: ReleaseEntry; idx: number }[] = [];
    for (const sec of visibleSections) {
      sec.releases.slice(0, 4).forEach((rel, idx) => {
        entries.push({ sec, rel, idx });
      });
    }
    return entries;
  }, [visibleSections]);

  const batchGames = useMemo(() => {
    if (!data) return [];
    const q = batchSearch.trim().toLowerCase();
    return data.games.filter((g) => g.canInstall && (!q || g.title.toLowerCase().includes(q)));
  }, [data, batchSearch]);

  const allBatchSelected = batchGames.length > 0 && batchGames.every((g) => selected.has(g.id));

  const trackableGames = useMemo(() => {
    if (!data) return [];
    const q = trackSearch.trim().toLowerCase();
    return data.games.filter((g) => !q || g.title.toLowerCase().includes(q));
  }, [data, trackSearch]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleBatchMod = (k: BatchModKey) => {
    setBatchMods((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const removeSingleMod = async (gameId: string, modKey: string) => {
    const tag = `${gameId}:${modKey}`;
    setBusyChip(tag);
    setNotice(null);
    try {
      const res = await call<{ ok: boolean; text: string }>("modsHub.uninstallOne", { id: gameId, mod: modKey });
      if (res?.text) setNotice({ ok: !!res.ok, text: res.text });
      await load();
      await loadCatalog(false);
    } finally {
      setBusyChip(null);
    }
  };

  const requestRemoveMod = (gameId: string, gameTitle: string, modKey: string, modName: string) => {
    if (data?.skipUninstallConfirm) {
      void removeSingleMod(gameId, modKey);
    } else {
      setConfirmRemove({ gameId, gameTitle, modKey, modName });
    }
  };

  const confirmRemoveChoice = async (mode: "once" | "always") => {
    if (!confirmRemove) return;
    const req = confirmRemove;
    setConfirmRemove(null);
    if (mode === "always") {
      setData((prev) => (prev ? { ...prev, skipUninstallConfirm: true } : prev));
      await call("modsHub.setSkipUninstallConfirm", { on: true });
    }
    await removeSingleMod(req.gameId, req.modKey);
  };

  const toggleConfirmSetting = async (nextSkip: boolean) => {
    setData((prev) => (prev ? { ...prev, skipUninstallConfirm: nextSkip } : prev));
    await call("modsHub.setSkipUninstallConfirm", { on: nextSkip });
  };

  const updateSingleMod = async (gameId: string, modKey: string) => {
    const tag = `upd:${gameId}:${modKey}`;
    setBusyChip(tag);
    setNotice(null);
    try {
      const res = await call<{ ok: boolean; text: string }>("modsHub.updateOne", { id: gameId, mod: modKey });
      if (res?.text) setNotice({ ok: !!res.ok, text: res.text });
      await load();
      await loadCatalog(false);
    } finally {
      setBusyChip(null);
    }
  };

  const updateAllMods = async () => {
    const list = catalog?.updates ?? [];
    if (list.length === 0 || batch?.running) return;
    setResultsOpen(true);
    await call("modsHub.updateAll", { items: list.map((u) => ({ gameId: u.gameId, modKey: u.modKey })) });
  };

  const deployFromCatalog = (secId: string) => {
    const map = SECTION_TO_BATCH[secId];
    if (!map) return;
    setBatchAction("install");
    setBatchMods(new Set([map.mod]));
    if (map.channel) setChannel(map.channel);
    if (data) {
      const missing = data.games
        .filter((g) => g.canInstall && !g.mods.some((m) => m.key === map.mod))
        .map((g) => g.id);
      setSelected(new Set(missing.slice(0, 12)));
    }
    setTab("batch");
  };

  const deployToGame = (gameId: string) => {
    setBatchAction("install");
    setSelected(new Set([gameId]));
    setTab("batch");
  };

  const selectMissingBatch = () => {
    const wanted = Array.from(batchMods);
    if (wanted.length === 0) return;
    const missing = batchGames
      .filter((g) => wanted.some((mk) => !g.mods.some((m) => m.key === mk)))
      .map((g) => g.id);
    setSelected(new Set(missing));
  };

  const toggleTrack = async (gameId: string, kind: TrackKind, nextOn: boolean) => {
    await call("modsHub.toggleTrack", { id: gameId, kind, on: nextOn });
    await load();
    await loadCatalog(false);
  };

  const toggleGlobalTrack = async (kind: string, nextOn: boolean) => {
    await call("modsHub.toggleGlobalTrack", { kind, on: nextOn });
    await load();
    await loadCatalog(false);
  };

  const [installingRelease, setInstallingRelease] = useState<string | null>(null);
  const directInstallRelease = async (gameId: string, sectionId: string, version: string) => {
    const key = `${sectionId}:${version}`;
    setInstallingRelease(key);
    setNotice(null);
    try {
      const res = await call<{ ok: boolean; text: string }>("modsHub.installRelease", { gameId, sectionId, version });
      if (res?.text) setNotice({ ok: !!res.ok, text: res.text });
      await load();
      await loadCatalog(false);
    } finally {
      setInstallingRelease(null);
    }
  };

  const installableGames = useMemo(
    () => (data?.games ?? []).filter((g) => g.canInstall).map((g) => ({ id: g.id, title: g.title })),
    [data?.games],
  );

  const runBatch = async () => {
    const ids = Array.from(selected);
    const mods = Array.from(batchMods);
    if (ids.length === 0 || mods.length === 0) return;
    setResultsOpen(true);
    if (batchAction === "install") await call("modsHub.batchInstall", { ids, mods, channel });
    else await call("modsHub.batchUninstall", { ids, mods });
  };

  const updates = catalog?.updates ?? [];
  const updateMap = useMemo(() => {
    const m = new Map<string, UpdateItem>();
    for (const u of updates) m.set(`${u.gameId}:${u.modKey}`, u);
    return m;
  }, [updates]);

  const s = data?.summary;
  const familyOptions = useMemo(() => [
    { value: "all", label: "All mod types" },
    ...(s?.families.map((f) => ({ value: f.name, label: `${f.name} (${f.count})` })) ?? []),
  ], [s?.families]);

  return (
    <div className={"page" + (active ? "" : " hidden")}>
      <div className="mh-wrap">
        {/* Hero Header */}
        <header className="mh-hero">
          <div className="grow min-0">
            <h1 className="mh-title">{t("modsHubTitle")}</h1>
            <div className="mh-sub">{t("modsHubSubtitle")}</div>
            {s && (
              <div className="mh-stat-pills">
                <button type="button" className="mh-stat-pill" onClick={() => { setTab("library"); setFilter("modded"); }}>
                  <b>{s.moddedGames}</b> <span>/ {s.totalGames} modded</span>
                </button>
                <button type="button" className="mh-stat-pill" onClick={() => { setTab("library"); setFilter("all"); }}>
                  <b>{s.totalMods}</b> <span>installed mods</span>
                </button>
                {updates.length > 0 && (
                  <button type="button" className="mh-stat-pill upd" onClick={() => setTab("library")}>
                    <Glyph code="E896" size={12} /> <b>{updates.length}</b> <span>update{updates.length === 1 ? "" : "s"} ready</span>
                  </button>
                )}
                <button type="button" className="mh-stat-pill" onClick={() => setTab("releases")}>
                  <b>{s.trackedCount}</b> <span>update alerts</span>
                </button>
                {s.conflictCount > 0 && (
                  <button type="button" className="mh-stat-pill warn" onClick={() => { setTab("library"); setFilter("conflicts"); setConflictsOpen(true); }}>
                    <Glyph code="E7BA" size={12} /> <b>{s.conflictCount}</b> <span>conflict{s.conflictCount === 1 ? "" : "s"}</span>
                  </button>
                )}
              </div>
            )}
            {s && s.families.length > 0 && (
              <div className="mh-family-dock">
                {s.families.map((f) => {
                  const activeFam = tab === "library" && family === f.name;
                  return (
                    <button
                      key={f.name}
                      type="button"
                      className={"mh-fam-chip" + (activeFam ? " on" : "")}
                      onClick={() => {
                        setTab("library");
                        setFamily(activeFam ? "all" : f.name);
                      }}
                    >
                      <span>{f.name}</span>
                      <span style={{ opacity: 0.7 }}>{f.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="row wrap" style={{ gap: 8, alignSelf: "flex-start" }}>
            {updates.length > 0 && (
              <button className="btn accent" disabled={!!batch?.running} onClick={() => void updateAllMods()}>
                <Glyph code="E896" size={13} /> Update all ({updates.length})
              </button>
            )}
            <button
              className="btn"
              disabled={loading || catalogLoading || !!batch?.running}
              onClick={() => {
                void load();
                void loadCatalog(true);
              }}
            >
              <Glyph code="E72C" size={13} /> {loading || catalogLoading ? "Checking…" : "Check updates"}
            </button>
          </div>
        </header>

        {/* Clean 3-Tab Navigation */}
        <nav className="mh-nav" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "library"}
            className={"mh-nav-tab" + (tab === "library" ? " on" : "")}
            onClick={() => setTab("library")}
          >
            <Glyph code="E74C" size={14} />
            <span>Library Mods</span>
            {s && <span className="mh-nav-badge">{s.moddedGames}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "releases"}
            className={"mh-nav-tab" + (tab === "releases" ? " on" : "")}
            onClick={() => setTab("releases")}
          >
            <Glyph code="EA8F" size={14} />
            <span>Mod Releases</span>
            {catalog && <span className="mh-nav-badge">{catalog.sections.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "batch"}
            className={"mh-nav-tab" + (tab === "batch" ? " on" : "")}
            onClick={() => setTab("batch")}
          >
            <Glyph code="E896" size={14} />
            <span>Batch Deploy</span>
          </button>
        </nav>

        {/* Global live job progress bar (visible on every tab so updates/batch runs never disappear) */}
        {batch && (
          <section className="mh-panel">
            <div className="row" style={{ justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontWeight: 600, fontSize: fs(13.5) }}>
                {batch.running
                  ? `Working (${batch.current}/${batch.total})${batch.gameTitle ? ` · ${batch.gameTitle}` : ""}`
                  : `Finished (${batch.results.filter((r) => r.ok).length}/${batch.results.length} succeeded)`}
              </div>
              <div className="row" style={{ gap: 6 }}>
                {batch.running ? (
                  <button className="btn small" onClick={() => fire("modsHub.cancel", {})}>Cancel</button>
                ) : (
                  <>
                    <button className="btn small" onClick={() => setResultsOpen(!resultsOpen)}>{resultsOpen ? "Hide log" : "Show log"}</button>
                    <button className="btn small" onClick={() => setBatch(null)}>Dismiss</button>
                  </>
                )}
              </div>
            </div>
            <div className="muted small">{batch.stage}</div>
            {batch.running && (
              <div className="hw-meter">
                <div style={{ width: `${Math.max(4, Math.round((batch.current / Math.max(1, batch.total)) * 100))}%` }} />
              </div>
            )}
            {resultsOpen && batch.results.length > 0 && (
              <div className="mh-results-list">
                {batch.results.map((r, idx) => (
                  <div key={`${r.id}-${idx}`} className="row" style={{ gap: 8, fontSize: fs(13) }}>
                    <Glyph code={r.ok ? "E73E" : "E7BA"} size={13} style={{ color: r.ok ? "#5FD07A" : "#F0A52A" }} />
                    <b>{r.title}</b>
                    <span className="muted">{r.text}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {loadError && !data && (
          <div className="mh-banner" style={{ borderColor: "rgba(240,165,42,0.4)" }}>
            <div className="row" style={{ gap: 8, fontSize: fs(13.5) }}>
              <Glyph code="E7BA" size={14} style={{ color: "#F0A52A" }} />
              <span>{loadError}</span>
            </div>
            <button className="btn small accent" onClick={() => void load()}>Try again</button>
          </div>
        )}

        {notice && (
          <div className="mh-banner" style={{ borderColor: notice.ok ? "rgba(95,208,122,0.35)" : "rgba(240,165,42,0.4)" }}>
            <div className="row" style={{ gap: 8, fontSize: fs(13.5) }}>
              <Glyph code={notice.ok ? "E73E" : "E7BA"} size={14} style={{ color: notice.ok ? "#5FD07A" : "#F0A52A" }} />
              <span>{notice.text}</span>
            </div>
            <button className="btn small" onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        )}

        {/* ==================== TAB 1: LIBRARY MODS (ACTIONABLE COMMAND VIEW) ==================== */}
        {tab === "library" && (
          <>
            {updates.length > 0 && (
              <section className="mh-updates-card">
                <div className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div className="row" style={{ gap: 10 }}>
                    <Glyph code="E896" size={16} style={{ color: "var(--accentText)" }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: fs(14.5) }}>
                        {updates.length} mod update{updates.length === 1 ? "" : "s"} available
                      </div>
                      <div className="muted small">Update individual games in one click or update everything at once.</div>
                    </div>
                  </div>
                  <button className="btn accent small" disabled={!!batch?.running} onClick={() => void updateAllMods()}>
                    <Glyph code="E896" size={12} /> Update all ({updates.length})
                  </button>
                </div>
                <div className="mh-updates-grid">
                  {updates.map((u) => {
                    const busy = busyChip === `upd:${u.gameId}:${u.modKey}` || !!batch?.running;
                    return (
                      <div key={`${u.gameId}:${u.modKey}`} className="mh-upd-item">
                        <CoverThumb src={u.cover} title={u.gameTitle} size="sm" />
                        <div className="grow min-0">
                          <div className="ellipsis mh-upd-game">{u.gameTitle}</div>
                          <div className="mh-upd-mod" style={{ color: u.color }}>{u.modName}</div>
                          <div className="mh-upd-ver">
                            <span className="old ellipsis">{u.installed}</span>
                            <span className="mh-upd-arrow" aria-hidden>→</span>
                            <span className="new ellipsis">{u.latest}</span>
                          </div>
                        </div>
                        <button className="btn small accent" disabled={busy} onClick={() => void updateSingleMod(u.gameId, u.modKey)}>
                          {busy ? "…" : "Update"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            {data && data.conflicts.length > 0 && (
              <div className="mh-conflicts">
                <div className="row" style={{ justifyContent: "space-between", gap: 12 }}>
                  <div className="row" style={{ gap: 10 }}>
                    <Glyph code="E7BA" size={16} style={{ color: "#F0A52A" }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: fs(14) }}>
                        {data.conflicts.length} conflict{data.conflicts.length === 1 ? "" : "s"} across {data.summary.conflictGames} game{data.summary.conflictGames === 1 ? "" : "s"}
                      </div>
                      <div className="muted small">Consolidated here so alerts never flood your screen.</div>
                    </div>
                  </div>
                  <button className="btn small" onClick={() => setConflictsOpen(!conflictsOpen)}>
                    {conflictsOpen ? "Hide conflicts" : "Review conflicts"}
                  </button>
                </div>
                {conflictsOpen && (
                  <div className="mh-conflicts-list">
                    {data.conflicts.map((c, idx) => (
                      <div key={`${c.gameId}-${c.id}-${idx}`} className="mh-conflict-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: fs(13.5) }}>{c.gameTitle} · <span style={{ color: "#F0A52A" }}>{c.title}</span></div>
                          <div className="muted small" style={{ marginTop: 2 }}>{c.detail}</div>
                        </div>
                        {c.gameId && (
                          <button className="btn small" style={{ flex: "none" }} onClick={() => fire("modsHub.openGame", { id: c.gameId, tab: c.tab || "mods" })}>
                            Fix in {c.tab === "opti" ? "OptiScaler" : "Mods"}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="mh-toolbar">
              <div className="mh-toolbar-left">
                <div className="mh-search-wrap">
                  <span className="mh-search-ic"><Glyph code="E721" size={12} /></span>
                  <input
                    data-search="true"
                    type="search"
                    className="mh-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search games or mods…"
                  />
                </div>
                <div className="mh-pills" role="tablist">
                  {([
                    ["all", "All"],
                    ["modded", "Modded"],
                    ["unmodded", "Unmodded"],
                    ["conflicts", "Conflicts"],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={filter === id}
                      className={"mh-pill" + (filter === id ? " on" : "")}
                      onClick={() => setFilter(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <Combo
                  className="compact"
                  value={family}
                  options={familyOptions}
                  onChange={(v) => setFamily(String(v))}
                />
              </div>
              {data?.skipUninstallConfirm && (
                <button
                  type="button"
                  className="btn flat small"
                  title="Uninstall confirmations are currently skipped (Yes always). Click to ask before uninstalling again."
                  onClick={() => void toggleConfirmSetting(false)}
                >
                  <Glyph code="E72E" size={11} /> Confirm uninstalls: Off
                </button>
              )}
            </div>

            {!data ? (
              <div className="mh-empty"><div className="spinner" /></div>
            ) : filtered.length === 0 ? (
              <div className="mh-empty muted">No games match the current filter.</div>
            ) : (
              <div className="mh-card-grid">
                {filtered.map((g) => (
                  <article
                    key={g.id}
                    className={"mh-game-card" + (g.mods.length > 0 ? " is-modded" : "") + (g.conflicts.length > 0 ? " has-conflict" : "")}
                  >
                    <div className="mh-game-top">
                      <CoverThumb src={g.cover} title={g.title} size="md" />
                      <div className="mh-game-head">
                        <div className="row" style={{ gap: 8, justifyContent: "space-between", alignItems: "flex-start" }}>
                          <button
                            type="button"
                            className="mh-game-link ellipsis"
                            title={g.title}
                            onClick={() => fire("modsHub.openGame", { id: g.id, tab: g.hasOpti ? "opti" : "mods" })}
                          >
                            {g.title}
                          </button>
                          {g.mods.length > 0 && (
                            <span className="mh-mod-count">{g.mods.length} mod{g.mods.length === 1 ? "" : "s"}</span>
                          )}
                        </div>
                        <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                          <span className="mh-store-pill">{g.storeLabel}</span>
                          <span className="mh-rule-tag">{g.rule}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mh-mods-list">
                      {g.mods.length === 0 ? (
                        <div className="mh-mods-empty muted small">
                          <span>No mods installed in this folder</span>
                        </div>
                      ) : (
                        g.mods.map((m, idx) => {
                          const chipKey = `${g.id}:${m.key}`;
                          const upd = updateMap.get(chipKey);
                          const updBusy = busyChip === `upd:${chipKey}` || !!batch?.running;
                          const remBusy = busyChip === chipKey;
                          return (
                            <div
                              key={`${m.key}-${idx}`}
                              className="mh-mod-row"
                              style={{ ["--mod-c" as string]: m.color }}
                              title={m.detail}
                            >
                              <button
                                type="button"
                                className="mh-mod-row-open"
                                onClick={() => fire("modsHub.openGame", { id: g.id, tab: m.tab })}
                              >
                                <i className="mh-chip-dot" style={{ background: m.color }} />
                                <span className="mh-mod-row-name">{m.name}</span>
                                {m.version && <span className="mh-mod-row-ver ellipsis">{m.version}</span>}
                              </button>
                              <div className="mh-mod-row-acts">
                                {upd && (
                                  <button
                                    type="button"
                                    className="mh-chip-upd"
                                    disabled={updBusy}
                                    title={`Update ${m.name} to ${upd.latest}`}
                                    onClick={() => void updateSingleMod(g.id, m.key)}
                                  >
                                    <Glyph code="E896" size={10} /> {updBusy ? "…" : upd.latest}
                                  </button>
                                )}
                                {m.removable && (
                                  <button
                                    type="button"
                                    className="mh-trash-btn"
                                    disabled={remBusy}
                                    title={`Uninstall ${m.name}`}
                                    aria-label={`Uninstall ${m.name}`}
                                    onClick={() => requestRemoveMod(g.id, g.title, m.key, m.name)}
                                  >
                                    <Glyph code="E74D" size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                      {g.conflicts.length > 0 && (
                        <button
                          type="button"
                          className="mh-conflict-banner"
                          title={g.conflicts.map((c) => `${c.title}: ${c.detail}`).join("\n")}
                          onClick={() => fire("modsHub.openGame", { id: g.id, tab: g.conflicts[0].tab || "mods" })}
                        >
                          <Glyph code="E7BA" size={12} />
                          <span>{g.conflicts.length} conflict{g.conflicts.length === 1 ? "" : "s"} detected — open to review</span>
                        </button>
                      )}
                    </div>

                    <div className="mh-card-foot">
                      <button className="btn small" onClick={() => fire("modsHub.openGame", { id: g.id, tab: "opti" })}>OptiScaler</button>
                      <button className="btn small" onClick={() => fire("modsHub.openGame", { id: g.id, tab: "mods" })}>Mods</button>
                      {g.canInstall && (
                        <>
                          <button className="btn flat small" title="Open game folder in Explorer" onClick={() => fire("modsHub.openFolder", { id: g.id })}>
                            <Glyph code="E838" size={11} /> Folder
                          </button>
                          <div className="mh-card-foot-right">
                            <button
                              className="btn small accent"
                              disabled={!!installingRelease || !!batch?.running}
                              onClick={() => setOpenInstallFor(openInstallFor === g.id ? null : g.id)}
                            >
                              <Glyph code="E710" size={11} /> Install <Glyph code="E70D" size={9} />
                            </button>
                            {openInstallFor === g.id && (
                              <FlyoutHere onClose={() => setOpenInstallFor(null)} placement="top-end" minWidth={230}>
                                <FlyHead>Quick install latest</FlyHead>
                                <FlyItem glyph="E896" onSelect={() => { setOpenInstallFor(null); void directInstallRelease(g.id, "opti-nightly", ""); }}>OptiScaler (Nightly)</FlyItem>
                                <FlyItem glyph="E896" onSelect={() => { setOpenInstallFor(null); void directInstallRelease(g.id, "opti-stable", ""); }}>OptiScaler (Stable)</FlyItem>
                                <FlyItem glyph="E790" onSelect={() => { setOpenInstallFor(null); void directInstallRelease(g.id, "reshade", ""); }}>ReShade (Full Add-on)</FlyItem>
                                <FlyItem glyph="E7F4" onSelect={() => { setOpenInstallFor(null); void directInstallRelease(g.id, "renodx", ""); }}>RenoDX (Auto-match)</FlyItem>
                                <FlyItem glyph="E950" onSelect={() => { setOpenInstallFor(null); void directInstallRelease(g.id, "dxvk", ""); }}>DXVK (D3D11 → Vulkan)</FlyItem>
                                <FlyItem glyph="E710" onSelect={() => { setOpenInstallFor(null); deployToGame(g.id); }}>Open in Batch Deploy…</FlyItem>
                              </FlyoutHere>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}

        {/* ==================== TAB 2: RELEASE CENTER (MULTI-VIEW PREVIEW & ALERTS) ==================== */}
        {tab === "releases" && (
          <div className="mh-rel-layout">
            {/* Release Center Toolbar: Category Tabs, Search, and View Switcher */}
            <div className="mh-rel-bar">
              <div className="mh-toolbar-left">
                <div className="mh-search-wrap">
                  <span className="mh-search-ic"><Glyph code="E721" size={12} /></span>
                  <input
                    data-search="true"
                    type="search"
                    className="mh-search"
                    value={relSearch}
                    onChange={(e) => setRelSearch(e.target.value)}
                    placeholder="Search mods, forks, tags or changelogs…"
                  />
                </div>
                <div className="mh-pills wrap" role="tablist">
                  {([
                    ["all", "All releases"],
                    ["upscaling", "OptiScaler & Forks"],
                    ["post", "ReShade, HDR & Luma"],
                    ["translation", "DXVK & VKD3D"],
                  ] as [RelCategory, string][]).map(([cid, label]) => (
                    <button
                      key={cid}
                      type="button"
                      role="tab"
                      aria-selected={relCategory === cid}
                      className={"mh-pill" + (relCategory === cid ? " on" : "")}
                      onClick={() => setRelCategory(cid)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mh-pills" role="group" aria-label="Release layout">
                <button type="button" className={"mh-pill" + (relView === "showcase" ? " on" : "")} title="Split master-detail preview" onClick={() => setRelView("showcase")}>
                  <Glyph code="E8A9" size={11} /> Showcase
                </button>
                <button type="button" className={"mh-pill" + (relView === "grid" ? " on" : "")} title="Card gallery view" onClick={() => setRelView("grid")}>
                  <Glyph code="F0E2" size={11} /> Cards
                </button>
                <button type="button" className={"mh-pill" + (relView === "timeline" ? " on" : "")} title="Recent release stream" onClick={() => setRelView("timeline")}>
                  <Glyph code="E81C" size={11} /> Timeline
                </button>
              </div>
            </div>

            {catalogLoading && !catalog ? (
              <div className="mh-empty"><div className="spinner" /></div>
            ) : visibleSections.length === 0 ? (
              <div className="mh-empty muted">No mod releases match your current filter.</div>
            ) : relView === "showcase" ? (
              <div className="mh-rel-showcase">
                <div className="mh-rel-rail" role="listbox" aria-label="Mod families">
                  {visibleSections.map((sec) => {
                    const activeSec = activeReleaseSec?.id === sec.id;
                    const firstNote = sec.releases[0]?.notes?.split("\n").find((l) => l.trim() && !l.trim().startsWith("#")) ?? sec.subtitle;
                    return (
                      <div
                        key={sec.id}
                        role="option"
                        tabIndex={0}
                        aria-selected={activeSec}
                        className={"mh-rel-rail-card" + (activeSec ? " on" : "")}
                        style={{ ["--sec-c" as string]: sec.color }}
                        onClick={() => setSelectedRelId(sec.id)}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedRelId(sec.id); } }}
                      >
                        <div className="mh-rel-rail-top">
                          <span className="mh-global-dot" />
                          <span className="mh-rel-rail-name ellipsis">{sec.name}</span>
                          {sec.globalTrackable && (
                            <button
                              type="button"
                              className={"mh-bell-mini" + (sec.globalTracked ? " on" : "")}
                              title={sec.globalTracked ? "Alerts On — click to turn off" : "Alerts Off — click to get release notifications"}
                              onClick={(e) => { e.stopPropagation(); void toggleGlobalTrack(sec.id, !sec.globalTracked); }}
                            >
                              <Glyph code={sec.globalTracked ? "EA8F" : "ED28"} size={11} />
                            </button>
                          )}
                        </div>
                        <div className="mh-rel-rail-meta">
                          <span className="mh-rel-ver-tag">{sec.latestVersion}</span>
                          {sec.latestDate && <span className="muted small">{sec.latestDate}</span>}
                          {sec.usedCount > 0 && <span className="mh-rel-used-pill">{sec.usedCount}</span>}
                        </div>
                        <div className="mh-rel-rail-prev ellipsis">{firstNote.replace(/\*\*/g, "")}</div>
                      </div>
                    );
                  })}
                </div>

                {activeReleaseSec && (
                  <ReleaseInspector
                    sec={activeReleaseSec}
                    games={installableGames}
                    installingKey={installingRelease}
                    onDirectInstall={(gid, sid, ver) => void directInstallRelease(gid, sid, ver)}
                    onDeploy={deployFromCatalog}
                    onToggleGlobal={(id, nextOn) => void toggleGlobalTrack(id, nextOn)}
                  />
                )}
              </div>
            ) : relView === "grid" ? (
              <div className="mh-rel-gallery">
                {visibleSections.map((sec) => {
                  const latest = sec.releases[0];
                  const previewLine = latest?.notes?.split("\n").filter((l) => l.trim()).slice(0, 3).join(" · ").replace(/[#*]/g, "") || sec.subtitle;
                  return (
                    <article key={sec.id} className="mh-rel-gal-card" style={{ ["--sec-c" as string]: sec.color }}>
                      <div className="mh-rel-gal-head">
                        <span className="mh-sec-stripe" aria-hidden />
                        <div className="min-0 grow">
                          <div className="mh-sec-name ellipsis">{sec.name}</div>
                          <div className="row wrap" style={{ gap: 6, marginTop: 3 }}>
                            <span className="mh-sec-cat">{sec.category}</span>
                            {sec.usedCount > 0 && <span className="mh-sec-used">{sec.usedCount} game{sec.usedCount === 1 ? "" : "s"}</span>}
                          </div>
                        </div>
                        {sec.globalTrackable && (
                          <button
                            type="button"
                            className={"mh-bell-mini" + (sec.globalTracked ? " on" : "")}
                            title={sec.globalTracked ? "Alerts On" : "Alerts Off"}
                            onClick={() => void toggleGlobalTrack(sec.id, !sec.globalTracked)}
                          >
                            <Glyph code={sec.globalTracked ? "EA8F" : "ED28"} size={12} />
                          </button>
                        )}
                      </div>
                      <div className="mh-rel-gal-ver">
                        <span className="mh-rel-ver-tag">{sec.latestVersion}</span>
                        {sec.latestDate && <span className="muted small">{sec.latestDate}</span>}
                        <span className="muted small" style={{ marginLeft: "auto" }}>{sec.releases.length} builds</span>
                      </div>
                      <div className="mh-rel-gal-notes">{previewLine}</div>
                      <div className="mh-rel-gal-foot">
                        <button
                          type="button"
                          className="btn small accent"
                          onClick={() => { setSelectedRelId(sec.id); setRelView("showcase"); }}
                        >
                          Inspect & Install
                        </button>
                        {sec.pageUrl && (
                          <button type="button" className="btn flat small" onClick={() => fire("modsHub.openUrl", { url: sec.pageUrl })}>
                            Source <Glyph code="E8A7" size={10} />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="mh-rel-timeline">
                {flatTimeline.map(({ sec, rel, idx }) => (
                  <div key={`${sec.id}-${rel.version}-${idx}`} className="mh-rel-time-row" style={{ ["--sec-c" as string]: sec.color }}>
                    <span className="mh-global-dot" />
                    <div className="mh-rel-time-mod">
                      <span style={{ fontWeight: 600 }}>{sec.name}</span>
                      <span className="mh-sec-cat">{sec.category}</span>
                    </div>
                    <div className="min-0 grow">
                      <div className="row" style={{ gap: 8 }}>
                        <span className="mh-rel-ver-tag">{rel.version}</span>
                        <span className="ellipsis" style={{ fontWeight: 500 }}>{rel.title}</span>
                      </div>
                    </div>
                    {rel.date && <span className="muted small" style={{ whiteSpace: "nowrap" }}>{rel.date}</span>}
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => { setSelectedRelId(sec.id); setRelView("showcase"); }}
                    >
                      Notes & Install
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Game-specific mod alerts (RenoDX & Luma) */}
            <section className="mh-panel">
              <div className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div className="mh-panel-title">Per-game HDR & add-on watchlist</div>
                  <div className="muted small">Game-specific mods (RenoDX and Luma) track builds per title.</div>
                </div>
                <button className="btn small" onClick={() => setTrackPickerOpen(!trackPickerOpen)}>
                  <Glyph code={trackPickerOpen ? "E70E" : "E710"} size={12} />
                  <span>{trackPickerOpen ? "Done" : "Track RenoDX / Luma on a game"}</span>
                </button>
              </div>

              {trackPickerOpen && data && (
                <div className="mh-track-picker">
                  <div className="mh-search-wrap" style={{ maxWidth: 340 }}>
                    <span className="mh-search-ic"><Glyph code="E721" size={12} /></span>
                    <input
                      type="search"
                      className="mh-search"
                      value={trackSearch}
                      onChange={(e) => setTrackSearch(e.target.value)}
                      placeholder="Filter installed games…"
                    />
                  </div>
                  <div className="mh-track-pick-list">
                    {trackableGames.map((g) => (
                      <div key={g.id} className="mh-track-pick-row">
                        <CoverThumb src={g.cover} title={g.title} size="sm" />
                        <span className="grow ellipsis" style={{ fontWeight: 600 }}>{g.title}</span>
                        <div className="row wrap" style={{ gap: 6 }}>
                          {([
                            ["renodx", "RenoDX"],
                            ["luma", "Luma"],
                          ] as [TrackKind, string][]).map(([k, lbl]) => {
                            const on = g.tracked[k];
                            return (
                              <button
                                key={k}
                                type="button"
                                className={"mh-track-pill" + (on ? " on" : "")}
                                onClick={() => void toggleTrack(g.id, k, !on)}
                              >
                                <Glyph code={on ? "E73E" : "EA8F"} size={11} />
                                <span>{lbl}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {catalogLoading && !catalog ? (
                <div className="mh-empty"><div className="spinner" /></div>
              ) : !catalog || catalog.tracked.length === 0 ? (
                <div className="muted small">
                  No per-game RenoDX or Luma alerts enabled yet.
                </div>
              ) : (
                <div className="mh-tracked-grid">
                  {catalog.tracked.map((row) => (
                    <div key={`${row.gameId}-${row.kind}`} className={"mh-tracked-card" + (row.updateAvailable ? " upd" : "")}>
                      <CoverThumb src={row.cover} title={row.gameTitle} size="sm" />
                      <div className="grow min-0">
                        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <span className="ellipsis" style={{ fontWeight: 600 }}>{row.gameTitle}</span>
                          <span className="mh-mod-tag">{row.modName}</span>
                          {row.updateAvailable ? (
                            <span className="pill accent">Update available</span>
                          ) : (
                            <span className="pill good">Up to date</span>
                          )}
                        </div>
                        <div className="muted small" style={{ marginTop: 4 }}>
                          Installed: <b>{row.installed}</b> · Latest: <b>{row.latest}</b>
                          {row.date ? ` · ${row.date}` : ""}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6, flex: "none" }}>
                        <button
                          className="btn small"
                          onClick={() => {
                            setSelectedRelId(row.sectionId);
                            setRelCategory("all");
                            setRelView("showcase");
                          }}
                        >
                          Changelog
                        </button>
                        <button className="btn small" onClick={() => fire("modsHub.openGame", { id: row.gameId, tab: row.tab })}>Open</button>
                        <button
                          className="btn small"
                          title="Stop tracking updates for this mod"
                          onClick={() => void toggleTrack(row.gameId, row.kind, false)}
                        >
                          <Glyph code="E711" size={10} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 3: 2-COLUMN BATCH DEPLOY WORKBENCH ==================== */}
        {tab === "batch" && (
          <div className="mh-batch-split">
            <div className="mh-batch-left">
              <section className="mh-panel">
                <div className="row" style={{ justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div className="mh-panel-title">Mods to {batchAction}</div>
                  <div className="mh-pills">
                    <button type="button" className={"mh-pill" + (batchAction === "install" ? " on" : "")} onClick={() => setBatchAction("install")}>
                      Install
                    </button>
                    <button type="button" className={"mh-pill" + (batchAction === "uninstall" ? " on" : "")} onClick={() => setBatchAction("uninstall")}>
                      Uninstall
                    </button>
                  </div>
                </div>

                {/* 1-click presets */}
                <div className="mh-preset-bar">
                  <span className="muted small" style={{ fontWeight: 600 }}>Presets:</span>
                  <button type="button" className="btn flat small" onClick={() => setBatchMods(new Set(["opti"]))}>
                    OptiScaler
                  </button>
                  <button type="button" className="btn flat small" onClick={() => setBatchMods(new Set(["opti", "rs"]))}>
                    OptiScaler + ReShade
                  </button>
                  <button type="button" className="btn flat small" onClick={() => setBatchMods(new Set(["rs", "rdx"]))}>
                    HDR Stack
                  </button>
                  <button type="button" className="btn flat small" onClick={() => setBatchMods(new Set(["opti", "rs", "rdx", "dxvk"]))}>
                    All mods
                  </button>
                </div>

                <div className="mh-mod-cards">
                  {BATCH_MOD_INFO.map((bm) => {
                    const on = batchMods.has(bm.key);
                    return (
                      <button
                        key={bm.key}
                        type="button"
                        className={"mh-mod-card" + (on ? " on" : "")}
                        style={{ ["--mod-c" as string]: bm.color }}
                        aria-pressed={on}
                        onClick={() => toggleBatchMod(bm.key)}
                      >
                        <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                          <span style={{ fontWeight: 700, fontSize: fs(14.5), color: on ? bm.color : "var(--text)" }}>{bm.label}</span>
                          <span className={"mh-check" + (on ? " on" : "")}>{on && <Glyph code="E73E" size={11} />}</span>
                        </div>
                        <div className="muted small" style={{ textAlign: "left" }}>{bm.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {batchAction === "install" && batchMods.has("opti") && (
                  <div className="row" style={{ justifyContent: "space-between", gap: 10, paddingTop: 4 }}>
                    <span className="muted small" style={{ fontWeight: 600 }}>OptiScaler channel</span>
                    <Combo
                      className="compact"
                      value={channel}
                      options={[
                        { value: "Nightly", label: "Nightly (recommended)" },
                        { value: "Stable", label: "Stable" },
                      ]}
                      onChange={(v) => setChannel(v === "Stable" ? "Stable" : "Nightly")}
                    />
                  </div>
                )}

                <div className="col" style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--dividerSoft)" }}>
                  <div className="muted small">
                    {selected.size === 0 || batchMods.size === 0
                      ? "Pick at least one mod above and one game on the right."
                      : `Ready to ${batchAction} ${Array.from(batchMods).map((k) => BATCH_MOD_INFO.find((b) => b.key === k)?.label).join(" + ")} ${batchAction === "install" ? "in" : "from"} ${selected.size} game${selected.size === 1 ? "" : "s"}.`}
                  </div>
                  {batch?.running ? (
                    <button className="btn" style={{ width: "100%", justifyContent: "center" }} onClick={() => fire("modsHub.cancel", {})}>
                      Cancel running job
                    </button>
                  ) : (
                    <button
                      className="btn accent"
                      style={{ width: "100%", justifyContent: "center" }}
                      disabled={selected.size === 0 || batchMods.size === 0}
                      onClick={() => void runBatch()}
                    >
                      <Glyph code={batchAction === "install" ? "E896" : "E74D"} size={14} />
                      <span>
                        {batchAction === "install"
                          ? `Install on ${selected.size} game${selected.size === 1 ? "" : "s"}`
                          : `Uninstall from ${selected.size} game${selected.size === 1 ? "" : "s"}`}
                      </span>
                    </button>
                  )}
                </div>
              </section>
            </div>

            <div className="mh-batch-right">
              <section className="mh-panel">
                <div className="row" style={{ justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div className="mh-panel-title">Target games ({selected.size} selected)</div>
                    <div className="muted small">Each game automatically uses its saved DLL and GPU rules.</div>
                  </div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <div className="mh-search-wrap" style={{ width: 200 }}>
                      <span className="mh-search-ic"><Glyph code="E721" size={12} /></span>
                      <input
                        data-search="true"
                        type="search"
                        className="mh-search"
                        value={batchSearch}
                        onChange={(e) => setBatchSearch(e.target.value)}
                        placeholder="Filter games…"
                      />
                    </div>
                    {batchAction === "install" ? (
                      <button className="btn small" disabled={batchGames.length === 0 || batchMods.size === 0} onClick={selectMissingBatch}>
                        Select missing
                      </button>
                    ) : (
                      <button
                        className="btn small"
                        disabled={batchGames.length === 0 || batchMods.size === 0}
                        onClick={() => {
                          const wanted = Array.from(batchMods);
                          const hasMod = batchGames
                            .filter((g) => wanted.some((mk) => g.mods.some((m) => m.key === mk)))
                            .map((g) => g.id);
                          setSelected(new Set(hasMod));
                        }}
                      >
                        Select installed
                      </button>
                    )}
                    <button
                      className="btn small"
                      disabled={batchGames.length === 0}
                      onClick={() => setSelected(allBatchSelected ? new Set() : new Set(batchGames.map((g) => g.id)))}
                    >
                      {allBatchSelected ? "Clear" : "Select all"}
                    </button>
                  </div>
                </div>

                <div className="mh-batch-list">
                  {batchGames.map((g) => {
                    const isSel = selected.has(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={"mh-batch-row" + (isSel ? " on" : "")}
                        disabled={!!batch?.running}
                        onClick={() => toggleOne(g.id)}
                      >
                        <span className={"mh-check" + (isSel ? " on" : "")}>{isSel && <Glyph code="E73E" size={11} />}</span>
                        <CoverThumb src={g.cover} title={g.title} size="sm" />
                        <div className="grow min-0" style={{ textAlign: "left" }}>
                          <div className="ellipsis" style={{ fontWeight: 600 }}>{g.title}</div>
                          <div className="muted small ellipsis">{g.rule}{g.mods.length > 0 ? ` · ${g.mods.map((m) => m.name).join(", ")}` : ""}</div>
                        </div>
                        {g.conflicts.length > 0 && <span className="pill partial">{g.conflicts.length}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>

      {confirmRemove && createPortal(
        <div
          className="mh-confirm-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Uninstall mod confirmation"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmRemove(null); }}
        >
          <div className="mh-confirm-box">
            <div className="mh-confirm-head">
              <span className="mh-confirm-ic"><Glyph code="E74D" size={18} /></span>
              <div>
                <div className="mh-confirm-title">Uninstall {confirmRemove.modName}?</div>
                <div className="muted small" style={{ marginTop: 4 }}>
                  Removes {confirmRemove.modName} files from <b>{confirmRemove.gameTitle}</b> and restores any backed-up DLLs.
                </div>
              </div>
            </div>
            <div className="mh-confirm-actions">
              <button type="button" className="btn" onClick={() => setConfirmRemove(null)}>No</button>
              <button type="button" className="btn" onClick={() => void confirmRemoveChoice("once")}>Yes</button>
              <button type="button" className="btn accent" onClick={() => void confirmRemoveChoice("always")}>Yes, always</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
