// What the host (Web/*.cs) sends. Names follow the C# feeds one to one: LibraryFeed.Build, DownloadsFeed.Build,
// DownloadsFeed.PushOwned, LiveFeed.Push, WebTheme.Tokens.

export type Route = "" | "library" | "mods" | "downloads" | "hardware" | "profile" | "settings" | "game" | "home";

export interface Theme {
  dark: boolean;
  text: string; text2: string; text3: string;
  card: string; cardStroke: string; control: string; control2: string; controlStroke: string;
  subtle2: string; subtle3: string; layer: string; divider: string;
  accent: string; accentText: string; onAccent: string; success: string; solidBase: string; flyout: string;
  good: string; partial: string; bad: string; unknown: string; play: string; palette: string | null;
  paletteRgb?: string | null;
  navBg?: string;
  navBorder?: string;
  hideScrollBars?: boolean;
}

// ---------- Shell ----------

export interface InboxItem {
  key: string;
  kind: string;
  kindName: string;
  glyph: string;
  color: string;
  title: string;
  text: string;
  day: string;
  when: string;
  /** rc.9: when it came, ms since 1970 (to sort it among Windows' own notifications). */
  at?: number;
  read: boolean;
  clickable: boolean;
  tip: string;
}

/** One of Windows' own notifications (rc.9, sysnotes.list). */
export interface SysNote { id: string; app: string; title: string; text: string; at: number; when: string }

export interface SidebarGame {
  id: string;
  title: string;
  store: string;
  storeLabel: string;
  installDir: string;
  icon: string;
  state: "stopped" | "starting" | "running" | "stopping";
  installing: boolean;
}

export interface SidebarOwned {
  id: string;
  name: string;
  store: string;
  storeLabel: string;
  icon: string;
}

export interface SidebarGroup {
  key: string;
  label: string;
  store: string;
  folder: boolean;
  count: number;
  folded: boolean;
  movable: boolean;
  games: SidebarGame[];
  owned: SidebarOwned[];
  moreOwned: number;
}

export interface ShellState {
  window: {
    maximized: boolean;
    fullscreen?: boolean;
    bigPicture?: boolean;
    mayLoop?: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
    webUi: boolean;
  };
  system?: {
    power: {
      hasBattery: boolean;
      percent: number;
      charging: boolean;
    };
    gamepad: {
      connected: boolean;
      count: number;
      kind: "xbox" | "playstation";
      names: string[];
    };
    /** HL_MUTE_SOUNDS=1: a test started by the test scripts, no sound plays. */
    mutedForTests?: boolean;
  };
  title: {
    route: string;
    gameId: string;
    gameTitle: string;
    updateVersion: string | null;
    bellVisible: boolean;
    unread: number;
    inbox: InboxItem[];
    inboxKinds: { kind: string; label: string; count: number }[];
    inboxFilter: string | null;
    inboxUndoCount: number;
  };
  sidebar: {
    open: boolean;
    width: number;
    search: string;
    filterActiveCount: number;
    downloadsActive: number;
    downloadsUpdate: boolean;
    friendsVisible: boolean;
    friendsOnline: number;
    profile: {
      hasProfile: boolean;
      id: string;
      name: string;
      initials: string;
      avatar: string | null;
      tip: string;
      accent: string;
    };
    grouped: boolean;
    pinned: SidebarGame[];
    groups: SidebarGroup[];
    flatGames: SidebarGame[];
    flatOwned: SidebarOwned[];
    moreOwned: number;
    empty: string | null;
  };
}

export interface GameMenuData {
  id: string;
  owned: boolean;
  running?: boolean;
  installing?: boolean;
  notInstalled?: boolean;
  isCustom?: boolean;
  fav: boolean;
  collections: { id: string; name: string; color: string; checked: boolean }[];
}

export interface FiltersData {
  list: boolean;
  collection: string | null;
  favCount: number;
  collections: { id: string; name: string; count: number; color: string }[];
  launchers: { key: string; label: string; store: string; folder: boolean; count: string; checked: boolean }[];
  sorts: { key: string; label: string }[];
  sort: string;
  descending: boolean;
  showNotInstalled: boolean;
  optiOnly: boolean;
  tech: string[];
  groupByLauncher: boolean;
  showCoverOverlays: boolean;
  coverTags: { key: string; label: string; on: boolean }[];
}

