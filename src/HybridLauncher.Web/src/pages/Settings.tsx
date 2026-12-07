import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { call, fire, useStore } from "../bridge";
import { Glyph, PlatinumTrophy, StoreTile, TrophyGlyph } from "../icons";
import { Combo, FlyConfirm } from "../components/Flyout";
import { f, t } from "../strings";
import type { SettingsState } from "../types";
import { fs } from "../scale";

type TabId = "appearance" | "features" | "controller" | "achievements" | "notifications" | "cloud" | "storage" | "about";

interface TabDef {
  id: TabId;
  label: () => string;
  intro: () => string;
  /** A Segoe Fluent glyph, or "trophy" for the app's trophy (SettingsPage.TabInfo). */
  glyph: string;
  /** Its tint (Styles.xaml Tint…Brush and Tint…WashBrush). */
  tint: string;
  restorable?: boolean;
  sections: { id: string; label: () => string }[];
}

/** A tab's icon as SettingsPage draws it (Icons.Make): a font glyph, or the trophy at the glyph's size. */
function TabIcon({ glyph, size, color }: { glyph: string; size: number; color: string }) {
  return glyph === "trophy" ? <TrophyGlyph size={size} color={color} /> : <Glyph code={glyph} size={size} style={{ color }} />;
}

const TABS: TabDef[] = [
  {
    id: "appearance",
    label: () => t("tabAppearance"),
    intro: () => t("introAppearance"),
    glyph: "E790",
    tint: "Pink",
    restorable: true,
    sections: [
      { id: "set-lang", label: () => t("language") },
      { id: "set-theme", label: () => t("xsLook") },
      { id: "set-chrome", label: () => t("xsIcons") },
      { id: "set-parts", label: () => t("xsGamePage") },
    ],
  },
  {
    id: "features",
    label: () => t("tabFeatures"),
    intro: () => t("introFeatures"),
    glyph: "E9E9",
    tint: "Blue",
    restorable: true,
    sections: [
      { id: "set-win", label: () => t("xsWindow") },
      { id: "set-stores", label: () => t("xsLibrary") },
      { id: "set-tabs", label: () => t("xsGame") },
      { id: "set-mods", label: () => t("xsMods") },
      { id: "set-perf", label: () => t("xsGraphics") },
    ],
  },
  {
    id: "controller",
    label: () => t("tabController"),
    intro: () => t("introController"),
    glyph: "E7FC",
    tint: "Violet",
    restorable: true,
    sections: [
      { id: "set-pad", label: () => t("xsNav") },
      { id: "set-map", label: () => t("xsButtons") },
      { id: "set-home", label: () => t("xsHome") },
    ],
  },
  {
    id: "achievements",
    label: () => t("tabAchievements"),
    intro: () => t("introAchievements"),
    glyph: "trophy",
    tint: "Amber",
    restorable: true,
    sections: [
      { id: "set-ach-pop", label: () => sentence(t("aPopupsH")) },
      { id: "set-ach-sound", label: () => sentence(t("aSoundsH")) },
      { id: "set-ach-mine", label: () => sentence(t("aMySoundsH")) },
      { id: "set-ach-src", label: () => sentence(t("aSourcesH")) },
      { id: "set-ach-ext", label: () => sentence(t("aOnUnlockH")) },
      { id: "set-ach-hist", label: () => sentence(t("aHistoryH")) },
    ],
  },
  {
    id: "notifications",
    label: () => t("tabNotifications"),
    intro: () => t("introNotifications"),
    glyph: "EA8F",
    tint: "Gold",
    sections: [
      { id: "set-bell", label: () => t("xsNList") },
      { id: "set-follow", label: () => t("xsHear") },
      { id: "set-quiet", label: () => t("xsPlay") },
    ],
  },
  {
    id: "cloud",
    label: () => t("tabCloud"),
    intro: () => t("introCloud"),
    glyph: "E753",
    tint: "Cyan",
    sections: [
      { id: "set-cloud-on", label: () => sentence(t("cCloudH")) },
      { id: "set-cloud-prov", label: () => sentence(t("cWhereH")) },
      { id: "set-cloud-ver", label: () => sentence(t("cCopiesH")) },
    ],
  },
  {
    id: "storage",
    label: () => t("tabStorage"),
    intro: () => t("introStorage"),
    glyph: "EDA2",
    tint: "Orange",
    restorable: true,
    sections: [
      { id: "set-sto-upd", label: () => sentence(t("sUpdatesH")) },
      { id: "set-sto-data", label: () => sentence(t("sDataH")) },
    ],
  },
  {
    id: "about",
    label: () => t("tabAbout"),
    intro: () => t("introAbout"),
    glyph: "E946",
    tint: "Green",
    sections: [],
  },
];

const LOOK_CHOICES = [
  ["Hybrid", () => t("aLookHybrid")],
  ["PlayStation", () => t("aLookPs5")],
  ["PlayStation4", () => t("aLookPs4")],
  ["PlayStation4Black", () => t("aLookPs4Black")],
  ["Xbox", () => t("aLookXbox")],
  ["Steam", () => t("aLookSteam")],
  ["Gog", () => t("aLookGog")],
  ["Epic", () => t("aLookEpic")],
  ["Minimal", () => t("aLookMinimal")],
  ["Auto", () => t("aLookAuto")],
] as const;

const CORNER_CHOICES = [
  ["Native", () => t("aPosNative")],
  ["BottomRight", () => t("aPosBR")],
  ["BottomLeft", () => t("aPosBL")],
  ["TopRight", () => t("aPosTR")],
  ["TopLeft", () => t("aPosTL")],
  ["TopCenter", () => t("aPosTC")],
  ["BottomCenter", () => t("aPosBC")],
  ["Custom", () => t("aPosCustom")],
] as const;

const COLOURS_LOOK_CHOICES = [
  ["Steam", () => t("aLookSteam")],
  ["Gog", () => t("aLookGog")],
  ["Epic", () => t("aLookEpic")],
  ["Xbox", () => t("aLookXbox")],
  ["Hybrid", () => t("aLookHybrid")],
] as const;

const KEEP_DAYS_CHOICES = [7, 30, 90, 0] as const;

const setVal = (key: string, value: string | number | boolean, sub?: string) =>
  fire("settings.set", { key, value, ...(sub !== undefined ? { sub } : {}) });

const runAct = (action: string, arg = "") => call("settings.action", { action, arg });

