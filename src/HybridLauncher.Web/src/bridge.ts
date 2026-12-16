// The page's side of WebHost: commands go out ({ t: "call", id, cmd, args }) and come back as replies; the app's events
// ({ t: "event", name, data }) go into the store. Outside WebView2 (npm run dev in a browser) the mock answers instead.
import { useSyncExternalStore } from "react";
import type { FeatureSpec } from "./components/FeaturePicker";
import { onPad } from "./pad";
import { onNativeBpPadKey, onNativeBpPadState, type BpButtonKey, type BpPadStateSnapshot } from "./bigpicture/bpPad";
import type { AutoState, DownloadsState, Extras, GameState, ModalSpec, ModsState, OptiState, TourStep, HardwareState, Hello, LibraryState, Live, OwnedList, ProfileState, Route, SettingsState, ShellState, Theme, ToastItem, UltraState } from "./types";
import { englishList, setTranslations, setTxAsk } from "./strings";
import { setScale } from "./scale";
import { closeTopFlyout } from "./flyStack";

interface WebView {
  postMessage(message: unknown): void;
  postMessageWithAdditionalObjects?(message: unknown, objects: ArrayLike<unknown>): void;
  addEventListener(type: "message", listener: (e: MessageEvent) => void): void;
  removeEventListener?(type: "message", listener: (e: MessageEvent) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebView };
  }
}

// ---------- the store ----------

export type MenuTarget = { id: string; owned: boolean; x: number; y: number } | null;
export type FilterTarget = { which: "collection" | "launchers" | "sort" | "filters" | "list"; list: boolean; full: boolean; box: { x: number; y: number; w: number; h: number } } | null;

export interface State {
  ready: boolean;
  route: Route;
  theme: Theme | null;
  marks: Record<string, string>;
  shell: ShellState | null;
  library: LibraryState | null;
  extras: Record<string, Extras>;
  extrasEpoch: number;
  live: Live;
  downloads: DownloadsState | null;
  owned: OwnedList | null;
  hardware: HardwareState | null;
  profile: ProfileState | null;
  settings: SettingsState | null;
  /** The game page's state, and the id the route asked for (the page shows only when they agree). */
  game: GameState | null;
  /** The OptiScaler tab of the game shown (OptiFeed), while that tab is open. */
  opti: OptiState | null;
  /** The Mods tab of the game shown (ModsFeed), while that tab is open. */
  mods: ModsState | null;
  /** The Auto tab of the game shown (AutoFeed), while that tab is open. */
  auto: AutoState | null;
  /** The Ultra+ tab of the game shown (UltraFeed), while that tab is open. */
  ultra: UltraState | null;
  /** Bumped when the OptiScaler tab's keys or ASI plugins changed (Web/OptiFeed.Extras). */
  optiExtrasAt: number;
  /** A game's Properties window open on the page (Web/PropsFeed). */
  props: { id: string; page: string } | null;
  /** Which customize modal is open ("tabs" or "dash") on the game page. */
  customize: "tabs" | "dash" | null;
  /** Bumped when Dashboard cards order/visibility changes. */
  dashAt: number;
  /** Bumped when a game's pictures changed (Artwork). */
  artAt: number;
  routeId: string;
  /** Windows the app asked for over the page (rename, What's new, the update), oldest first, and the tour's step. */
  modals: ModalSpec[];
  tour: TourStep | null;
  /** Bumped when a filter popover closes (the pill's chevron turns back). */
  pillClosed: number;
  menu: MenuTarget;
  filterPopover: FilterTarget;
  friendsOpen: boolean;
  editProfileOpen: boolean;
  toasts: ToastItem[];
  /** The feature picker over the window (MainWindow.Features / FeatureFeed), or null. */
  features: FeatureSpec | null;
  /** An achievement to show on the game page's Achievements tab (a pop-up or the Library opened it), with when it was asked. */
  showAchievement: { key: string; at: number } | null;
}

let state: State = {
  ready: false,
  route: "",
  theme: null,
  marks: {},
  shell: null,
  library: null,
  extras: {},
  extrasEpoch: 0,
  live: { sessions: {}, jobs: {} },
  downloads: null,
  owned: null,
  hardware: null,
  profile: null,
  settings: null,
  game: null,
  opti: null,
  mods: null,
  auto: null,
  ultra: null,
  optiExtrasAt: 0,
  props: null,
  customize: null,
  dashAt: 0,
  artAt: 0,
  routeId: "",
  modals: [],
  tour: null,
  pillClosed: 0,
  menu: null,
  filterPopover: null,
  friendsOpen: false,
  editProfileOpen: false,
  toasts: [],
  features: null,
  showAchievement: null,
};