export interface ToastItem {
  id: number;
  severity: "info" | "success" | "warning" | "error";
  title: string;
  message: string;
  duration: number;
  help?: string | null;
  helpLabel?: string | null;
  /** A button that runs an app command ("Sign in to GitHub"). */
  action?: { label: string; cmd: string } | null;
}

// ---------- Hardware (My PC) ----------

export interface HardwareState {
  machineName: string;
  subtitle: string;
  gpus: {
    name: string;
    vendor: string;
    vram: string;
    driver: string;
    driverDate: string;
    techs: { kind: string; kindKey: string; name: string; version: string; native: boolean; how: string; note: string }[];
  }[];
  cpu: { name: string; cores: string; threads: string };
  memory: { total: string; used: string; ratio: number; modules: string; type: string; speed: string; part: string };
  system: { windows: string; board: string; bios: string };
  drives: { title: string; detail: string; ratio: number }[];
  displays: {
    name: string;
    gdi: string;
    primary: boolean;
    summary: string;
    hdrSupported: boolean;
    hdrOn: boolean;
    internal: boolean;
    currentW: number;
    currentH: number;
    currentHz: number;
    modes: { w: number; h: number; rates: number[] }[];
    brightnessReady: boolean;
    brightness: number | null;
    colorProfiles: { path: string; name: string }[];
    colorDefault: string | null;
    colorDefaultName: string;
  }[];
  switches: {
    hags: boolean | null;
    gameMode?: boolean;
    windowedOpt?: boolean;
    autoHdr?: boolean;
  };
}

// ---------- Profile ----------

export interface ProfileState {
  profile: { id: string; name: string; initials: string; avatar: string | null } | null;
  profiles: { id: string; name: string; initials: string; avatar: string | null; active: boolean }[];
  titleColor?: string;
  hero: string | null;
  facts: string;
  stats: {
    gamesValue: string; gamesLabel: string; gamesNote: string;
    hoursValue: string; hoursLabel: string; hoursNote: string;
    achValue: string; achLabel: string; achNote: string;
    avgValue: string; avgLabel: string; avgNote: string;
    perfectValue: string; perfectLabel: string; perfectNote: string;
  };
  activity: {
    total: string;
    days: { label: string; today: boolean; minutes: number; share: number; tip: string }[];
  };
  mostPlayed: { id: string; title: string; cover: string; share: number; time: string }[];
  mostPlayedHasMore: boolean;
  achProgress: { id: string; title: string; share: number; platinum: boolean; text: string }[];
  achProgressHasMore: boolean;
  perfectNote: string;
  unlocks: { name: string; description: string; game: string; gameId: string; when: string; icon: string | null }[];
  unlocksWeek: string;
  launchers: { store: string; label: string; folder: boolean; count: string; note: string; signedIn: boolean; canSignIn: boolean }[];
}

export interface ProfileListData {
  which: "played" | "weeks" | "progress";
  title: string;
  subtitle: string;
  items: { id: string; rank: string; title: string; cover: string; share: number; value: string; note: string; hidden: boolean; platinum: boolean }[];
}

export interface FriendsData {
  summary: string;
  groups: {
    label: string;
    items: { steamId: string; name: string; avatar: string | null; online: boolean; inGame: boolean; detail: string; profileUrl: string; playingAppId: number; playingName: string | null }[];
  }[];
  error: string | null;
}

export interface Hello {
  strings: string[];
  theme: Theme;
  marks: Record<string, string>;
  route: Route;
  culture: string;
  /** The window's display scale, Interface size and Windows' text size (scale.ts). */
  scale?: { raster: number; ui: number; text: number };
}

// ---------- Library ----------

export interface IconRef { k: "oct" | "heart" | "folder" | "store"; v?: string | null; c?: string | null; folder?: boolean }

export interface Pill { label: string; icon: IconRef; value: string; badge?: number }

export interface Section {
  kind: "pinned" | "group" | "all" | "owned";
  key: string;
  label?: string;
  store?: string;
  folder?: boolean;
  count: number;
  open: boolean;
  games: string[];
  owned: string[];
}

export interface GameTile { id: string; title: string; label: string; store: string; cover: string; animCover?: string | null; animOnly?: boolean; installing: boolean; pinned: boolean }

export interface OwnedTile { id: string; name: string; store: string; label: string; cover: string; installed: boolean }