export function Settings({ active }: { active: boolean }) {
  const s = useStore((st) => st.settings);
  const [search, setSearch] = useState("");
  const [pendingScroll, setPendingScroll] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<TabId | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<{ when: string; name: string; detail: string; screenshot: string | null }[] | null>(null);
  const [presetPrompt, setPresetPrompt] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [syncText, setSyncText] = useState<string | null>(null);
  const [updatesText, setUpdatesText] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [previewGame, setPreviewGame] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const tabId = (TABS.some((x) => x.id === s?.tab) ? s!.tab : "appearance") as TabId;
  const tabDef = TABS.find((x) => x.id === tabId)!;

  useEffect(() => {
    if (!pendingScroll || !active) return;
    const id = pendingScroll;
    setPendingScroll(null);
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [pendingScroll, tabId, active]);

  useEffect(() => {
    const list = s?.achievements.previewGames ?? [];
    if (list.length === 0) {
      if (previewGame) setPreviewGame("");
    } else if (!list.some((g) => g.id === previewGame)) {
      setPreviewGame(list[0].id);
    }
  }, [s?.achievements.previewGames, previewGame]);

  const searchIndex = useMemo(() => {
    if (!s) return [];
    const items: { tab: TabId; tabLabel: string; sectionId: string; title: string; subtitle?: string }[] = [
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-lang", title: t("language") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("paletteLabel") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("myColours"), subtitle: `${t("accent")}, ${t("tint")}, ${t("background")}` },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("materialLabel") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("shadingLabel") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("xBannerMirror") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("interfaceSize") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-theme", title: t("scrollBarsLabel") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-chrome", title: t("tabIconsStyle") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-chrome", title: t("iconSpots") },
      { tab: "appearance", tabLabel: t("tabAppearance"), sectionId: "set-chrome", title: t("pageParts") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-win", title: t("xStartMode") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-win", title: t("startWithWindows") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-win", title: t("startOpensWindow") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-win", title: t("xXboxFse") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-win", title: t("closeToTray") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-win", title: t("hideWhilePlaying") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-stores", title: t("storesToScan") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-stores", title: t("libraryFolders") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-stores", title: t("coverOverlays") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-tabs", title: t("gamePageTabs") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-tabs", title: t("showHltb") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-tabs", title: t("showMetacritic") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-mods", title: t("backupGameFiles") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-mods", title: t("modBackupsMode") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-mods", title: t("githubAccount") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-perf", title: t("hardwareAccel") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-perf", title: t("pauseInGame") },
      { tab: "features", tabLabel: t("tabFeatures"), sectionId: "set-perf", title: t("backgroundSaver") },
      { tab: "controller", tabLabel: t("tabController"), sectionId: "set-pad", title: t("gamepadInputLabel") },
      { tab: "controller", tabLabel: t("tabController"), sectionId: "set-map", title: t("buttonMapping") },
      { tab: "controller", tabLabel: t("tabController"), sectionId: "set-home", title: t("homeButtonLabel") },
      { tab: "controller", tabLabel: t("tabController"), sectionId: "set-home", title: t("homePlayStationLabel") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-pop", title: t("aPopups") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-pop", title: t("aLook") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-pop", title: t("aPosition") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-sound", title: t("aSound") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-src", title: t("aSourcesH"), subtitle: "Steam, Xbox, GOG, Epic" },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-ext", title: t("aScreenshot") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-ext", title: t("aRumble") },
      { tab: "achievements", tabLabel: t("tabAchievements"), sectionId: "set-ach-ext", title: t("aHistory") },
      { tab: "notifications", tabLabel: t("tabNotifications"), sectionId: "set-bell", title: t("showBellLabel") },
      { tab: "notifications", tabLabel: t("tabNotifications"), sectionId: "set-bell", title: t("keepDaysLabel") },
      { tab: "notifications", tabLabel: t("tabNotifications"), sectionId: "set-follow", title: t("quietWhilePlaying") },
      { tab: "cloud", tabLabel: t("tabCloud"), sectionId: "set-cloud-prov", title: t("cloudEnabledLabel"), subtitle: "OneDrive, MEGA" },
      { tab: "cloud", tabLabel: t("tabCloud"), sectionId: "set-cloud-cfg", title: t("keepVersionsLabel") },
      { tab: "cloud", tabLabel: t("tabCloud"), sectionId: "set-cloud-cfg", title: t("syncConfigLabel") },
      { tab: "storage", tabLabel: t("tabStorage"), sectionId: "set-sto-upd", title: t("autoUpdateGames") },
      { tab: "storage", tabLabel: t("tabStorage"), sectionId: "set-sto-upd", title: t("shortcutOnInstall") },
      { tab: "storage", tabLabel: t("tabStorage"), sectionId: "set-sto-ver", title: t("savedVersionsHead") },
      { tab: "storage", tabLabel: t("tabStorage"), sectionId: "set-sto-cache", title: t("cacheBudgetLabel") },
      { tab: "storage", tabLabel: t("tabStorage"), sectionId: "set-sto-cache", title: t("customBuildsFolder") },
      { tab: "about", tabLabel: t("tabAbout"), sectionId: "set-about", title: t("checkAppUpdatesAuto") },
      { tab: "about", tabLabel: t("tabAbout"), sectionId: "set-about", title: t("reportBug") },
    ];
    return items;
  }, [s]);

  const query = search.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!query) return [];
    return searchIndex.filter(
      (it) =>
        it.title.toLowerCase().includes(query) ||
        it.tabLabel.toLowerCase().includes(query) ||
        (it.subtitle && it.subtitle.toLowerCase().includes(query)),
    );
  }, [query, searchIndex]);

  const selectTab = (id: TabId, scrollTo?: string) => {
    setSearch("");
    if (scrollTo) setPendingScroll(scrollTo);
    else scrollRef.current?.scrollTo({ top: 0 });
    if (s?.tab !== id) fire("settings.tab", { tab: id });
  };

  const openHistory = async () => {
    setHistoryOpen(true);
    setHistoryItems(null);
    const res = await call<{ items: { when: string; name: string; detail: string; screenshot: string | null }[] }>("settings.history");
    setHistoryItems(res.items ?? []);
  };

  if (!s) return null;

  return (
    <div className={"page settings-page" + (active ? "" : " hidden")}>
      <div className="settings-shell">
        <aside className="settings-nav">
          <div className="settings-page-title">{t("xSettings")}</div>
          <div className="settings-search">
            <Glyph code="E721" size={13} style={{ color: "var(--text3)" }} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("settingsSearchPlaceholder")}
            />
            {search && (
              <button className="pane-icon-btn" onClick={() => setSearch("")} style={{ width: 22, height: 22 }}>
                <Glyph code="E711" size={10} />
              </button>
            )}
          </div>

          <div className="settings-tab-list">
            {TABS.map((tb) => {
              const on = !query && tabId === tb.id;
              return (
                <div key={tb.id} className="settings-tab-group">
                  <button data-tab={tb.id} className={"settings-tab-btn" + (on ? " active" : "")} onClick={() => selectTab(tb.id)}>
                    <span className="settings-tab-bar" />
                    <span className="settings-tab-ico" style={{ background: `var(--tint${tb.tint}Wash)` }}>
                      <TabIcon glyph={tb.glyph} size={16} color={`var(--tint${tb.tint})`} />
                    </span>
                    <span className="ellipsis">{tb.label()}</span>
                  </button>
                  {on && tb.sections.length > 0 && (
                    <div className="settings-anchors">
                      {tb.sections.map((sec) => (
                        <button
                          key={sec.id}
                          className="settings-anchor-btn ellipsis"
                          onClick={() => document.getElementById(sec.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                        >
                          {sec.label()}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        <div className="settings-body" ref={scrollRef}>
          <div className="settings-body-inner">
            {query ? (
              <div>
                <div className="eyebrow">{t("settingsSearchResults")}</div>
                {matches.length === 0 ? (
                  <div className="empty-card" style={{ marginTop: 14 }}>{t("settingsNoSearchMatches")}</div>
                ) : (
                  <div className="settings-card-list" style={{ marginTop: 12 }}>
                    {matches.map((m, idx) => (
                      <button
                        key={idx}
                        className="settings-row clickable"
                        onClick={() => selectTab(m.tab, m.sectionId)}
                      >
                        <div className="settings-row-text">
                          <div className="settings-row-title">{m.title}</div>
                          {m.subtitle && <div className="settings-row-desc">{m.subtitle}</div>}
                        </div>
                        <span className="pill-tag">{m.tabLabel}</span>
                        <Glyph code="E76C" size={12} style={{ color: "var(--text3)" }} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <header className="settings-tab-head">
                  <span className="settings-intro-icon" aria-hidden="true">
                    <TabIcon glyph={tabDef.glyph} size={26} color={`var(--tint${tabDef.tint})`} />
                  </span>
                  <div className="grow">
                    <h1 className="hw-title">{tabDef.label()}</h1>
                    <p className="settings-intro">{tabDef.intro()}</p>
                  </div>
                  {tabDef.restorable && (
                    <button className="btn" onClick={() => setConfirmRestore(tabId)}>
                      <Glyph code="E777" size={14} />
                      {t("restoreDefaults")}
                    </button>
                  )}
                </header>

                {tabId === "appearance" && <AppearanceTab s={s} />}
                {tabId === "features" && <FeaturesTab s={s} />}
                {tabId === "controller" && <ControllerTab s={s} />}
                {tabId === "achievements" && (
                  <AchievementsTab
                    s={s}
                    previewGame={previewGame}
                    onPreviewGame={setPreviewGame}
                    onOpenPresetPrompt={() => {
                      setPresetName("");
                      setPresetPrompt(true);
                    }}
                    onOpenHistory={openHistory}
                  />
                )}
                {tabId === "notifications" && <NotificationsTab s={s} />}
                {tabId === "cloud" && (
                  <CloudTab
                    s={s}
                    busy={busyAction === "syncAll"}
                    syncText={syncText}
                    onSyncAll={async () => {
                      setBusyAction("syncAll");
                      try {
                        const r = (await runAct("syncAllCloud")) as { text?: string } | null;
                        if (r?.text) setSyncText(r.text);
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  />
                )}
                {tabId === "storage" && (
                  <StorageTab
                    s={s}
                    busy={busyAction === "checkUpdates"}
                    updatesText={updatesText}
                    onCheckUpdates={async () => {
                      setBusyAction("checkUpdates");
                      try {
                        const r = (await runAct("checkGameUpdates")) as { text?: string } | null;
                        if (r?.text) setUpdatesText(r.text);
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  />
                )}
                {tabId === "about" && <AboutTab s={s} />}
              </>
            )}
          </div>
        </div>
      </div>

      {confirmRestore && (
        <Modal title={t("restoreDefaultsTitle")} onClose={() => setConfirmRestore(null)}>
          <p style={{ margin: "0 0 18px", color: "var(--text2)", fontSize: fs(13.5), lineHeight: 1.5 }}>
            {t("restoreDefaultsBody")}
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirmRestore(null)}>{t("cancel")}</button>
            <button
              className="btn accent"
              onClick={() => {
                const target = confirmRestore;
                setConfirmRestore(null);
                void runAct("restoreDefaults", target);
              }}
            >
              {t("restore")}
            </button>
          </div>
        </Modal>
      )}

      {presetPrompt && (
        <Modal title={t("savePreset")} onClose={() => setPresetPrompt(false)}>
          <label className="settings-field-label">{t("presetNamePrompt")}</label>
          <input
            className="text-input"
            autoFocus
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && presetName.trim()) {
                setPresetPrompt(false);
                void runAct("savePreset", presetName.trim());
              }
            }}
          />
          <div className="modal-actions" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => setPresetPrompt(false)}>{t("cancel")}</button>
            <button
              className="btn accent"
              disabled={!presetName.trim()}
              onClick={() => {
                setPresetPrompt(false);
                void runAct("savePreset", presetName.trim());
              }}
            >
              {t("save")}
            </button>
          </div>
        </Modal>
      )}

      {historyOpen && (
        <Modal title={t("unlockHistory")} wide onClose={() => setHistoryOpen(false)}>
          <div className="ach-history-list">
            {historyItems === null ? (
              <div className="empty-card">…</div>
            ) : historyItems.length === 0 ? (
              <div className="empty-card">{t("unlocksEmpty")}</div>
            ) : (
              historyItems.map((it, idx) => (
                <div key={idx} className="ach-history-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">{it.name}</div>
                    <div className="settings-row-desc">{it.detail}</div>
                  </div>
                  <span className="settings-row-meta">{it.when}</span>
                  {it.screenshot && (
                    <button className="btn small" onClick={() => void runAct("openFile", it.screenshot!)}>
                      <Glyph code="EB9F" size={12} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="modal-actions" style={{ marginTop: 14 }}>
            <button className="btn" onClick={() => void runAct("exportHistory")}>{t("exportDots")}</button>
            <button
              className="btn"
              onClick={async () => {
                await runAct("clearHistory");
                setHistoryItems([]);
              }}
            >
              {t("clear")}
            </button>
            <button className="btn accent" onClick={() => setHistoryOpen(false)}>{t("close")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- Tab Panels ---------------- */

function AppearanceTab({ s }: { s: SettingsState }) {
  const a = s.appearance;
  return (
    <div className="settings-stack">
      <section id="set-lang" className="settings-section">
        <h2 className="eyebrow">{t("xLanguageH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("language")} desc={t("xLanguageD")}>
            <Combo
              value={a.language}
              options={a.languages.map((l) => ({ value: l.key, label: l.label }))}
              onChange={(v) => setVal("language", v)}
            />
          </SettingRow>
          {a.needsRestart && (
            <div className="settings-banner">
              <span>{t("restartRequired")}</span>
              <button className="btn accent small" onClick={() => void runAct("restart")}>{t("restartNow")}</button>
            </div>
          )}
        </div>
      </section>

      <section id="set-theme" className="settings-section">
        <h2 className="eyebrow">{t("xLookH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("xTheme")} desc={t("xThemeD")}>
            <Combo
              value={a.palette}
              options={a.palettes.map((p) => ({ value: p.key, label: p.name, swatch: { bg: p.bg, accent: p.accent } }))}
              onChange={(v) => setVal("palette", v)}
            />
          </SettingRow>
          <div className="settings-row column">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("myColours")}</div>
              <div className="settings-row-desc">{t("xMyColoursD")}</div>
            </div>
            <div className="mycolours">
              <ColorChip label={t("accent")} color={a.myColours.accent} onChange={(v) => setVal("customColor", v, "accent")} />
              <ColorChip label={t("xGlow")} color={a.myColours.tint} onChange={(v) => setVal("customColor", v, "tint")} />
              <ColorChip label={t("background")} color={a.myColours.background} enabled={a.myColours.backdropOn}
                onToggle={(on) => setVal("customColor", on, "backdropOn")} onChange={(v) => setVal("customColor", v, "background")} />
              <ColorChip label={t("textColour")} color={a.myColours.text} enabled={a.myColours.textOn}
                onToggle={(on) => setVal("customColor", on, "textOn")} onChange={(v) => setVal("customColor", v, "text")} />
              <Combo
                className="compact"
                value=""
                placeholder={t("xStartFromTheme")}
                options={a.palettes.filter((p) => p.key !== "Custom").map((p) => ({ value: p.key, label: p.name, swatch: { bg: p.bg, accent: p.accent } }))}
                onChange={(v) => { if (v) setVal("customColor", v, "fromPalette"); }}
              />
            </div>
          </div>
          <SwitchRow title={t("xMaterial")} desc={t("xMaterialD")} checked={a.material} onChange={(on) => setVal("material", on)} />
          <SwitchRow title={t("xShading")} desc={t("xShadingD")} checked={a.shading} onChange={(on) => setVal("shading", on)} />
          <SwitchRow title={t("xBannerMirror")} desc={t("xBannerMirrorD")} checked={a.bannerMirror !== false} onChange={(on) => setVal("bannerMirror", on)} />
          <SwitchRow
            title="3D game cases"
            desc="Give desktop library covers a physical 3D retail box with a real side spine on hover."
            checked={!!a.cover3d}
            onChange={(on) => setVal("cover3d", on)}
          />
          <SwitchRow
            title="Animate covers on hover / focus"
            desc="Show the static cover at rest and play the animated cover on mouse hover (Desktop) or focus (Big Picture)."
            checked={a.animateOnHover !== false}
            onChange={(on) => setVal("animateOnHover", on)}
          />
          <SettingRow title={t("interfaceSize")} desc={t("xUiSizeD")}>
            <Combo
              className="narrow"
              value={a.interfaceSize}
              options={a.interfaceSizes.map((step) => ({ value: step, label: `${step}%` }))}
              onChange={(v) => setVal("interfaceSize", Number(v))}
            />
          </SettingRow>
          <SwitchRow title={t("xScrollBars")} desc={t("xScrollBarsD")} checked={a.scrollBarsShown} onChange={(on) => setVal("scrollBarsShown", on)} on={t("xShown")} off={t("xHidden")} />
          <SettingRow title={t("xIconColours")} desc={t("xIconColoursD")}>
            <Combo
              value={a.tabIcons}
              options={[
                { value: "color", label: t("tabIconsOwnColour") },
                { value: "mono", label: t("tabIconsOneColour") },
              ]}
              onChange={(v) => setVal("tabIcons", v)}
            />
          </SettingRow>
        </div>
      </section>

      <section id="set-chrome" className="settings-section">
        <h2 className="eyebrow">{t("xIconsH")}</h2>
        <div className="settings-card-list">
          {a.iconSpots.map((sp) => (
            <SwitchRow key={sp.key} title={sp.label} desc={sp.description} checked={sp.on} onChange={(on) => setVal("iconSpot", on, sp.key)} on={t("xShown")} off={t("xHidden")} />
          ))}
        </div>
      </section>

      <section id="set-parts" className="settings-section">
        <h2 className="eyebrow">{t("xGamePageH")}</h2>
        <p className="settings-group-desc">{t("xGamePageD")}</p>
        <div className="settings-card-list">
          {a.pageParts.map((pp) => (
            <SwitchRow key={pp.key} title={pp.label} checked={pp.on} onChange={(on) => setVal("pagePart", on, pp.key)} on={t("xShown")} off={t("xHidden")} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** A colour of "My colours" as SettingsPage.FillMyColours draws it: a chip with its dot, name and value; a click picks it. */
function ColorChip({ label, color, enabled = true, onToggle, onChange }: { label: string; color: string; enabled?: boolean; onToggle?: (on: boolean) => void; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className={"mycolour" + (enabled ? "" : " off")}>
      <button className="mycolour-face" onClick={() => (enabled ? ref.current?.click() : onToggle?.(true))}>
        <i style={{ background: enabled ? color : "rgba(255,255,255,0.14)", boxShadow: enabled ? undefined : "inset 0 0 0 1px var(--text3)" }} />
        <b>{label}</b>
        <small>{enabled ? color.toUpperCase() : t("xOff")}</small>
        <Glyph code="E70D" size={9} style={{ opacity: 0.65, marginLeft: 1 }} />
      </button>
      {onToggle && enabled && <button className="mycolour-x" title={t("xOff")} onClick={() => onToggle(false)}><Glyph code="E711" size={10} /></button>}
      <input ref={ref} type="color" value={normHex(color)} onChange={(e) => onChange(e.target.value)} tabIndex={-1} />
    </span>
  );
}

function FeaturesTab({ s }: { s: SettingsState }) {
  const ftr = s.features;
  const stores: [string, string, boolean][] = [
    ["Steam", "Steam", ftr.scanSteam], ["Epic", "Epic", ftr.scanEpic], ["GOG", "GOG", ftr.scanGog], ["Xbox", "Xbox", ftr.scanXbox],
    ["Ubisoft", "Ubisoft", ftr.scanUbisoft], ["EA", "EA", ftr.scanEa], ["Rockstar", "Rockstar", ftr.scanRockstar],
  ];
  return (
    <div className="settings-stack">
      <section id="set-win" className="settings-section">
        <h2 className="eyebrow">{t("xWindowH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("xStartMode")} desc={t("xStartModeD")}>
            <Combo
              value={ftr.startInBigPicture ? "bp" : "desktop"}
              options={[
                { value: "desktop", label: t("xStartDesktop") },
                { value: "bp", label: t("xStartBigPicture") },
              ]}
              onChange={(v) => setVal("startInBigPicture", v === "bp")}
            />
          </SettingRow>
          <SwitchRow title={t("xStartWin")} desc={t("xStartWinD")} checked={ftr.startWithWindows} onChange={(on) => setVal("startWithWindows", on)} />
          <SwitchRow title={t("xOpenAtStart")} desc={t("xOpenAtStartD")} checked={ftr.startOpensWindow} onChange={(on) => setVal("startOpensWindow", on)} />
          <SwitchRow title={t("xXboxFse")} desc={t("xXboxFseD")} checked={ftr.xboxFseMode} onChange={(on) => setVal("xboxFseMode", on)} />
          <SwitchRow title={t("xTray")} desc={t("xTrayD")} checked={ftr.closeToTray} onChange={(on) => setVal("closeToTray", on)} />
          <SwitchRow title={t("xStepAside")} desc={t("xStepAsideD")} checked={ftr.hideWhilePlaying} onChange={(on) => setVal("hideWhilePlaying", on)} />
        </div>
      </section>

      <section id="set-stores" className="settings-section">
        <h2 className="eyebrow">{t("xLibraryH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("xStores")} desc={t("xStoresD")}>
            <div className="settings-checks">
              {stores.map(([key, label, on]) => (
                <label key={key} className="check">
                  <input type="checkbox" checked={on} onChange={(e) => setVal("scanStore", e.target.checked, key)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </SettingRow>
          <div className="settings-row column">
            <div className="row" style={{ gap: 16 }}>
              <div className="settings-row-text">
                <div className="settings-row-title">{t("xFolders")}</div>
                <div className="settings-row-desc">{t("xFoldersD")}</div>
              </div>
              <button className="btn" onClick={() => void runAct("addLibrary")}>{t("xAddFolder")}</button>
            </div>
            {ftr.libraries.map((dir) => (
              <div key={dir} className="settings-subrow">
                <span className="grow ellipsis selectable" title={dir}>{dir}</span>
                <button className="btn small" onClick={() => void runAct("removeLibrary", dir)}>{t("remove")}</button>
              </div>
            ))}
          </div>
          <div className="settings-row column">
            <div className="row" style={{ gap: 16 }}>
              <div className="settings-row-text">
                <div className="settings-row-title">{t("xCoverTags")}</div>
                <div className="settings-row-desc">{t("xCoverTagsD")}</div>
              </div>
              <Toggle checked={ftr.showCoverOverlays} onChange={(on) => setVal("showCoverOverlays", on)} on={t("xShown")} off={t("xHidden")} />
            </div>
            <div className={"settings-sublist" + (ftr.showCoverOverlays ? "" : " dim")}>
              {ftr.coverTags.map((tag) => (
                <SwitchRow key={tag.key} title={tag.label} checked={tag.on} onChange={(on) => setVal("coverTag", on, tag.key)} on={t("xShown")} off={t("xHidden")} />
              ))}
            </div>
          </div>
          {ftr.customGames.length > 0 && (
            <div className="settings-row column">
              <div className="settings-row-text">
                <div className="settings-row-title">{t("xByHand")}</div>
                <div className="settings-row-desc">{t("xByHandD")}</div>
              </div>
              {ftr.customGames.map((c) => (
                <div key={c.exe} className="settings-subrow">
                  <span className="grow ellipsis"><b>{c.name}</b> <span className="muted">{c.exe}</span></span>
                  <button className="btn small" onClick={() => void runAct("removeCustom", c.exe)}>{t("remove")}</button>
                </div>
              ))}
            </div>
          )}
          {ftr.hiddenGames.length > 0 && (
            <div className="settings-row column">
              <div className="settings-row-text">
                <div className="settings-row-title">{t("xHiddenGames")}</div>
                <div className="settings-row-desc">{t("xHiddenGamesD")}</div>
              </div>
              {ftr.hiddenGames.map((h) => (
                <div key={h.id} className="settings-subrow">
                  <span className="grow ellipsis">{h.title}</span>
                  <button className="btn small" onClick={() => void runAct("unhideGame", h.id)}>{t("unhide")}</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section id="set-tabs" className="settings-section">
        <h2 className="eyebrow">{t("xGameH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("xChooseFeatures")} desc={ftr.featuresSummary}>
            <button className="btn" onClick={() => void runAct("chooseFeatures")}>{t("xChooseFeatures")}</button>
          </SettingRow>
          <SwitchRow title={t("xHltb")} desc={t("xHltbD")} checked={ftr.showHltb} onChange={(on) => setVal("showHltb", on)} on={t("xShown")} off={t("xHidden")} />
          <SwitchRow title={t("xMeta")} desc={t("xMetaD")} checked={ftr.showMetacritic} onChange={(on) => setVal("showMetacritic", on)} on={t("xShown")} off={t("xHidden")} />
          <div className="settings-row column">
            <div className="row" style={{ gap: 16 }}>
              <div className="settings-row-text">
                <div className="settings-row-title">{t("xTabsShown")}</div>
                <div className="settings-row-desc">{t("xTabsShownD")}</div>
              </div>
              <button className="btn" onClick={() => void runAct("resetTabs")}>{t("resetTabs")}</button>
            </div>
            <div className="settings-sublist">
              {ftr.tabs.map((tb) => (
                <SwitchRow key={tb.id} title={tb.name} desc={tb.info} checked={tb.on} onChange={(on) => setVal("tabToggle", on, tb.id)} on={t("xShown")} off={t("xHidden")}
                  icon={<Glyph code={tb.glyph} size={16} style={{ color: tb.tint }} />} />
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="set-mods" className="settings-section">
        <h2 className="eyebrow">{t("xModsH")}</h2>
        <div className="settings-card-list">
          <SwitchRow title={t("xBackup")} desc={t("xBackupD")} checked={ftr.backupGameFiles} onChange={(on) => setVal("backupGameFiles", on)} />
          <SettingRow title={t("xWhenBackup")} desc={t("xWhenBackupD")}>
            <Combo
              value={ftr.modBackupsMode}
              options={ftr.modBackupsModes.map((m) => ({ value: m.key, label: m.label }))}
              onChange={(v) => setVal("modBackupsMode", v)}
            />
          </SettingRow>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("githubAccount")}</div>
              <div className="settings-row-desc" style={{ whiteSpace: "pre-line" }}>{ftr.github.about}</div>
            </div>
            <div className="settings-btn-row">
              {ftr.github.signedIn ? (
                <button className="btn" onClick={() => void runAct("githubSignOut")}>{t("signOut")}</button>
              ) : (
                <>
                  {ftr.github.cliLogin && (
                    <button className="btn accent" onClick={() => void runAct("githubCli")}>{f("useGithubCli", ftr.github.cliLogin)}</button>
                  )}
                  {ftr.github.canSignIn && <button className="btn" onClick={() => void runAct("githubSignIn")}>{t("signInGithub")}</button>}
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <section id="set-perf" className="settings-section">
        <h2 className="eyebrow">{t("xGraphicsH")}</h2>
        <div className="settings-card-list">
          <SwitchRow
            title="Auto SDR brightness (all games)"
            desc="Automatically sets your monitor's SDR brightness (DDC/CI or built-in panel) when any game launches and restores it on exit. Skipped in HDR; individual games can override in Properties."
            checked={!!ftr.autoBrightness}
            onChange={(on) => setVal("autoBrightness", on)}
          />
          {ftr.autoBrightness && (
            <SettingRow title="Default game SDR brightness" desc="Applied to every SDR game unless overridden in that game's Properties.">
              <div className="props-slider-ctl">
                <Glyph code="E706" size={14} style={{ opacity: 0.75, color: "var(--accentText)" }} />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={ftr.gameBrightness ?? 100}
                  style={{ "--pct": `${ftr.gameBrightness ?? 100}%` } as CSSProperties}
                  onChange={(e) => setVal("gameBrightness", Number(e.target.value))}
                />
                <span className="props-slider-val">{ftr.gameBrightness ?? 100}%</span>
              </div>
            </SettingRow>
          )}
          <SwitchRow title={t("xHwAccel")} desc={t("xHwAccelD")} checked={ftr.hardwareAccel} onChange={(on) => setVal("hardwareAccel", on)} />
          <SwitchRow title={t("xPauseInGame")} desc={t("xPauseInGameD")} checked={ftr.pauseInGame} onChange={(on) => setVal("pauseInGame", on)} />
          <SwitchRow title={t("xSaver")} desc={t("xSaverD")} checked={ftr.backgroundSaver} onChange={(on) => setVal("backgroundSaver", on)} />
          <SettingRow title={t("xTour")} desc={t("xTourD")}>
            <button className="btn" onClick={() => void runAct("startTour")}>{t("xTourBtn")}</button>
          </SettingRow>
        </div>
      </section>
    </div>
  );
}

function ControllerTab({ s }: { s: SettingsState }) {
  const c = s.controller;
  const dimPad = c.gamepadInput ? undefined : { opacity: 0.5 };
  const dimHome = c.homeButton ? undefined : { opacity: 0.5 };
  return (
    <div className="settings-stack">
      <section id="set-pad" className="settings-section">
        <h2 className="eyebrow">{t("xNavH")}</h2>
        <div className="settings-card-list">
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("xPadNav")}</div>
              <div className="settings-row-desc">{t("xPadNavD")}</div>
              {c.connected && <div className="settings-row-desc" style={{ opacity: 0.75 }}>{c.connected}</div>}
            </div>
            <Toggle checked={c.gamepadInput} onChange={(on) => setVal("gamepadInput", on)} />
          </div>
        </div>
      </section>

      <section id="set-map" className="settings-section">
        <h2 className="eyebrow">{t("xButtonsH")}</h2>
        <p className="settings-group-desc">{t("xButtonsD")}</p>
        <div className="settings-card-list">
          {c.buttons.map((b) => (
            <div key={b.action} style={dimPad}>
              <SettingRow title={b.name} desc={b.description}>
                <Combo
                  value={b.button}
                  options={c.choices.map((ch) => ({ value: ch.key, label: ch.label }))}
                  onChange={(v) => setVal("padButton", v, b.action)}
                />
              </SettingRow>
            </div>
          ))}
          <SettingRow title={t("xDefaultButtons")} desc={t("xDefaultButtonsD")}>
            <button className="btn" disabled={!c.buttonsChanged} onClick={() => void runAct("resetPad")}>{t("xResetButtons")}</button>
          </SettingRow>
        </div>
      </section>

      <section id="set-home" className="settings-section">
        <h2 className="eyebrow">{t("xHomeH")}</h2>
        <div className="settings-card-list">
          <SwitchRow title={t("xHomeBack")} desc={t("xHomeBackD")} checked={c.homeButton} onChange={(on) => setVal("homeButton", on)} />
          <div style={dimHome}>
            <SettingRow title={t("xPressHold")} desc={t("xPressHoldD")}>
              <Combo
                value={c.homeTrigger}
                options={[
                  { value: "Press", label: t("xPress") },
                  { value: "Hold", label: t("xHold") },
                ]}
                onChange={(v) => setVal("homeTrigger", v)}
              />
            </SettingRow>
          </div>
          <div style={dimHome}>
            <SettingRow title={t("xOpensOn")} desc={t("xOpensOnD")}>
              <Combo
                value={c.homeOpens}
                options={[
                  { value: "Game", label: t("xOpensGame") },
                  { value: "Library", label: t("xOpensLibrary") },
                  { value: "Last", label: t("xOpensLast") },
                ]}
                onChange={(v) => setVal("homeOpens", v)}
              />
            </SettingRow>
          </div>
          <div style={dimHome}>
            <SwitchRow title={t("xPressAgain")} desc={t("xPressAgainD")} checked={c.homeGoesBack} onChange={(on) => setVal("homeGoesBack", on)} />
          </div>
          <div style={dimHome}>
            <SwitchRow title={t("xPsDirect")} desc={t("xPsDirectD")} checked={c.homePlayStation} onChange={(on) => setVal("homePlayStation", on)} />
          </div>
          <div style={dimHome}>
            <SettingRow title={t("xGameBar")} desc={t("xGameBarD")}>
              <button className="btn" onClick={() => fire("hw.openUri", { uri: "ms-settings:gaming-gamebar" })}>{t("xGameBarBtn")}</button>
            </SettingRow>
          </div>
        </div>
      </section>
    </div>
  );
}

function AchievementsTab({
  s,
  previewGame,
  onPreviewGame,
  onOpenPresetPrompt,
  onOpenHistory,
}: {
  s: SettingsState;
  previewGame: string;
  onPreviewGame: (id: string) => void;
  onOpenPresetPrompt: () => void;
  onOpenHistory: () => void;
}) {
  const a = s.achievements;
  const src = a.sources;
  const tx = a.text;
  const [coloursLook, setColoursLook] = useState("Steam");
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // XAML: the colours row sets the picked look, or for "Match the game's store" the look picked beside it.
  const lookKey = a.look === "Auto" ? coloursLook : a.look;
  const own = a.lookColours?.[lookKey] ?? { back: "", text: "" };
  const lookName = (k: string) => LOOK_CHOICES.find(([key]) => key === k)?.[1]() ?? k;
  const accentUsed = a.look === "Hybrid" || a.look === "Minimal" || a.look === "Auto";
  const rarityUsed = a.look === "Hybrid" || a.look === "Steam" || a.look === "Gog" || a.look === "Epic" || a.look === "Auto";
  const usable = (on: boolean): CSSProperties => (on ? {} : { opacity: 0.4, pointerEvents: "none" });
  const dimOff: CSSProperties = a.popupsOn ? {} : { opacity: 0.5 };
  const fileDim: CSSProperties = a.soundMode === "File" ? {} : { opacity: 0.5 };
  const hasPreview = a.previewGames.length > 0;
  const tiers = a.tiers;
  return (
    <div className="settings-stack">
      <section id="set-ach-pop" className="settings-section">
        <h2 className="eyebrow">{t("aPopupsH")}</h2>
        <div className="settings-card-list">
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("aPopups")}</div>
              <div className="settings-row-desc">{t("aPopupsD")}</div>
            </div>
            <div className="settings-btn-row">
              <button className="btn" onClick={() => void runAct("testPopup")}>{t("aTryIt")}</button>
              <Toggle checked={a.popupsOn} onChange={(on) => setVal("popupsOn", on)} />
            </div>
          </div>
          <div className="settings-row column">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("aPreview")}</div>
              <div className="settings-row-desc">{t("aPreviewD")}</div>
            </div>
            <div className="settings-btn-row" style={{ justifyContent: "flex-start" }}>
              <Combo
                style={{ minWidth: 220, maxWidth: "min(360px, 100%)" }}
                disabled={!hasPreview}
                value={previewGame}
                options={!hasPreview ? [{ value: "", label: t("aNoPreviewGame") }] : a.previewGames.map((g) => ({ value: g.id, label: g.title }))}
                onChange={onPreviewGame}
              />
              <button className="btn" disabled={!hasPreview} onClick={() => void runAct("previewGame", previewGame)}>{t("aShow")}</button>
              <button className="btn" disabled={!hasPreview} title={t("aPlatinumTip")} onClick={() => void runAct("previewPlatinum", previewGame)}>
                <span className="row" style={{ gap: 7 }}><PlatinumTrophy size={14} />{t("aPlatinum")}</span>
              </button>
              <button className="btn" disabled={!hasPreview} title={t("aProgressTip")} onClick={() => void runAct("previewProgress", previewGame)}>
                <span className="row" style={{ gap: 7 }}><Glyph code="F16A" size={14} />{t("aProgress")}</span>
              </button>
            </div>
          </div>
          <div className="settings-row" style={dimOff}>
            <div className="settings-row-text">
              <div className="settings-row-title">{t("aLook")}</div>
              <div className="settings-row-desc">{t("aLookD")}</div>
            </div>
            <Combo
              value={a.look}
              options={LOOK_CHOICES.map(([k, lbl]) => ({ value: k, label: lbl() }))}
              onChange={(v) => setVal("popupLook", v)}
            />
          </div>
          <div className="settings-row column ach-options" style={{ ...dimOff, marginTop: 4 }}>
            <div className="ach-opt">
              <div className="settings-row-title">{t("aPosition")}</div>
              <Combo
                value={a.corner}
                options={CORNER_CHOICES.map(([k, lbl]) => ({ value: k, label: lbl() }))}
                onChange={(v) => setVal("popupCorner", v)}
              />
            </div>
            {a.corner === "Custom" && (
              <div className="ach-place">
                <div className="row" style={{ gap: 16, justifyContent: "space-between" }}>
                  <div className="settings-row-desc">{t("aPlaceD")}</div>
                  <button className="btn accent" onClick={() => void runAct("placePopup")}>{t("aPlace")}</button>
                </div>
                <div className="ach-place-sliders">
                  <span className="settings-row-desc">{t("aAcross")}</span>
                  <input type="range" min={0} max={100} step={0.5} style={{ "--pct": `${a.placeX}%` } as CSSProperties} value={a.placeX} onChange={(e) => setVal("popupPlaceX", Number(e.target.value))} />
                  <span>{fmt1(a.placeX)}%</span>
                  <span className="settings-row-desc">{t("aDown")}</span>
                  <input type="range" min={0} max={100} step={0.5} style={{ "--pct": `${a.placeY}%` } as CSSProperties} value={a.placeY} onChange={(e) => setVal("popupPlaceY", Number(e.target.value))} />
                  <span>{fmt1(a.placeY)}%</span>
                </div>
              </div>
            )}
            <div className="ach-opt">
              <div className="settings-row-title">{t("aScreen")}</div>
              <Combo
                value={a.screen}
                options={[
                  { value: "Game", label: t("aScreenGame") },
                  { value: "Primary", label: t("aScreenMain") },
                ]}
                onChange={(v) => setVal("popupScreen", v)}
              />
            </div>
            <div className="ach-opt">
              <div className="settings-row-title">{t("aSize")}</div>
              <Combo
                value={a.size}
                options={[
                  { value: "Normal", label: t("aSizeNormal") },
                  { value: "Large", label: t("aSizeLarge") },
                ]}
                onChange={(v) => setVal("popupSize", v)}
              />
            </div>
            <div className="ach-opt">
              <div style={usable(accentUsed)}>
                <div className="settings-row-title">{t("aColour")}</div>
                <div className="settings-row-desc">{t("aColourHint")}</div>
              </div>
              <div className="settings-btn-row" style={usable(accentUsed)}>
                {a.style === "Custom" && (
                  <label className="btn swatch-btn" title={t("aPickColour")}>
                    <i style={{ background: normHex(a.customColor) }} />
                    <input type="color" value={normHex(a.customColor)} onChange={(e) => setVal("popupCustomColor", e.target.value)} />
                  </label>
                )}
                <Combo
                  value={a.style}
                  options={[
                    { value: "Accent", label: t("aStyleAccent") },
                    { value: "Gold", label: t("aStyleGold") },
                    { value: "Steam", label: t("aStyleSteam") },
                    { value: "Custom", label: t("aStyleMine") },
                  ]}
                  onChange={(v) => setVal("popupStyle", v)}
                />
              </div>
            </div>
            <div className="ach-opt">
              <div>
                <div className="settings-row-title">{t("aBackground")}</div>
                <div className="settings-row-desc">{f("aOfLook", lookName(lookKey))}</div>
              </div>
              <div className="settings-btn-row">
                {a.look === "Auto" && (
                  <Combo
                    style={{ minWidth: 150 }}
                    title={t("aWhichLook")}
                    value={coloursLook}
                    options={COLOURS_LOOK_CHOICES.map(([k, lbl]) => ({ value: k, label: lbl() }))}
                    onChange={setColoursLook}
                  />
                )}
                <button className="btn" disabled={!own.back} onClick={() => setVal("popupLookBack", "", lookKey)}>{t("aAutomatic")}</button>
                <label className="btn swatch-btn" title={t("aPickBack")}>
                  <i style={{ background: own.back ? normHex(own.back) : "#202020", opacity: own.back ? 1 : 0.35 }} />
                  <input type="color" value={own.back ? normHex(own.back) : "#202020"} onChange={(e) => setVal("popupLookBack", e.target.value, lookKey)} />
                </label>
              </div>
            </div>
            <div className="ach-opt">
              <div className="settings-row-title">{t("aText")}</div>
              <div className="settings-btn-row">
                <button className="btn" disabled={!own.text} onClick={() => setVal("popupLookText", "", lookKey)}>{t("aAutomatic")}</button>
                <label className="btn swatch-btn" title={t("aPickText")}>
                  <i style={{ background: own.text ? normHex(own.text) : "#ffffff", opacity: own.text ? 1 : 0.35 }} />
                  <input type="color" value={own.text ? normHex(own.text) : "#ffffff"} onChange={(e) => setVal("popupLookText", e.target.value, lookKey)} />
                </label>
              </div>
            </div>
            <div className="ach-opt">
              <div className="settings-row-title">{t("aOpacity")}</div>
              <div className="settings-slider-wrap">
                <input type="range" style={{ width: 150, "--pct": `${((a.opacity - 60) / 40) * 100}%` } as CSSProperties} min={60} max={100} step={1} value={a.opacity} onChange={(e) => setVal("popupOpacity", Number(e.target.value))} />
                <span className="settings-slider-val">{a.opacity}%</span>
              </div>
            </div>
            <div className="ach-opt">
              <div className="settings-row-title">{t("aSeconds")}</div>
              <div className="settings-slider-wrap">
                <input type="range" style={{ width: 150, "--pct": `${((a.seconds - 2) / 13) * 100}%` } as CSSProperties} min={2} max={15} step={0.5} value={a.seconds} onChange={(e) => setVal("popupSeconds", Number(e.target.value))} />
                <span className="settings-slider-val">{fmt1(a.seconds)} s</span>
              </div>
            </div>
            <div className="ach-opt">
              <div style={usable(rarityUsed)}>
                <div className="settings-row-title">{t("aRarity")}</div>
                <div className="settings-row-desc">{t("aRarityHint")}</div>
              </div>
              <div style={usable(rarityUsed)}>
                <Toggle checked={a.showRarity} onChange={(on) => setVal("popupRarity", on)} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="set-ach-sound" className="settings-section" style={{ marginTop: 12 }}>
        <h2 className="eyebrow">{t("aSoundsH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("aSound")} desc={t("aSoundD")}>
            <Combo
              value={a.soundMode}
              options={[
                { value: "Windows", label: t("aSoundWindows") },
                { value: "File", label: t("aSoundFile") },
                { value: "None", label: t("aSoundNone") },
              ]}
              onChange={(v) => setVal("soundMode", v)}
            />
          </SettingRow>
          <SettingRow title={t("aVolume")} desc={t("aVolumeD")}>
            <div className="settings-slider-wrap">
              <input
                type="range"
                style={{ width: 150, "--pct": `${a.soundVolume}%` } as CSSProperties}
                min={0}
                max={100}
                value={a.soundVolume}
                onChange={(e) => setVal("soundVolume", Number(e.target.value))}
                onPointerUp={() => void runAct("playWav", "")}
              />
              <span className="settings-slider-val">{a.soundVolume}%</span>
            </div>
          </SettingRow>
        </div>
        <h2 id="set-ach-mine" className="eyebrow">{t("aMySoundsH")}</h2>
        <p className="settings-group-desc">{t("aMySoundsD")}</p>
        <div className="settings-card-list">
          <div className="settings-row" style={fileDim}>
            <div className="settings-row-text">
              <div className="settings-row-title">{t("aPreset")}</div>
              <div className="settings-row-desc">{t("aPresetD")}</div>
            </div>
            <div className="settings-btn-row">
              <Combo
                style={{ minWidth: 180 }}
                value={a.matchedPreset ?? ""}
                options={[
                  { value: "", label: t("aNoPreset") },
                  ...a.soundPresets.map((p) => ({ value: p, label: p })),
                ]}
                onChange={(v) => {
                  if (v) setVal("soundPreset", v);
                }}
              />
              <button className="btn" disabled={!a.canSavePreset} onClick={onOpenPresetPrompt}>{t("aSaveAs")}</button>
              <button className="btn" title={t("aLoadFolderTip")} onClick={() => void runAct("loadSoundFolder")}>{t("aLoadFolder")}</button>
              <button className="btn icon-btn" disabled={!a.matchedPreset} title={t("aDeletePresetTip")} onClick={() => void runAct("deleteSoundPreset", a.matchedPreset ?? "")}>
                <Glyph code="E74D" size={13} />
              </button>
            </div>
          </div>
          {tiers.map((tr) => {
            const unset = tr.tier === "All" ? t("aUnsetAll") : t("aUnsetTier");
            const line = !tr.hasFile ? unset : tr.missing ? f("aGone", tr.file) : tr.file;
            return (
              <div key={tr.tier} className="settings-row" style={fileDim}>
                <div className="settings-row-text">
                  <div className="settings-row-title">{tr.name}</div>
                  <div className="settings-row-desc">{tr.description}</div>
                  <div className="settings-row-desc ellipsis" style={{ opacity: tr.hasFile && !tr.missing ? 1 : 0.7 }}>{line}</div>
                </div>
                <div className="settings-btn-row">
                  <button className="btn icon-btn" title={t("aPlay")} onClick={() => void runAct("playWav", tr.tier)}>
                    <Glyph code="E768" size={13} />
                  </button>
                  <button className="btn" onClick={() => void runAct("pickWav", tr.tier)}>{t("aPickWav")}</button>
                  <button className="btn icon-btn" disabled={!tr.hasFile} title={t("aRemove")} onClick={() => void runAct("clearWav", tr.tier)}>
                    <Glyph code="E711" size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section id="set-ach-src" className="settings-section">
        <h2 className="eyebrow">{t("aSourcesH")}</h2>
        <div className="ach-tiles-wrap"><div className="ach-tiles">
          <SourceTile store="Steam" name={t("aSteam")} desc={tx.steam} on={src.steam} onChange={(on) => setVal("achSource", on, "steam")} />
          <SourceTile name={t("aLocal")} desc={tx.local} on={src.local} onChange={(on) => setVal("achSource", on, "local")} />
          <SourceTile store="Xbox" name={t("aXbox")} desc={tx.xbox} on={src.xbox} onChange={(on) => setVal("achSource", on, "xbox")} />
          <SourceTile store="Gog" name={t("aGog")} desc={tx.gog} on={src.gog} onChange={(on) => setVal("achSource", on, "gog")} />
          <SourceTile store="Epic" name={t("aEpic")} desc={tx.epic} on={src.epic} onChange={(on) => setVal("achSource", on, "epic")} />
        </div></div>
        <div className="settings-card-list" style={{ marginTop: 4 }}>
          {src.epic && src.epicSignedIn && (
            <SettingRow title={t("aEpicCheck")} desc={tx.epicCheck}>
              <button className="btn" onClick={() => void runAct("epicCheck")}>{t("aConfirmEpic")}</button>
            </SettingRow>
          )}
          <div className="settings-row" style={src.local ? {} : { opacity: 0.5 }}>
            <div className="settings-row-text">
              <div className="settings-row-title">{t("aFolders")}</div>
              <div className="settings-row-desc">{tx.folders}</div>
              {foldersOpen && (
                <div className="ach-folders">
                  {src.localFolders.map((lf) => (
                    <div key={lf.path} className="ach-folder">
                      <span className="settings-row-desc ellipsis" title={lf.path} style={{ opacity: lf.exists ? 1 : 0.6 }}>
                        {lf.path + (lf.mine ? "  ·  " + t("aAddedByYou") : "") + (lf.exists ? "" : "  ·  " + t("aNotFound"))}
                      </span>
                      <button className="btn ghost icon-btn" disabled={!lf.exists} title={t("aOpen")} onClick={() => void runAct("openFile", lf.path)}>
                        <Glyph code="E838" size={11} />
                      </button>
                      {lf.mine && (
                        <button className="btn ghost icon-btn" title={t("aRemove")} onClick={() => void runAct("removeLocalFolder", lf.path)}>
                          <Glyph code="E711" size={11} />
                        </button>
                      )}
                    </div>
                  ))}
                  {tx.foldersMore && <div className="settings-row-desc" style={{ opacity: 0.7, marginTop: 4 }}>{tx.foldersMore}</div>}
                </div>
              )}
            </div>
            <div className="settings-btn-row">
              <button className="btn" onClick={() => setFoldersOpen(!foldersOpen)}>
                {foldersOpen ? t("aHide") : f("aShowAll", src.localFolders.length)}
              </button>
              <button
                className="btn"
                onClick={async () => {
                  await runAct("addLocalFolder");
                  setFoldersOpen(true);
                }}
              >
                {t("aAddFolder")}
              </button>
            </div>
          </div>
          {src.xbox && src.xboxSignedIn && (
            <SettingRow title={t("aXboxPopups")} desc={t("aXboxPopupsD")}>
              <Toggle checked={src.xboxLivePopups} onChange={(on) => setVal("achSource", on, "xboxLive")} />
            </SettingRow>
          )}
          {src.xbox && (
            <SettingRow title={t("aMsAccount")} desc={tx.xboxWho}>
              {src.xboxSignedIn ? (
                <button className="btn" onClick={() => void runAct("xboxSignOut")}>{t("aSignOut")}</button>
              ) : (
                <button className="btn accent" onClick={() => void runAct("xboxSignIn")}>{t("aSignIn")}</button>
              )}
            </SettingRow>
          )}
        </div>
      </section>

      <section id="set-ach-ext" className="settings-section">
        <h2 className="eyebrow">{t("aOnUnlockH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("aScreenshot")} desc={tx.screenshot}>
            <Toggle checked={a.extras.screenshot} onChange={(on) => setVal("achScreenshot", on)} />
          </SettingRow>
          {a.extras.screenshot && (
            <>
              <SettingRow title={t("aWithPopup")} desc={t("aWithPopupD")}>
                <Toggle checked={a.extras.screenshotWithPopup} onChange={(on) => setVal("achScreenshotPopup", on)} />
              </SettingRow>
              <SettingRow title={t("aShotFolder")} desc={a.extras.screenshotDir}>
                <div className="settings-btn-row">
                  <button className="btn" onClick={() => void runAct("openScreenshots")}>{t("aOpen")}</button>
                  <button className="btn" onClick={() => void runAct("pickScreenshotDir")}>{t("aChange")}</button>
                  <button className="btn" disabled={!a.extras.screenshotCustom} onClick={() => void runAct("resetScreenshotDir")}>{t("aDefault")}</button>
                </div>
              </SettingRow>
            </>
          )}
          <SettingRow title={t("aProgressPopups")} desc={t("aProgressPopupsD")}>
            <div className="settings-btn-row">
              <Combo
                style={{ minWidth: 120 }}
                disabled={!a.extras.progressOn}
                value={a.extras.progressStep}
                options={[10, 25, 50].map((n) => ({ value: n, label: f("aEvery", n) }))}
                onChange={(v) => setVal("achProgressStep", Number(v))}
              />
              <Toggle checked={a.extras.progressOn} onChange={(on) => setVal("achProgressOn", on)} />
            </div>
          </SettingRow>
          <SettingRow title={t("aRumble")} desc={t("aRumbleD")}>
            <div className="settings-btn-row">
              <button className="btn" onClick={() => void runAct("tryRumble")}>{t("aTry")}</button>
              <Toggle checked={a.extras.rumble} onChange={(on) => setVal("achRumble", on)} />
            </div>
          </SettingRow>
        </div>
        <h2 id="set-ach-hist" className="eyebrow">{t("aHistoryH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("aHistory")} desc={tx.history}>
            <div className="settings-btn-row">
              <button className="btn" disabled={a.extras.historyCount === 0} onClick={onOpenHistory}>{t("aShow")}</button>
              <button className="btn" disabled={a.extras.historyCount === 0} onClick={() => void runAct("exportHistory")}>{t("aExport")}</button>
              <button className="btn" disabled={a.extras.historyCount === 0} onClick={() => setConfirmClear(true)}>{t("aClear")}</button>
              <Toggle checked={a.extras.historyOn} onChange={(on) => setVal("achHistoryOn", on)} />
            </div>
          </SettingRow>
        </div>
      </section>
      {confirmClear && (
        <Modal title={t("aClearTitle")} onClose={() => setConfirmClear(false)}>
          <p className="settings-row-desc" style={{ margin: "4px 0 16px" }}>{f("aClearD", a.extras.historyCount)}</p>
          <div className="modal-actions">
            <button
              className="btn accent"
              onClick={() => {
                setConfirmClear(false);
                void runAct("clearHistory");
              }}
            >
              {t("aClear")}
            </button>
            <button className="btn" onClick={() => setConfirmClear(false)}>{t("aCancel")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** SettingsPage.Sentence: "GAME UPDATES" → "Game updates". */
const sentence = (caps: string) => (caps.length < 2 ? caps : caps[0] + caps.slice(1).toLocaleLowerCase());

const fmt1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** AchievementExtrasView.Tile: the store's logo (the trophy for local files), name, where it reads from, its switch. */
function SourceTile({ store, name, desc, on, onChange }: { store?: string; name: string; desc: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="settings-row ach-src-tile" style={on ? {} : { opacity: 0.75 }}>
      {store ? (
        <StoreTile store={store} size={28} />
      ) : (
        <span className="ach-tile-trophy"><TrophyGlyph size={15} /></span>
      )}
      <div className="settings-row-text">
        <div className="settings-row-title">{name}</div>
        <div className="settings-row-desc">{desc}</div>
      </div>
      <Toggle checked={on} onChange={onChange} on="" off="" />
    </div>
  );
}

function NotificationsTab({ s }: { s: SettingsState }) {
  const n = s.notifications;
  const kept = n.inboxCount === 0 ? t("xKeptNone") : n.inboxCount === 1 ? t("xKeptOne") : f("xKeptMany", n.inboxCount);
  return (
    <div className="settings-stack">
      <section id="set-bell" className="settings-section">
        <h2 className="eyebrow">{t("xNListH")}</h2>
        <div className="settings-card-list">
          <SwitchRow title={t("xBell")} desc={t("xBellD")} checked={n.showBell} onChange={(on) => setVal("showBell", on)} on="" off="" />
          <SettingRow title={t("xKeep")} desc={t("xKeepD")}>
            <Combo
              style={{ minWidth: 150 }}
              value={n.keepDays}
              options={KEEP_DAYS_CHOICES.map((d) => ({ value: d, label: d === 0 ? t("xUntilClear") : f("daysFmt", d) }))}
              onChange={(v) => setVal("inboxKeepDays", Number(v))}
            />
          </SettingRow>
          <SettingRow title={t("xKept")} desc={kept}>
            <button className="btn" disabled={n.inboxCount === 0} onClick={() => void runAct("clearInbox")}>{t("xClearList")}</button>
          </SettingRow>
        </div>
      </section>

      <section id="set-follow" className="settings-section">
        <h2 className="eyebrow">{t("xHearH")}</h2>
        <p className="settings-group-desc">{t("xHearD")}</p>
        <div className="settings-card-list">
          <NotifySourceRow
            glyph="E740"
            tint="#9A7CFF"
            title={t("xOptiUpd")}
            desc={n.optiFollowText}
            inbox={n.optiInbox}
            popup={n.optiPopup}
            onInbox={(on) => setVal("inboxSource", on, "opti")}
            onPopup={(on) => setVal("popupSource", on, "opti")}
            extra={n.optiFollowCount > 0 ? <button className="link" onClick={() => void runAct("stopOptiFollow")}>{t("xStopFollow")}</button> : undefined}
          />
          <NotifySourceRow
            glyph="EA86"
            tint="#F07F2A"
            title={t("xModsUpd")}
            desc={n.modsFollowText ?? ""}
            inbox={n.modsInbox ?? true}
            popup={n.modsPopup ?? true}
            onInbox={(on) => setVal("inboxSource", on, "mods")}
            onPopup={(on) => setVal("popupSource", on, "mods")}
            extra={(n.modsFollowCount ?? 0) > 0 ? <button className="link" onClick={() => void runAct("stopModsFollow")}>{t("xStopFollow")}</button> : undefined}
          />
          <NotifySourceRow
            glyph="E8B9"
            tint="#4FD6B0"
            title={t("xUltraUpd")}
            desc={t("xUltraUpdD")}
            inbox={n.ultraInbox}
            popup={n.ultraPopup}
            onInbox={(on) => setVal("inboxSource", on, "ultra")}
            onPopup={(on) => setVal("popupSource", on, "ultra")}
          />
          <NotifySourceRow
            glyph="E896"
            tint="#5FA8FF"
            title={t("xAppUpd")}
            desc={t("xAppUpdD")}
            inbox={n.appInbox}
            popup={n.appPopup}
            onInbox={(on) => setVal("inboxSource", on, "app")}
            onPopup={(on) => setVal("popupSource", on, "app")}
          />
        </div>
      </section>

      <section id="set-quiet" className="settings-section">
        <h2 className="eyebrow">{t("xPlayH")}</h2>
        <div className="settings-card-list">
          <SwitchRow title={t("xQuiet")} desc={t("xQuietD")} checked={n.quietWhilePlaying} onChange={(on) => setVal("quietWhilePlaying", on)} on="" off="" />
        </div>
      </section>
    </div>
  );
}

/** A source of notifications (NotificationSettingsView.Checks): its 32px feature icon tile, text, and two check boxes. */
function NotifySourceRow({
  glyph,
  tint,
  title,
  desc,
  inbox,
  popup,
  onInbox,
  onPopup,
  extra,
}: {
  glyph: string;
  tint: string;
  title: string;
  desc: string;
  inbox: boolean;
  popup: boolean;
  onInbox: (on: boolean) => void;
  onPopup: (on: boolean) => void;
  extra?: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
        <Glyph code={glyph} size={18} style={{ color: tint, flex: "none" }} />
        <div className="settings-row-text">
          <div className="settings-row-title">{title}</div>
          <div className="settings-row-desc">{desc}</div>
        </div>
      </div>
      <div className="settings-btn-row" style={{ gap: 14 }}>
        {extra}
        <label className="check"><input type="checkbox" checked={inbox} onChange={(e) => onInbox(e.target.checked)} /><span>{t("xInApp")}</span></label>
        <label className="check"><input type="checkbox" checked={popup} onChange={(e) => onPopup(e.target.checked)} /><span>{t("xWinPopup")}</span></label>
      </div>
    </div>
  );
}

function CloudTab({
  s,
  busy,
  syncText,
  onSyncAll,
}: {
  s: SettingsState;
  busy: boolean;
  syncText: string | null;
  onSyncAll: () => void;
}) {
  const c = s.cloud;
  const [keep, setKeep] = useState(String(c.keepVersions));
  useEffect(() => setKeep(String(c.keepVersions)), [c.keepVersions]);
  const inUse = <span className="pill" style={{ background: "color-mix(in srgb, var(--good) 25%, transparent)", color: "var(--text)" }}>{t("cInUse")}</span>;
  // Use adds the provider to the ones in use, Stop using takes it out: several can be on at once.
  const sw = (id: string, on: boolean) => (
    <button className={"btn" + (on ? "" : " accent")} style={{ minWidth: 96 }} onClick={() => setVal("cloudUse", !on, id)}>
      {on ? t("cStopUsing") : t("cUse")}
    </button>
  );
  const title = (glyph: string, name: string, used: boolean) => (
    <div className="row" style={{ gap: 8 }}>
      <Glyph code={glyph} size={16} />
      <span className="settings-row-title">{name}</span>
      {used && inUse}
    </div>
  );
  const keepNum = (v: number) => {
    const n = Math.max(1, Math.min(30, Math.round(v)));
    setKeep(String(n));
    setVal("cloudKeep", n);
  };
  return (
    <div className="settings-stack">
      <section id="set-cloud-on" className="settings-section">
        <h2 className="eyebrow">{t("cCloudH")}</h2>
        <div className="settings-card-list">
          <SettingRow title={t("cSync")} desc={t("cSyncD")}>
            <Toggle checked={c.enabled} onChange={(on) => setVal("cloudEnabled", on)} on="" off="" />
          </SettingRow>
        </div>
      </section>
      {c.enabled && (
        <>
          <section id="set-cloud-prov" className="settings-section">
            <h2 className="eyebrow">{t("cWhereH")}</h2>
            <div className="settings-card-list">
              <div className="settings-row compact">
                <div className="settings-row-text">
                  {title("E753", "OneDrive", c.oneDriveUse && !!c.oneDriveFolder)}
                  <div className="settings-row-desc">{c.oneDriveText}</div>
                </div>
                <div className="settings-btn-row">
                  {!c.oneDriveFolder ? (
                    <>
                      <button className="btn" style={{ minWidth: 96 }} onClick={() => void runAct("oneDriveSetup")}>{t("cSetUpOd")}</button>
                      <button className="btn" style={{ minWidth: 96 }} onClick={() => void runAct("refresh")}>{t("cCheckAgain")}</button>
                    </>
                  ) : (
                    <>
                      {c.oneDriveUse && <button className="btn" style={{ minWidth: 96 }} onClick={() => void runAct("openCloudFolder")}>{t("cOpenFolder")}</button>}
                      {sw("onedrive", c.oneDriveUse)}
                    </>
                  )}
                </div>
              </div>
              <div className="settings-row compact">
                <div className="settings-row-text">
                  {title("E785", "MEGA", c.megaUse && c.megaSignedIn)}
                  <div className="settings-row-desc">{c.megaText}</div>
                </div>
                <div className="settings-btn-row">
                  {c.megaSignedIn ? (
                    <>
                      {sw("mega", c.megaUse)}
                      <button className="btn" style={{ minWidth: 96 }} onClick={() => void runAct("megaSignOut")}>{t("aSignOut")}</button>
                    </>
                  ) : (
                    <button className="btn accent" style={{ minWidth: 96 }} onClick={() => void runAct("megaSignIn")}>{t("cSignIn")}</button>
                  )}
                </div>
              </div>
              <div className="settings-row compact">
                <div className="settings-row-text">
                  {title("E8B7", t("cFolder"), c.folderUse)}
                  <div className="settings-row-desc ellipsis">{c.folderPath ?? t("cFolderD")}</div>
                </div>
                <div className="settings-btn-row">
                  {c.folderPath && c.folderExists && sw("folder", c.folderUse)}
                  <button className="btn" style={{ minWidth: 96 }} onClick={() => void runAct("pickCloudFolder")}>{t("cChoose")}</button>
                  {c.folderPath && (
                    <button className="btn" style={{ minWidth: 96 }} title={t("cRemoveTip")} onClick={() => void runAct("removeCloudFolder")}>{t("aRemove")}</button>
                  )}
                </div>
              </div>
            </div>
          </section>
          <section id="set-cloud-ver" className="settings-section">
            <h2 className="eyebrow">{t("cCopiesH")}</h2>
            <div className="settings-card-list">
              <SettingRow title={t("cKeep")} desc={t("cKeepD")}>
                <span className="numbox">
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={keep}
                    onChange={(e) => setKeep(e.target.value)}
                    onBlur={() => keepNum(Number(keep) || c.keepVersions)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") keepNum(Number(keep) || c.keepVersions);
                    }}
                  />
                  <button className="btn ghost icon-btn" onClick={() => keepNum(c.keepVersions + 1)}><Glyph code="E70E" size={10} /></button>
                  <button className="btn ghost icon-btn" onClick={() => keepNum(c.keepVersions - 1)}><Glyph code="E70D" size={10} /></button>
                </span>
              </SettingRow>
              <SettingRow title={t("cSyncAll")} desc={c.syncState ?? syncText ?? t("cSyncAllD")}>
                <button className="btn" style={{ minWidth: 96 }} disabled={!c.canSyncAll || busy} onClick={onSyncAll}>{t("cSyncAllBtn")}</button>
              </SettingRow>
              <SettingRow title={t("cConfig")} desc={c.configText}>
                <Toggle checked={c.syncConfig} onChange={(on) => setVal("cloudSyncConfig", on)} on="" off="" />
              </SettingRow>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function StorageTab({
  s,
  busy,
  updatesText,
  onCheckUpdates,
}: {
  s: SettingsState;
  busy: boolean;
  updatesText: string | null;
  onCheckUpdates: () => void;
}) {
  const st = s.storage;
  const [armedOld, setArmedOld] = useState(false);
  const [askDelete, setAskDelete] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; original: string; value: string } | null>(null);
  const chipColour: Record<string, string> = { Nightly: "#D2992255", Custom: "#9A5CFF55", Fork: "#229AD255" };
  return (
    <div className="settings-stack">
      <section id="set-sto-upd" className="settings-section">
        <h2 className="eyebrow">{t("sUpdatesH")}</h2>
        <div className="settings-card-list">
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("sKeepUp")}</div>
              <div className="settings-row-desc">{t("sKeepUpD")}</div>
              {(busy || updatesText) && <div className="settings-row-desc">{busy ? t("sChecking") : updatesText}</div>}
            </div>
            <div className="settings-btn-row">
              <button className="btn" disabled={busy} onClick={onCheckUpdates}>{t("sCheckNow")}</button>
              <Toggle checked={st.autoUpdateGames} onChange={(on) => setVal("autoUpdateGames", on)} />
            </div>
          </div>
          <SettingRow title={t("sShortcut")} desc={t("sShortcutD")}>
            <Toggle checked={st.shortcutOnInstall} onChange={(on) => setVal("shortcutOnInstall", on)} />
          </SettingRow>
          <SettingRow title={t("sByLauncher")} desc={t("sByLauncherD")}>
            <button className="btn" onClick={() => void runAct("storeUpdates")}>{t("sStoreUpdates")}</button>
          </SettingRow>
        </div>
      </section>

      <section id="set-sto-data" className="settings-section">
        <h2 className="eyebrow">{t("sDataH")}</h2>
        <div className="settings-card-list">
          <div className="settings-row column">
            <div className="row" style={{ gap: 16, justifyContent: "space-between" }}>
              <div className="settings-row-text">
                <div className="settings-row-title">{t("sSaved")}</div>
                <div className="settings-row-desc">{st.cacheText}</div>
              </div>
              <button className="btn" onClick={() => void runAct("clearOptiCache")}>{t("sDeleteAll")}</button>
            </div>
            <div className="settings-row-desc">{st.savedVersionsSummary}</div>
            {st.oldNightliesCount > 0 && (
              <div className="saved-clean">
                <span className="settings-row-desc">{st.oldNightliesText}</span>
                <button
                  className={"btn" + (armedOld ? " accent" : "")}
                  onClick={() => {
                    if (!armedOld) setArmedOld(true);
                    else {
                      setArmedOld(false);
                      void runAct("deleteOldNightlies");
                    }
                  }}
                >
                  {armedOld ? st.oldNightliesButton : t("sRemoveThem")}
                </button>
              </div>
            )}
            {st.savedVersions.map((v) => {
              const key = `${v.channel}|${v.id}|${v.fileName}`;
              return (
                <div key={key} className="saved-row" title={v.path}>
                  <span className="saved-chip" style={{ background: chipColour[v.kind] ?? "#2EA04355" }}>{v.channel.toUpperCase()}</span>
                  <div className="settings-row-text">
                    <div className="settings-row-title ellipsis">{v.name}</div>
                    <div className="settings-row-desc ellipsis">{v.line}</div>
                  </div>
                  <button className="btn ghost icon-btn" title={t("sRenameTip")} onClick={() => setRenaming({ path: v.path, original: v.original, value: v.renamed ? v.name : "" })}>
                    <Glyph code="E8AC" size={12} />
                  </button>
                  <span style={{ position: "relative" }}>
                    <button className="btn ghost icon-btn" title={f("sDeleteTip", v.renamed ? `${v.name} (${v.original})` : v.original)} onClick={() => setAskDelete(askDelete === key ? null : key)}>
                      <Glyph code="E74D" size={12} />
                    </button>
                    {askDelete === key && (
                      <FlyConfirm text={v.deleteText} button={v.deleteButton} onClose={() => setAskDelete(null)} onConfirm={() => void runAct("deleteVersion", key)} />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("sPageCache")}</div>
              <div className="settings-row-desc">{t("sPageCacheD")}</div>
              <div className="settings-row-desc">{st.pageCacheText}</div>
            </div>
            <div className="settings-btn-row">
              <Combo
                style={{ minWidth: 110 }}
                value={st.cacheBudgetGb}
                options={st.budgetChoices.map((gb) => ({ value: gb, label: `${gb} GB` }))}
                onChange={(v) => setVal("cacheBudgetGb", Number(v))}
              />
              <button className="btn" onClick={() => void runAct("emptyPageCache")}>{t("sEmpty")}</button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("sBuilds")}</div>
              <div className="settings-row-desc selectable">{st.customBuildsDir}</div>
              <div className="settings-row-desc">{st.customBuildsText}</div>
            </div>
            <div className="settings-btn-row">
              {!st.customBuildsIsDefault && <button className="btn" onClick={() => void runAct("resetBuildsDir")}>{t("aDefault")}</button>}
              <button className="btn" onClick={() => void runAct("changeBuildsDir")}>{t("aChange")}</button>
              <button className="btn" onClick={() => void runAct("openFolder", "builds")}>{t("aOpen")}</button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">{t("sData")}</div>
              <div className="settings-row-desc selectable">{st.dataRoot}</div>
            </div>
            <div className="settings-btn-row">
              <button className="btn" onClick={() => void runAct("openFolder", "logs")}>{t("sOpenLogs")}</button>
              <button className="btn" onClick={() => void runAct("openFolder", "data")}>{t("cOpenFolder")}</button>
            </div>
          </div>
        </div>
      </section>
      {renaming && (
        <Modal title={t("sRenameTitle")} onClose={() => setRenaming(null)}>
          <input
            className="text-input"
            autoFocus
            maxLength={80}
            placeholder={renaming.original}
            value={renaming.value}
            onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
            style={{ width: "100%", minWidth: 320 }}
          />
          <p className="settings-row-desc" style={{ margin: "8px 0 16px" }}>{f("sRenameD", renaming.original)}</p>
          <div className="modal-actions">
            <button
              className="btn accent"
              onClick={() => {
                void runAct("renameVersion", renaming.path + "\n" + renaming.value);
                setRenaming(null);
              }}
            >
              {t("aSave")}
            </button>
            <button className="btn" onClick={() => setRenaming(null)}>{t("aCancel")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AboutTab({ s }: { s: SettingsState }) {
  const ab = s.about;
  return (
    <div className="settings-stack" id="set-about">
      <div className="settings-card-list">
        <div className="settings-row">
          <div className="settings-row-text">
            <div className="settings-row-title" style={{ fontWeight: 600 }}>{t("abMadeBy")}</div>
            <div className="settings-row-desc">{t("abMadeByD")}</div>
          </div>
          <div className="settings-btn-row">
            <button className="btn accent" style={{ padding: "7px 14px" }} title="ko-fi.com/lorenzoky" onClick={() => void runAct("openUri", "https://ko-fi.com/lorenzoky")}>
              <span className="row" style={{ gap: 8 }}><Glyph code="EB51" size={14} />{t("abKofi")}</span>
            </button>
            <button className="btn" style={{ padding: "7px 14px" }} title="github.com/LorenzoKy" onClick={() => void runAct("openUri", "https://github.com/LorenzoKy")}>
              <span className="row" style={{ gap: 8 }}><Glyph code="E943" size={14} />GitHub</span>
            </button>
          </div>
        </div>
        <SettingRow title={t("abReport")} desc={t("abReportD")}>
          <button className="btn" style={{ minWidth: 140 }} onClick={() => void runAct("reportBug")}>
            <span className="row" style={{ gap: 8 }}><Glyph code="EBE8" size={14} />{t("abReportBtn")}</span>
          </button>
        </SettingRow>
        <SettingRow title={t("abUpdates")} desc={ab.updateStatus}>
          <div className="settings-btn-row" style={{ gap: 12 }}>
            <Toggle checked={ab.checkAppUpdates} onChange={(on) => setVal("checkAppUpdates", on)} on={t("abCheckAtStart")} off={t("abCheckAtStart")} />
            <button className="btn" style={{ minWidth: 140 }} onClick={() => void runAct("checkAppUpdates")}>{t("abCheckUpdates")}</button>
          </div>
        </SettingRow>
        <div className="settings-row">
          <div className="settings-row-text" style={{ gap: 4 }}>
            <div className="settings-row-title">{ab.version}</div>
            <div className="settings-row-desc">{t("abOwn")}</div>
            <button className="link" style={{ alignSelf: "flex-start", padding: 0 }} onClick={() => void runAct("openUri", "https://github.com/LorenzoKy/Hybrid-Launcher#third-party-software")}>
              {t("abThirdParty")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Small Shared Controls ---------------- */

function SettingRow({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <div className="settings-row-title">{title}</div>
        {desc && <div className="settings-row-desc">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

function SwitchRow({
  title,
  desc,
  icon,
  checked,
  onChange,
  on,
  off,
}: {
  title: string;
  desc?: string;
  icon?: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  on?: string;
  off?: string;
}) {
  return (
    <div className="settings-row">
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
        {icon}
        <div className="settings-row-text">
          <div className="settings-row-title">{title}</div>
          {desc && <div className="settings-row-desc">{desc}</div>}
        </div>
      </div>
      <Toggle checked={checked} onChange={onChange} on={on} off={off} />
    </div>
  );
}

/** WinUI's ToggleSwitch: the switch, then its state word (On / Off, or Shown / Hidden). */
function Toggle({ checked, onChange, on, off }: { checked: boolean; onChange: (on: boolean) => void; on?: string; off?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle-with-state" onClick={() => onChange(!checked)}>
      <span className={"win-toggle" + (checked ? " on" : "")}>
        <span className="win-toggle-knob" />
      </span>
      {(checked ? on ?? t("xOn") : off ?? t("xOff")) !== "" && <span className="settings-state">{checked ? on ?? t("xOn") : off ?? t("xOff")}</span>}
    </button>
  );
}

function Modal({
  title,
  wide,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: wide ? "min(620px, 92vw)" : "min(440px, 90vw)" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="pane-icon-btn" onClick={onClose}>
            <Glyph code="E711" size={11} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function normHex(hex: string) {
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  if (/^#[0-9a-fA-F]{8}$/.test(hex)) return `#${hex.slice(3)}`;
  return "#7c6cff";
}