const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getState() {
  return state;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** A part of the app's state; the component draws again only when that part changed. */
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

// ---------- calls ----------

let lastRoute = 0;

/** When the newest route arrived (performance.now()), for the page's timing. */
export const routeAt = () => lastRoute;

let nextId = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let send: (message: unknown) => void = () => {};

/** Runs a command in the app; resolves with its answer (or nothing). */
export function call<T = unknown>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    send({ t: "call", id, cmd, args });
  });
}

/** Runs a command with files dropped on the page: the app reads their paths (args.files). */
export function callWithFiles<T = unknown>(cmd: string, args: Record<string, unknown>, files: FileList | File[]): Promise<T> {
  const webview = window.chrome?.webview;
  if (!webview?.postMessageWithAdditionalObjects) return call<T>(cmd, args);
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    webview.postMessageWithAdditionalObjects!({ t: "call", id, cmd, args }, files);
  });
}

/** A command whose answer nobody waits for (a click). Errors are shown by the app itself. */
export function fire(cmd: string, args: Record<string, unknown> = {}) {
  call(cmd, args).catch(() => {});
}

/** The box of an element, as the app's native lists open under it. */
export function boxOf(el: Element) {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export function openMenu(menu: MenuTarget) {
  set({ menu, filterPopover: null });
}

export function openFilterPopover(filterPopover: FilterTarget) {
  set({ filterPopover, menu: null });
  if (!filterPopover) set({ pillClosed: state.pillClosed + 1 });
}

export function setFriendsOpen(friendsOpen: boolean) {
  set({ friendsOpen });
}

export function setEditProfileOpen(editProfileOpen: boolean) {
  set({ editProfileOpen });
}

export function openCustomize(customize: "tabs" | "dash" | null) {
  set({ customize });
}

/** The user's answer to a window the app opened; the window closes unless the button keeps it open. */
export function answerModal(id: number, button: string, text?: string, keep?: boolean, values?: Record<string, string | boolean>) {
  if (!keep) set({ modals: state.modals.filter((m) => m.id !== id) });
  fire("modal.result", { id, button, text: text ?? "", keep: !!keep, values: values ?? {} });
}

const toastTimers = new Map<number, number>();
let nextLocalToastId = 1_000_000;

function toastTopic(item: Pick<ToastItem, "title" | "message" | "action">): string {
  if (item.action) return "";
  const msg = item.message || "";
  if (msg.startsWith("Smart HDR ")) return "smart-hdr";
  return `${item.title || ""}::${msg}`;
}

export function pushToast(input: Omit<ToastItem, "id"> & { id?: number }) {
  const id = input.id && !state.toasts.some((x) => x.id === input.id) ? input.id : ++nextLocalToastId;
  const item: ToastItem = { ...input, id };
  const topic = toastTopic(item);
  const kept = state.toasts.filter((x) => {
    const drop = x.id === id || (topic !== "" && toastTopic(x) === topic);
    if (drop) {
      const oldTimer = toastTimers.get(x.id);
      if (oldTimer !== undefined) { window.clearTimeout(oldTimer); toastTimers.delete(x.id); }
    }
    return !drop;
  });
  // Keep at most 3 notifications visible simultaneously; evict oldest neatly.
  const next = [...kept, item].slice(-3);
  for (const x of kept) {
    if (!next.includes(x)) {
      const t = toastTimers.get(x.id);
      if (t !== undefined) { window.clearTimeout(t); toastTimers.delete(x.id); }
    }
  }
  set({ toasts: next });
  const ms = item.duration > 0 ? Math.max(2400, item.duration) : 4800;
  toastTimers.set(id, window.setTimeout(() => dismissToast(id), ms));
}

export function dismissToast(id: number) {
  const t = toastTimers.get(id);
  if (t !== undefined) {
    window.clearTimeout(t);
    toastTimers.delete(id);
  }
  if (state.toasts.some((x) => x.id === id))
    set({ toasts: state.toasts.filter((x) => x.id !== id) });
}

/** Tests only (test.ts): an app event as if the app sent it, e.g. a "live" state with a mod job for the floating bar. */
export function testEvent(name: string, data: unknown) {
  onEvent(name, data);
}

function onEvent(name: string, data: any) {
  switch (name) {
    case "route": {
      const nextRoute = (data?.route ?? "") as Route;
      const nextId = (data?.args?.id ?? "") as string;
      if (state.route === "game" && (nextRoute !== "game" || nextId !== state.routeId)) {
        window.dispatchEvent(new Event("hl-media-stop"));
      }
      lastRoute = data?.prepare ? 0 : performance.now();
      set({ route: nextRoute, routeId: nextId, menu: null, filterPopover: null });
      break;
    }
    case "shell": {
      const prevBp = !!state.shell?.window.bigPicture;
      const nextBp = !!data?.window?.bigPicture;
      if (prevBp !== nextBp) window.dispatchEvent(new Event("hl-media-stop"));
      set({ shell: data });
      break;
    }
    case "shell.toast":
      pushToast(data as ToastItem);
      break;
    case "maxButton":
      // The Maximize button's state from the window over it (Win32Host.Snap: snap layouts).
      window.dispatchEvent(new CustomEvent("hl-maxbutton", { detail: String(data ?? "none") }));
      break;
    case "scale":
      setScale(data);
      break;
    case "theme":
      applyTheme(data);
      set({ theme: data });
      break;
    case "library": {
      const tagsChanged = JSON.stringify(state.library?.coverTags) !== JSON.stringify(data.coverTags);
      if (tagsChanged) window.dispatchEvent(new Event("hl-forget-extras"));
      set({ library: data, extrasEpoch: tagsChanged ? state.extrasEpoch + 1 : state.extrasEpoch });
      break;
    }
    case "library.tags": {
      const old = state.extras[data.id];
      if (old) set({ extras: { ...state.extras, [data.id]: { ...old, tags: data.tags } } });
      break;
    }
    case "library.pillClosed":
      set({ pillClosed: state.pillClosed + 1 });
      break;
    case "live": {
      const prev = state.live.sessions;
      const next = (data as Live).sessions;
      if (Object.keys(prev).some((id) => !next[id])) {
        window.dispatchEvent(new Event("hl-forget-extras"));
        set({ live: data, extrasEpoch: state.extrasEpoch + 1 });
      } else set({ live: data });
      break;
    }
    case "downloads":
      set({ downloads: data });
      break;
    case "downloads.owned":
      set({ owned: data });
      break;
    case "hardware":
      set({ hardware: data });
      break;
    case "profile":
      set({ profile: data });
      break;
    case "settings":
      set({ settings: data });
      break;
    case "game":
      set({ game: data });
      break;
    case "opti":
      window.dispatchEvent(new Event("hl-forget-extras"));
      set({ opti: data, extrasEpoch: state.extrasEpoch + 1 });
      break;
    case "mods":
      window.dispatchEvent(new Event("hl-forget-extras"));
      set({ mods: data, extrasEpoch: state.extrasEpoch + 1 });
      break;
    case "auto":
      set({ auto: data });
      break;
    case "ultra":
      set({ ultra: data });
      break;
    case "props.show":
      set({ props: { id: String(data.id), page: String(data.page ?? "general") } });
      break;
    case "customize":
      set({ customize: data?.kind === "dash" ? "dash" : "tabs" });
      break;
    case "dashChanged":
      set({ dashAt: Number(data?.at) || Date.now() });
      break;
    case "profile.create":
      set({ editProfileOpen: true });
      break;
    case "artChanged":
      set({ artAt: Date.now() });
      break;
    case "optiExtras":
      set({ optiExtrasAt: Number(data.at) || Date.now() });
      break;
    case "modal":
      set({ modals: [...state.modals.filter((m) => m.id !== data.id), data as ModalSpec] });
      break;
    case "modal.patch":
      set({ modals: state.modals.map((m) => (m.id === data.id ? { ...m, ...data } : m)) });
      break;
    case "modal.close":
      set({ modals: state.modals.filter((m) => m.id !== data.id) });
      break;
    case "tour":
      set({ tour: (data as TourStep | null) ?? null });
      break;
    // 3.0: what used to be the app's own menus and windows, now the page's.
    case "menu.open":
      set({ menu: { id: String(data.id), owned: !!data.owned, x: Number(data.x) || 0, y: Number(data.y) || 0 }, filterPopover: null });
      break;
    case "friends.show":
      set({ friendsOpen: true });
      break;
    case "props.close":
      set({ props: null });
      break;
    case "game.showAchievement":
      set({ showAchievement: { key: String(data.key), at: Date.now() } });
      break;
    case "features.open":
      set({ features: data as FeatureSpec });
      break;
    case "features.close":
      set({ features: null });
      break;
    case "features.test":
      window.dispatchEvent(new CustomEvent("hl-features-test", { detail: data }));
      break;
    case "media.stop":
      document.querySelectorAll("video").forEach((v) => v.pause());
      window.dispatchEvent(new CustomEvent("hl-media-stop"));
      break;
    case "pad":
      onPad(data);
      break;
    case "bp.pad":
      if (data?.key) onNativeBpPadKey(String(data.key) as BpButtonKey);
      break;
    case "bp.padState":
      onNativeBpPadState(data as BpPadStateSnapshot);
      break;
    case "bp.cloud":
      window.dispatchEvent(new CustomEvent("bp-cloud", { detail: data }));
      break;
    case "bp.openCloudSettings":
      window.dispatchEvent(new CustomEvent("bp-open-cloud-settings"));
      break;
    case "modsHub.progress":
      window.dispatchEvent(new CustomEvent("mods-hub-progress", { detail: data }));
      break;
  }
}

/** Closes the feature picker (its own buttons). */
export function closeFeatures() {
  set({ features: null });
}

/** The page's windows and popovers on top, newest first: what the controller's B and Esc close before going back. */
export function closeTopLayer(): boolean {
  if (closeTopFlyout()) return true;
  if (state.menu) { set({ menu: null }); return true; }
  if (state.filterPopover) { openFilterPopover(null); return true; }
  if (state.tour) return false;
  if (state.modals.length > 0) {
    const top = state.modals[state.modals.length - 1];
    answerModal(top.id, "close");
    return true;
  }
  if (state.features) return false;
  if (state.friendsOpen) { set({ friendsOpen: false }); return true; }
  if (state.editProfileOpen) { set({ editProfileOpen: false }); return true; }
  if (state.customize) { set({ customize: null }); return true; }
  if (state.props) { set({ props: null }); return true; }
  return false;
}

export function mergeExtras(more: Record<string, Extras>) {
  set({ extras: { ...state.extras, ...more } });
}

function onMessage(m: any) {
  if (!m || typeof m !== "object") return;
  if (m.t === "event") onEvent(m.name, m.data);
  else if (m.t === "reply") {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.ok) w.resolve(m.data);
    else w.reject(new Error(m.error ?? "failed"));
  }
}