export interface Unlock {
  game: string; gameTitle: string; cover: string; key: string; name: string; description: string;
  when: string; percent: number | null; tier: "Bronze" | "Silver" | "Gold"; icon: string | null;
}

export interface Recent {
  id: string; title: string; facts: string;
  ach: { unlocked: number; total: number; text: string } | null;
  hero: string; logo: string; week: string | null; unlocks: Unlock[];
}

export interface LibraryState {
  filter: string;
  summary: string;
  count: string;
  empty: string | null;
  tileSize: number;
  cover3d?: boolean;
  animateOnHover?: boolean;
  toolbar: { collection: Pill; launchers: Pill; sort: Pill; filters: Pill };
  coverTags: Record<string, boolean>;
  recent: Recent | null;
  sections: Section[];
  games: Record<string, GameTile>;
  owned: Record<string, OwnedTile>;
}

export interface Extras {
  mods: { key?: string; short: string; color: string; detail: string }[];
  tags: string[] | null;
  minutes: number;
  time: string | null;
  timeShort: string | null;
  timeTip: string | null;
  ach: { unlocked: number; total: number } | null;
}

// ---------- what moves ----------

export type SessionState = "starting" | "running" | "stopping";

export interface LiveJob { id?: string; title?: string; state: "waiting" | "downloading" | "paused"; fraction: number; known: boolean; queued: boolean; error: boolean; text: string; speed?: string; eta?: string; installing: boolean }

/** A mod being installed or removed in a game's folder (GameJobs): the floating progress bar (ModJobBar). fraction < 0: not known. */
export interface LiveModJob { gameId: string; title: string; what: string; kind: string; fraction: number; stage: string; failed: boolean }

export interface Live { sessions: Record<string, SessionState>; jobs: Record<string, LiveJob>; mods?: LiveModJob[] }

// ---------- Downloads ----------

export type Tone = "accent" | "good" | "partial" | "bad" | "unknown";

export interface Job {
  id: string; name: string; store: string; storeLabel: string; cover: string | null;
  state: "waiting" | "downloading" | "paused" | "done" | "failed";
  stateText: string; tone: Tone; barTone: Tone; fraction: number; indeterminate: boolean; percent: string; words: string;
  live: boolean; direct: boolean; queued: boolean; cancelling: boolean; error: boolean; canPlay: boolean; canRetry?: boolean; launcherLabel: string;
  wide?: string | null; wideFallback?: string | null; speed?: string; net?: string; left?: string; peak?: string;
  history?: number[]; peakValue?: number; span?: number;
}

export interface Account {
  store: string; label: string; linked: boolean; detail: string; canSign: boolean; signedIn: boolean;
  signLabel: string; signTip: string; signedLine: string | null;
}

export interface Root { store: string; label: string; path: string; chosen: boolean; launcherRoot: string; changeTip: string }

export interface DownloadsState {
  count: string;
  loading: boolean;
  canCheck: boolean;
  checking: boolean;
  idle: string;
  live: Job[];
  done: Job[];
  pending: { id: string; name: string; cover: string | null }[];
  linked: string[];
  games: { open: boolean; summary: string; logos: string[] };
  accounts: Account[];
  roots: Root[];
}

export interface OwnedItem {
  id: string; name: string; store: string; cover: string; installed: boolean; fav?: boolean; cols?: string[];
  /** rc.9, filled in the background for Steam games: size from the store's requirements, Will it run? verdict, Steam Deck. */
  sizeGb?: number | null; run?: "great" | "well" | "close" | "below" | "" | null; deck?: "verified" | "playable" | "unsupported" | "" | null;
}

export interface OwnedList {
  loaded: boolean;
  anyLinked: boolean;
  items: OwnedItem[];
  stores: { store: string; label: string; installedOnly: boolean; problem: string | null }[];
  collections?: { id: string; name: string; color: string }[];
  factsDone?: number;
  factsTotal?: number;
}

// ---------- Settings ----------

export interface SettingsState {
  tab: string;
  appearance: {
    language: string;
    languages: { key: string; label: string }[];
    needsRestart: boolean;
    palette: string;
    palettes: { key: string; name: string; description: string; bg: string; accent: string }[];
    myColours: { accent: string; tint: string; background: string; backdropOn: boolean; text: string; textOn: boolean };
    material: boolean;
    shading: boolean;
    bannerMirror?: boolean;
    cover3d?: boolean;
    animateOnHover?: boolean;
    interfaceSize: number;
    interfaceSizes: number[];
    scrollBarsShown: boolean;
    webUi: boolean;
    tabIcons: string;
    iconSpots: { key: string; label: string; description: string; on: boolean }[];
    pageParts: { key: string; label: string; on: boolean }[];
  };
  features: {
    hardwareAccel: boolean;
    pauseInGame: boolean;
    backgroundSaver: boolean;
    autoBrightness?: boolean;
    gameBrightness?: number;
    featuresSummary: string;
    closeToTray: boolean;
    hideWhilePlaying: boolean;
    startWithWindows: boolean;
    startOpensWindow: boolean;
    startInBigPicture: boolean;
    xboxFseMode: boolean;
    tabs: { id: string; name: string; info: string; glyph: string; tint: string; on: boolean }[];
    showCoverOverlays: boolean;
    coverTags: { key: string; label: string; on: boolean }[];
    github: { signedIn: boolean; canSignIn: boolean; cliLogin: string | null; limited: boolean; about: string };
    backupGameFiles: boolean;
    modBackupsMode: string;
    modBackupsModes: { key: string; label: string }[];
    showHltb: boolean;
    showMetacritic: boolean;
    scanSteam: boolean;
    scanEpic: boolean;
    scanGog: boolean;
    scanXbox: boolean;
    scanUbisoft: boolean;
    scanEa: boolean;
    scanRockstar: boolean;
    libraries: string[];
    customGames: { exe: string; name: string }[];
    hiddenGames: { id: string; title: string }[];
  };
  controller: {
    connected: string;
    gamepadInput: boolean;
    buttons: { action: string; name: string; description: string; button: string }[];
    choices: { key: string; label: string }[];
    buttonsChanged: boolean;
    homeButton: boolean;
    homeTrigger: string;
    homeOpens: string;
    homeGoesBack: boolean;
    homePlayStation: boolean;
  };
  achievements: {
    popupsOn: boolean;
    previewGames: { id: string; title: string }[];
    look: string;
    corner: string;
    placeX: number;
    placeY: number;
    screen: string;
    size: string;
    style: string;
    customColor: string;
    seconds: number;
    showRarity: boolean;
    lookBack: string;
    lookText: string;
    lookColours: Record<string, { back: string; text: string }>;
    text: {
      steam: string; local: string; xbox: string; gog: string; epic: string; epicCheck: string;
      folders: string; foldersMore: string; xboxWho: string; screenshot: string; history: string;
    };
    opacity: number;
    soundMode: string;
    soundVolume: number;
    soundPresets: string[];
    matchedPreset: string | null;
    canSavePreset: boolean;
    tiers: { tier: string; name: string; description: string; file: string; hasFile: boolean; missing: boolean }[];
    sources: {
      steam: boolean;
      steamAvailable: boolean;
      local: boolean;
      localCount: number;
      localRootsCount: number;
      localFolders: { path: string; mine: boolean; exists: boolean }[];
      xbox: boolean;
      xboxAvailable: boolean;
      xboxSignedIn: boolean;
      xboxGamertag: string;
      xboxLivePopups: boolean;
      gog: boolean;
      gogSignedIn: boolean;
      epic: boolean;
      epicSignedIn: boolean;
      epicRefused: boolean;
    };
    extras: {
      screenshot: boolean;
      screenshotWithPopup: boolean;
      screenshotDir: string;
      screenshotCustom: boolean;
      progressOn: boolean;
      progressStep: number;
      rumble: boolean;
      historyOn: boolean;
      historyCount: number;
      historyLatest: string;
    };
  };
  notifications: {
    showBell: boolean;
    keepDays: number;
    inboxCount: number;
    optiFollowCount: number;
    optiFollowText: string;
    optiInbox: boolean;
    optiPopup: boolean;
    modsFollowCount?: number;
    modsFollowText?: string;
    modsInbox?: boolean;
    modsPopup?: boolean;
    ultraInbox: boolean;
    ultraPopup: boolean;
    appInbox: boolean;
    appPopup: boolean;
    quietWhilePlaying: boolean;
  };
  cloud: {
    enabled: boolean;
    oneDriveFolder: string | null;
    oneDriveEmail: string | null;
    oneDriveUse: boolean;
    megaSignedIn: boolean;
    megaEmail: string | null;
    megaUse: boolean;
    folderPath: string | null;
    folderExists: boolean;
    folderUse: boolean;
    keepVersions: number;
    canSyncAll: boolean;
    syncConfig: boolean;
    configKey: string;
    lastSync: string | null;
    oneDriveText: string;
    megaText: string;
    configText: string;
    syncState: string | null;
  };
  storage: {
    autoUpdateGames: boolean;
    shortcutOnInstall: boolean;
    savedVersionsSummary: string;
    savedVersions: {
      id: string; channel: string; fileName: string; name: string; size: string; usedBy: string; bytes: number;
      kind: string; original: string; renamed: boolean; line: string; deleteText: string; deleteButton: string; path: string;
    }[];
    oldNightliesCount: number;
    oldNightliesSize: string;
    cacheBudgetGb: number;
    budgetChoices: number[];
    pageCacheText: string;
    customBuildsDir: string;
    customBuildsIsDefault: boolean;
    dataRoot: string;
    cacheText: string;
    customBuildsText: string;
    oldNightliesText: string;
    oldNightliesButton: string;
  };
  about: {
    version: string;
    friendlyVersion: string;
    updateVersion: string | null;
    checkAppUpdates: boolean;
    updateStatus: string;
  };
}