// The window's background drawn by the page itself (the browser's canvas is opaque, so the XAML TintLayer never shows
// through): the app's painted backdrop at about half the window's device pixels, asked again when the size settles.
let backdropTheme: Theme | null = null;
let backdropTimer = 0;
function paintBackdrop() {
  const t = backdropTheme as (Theme & { backdrop?: string | null; backdropBase?: string; backdropTint?: string | null }) | null;
  if (!t) return;
  const root = document.documentElement.style;
  root.setProperty("--backdropBase", t.backdropBase || t.solidBase || (t.dark ? "#202020" : "#f3f3f3"));
  if (t.backdrop) {
    const k = window.devicePixelRatio / 2;
    const w = Math.max(64, Math.round((window.innerWidth * k) / 32) * 32), h = Math.max(64, Math.round((window.innerHeight * k) / 32) * 32);
    root.setProperty("--backdropImg", `url("${t.backdrop}?w=${w}&h=${h}")`);
  } else root.setProperty("--backdropImg", t.backdropTint ?? "none");
}
window.addEventListener("resize", () => {
  clearTimeout(backdropTimer);
  backdropTimer = window.setTimeout(paintBackdrop, 250);
});

/** The theme's colours as CSS variables on the document (WebTheme.Tokens). */
export function applyTheme(theme: Theme) {
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(theme)) {
    if (typeof v === "string") root.setProperty(`--${k}`, v);
  }
  document.documentElement.dataset.theme = theme.dark ? "dark" : "light";
  document.documentElement.dataset.shading = (theme as { shading?: boolean }).shading ? "on" : "off";
  backdropTheme = theme;
  paintBackdrop();
  document.documentElement.classList.toggle("hide-scrollbars", !!theme.hideScrollBars);
}

/** Connects to the app (or to the mock) and says hello. */
export async function connect() {
  const webview = window.chrome?.webview;
  if (webview) {
    send = (message) => webview.postMessage(message);
    webview.addEventListener("message", (e) => onMessage(e.data));
  } else {
    const mock = await import("./mock");
    send = mock.connect(onMessage);
  }
  const hello = await call<Hello>("hello", { strings: englishList(), dpr: window.devicePixelRatio, width: window.innerWidth });
  setTranslations(hello.strings);
  setTxAsk((list) => call<string[]>("l.translate", { list }));
  applyTheme(hello.theme);
  setScale(hello.scale);
  set({ ready: true, theme: hello.theme, marks: hello.marks, route: state.route || hello.route });
}

/** Opens (or closes, with null) a game's Properties window. */
export function openProps(p: { id: string; page: string } | null) {
  set({ props: p });
}