// ---------- the game page (Web/GameFeed.cs) ----------

export interface SubTabInfo { id: string; label: string; info?: string; glyph: string; tint: string }

export interface GameTabInfo { id: string; name: string; info: string; glyph: string; tint: string; web: boolean; home: boolean; subtabs?: SubTabInfo[] | null }

export interface GameDownload {
  state: string; left: string; fraction: number; indeterminate: boolean; paused: boolean; error: boolean; canPause: boolean;
  pauseTip: string; pauseGlyph: string; tip: string; detail: string;
}

export interface GameFolderInfo { size: string; tip: string; saves: { size: string; tip: string } | null; config: { size: string; tip: string } | null }

export interface PostGameUnlock {
  key: string;
  name: string;
  description: string;
  percent: number | null;
  tier: string;
  icon: string | null;
  when: string;
}

export interface PostGameSummaryData {
  key: string;
  when: string;
  duration: string;
  minutes: number;
  unlockedCount: number;
  totalCount: number;
  unlocks: PostGameUnlock[];
}

export interface GameState {
  id: string; title: string; store: string; storeLabel: string; storeTip: string;
  hero: string; hasHero: boolean; logo: string | null; meta: string; api: string; apiTip: string;
  exeLine: string; exeAlert: boolean; notInstalled: boolean; installing: boolean;
  mode: "play" | "starting" | "running" | "stopping" | "updating" | "downloading" | "install";
  lastPlayed: string; playTime: string; playTip: string;
  download: GameDownload | null; update: boolean; updateTip: string;
  hdr: { smart: boolean; windowsOn: boolean; capable: boolean; enabled: boolean; tip: string };
  args: string; argsShown: boolean; argsOk: boolean; fav: boolean;
  cloud: GameCloudState | null;
  folder: GameFolderInfo | null;
  ach: { unlocked: number; total: number; platinum: boolean; summary: string } | null;
  postGame?: PostGameSummaryData | null;
  links: { kind: string; label: string; menuLabel?: string; icon?: string | null; wordmark?: boolean }[];
  allLinks?: { kind: string; label: string; shown: boolean }[];
  linksPartShown?: boolean;
  tech?: { text: string; frameGen: boolean; tip: string }[];
  parts?: {
    tags: boolean; playStats: boolean; hdr: boolean; cloud: boolean; gameFolder: boolean; saveFolder: boolean;
    configFolder: boolean; ach: boolean; modsPath: boolean; barIcons: boolean; bannerIcons: boolean;
  };
  badges: { name: string; detail: string; tab: string; color: string }[];
  badgesHidden?: boolean; linksHidden?: boolean;
  modProblems: number;
  tabColored?: boolean; showTabIcons?: boolean; showSubIcons?: boolean;
  bannerMirror?: boolean;
  tabs: GameTabInfo[]; tab: string;
}

export interface RichRun { t: string; b: boolean; i: boolean; c: boolean; l: string | null }
export interface RichLineData { runs: RichRun[]; level: number; heading: boolean; image: string | null; video?: string | null; videoAlt?: string | null }

// ---------- windows over the page (Web/WebDialogs.cs, TourFeed.cs) ----------

export interface ModalButton { id: string; label: string; style?: string; keep?: boolean; disabled?: boolean }
export interface SupportData { title: string; text: string; button: string }
export interface ModalSpec {
  id: number; title: string; body?: string[]; items?: { glyph: string; text: string }[];
  link?: { label: string; url: string }; input?: { value: string; placeholder: string; max: number; hint: string };
  support?: SupportData; head?: { title: string; sub: string }; notes?: RichLineData[]; notesEmpty?: string; foot?: string;
  wide?: boolean; buttons: ModalButton[]; default?: string;
  /** A form (ContentDialogs with several boxes): each field's value comes back in "values" under its id. */
  fields?: ModalField[];
  /** A problem with the last answer (the app checked it and kept the window open). */
  error?: string;
  // changed by the app while open (an update's progress)
  status?: string; progress?: number; disabled?: boolean;
  /** 3.0: a window with a layout of its own: a launcher's sign-in, a game's install window. */
  kind?: "signin" | "install";
  /** The launcher (or cloud) whose mark heads a sign-in window: "Steam", "Epic", "Gog", "Xbox", "MEGA". */
  brand?: string;
  /** Steam's QR code (a data URL), its title and its line; a sign-in in progress (busy). */
  qr?: string | null; qrTitle?: string; qrStatus?: string; busy?: boolean; note?: string;
  /** A code to type somewhere else (GitHub's device sign-in). */
  code?: string;
  /** The install window (InstallDialog): the game's art and name, the places it can go and the space. */
  game?: string; art?: string | null; byLine?: string;
  places?: { label: string; sub: string }[]; selected?: number; pickLabel?: string; folder?: string;
  needed?: string; free?: string; reading?: boolean; meter?: number; meterError?: boolean;
  desktopShortcut?: boolean; startMenuShortcut?: boolean;
  shortcutLabels?: { desktop: string; startMenu: string };
  alert?: { severity: "error" | "warning"; title: string; text: string } | null;
  captions?: { where: string; needed: string; free: string };
}
export interface TourStep {
  index: number; count: number; title: string; text: string; target: string | null; last: boolean;
  next: string; skip: string; back: string; of: string; support: SupportData | null;
}

/** The game page's OptiScaler tab (Web/OptiFeed.cs): GamePage's OptiCard on the web. */
export interface OptiState {
  id: string;
  state: "installed" | "missing" | "found" | "none";
  pill: string;
  headline: string;
  headlineTip: string | null;
  build: string | null;
  detail: string;
  tag: string | null;
  dll: string | null;
  built: string | null;
  date: string | null;
  nr: boolean;
  files: string;
  update: string | null;
  swap: { name: string; text: string; current: boolean; enabled: boolean }[];
  channel: "Stable" | "Nightly" | "Fork" | "Custom";
  installedChannel?: "Stable" | "Nightly" | "Fork" | "Custom" | null;
  versions: string[];
  version: number;
  placeholder: string;
  forks: { repo: string; name: string; user: boolean }[];
  fork: string | null;
  hint: string;
  offlineSaved?: boolean;
  customTip: string | null;
  notify: { on: boolean; text: string } | null;
  setup: {
    dll: string;
    dlls: string[];
    gpu: number;
    gpuHint: string;
    nvidia: boolean;
    spoofing: boolean;
    patcher: boolean;
    patcherSupported: boolean | null;
    patcherHint: string;
    oldFiles: boolean;
    summary: string[];
    starTip: string | null;
  };
  step: string;
  installLabel: string;
  installHint: string;
  canInstall: boolean;
  canUninstall: boolean;
  ini: boolean;
  busy: boolean;
  job: { mine: boolean; what: string; stage: string; fraction: number } | null;
  log: string;
  logFailed: boolean;
  releasesUrl: string;
  customDir: string;
}

/** The launch bar's Cloud button (Web/GameCloud.Json). */
export interface GameCloudState { busy: boolean; glyph: string; color: string; text: string; lit?: boolean; synced?: boolean; tip: string }
/** One line of the Cloud menu (GameCloud.Menu). */
export interface CloudMenuItem { text?: string; glyph?: string; act?: string; arg?: string; enabled?: boolean; note?: boolean; sep?: boolean; sub?: CloudMenuItem[] }

/** One box of a web form window (WebDialogs.FormAsync). */
export interface ModalField {
  id: string;
  kind: "text" | "select" | "combo" | "toggle" | "note" | "multiline" | "number" | "password" | "code";
  disabled?: boolean;
  label?: string;
  value?: string | boolean;
  placeholder?: string;
  options?: string[];
  hint?: string;
  /** Fields side by side in one row share a group id. */
  row?: string;
}

export interface ModFileItem { file: string; what: string; version: string; how: string; problem: boolean }
export interface ModTableRow {
  key: string; name: string; tint: string; section: string; version: string; loaded: string;
  byHybrid: boolean; problemCount: number; broken: boolean; statusText: string;
  canUninstall: boolean; noUninstallTip: string; files: ModFileItem[];
}
export interface ModProblemItem { id: string; title: string; detail: string; fix: string | null }
export interface ModsState {
  id: string;
  dir: string | null;
  reading: boolean;
  subtitle: string;
  checkedAt: string;
  canUninstallAll: boolean;
  ignoredCount: number;
  rows: ModTableRow[];
  problems: ModProblemItem[];
  otherFiles: { file: string; what: string; version: string; how: string }[];
  job: { kind: string; what: string; stage: string; fraction: number } | null;
  reshade: {
    installed: boolean; tone: string; title: string; sub: string; footprint: string | null;
    versions: { version: string; label: string }[]; selectedVersion: string;
    addon: boolean; editionHint: string;
    optiIni: boolean; throughOpti: boolean; optiReplaced: boolean; optiDllMissing: boolean;
    presets: { path: string; name: string; active: boolean; info: string; missing: string | null; tip: string }[];
    hasPresetsDir: boolean;
    ini: null | {
      running?: boolean; error?: string; count?: number;
      quick?: { path: string; section: string; key: string; name: string; info: string; kind: string; value: string; on: boolean; display: string | null }[];
      all?: { name: string; entries: { section: string; key: string; value: string; isBool: boolean; on: boolean }[] }[];
    };
    hasIni: boolean; hasShaders: boolean; hasLog: boolean;
    saved: { path: string; version: string; addon: boolean; title: string; detail: string }[];
    busy: boolean;
    updateAvailable?: string | null;
    notify?: { on: boolean; text: string } | null;
  };
  renodx: {
    loaded: boolean; failed: boolean; wikiUrl: string; engine: string | null;
    checks: { ok: boolean | null; title: string; detail: string | null; action: string | null; actionLabel: string | null }[];
    cards: { name: string; working: boolean; status: string; engine: string | null; engineTip: string | null; reason: string; note: string | null; snapLabel: string | null; nexus: string | null; discord: string | null; hasFeatures: boolean }[];
    hidden: number;
    installed: { path: string; name: string; detail: string }[];
    catalog: string[];
    busy: boolean;
    notify?: { on: boolean; text: string } | null;
  };
  luma: {
    loaded: boolean; failed: boolean; wikiUrl?: string; compactReason?: string | null;
    checks: { ok: boolean | null; title: string; detail: string | null }[];
    cards: { name: string; status: string; tone: string; moreComing: boolean; engine: string | null; reason: string; notes: string | null; features: string[]; testedNote: string | null; versions: { url: string; label: string; hint: string }[]; mine: boolean; installLabel: string; nexus: string | null; otherLabel: string | null; otherUrl: string | null }[];
    hidden: number; catalog: string[]; busy: boolean;
    updateAvailable?: string | null;
    notify?: { on: boolean; text: string } | null;
  };
  dxvk: DxvkSectionState;
  vkd3d: DxvkSectionState;
  dlss5: {
    hasAmdTab: boolean; busy: string | null; locked: boolean;
    summary: string; activePill: string; activeOn: boolean;
    setupOverview: Dlss5SetupState; setupAmd: Dlss5SetupState; setupF5: Dlss5SetupState;
    gpuName: string; gpuTier: string; gpuTone: string;
    driver: null | { text: string; label: string; tone: string };
    methods: { id: string; name: string; desc: string; recommended: boolean; chosen: boolean; tab: string }[];
    noAmdNote: boolean;
    model: { stored: boolean; detail: string; fits: { name: string; detail: string; ok: boolean }[]; rtxNote: boolean; globalOn: boolean; gameOn: boolean };
    amd: {
      way: "opti" | "reshade"; installedOpti: boolean; installedReShade: boolean;
      stageTag: string | null; stageNetworks: string | null; stageHasReShade: boolean;
      rsTitle: string | null; rsDetail: string | null; routes: { id: string; name: string }[]; route: string;
      optiBlocked: string | null; optiTitle: string | null; optiDetail: string | null;
      canPutReShade: boolean; canPutOpti: boolean;
      settings: null | { networks: string[]; network: string; optimizedLayers: number | null; style: number; memoryGuard: boolean; hudMode: string | null; preprocess: boolean };
    };
    f5: {
      hasAmd: boolean; rtx: boolean; backend: "auto" | "ngx" | "port"; backendNow: string; f5Low: boolean;
      ini: null | { enabled: boolean; passes: string | null; workingScale: string | null; finishedPicture: boolean | null };
    };
    logs: { file: string; exists: boolean; detail: string }[];
    targetDir: string | null;
  };
}
export interface DxvkSectionState {
  github: string;
  compactReason?: string | null;
  tips?: string[];
  checks: { ok: boolean | null; title: string; detail?: string | null }[];
  flavors: { id: string; name: string }[]; flavor: string;
  apis: { id: string; name: string }[]; api: string;
  releases: { version: string; label: string }[]; version: string;
  hint: string; canInstall: boolean; canUninstall: boolean; installedSame: boolean;
  options: null | { showAsync: boolean; async: boolean; hdr: boolean; fps: number };
  updateAvailable?: string | null;
  notify?: { on: boolean; text: string } | null;
}
export interface Dlss5SetupState {
  method: string; ready: boolean; done: number; total: number;
  title: string; sub: string; actionLabel: string | null; actionDirect: string | null;
  parts: { title: string; detail: string; done: boolean; next: boolean }[];
}

export interface AutoItemState {
  id: string; name: string; state: string; inGame: boolean; checked: boolean; canTick: boolean;
  locked: boolean; replaceable: boolean; why: string; pill: string | null; pillTone: string | null;
  generic: string | null; target: string; matchNote: string | null; settings: string[];
  options: null | {
    sources?: { key: string; name: string }[]; source?: string;
    versions?: { tag?: string; url?: string; file?: string; label: string }[];
    version?: string; error?: string | null;
    dlls?: { value: string; label: string }[] | null; dll?: string; fixedWhy?: string | null;
    ways?: { id: string; name: string }[] | null; way?: string; pending?: boolean; modelText?: string; hasModel?: boolean;
    addon?: boolean; addonLocked?: boolean;
    mods?: { name: string; label: string }[]; mod?: string;
    releases?: { key: string; label: string }[]; release?: string;
  };
}
export interface AutoState {
  id: string;
  missingDir: boolean;
  reading?: boolean;
  facts?: { text: string; tip: string | null; tone?: string }[];
  apiNote?: string | null;
  items?: AutoItemState[];
  notHere?: { name: string; why: string }[];
  resolved?: string[];
  details?: boolean;
  custom?: boolean;
  running?: boolean;
  busy?: boolean;
  progress?: number;
  status?: string;
  canGo?: boolean;
  goLabel?: string;
  canUninstall?: boolean;
  uninstallLabel?: string;
  results?: { id: string; name: string; ok: boolean; text: string; target: string }[];
}

export interface UltraSettingState {
  key: string; name: string; desc: string; hotkey: string | null;
  numeric: boolean; isFloat: boolean; min: number; max: number; step: number;
  value: string; default: string; changed: boolean;
  options: { value: string; label: string }[];
}
export interface UltraState {
  id: string;
  loading: boolean;
  supported?: boolean;
  games?: { key: string; name: string }[];
  pickedKey?: string;
  emptyTitle?: string;
  emptyDetail?: string;
  name?: string;
  reason?: string;
  generic?: boolean;
  note?: string | null;
  updateText?: string | null;
  checks?: { ok: boolean | null; title: string; detail?: string | null }[];
  versions?: { file: string; label: string }[];
  selectedFile?: string;
  installed?: boolean;
  canInstall?: boolean;
  installLabel?: string;
  ownUe4ss?: boolean;
  betas?: boolean;
  autoUpdate?: boolean;
  notify?: boolean;
  busy?: boolean;
  job?: { stage: string; fraction: number } | null;
  addons?: {
    key: string; name: string; desc: string; installed: string | null; update: string | null; replaces: string | null;
    builds: { file: string; label: string }[]; defaultBuild: string;
  }[];
  settings?: null | {
    count: number;
    shipped: { id: string; name: string }[];
    own: string[];
    canUndo: boolean;
    groups: { key: string; items: UltraSettingState[] }[];
    custom: string;
  };
}
