// A stand-in for the app when the pages run in an ordinary browser (npm run dev): made-up games with drawn covers, a
// download in progress that moves, the accounts. Switch pages with ?route=downloads. Nothing here ships in a real run
// (it is loaded only when window.chrome.webview is missing).
import type { DownloadsState, GameState, Hello, Job, LibraryState, Live, OwnedList, Theme } from "./types";
import { englishList } from "./strings";

type Out = (m: unknown) => void;

const theme: Theme = {
  dark: true, text: "rgba(255,255,255,1)", text2: "rgba(255,255,255,0.851)", text3: "rgba(255,255,255,0.678)",
  card: "rgba(255,255,255,0.055)", cardStroke: "rgba(255,255,255,0.063)", control: "rgba(255,255,255,0.059)", control2: "rgba(255,255,255,0.082)",
  controlStroke: "rgba(255,255,255,0.071)", subtle2: "rgba(255,255,255,0.059)", subtle3: "rgba(255,255,255,0.039)", layer: "rgba(255,255,255,0.075)",
  divider: "rgba(255,255,255,0.082)", accent: "rgba(154,92,255,1)", accentText: "rgba(190,150,255,1)", onAccent: "#fff",
  success: "rgba(108,203,95,1)", solidBase: "rgba(32,32,32,1)", flyout: "rgba(44,44,44,0.96)", good: "rgba(46,160,67,1)",
  partial: "rgba(210,153,34,1)", bad: "rgba(209,59,59,1)", unknown: "rgba(139,148,158,1)", play: "rgba(120,60,230,1)", palette: null,
};

const hues = [210, 280, 20, 140, 330, 45, 190, 260, 0, 100];

/** A drawn cover: a gradient and the game's name, so the grid looks like covers without any real art. */
function art(name: string, i: number, w = 600, h = 900) {
  const a = hues[i % hues.length], b = (a + 60) % 360;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${a},55%,38%)'/><stop offset='1' stop-color='hsl(${b},60%,14%)'/></linearGradient></defs><rect width='100%' height='100%' fill='url(#g)'/><circle cx='${w * 0.75}' cy='${h * 0.3}' r='${w * 0.35}' fill='hsla(${b},80%,70%,0.18)'/><text x='50%' y='${h * 0.78}' font-family='Segoe UI' font-size='${w / 11}' font-weight='700' fill='white' text-anchor='middle'>${name}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const names = ["Night Harbor", "Iron Orchard", "Glass Circuit", "Lantern Road", "Tidal Forge", "Hollow Crown", "Sky Freight", "Ember Vale",
  "Quiet Signal", "Stone Choir", "Red Meridian", "Paper Moons", "Salt Engine", "Velvet Static", "North Relay", "Copper Bloom"];
const stores = ["Steam", "Epic", "Gog"];

function library(): LibraryState {
  const games: LibraryState["games"] = {};
  const owned: LibraryState["owned"] = {};
  names.forEach((n, i) => {
    const id = `g${i}`;
    games[id] = { id, title: n, label: stores[i % 3] === "Gog" ? "GOG" : stores[i % 3] === "Epic" ? "Epic Games" : "Steam", store: stores[i % 3], cover: i === 5 ? "missing.png" : art(n, i), installing: false, pinned: i < 3 };
  });
  for (let i = 0; i < 400; i++) {
    const id = `o${i}`;
    owned[id] = { id, name: `Owned game ${String(i).padStart(3, "0")}`, store: stores[i % 3], label: stores[i % 3], cover: art(`Owned ${i}`, i + 3), installed: false };
  }
  const ids = Object.keys(games);
  const byStore = (s: string) => ids.filter((_, i) => i >= 3 && stores[i % 3] === s);
  return {
    filter: "",
    summary: "331 h played  ·  65 of 520 achievements",
    count: `${ids.length} games  ·  400 not installed`,
    empty: null,
    tileSize: 0,
    toolbar: {
      collection: { label: "Collection", icon: { k: "oct", v: "stack" }, value: "All" },
      launchers: { label: "Launchers", icon: { k: "oct", v: "stack" }, value: "All" },
      sort: { label: "Sort by", icon: { k: "oct", v: "clock" }, value: "Last played" },
      filters: { label: "", icon: { k: "oct", v: "filter" }, value: "Filters", badge: 1 },
    },
    coverTags: { pin: true, opti: true, rs: true, rdx: true, uplus: true, dxvk: true, tech: true, time: true, ach: true },
    recent: {
      id: "g0", title: "Night Harbor", facts: "Played yesterday  ·  42.5 h played  ·  Steam",
      ach: { unlocked: 31, total: 48, text: "31 / 48 achievements" },
      hero: art("", 0, 1920, 620), logo: "missing-logo.png", week: "4 this week",
      unlocks: [0, 1, 2, 3, 4].map((i) => ({
        game: `g${i < 3 ? 0 : 1}`, gameTitle: i < 3 ? "Night Harbor" : "Iron Orchard", cover: art(names[i < 3 ? 0 : 1], i < 3 ? 0 : 1),
        key: `a${i}`, name: ["First light", "Harbor master", "No wake", "Orchard keeper", "Iron will"][i],
        description: "Finish the chapter without being seen.", when: i < 2 ? "today" : "2 days ago",
        percent: [42.1, 12.5, 3.2, 55, 8.8][i], tier: (["Bronze", "Silver", "Gold", "Bronze", "Gold"] as const)[i], icon: null,
      })),
    },
    sections: [
      { kind: "pinned", key: "pinned", count: 3, open: true, games: ids.slice(0, 3), owned: [] },
      { kind: "group", key: "store:Steam", label: "Steam", store: "Steam", count: byStore("Steam").length, open: true, games: byStore("Steam"), owned: Object.keys(owned).filter((_, i) => i % 3 === 0) },
      { kind: "group", key: "store:Epic", label: "Epic Games", store: "Epic", count: byStore("Epic").length, open: true, games: byStore("Epic"), owned: [] },
      { kind: "group", key: "store:Gog", label: "GOG", store: "Gog", count: byStore("Gog").length, open: false, games: byStore("Gog"), owned: [] },
    ],
    games,
    owned,
  };
}

let fraction = 0.31;

let mockHw: any = {
  machineName: "TEST-PC", subtitle: "",
  gpus: [{ name: "AMD Radeon RX 9060 XT", vendor: "AMD", vram: "16 GB", driver: "25.10.2", driverDate: "", techs: [] }],
  cpu: { name: "AMD Ryzen 7 7800X3D", cores: "8", threads: "16" },
  memory: { total: "32 GB", used: "14.2 GB", ratio: 0.44, modules: "", type: "DDR5", speed: "6000", part: "" },
  system: { windows: "Windows 11 Pro 25H2", board: "B650", bios: "" },
  drives: [{ title: "Games (D:)", detail: "1.2 TB free of 2 TB", ratio: 0.4 }],
  displays: [{ name: "LG OLED", gdi: "\\.\DISPLAY1", primary: true, summary: "3840 × 2160 · 120 Hz · HDR", hdrSupported: true, hdrOn: true, internal: false, currentW: 3840, currentH: 2160, currentHz: 120,
    modes: [{ w: 3840, h: 2160, rates: [60, 100, 120] }, { w: 2560, h: 1440, rates: [60, 120] }], brightnessReady: false, brightness: null, colorProfiles: [], colorDefault: null, colorDefaultName: "" }],
  switches: { hags: true, nightLight: false },
};
const history: number[] = Array.from({ length: 120 }, (_, i) => 30e6 + Math.sin(i / 7) * 8e6 + Math.random() * 4e6);

function job(id: string, name: string, i: number, extra: Partial<Job>): Job {
  return {
    id, name, store: stores[i % 3], storeLabel: stores[i % 3], cover: art(name, i), state: "downloading", stateText: "Downloading", tone: "accent",
    barTone: "accent", fraction, indeterminate: false, percent: `${Math.round(fraction * 100)}%`, words: "12.4 GB of 40.0 GB  ·  D:\\Games\\Night Harbor",
    live: true, direct: true, queued: false, cancelling: false, error: false, canPlay: false, launcherLabel: "Open in Steam", ...extra,
  };
}

function downloads(): DownloadsState {
  return {
    count: "2 downloads  ·  1 update available",
    loading: false,
    canCheck: true,
    checking: false,
    idle: "Your games are up to date. Last checked at 14:02.",
    live: [
      job("o1", "Owned game 001", 1, { wide: art("", 1, 1920, 620), speed: "31.2 MB/s", left: "14 min", peak: "44.0 MB/s", history: history.slice(), peakValue: 44e6, span: 300 }),
      job("o2", "Owned game 002", 2, { state: "waiting", stateText: "Queued", tone: "unknown", barTone: "partial", queued: true, fraction: 0, percent: "", words: "Epic  ·  starts when the download before it finishes" }),
    ],
    done: [job("o9", "Owned game 009", 9, { state: "done", stateText: "Installed", tone: "good", live: false, fraction: 1, canPlay: true, words: "Steam  ·  22.1 GB" })],
    pending: [{ id: "g4", name: "Tidal Forge", cover: art("Tidal Forge", 4) }],
    linked: ["Steam", "Epic", "Gog"],
    games: { open: false, summary: "400 games you own  ·  16 installed  ·  384 ready to install", logos: ["Steam", "Epic", "Gog"] },
    accounts: stores.map((s, i) => ({
      store: s, label: s + (i === 0 ? "  ·  player" : ""), linked: i < 2, detail: i < 2 ? "200 owned, 8 installed  ·  account" : "Not linked: its games are not listed here.",
      canSign: true, signedIn: i === 0, signLabel: i === 0 ? "Sign out" : "Sign in to download directly", signTip: "", signedLine: i === 0 ? "Signed in: Hybrid Launcher downloads and uninstalls these games itself." : null,
    })),
    roots: stores.map((s) => ({ store: s, label: s + "  ·  launcher's folder", path: `C:\\Games\\${s}`, chosen: false, launcherRoot: `C:\\Games\\${s}`, changeTip: "" })),
  };
}

const mockRunCheck = {
  verdict: "well", title: "Runs well on this PC", sub: "Above the minimum on graphics and processor", aside: "This PC vs minimum",
  rows: [
    { kind: "gpu", label: "Graphics · needs Radeon RX 5500 XT", have: "Radeon RX 9060 XT", delta: "+233%", tone: "ok" },
    { kind: "cpu", label: "Processor · needs Core i7-8700K", have: "Ryzen 5 5600X", delta: "+36%", tone: "ok" },
    { kind: "ram", label: "Memory · needs 16 GB", have: "16 GB", delta: "Enough", tone: "ok" },
    { kind: "disk", label: "Space · Games on C:", have: "76.5 GB free", delta: "Needs 62.5 GB more", tone: "bad" },
  ],
};

function owned(): OwnedList {
  const lib = library();
  return {
    loaded: true, anyLinked: true,
    items: Object.values(lib.owned).map((o, i) => ({ id: o.id, name: o.name, store: o.store, cover: o.cover, installed: i % 25 === 0, fav: i % 7 === 0, cols: i % 5 === 0 ? ["c1"] : [],
      sizeGb: o.store === "Steam" ? [4.2, 18, 35, 64, 110, 0.8, 140][i % 7] : null, run: o.store === "Steam" ? (["great", "well", "well", "close", "below", ""] as const)[i % 6] : null, deck: o.store === "Steam" ? (["verified", "playable", "", "unsupported", "verified"] as const)[i % 5] : null })),
    factsDone: 40, factsTotal: 60,
    stores: stores.map((s) => ({ store: s, label: s, installedOnly: false, problem: null })),
    collections: [{ id: "c1", name: "RPGs", color: "#4f9dff" }, { id: "c2", name: "Co-op", color: "#e05cb8" }],
  };
}

const marks: Record<string, string> = {
  Steam: "M12 0a12 12 0 1 1 0 24A12 12 0 0 1 12 0Zm0 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z",
  Epic: "M4 0h16v18l-8 6-8-6Z",
  Gog: "M2 2h20v20H2Zm4 4v12h12V6Z",
};

const artPicks: Record<string, number> = {};
function artState() {
  const kinds = [["Cover", "The library tile (portrait, 2:3)", 600, 900], ["Banner", "The wide picture at the top of the game's page", 1920, 620], ["Logo", "The title drawn on the banner", 800, 310], ["Icon", "The small picture in the game list", 256, 256]] as const;
  return {
    title: "Night Harbor", hasKey: true, match: "Night Harbor (2023)", keyPage: "https://www.steamgriddb.com/profile/preferences/api",
    kinds: kinds.map(([kind, hint, w, h], i) => ({ kind, name: kind, hint, mine: kind in artPicks, source: kind in artPicks ? "Your pick" : "From the store", pick: artPicks[kind] ?? null, src: art("Night Harbor", i, w / 2, h / 2) })),
    words: { artwork: "Artwork", close: "Close", chooseFile: "Choose a file…", useDefault: "Use the default picture", sgdb: "SteamGridDB", matched: "Matched to {0}", notThis: "Not this game?",
      cancel: "Cancel", choose: "Click to choose a picture, or drop one here", dropNow: "Drop to use this picture", drop: "Or drop a picture on the preview.", noResults: "No pictures of this kind on SteamGridDB yet.",
      retry: "Try again", animated: "Animated", search: "Search another game", changeKey: "Change the SteamGridDB key", keyBox: "Paste your SteamGridDB API key", saveKey: "Save key", getKey: "Get a free key",
      keyText: "SteamGridDB shares thousands of covers, banners, logos and icons made by its community. It asks for a free API key of your own." },
  };
}

export function connect(onMessage: (m: unknown) => void): Out {
  const event = (name: string, data: unknown) => setTimeout(() => onMessage({ t: "event", name, data }), 0);
  const reply = (id: number, data: unknown) => setTimeout(() => onMessage({ t: "reply", id, ok: true, data }), 0);
  const route = new URLSearchParams(location.search).get("route") ?? "library";
  let shellNow: any = null;
  let bp = new URLSearchParams(location.search).has("bp");
  let d = downloads();
  const live = (): Live => ({ sessions: { g1: "running" }, jobs: { o1: { state: "downloading", fraction, known: true, queued: false, error: false, text: "Downloading", installing: true } } });

  setInterval(() => {
    fraction = Math.min(1, fraction + 0.002);
    history.push(28e6 + Math.random() * 12e6);
    if (history.length > 300) history.shift();
    d = { ...d, live: [{ ...d.live[0], fraction, percent: `${Math.round(fraction * 100)}%`, history: history.slice() }, ...d.live.slice(1)] };
    event("downloads", d);
    event("live", live());
  }, 1000);

  return (m: any) => {
    console.debug("[mock] call", m.cmd, m.args);
    switch (m.cmd) {
      case "hello": {
        const hello: Hello = { strings: englishList(), theme, marks, route: route as Hello["route"], culture: "en-US" };
        reply(m.id, hello);
        shellNow = {
          window: { maximized: false, canGoBack: false, canGoForward: false, webUi: true, bigPicture: bp },
          system: { power: { hasBattery: true, percent: 76, charging: false }, gamepad: { connected: true, count: 1, kind: "xbox", names: ["Xbox Wireless Controller"] }, mutedForTests: true },
          title: { route, gameId: "", gameTitle: "", updateVersion: null, bellVisible: true, unread: 1, inbox: [], inboxKinds: [], inboxFilter: null, inboxUndoCount: 0 },
          sidebar: {
            open: true, width: 312, search: "", filterActiveCount: 0, downloadsActive: 2, downloadsUpdate: false,
            friendsVisible: true, friendsOnline: 4,
            profile: { hasProfile: true, id: "p1", name: "Lorenzo", initials: "L", avatar: null, tip: "Lorenzo: open your dashboard", accent: "#9a5cff" },
            grouped: true,
            pinned: names.slice(0, 3).map((n, i) => ({ id: `g${i}`, title: n, store: stores[i % 3], storeLabel: stores[i % 3], installDir: `C:\\Games\\${n}`, icon: "", state: i === 1 ? "running" : "stopped", installing: false })),
            groups: [
              { key: "store:Steam", label: "Steam", store: "Steam", folder: false, count: 5, folded: false, movable: true, games: names.slice(3, 8).map((n, i) => ({ id: `g${i + 3}`, title: n, store: "Steam", storeLabel: "Steam", installDir: `C:\\Games\\${n}`, icon: "", state: "stopped", installing: false })), owned: [], moreOwned: 0 },
            ],
            flatGames: [], flatOwned: [], moreOwned: 0, empty: null,
          },
        };
        event("shell", shellNow);
        event("library", library());
        if (route === "game") {
          event("route", { route: "game", args: { id: "g0" } });
          event("game", mockGame());
        }
        event("settings", settingsState());
        event("downloads", d);
        event("live", live());
        if (new URLSearchParams(location.search).has("art")) setTimeout(() => void import("./bridge").then((b) => b.openProps({ id: "g1", page: "library" })), 300);
        return;
      }
      case "shell.menu":
        reply(m.id, { id: m.args.id, owned: !!m.args.owned, running: false, installing: false, notInstalled: false, isCustom: false, fav: true, collections: [{ id: "c1", name: "RPGs", color: "#4f9dff", checked: true }] });
        return;
      case "shell.filters":
        reply(m.id, {
          list: !!m.args.list, collection: null, favCount: 3,
          collections: [{ id: "c1", name: "RPGs", count: 4, color: "#4f9dff" }],
          launchers: [{ key: "store:Steam", label: "Steam", store: "Steam", folder: false, count: "8", checked: false }],
          sorts: [{ key: "recent", label: "Last played" }, { key: "name", label: "Name" }],
          sort: "recent", descending: false, showNotInstalled: false, optiOnly: false, tech: [], groupByLauncher: true, showCoverOverlays: true,
          coverTags: [{ key: "pin", label: "Pinned", on: true }, { key: "time", label: "Play time", on: true }],
        });
        return;
      case "library.extras": {
        const out: Record<string, unknown> = {};
        for (const id of m.args.ids as string[]) {
          const n = Number(id.slice(1));
          out[id] = {
            mods: n % 2 ? [{ short: "Opti", color: "#3fb950", detail: "OptiScaler 0.8" }] : [],
            tags: n % 3 === 0 ? ["DLSS 4", "DLSS MFG", "FSR 4", "XeSS 2"] : ["FSR 3.1"],
            minutes: 60 * n + 30, time: `${n} hours`, timeShort: `${n} h`, timeTip: `Played ${n} hours`,
            ach: n % 2 === 0 ? { unlocked: n * 3, total: 48 } : null,
          };
        }
        reply(m.id, out);
        return;
      }
      case "props.get":
        reply(m.id, { id: m.args.id, title: "Night Harbor", close: "Close", pages: [{ id: "custom", title: "Customization", items: [{ heading: "Page parts" }] }, { id: "library", title: "Library", items: [
          { title: "Artwork", detail: "The store's pictures", control: { kind: "button", label: "Edit artwork…", action: "artwork" } }] }] });
        return;
      case "art.state":
        reply(m.id, artState());
        return;
      case "art.assets": {
        const k = m.args.kind as string, page = m.args.page as number;
        const [w, h] = k === "Cover" ? [600, 900] : k === "Banner" ? [1920, 620] : k === "Logo" ? [800, 310] : [256, 256];
        const assets = Array.from({ length: 30 }, (_, i) => ({ id: page * 100 + i + 1, url: "x", thumb: art(`${k} ${page * 30 + i + 1}`, i + page, w / 2, h / 2), tip: `${w} × ${h}, by someone`, author: "by someone", animated: i % 9 === 4 }));
        setTimeout(() => reply(m.id, { assets, more: page < 2, match: "Night Harbor (2023)" }), 500);
        return;
      }
      case "art.search":
        reply(m.id, [{ id: 7, name: "Night Harbor (2023)", plain: "Night Harbor" }, { id: 8, name: "Night Harbor: Tides (2025)", plain: "Night Harbor: Tides" }]);
        return;
      case "art.do":
        if (m.args.action === "use") artPicks[m.args.kind] = Number(String(m.args.arg).split("|")[0]);
        if (m.args.action === "reset") delete artPicks[m.args.kind];
        setTimeout(() => reply(m.id, artState()), 300);
        return;
      case "game.dash":
        reply(m.id, { cards: ["media", "spotlight", "news", "about", "requirements", "reviews"].map((id) => ({ id, wide: true, name: id[0].toUpperCase() + id.slice(1), open: true }))
          .concat(["achievements", "activity", "mods", "time", "details"].map((id) => ({ id, wide: false, name: id[0].toUpperCase() + id.slice(1), open: true }))) });
        return;
      case "game.achievements":
        reply(m.id, { items: [0, 1, 2].map((i) => ({ key: "a" + i, name: ["The Bright Lord", "Harbor Rat", "Last Ferry"][i], desc: "Find something about the past of the Wraith.", unlocked: true, icon: art("A" + i, i, 64, 64), when: "Today  ·  01:26", percent: [71.9, 40.2, 8.5][i], points: 15, tier: ["Bronze", "Silver", "Gold"][i] })) });
        return;
      case "game.activity":
        reply(m.id, { elsewhere: null, items: [{ day: "Today", kind: "ach", title: "The Bright Lord", detail: "Achievement unlocked", picture: null, time: "01:26" }, { day: "Today", kind: "play", title: "Played 3.6 hours", detail: null, picture: null, time: "00:10" }] });
        return;
      case "game.section": {
        const s = m.args.section as string;
        const shots = [0, 1, 2, 3, 4].map((i) => ({ thumb: art("Shot " + i, i, 320, 180), full: art("Screenshot " + i, i + 2, 1280, 720) }));
        if (s.startsWith("post:")) {
          const blocks = [
            { k: "Paragraph", t: "Thought you were done with the harbor? The harbor is not quite done with you.", l: 0 },
            { k: "Heading", t: "Ferry quest", l: 0 },
            { k: "Item", t: "Fixed the ferry that never docked where it should.", l: 0 },
            { k: "Item", t: "The lighthouse keeper now answers after the second visit.", l: 0 },
            { k: "Item", t: "A nested change, quieter.", l: 1 },
            { k: "Heading", t: "Photo mode", l: 0 },
            { k: "Item", t: "Added a photo mode with depth of field and filters.", l: 0 },
            { k: "Paragraph", t: "Photo mode opens from the pause menu. ".repeat(6), l: 0 },
          ];
          reply(m.id, { gid: s.slice(5), title: "Update 1.4.2 is out now!", summary: "Fixes for the ferry quest and a new photo mode.", excerpt: "", url: "x", buildUrl: "y", kind: "Update", kindName: "Update", update: true, when: "22 October, 12:06", image: art("Update", 3, 640, 360), build: "1234", mine: true, changes: 3, minRead: 4, yourCopy: "", yourTone: "", headings: ["Ferry quest", "Photo mode"], blocks, empty: "" });
          return;
        }
        const data: Record<string, unknown> = {
          media: { shots, movies: [] },
          about: { short: "A moody harbor city after dark, a missing lighthouse keeper and a ferry that never docks where it should.", lines: [], developers: "Lamplight Studio", publishers: "Harbor Games", genres: "Action, Adventure", release: "12 Mar 2024", metacritic: 84, website: "https://example.com", storeUrl: "https://example.com" },
          events: { spotlight: { gid: "g0", title: "Update 1.4.2", url: "x", kind: "Update", kindName: "Update", update: true, day: "Yesterday", summary: "Fixes for the ferry quest and a new photo mode.", image: art("Update", 3, 640, 360), build: "1234", buildUrl: null, version: "1.4.2", outline: [], points: ["Ferry quest fixes", "Photo mode", "Controller fixes"] },
            items: [0, 1, 2].map((i) => ({ gid: "g" + (i + 1), title: ["Winter event", "Patch 1.4.1", "Dev diary"][i], url: "x" + i, kind: ["Event", "SmallUpdate", "News"][i], kindName: ["Event", "Small update", "News"][i], update: i === 1, day: ["3 days ago", "Last week", "Last month"][i], summary: "Lanterns light up the harbor until the end of the month.", image: art("News " + i, i + 4, 320, 180), build: null, buildUrl: null, version: null, outline: [], points: [] })), history: "x" },
          requirements: { min: [{ name: "OS", value: "Windows 10" }, { name: "Memory", value: "8 GB" }], rec: [{ name: "OS", value: "Windows 11" }, { name: "Memory", value: "16 GB" }] },
          reviews: { label: "Very Positive", recentLabel: "Positive", up: 8200, down: 900, share: 0.9, url: "x", top: [{ author: "Rin", up: true, hours: "42 h", posted: "2 weeks ago", text: "Great atmosphere and a harbor you want to get lost in.", helpful: "10", url: "x" }], recent: [] },
          hltb: { main: 12, extra: 20, complete: 38, all: 22, url: "x", foot: null }, scores: null, wikis: null, languages: null, controllers: null,
        };
        reply(m.id, data[s] ?? null);
        return;
      }
      case "settings.tab":
        mockSettingsTab = String(m.args.tab);
        event("settings", settingsState());
        return;
      case "mods.open":
        event("mods", modsState(String(m.args.id ?? "")));
        return;
      case "opti.open":
        event("opti", optiState(String(m.args.id ?? "")));
        return;
      case "opti.do": {
        const a = m.args as { action: string; arg?: string };
        if (a.action === "channel") mockOpti.channel = a.arg as "Stable";
        if (a.action === "notify") mockOpti.notifyOn = a.arg === "on";
        event("opti", optiState(mockOpti.id));
        return;
      }
      case "auto.open":
        event("auto", autoState());
        return;
      case "auto.do": {
        const a = m.args as { action: string; id?: string; on?: boolean };
        if (a.action === "tick") autoTicks[a.id as string] = !!a.on;
        if (a.action === "details") autoDetails = !autoDetails;
        event("auto", autoState());
        return;
      }
      case "game.hdr":
        mockHdr.smart = !!m.args.on;
        event("game", mockGame());
        return;
      case "game.cloudMenu":
        reply(m.id, [
          { text: "Last upload 19/11/2026, 01:26 · 120 MB", enabled: false }, { text: "Syncs: saves, game settings", enabled: false }, { sep: true },
          { text: "Sync now", glyph: "", act: "sync", enabled: true }, { text: "Use the cloud's saves now", glyph: "", act: "restore", enabled: true },
          { text: "Restore an older copy", glyph: "", enabled: true, sub: [{ text: "19 Nov 2026, 01:26 · 120 MB", act: "old", arg: "1", enabled: true }, { text: "18 Nov 2026, 22:10 · 118 MB", act: "old", arg: "2", enabled: true }] },
          { sep: true }, { text: "Open the saves folder", glyph: "", act: "open", enabled: true }, { sep: true },
          { text: "Leave this game out", glyph: "", act: "out", enabled: true }, { text: "Cloud saves settings", glyph: "", act: "settings", enabled: true },
        ]);
        return;
      case "shell.bigPicture":
        bp = !!m.args.on;
        shellNow = { ...shellNow, window: { ...shellNow.window, bigPicture: bp } };
        event("shell", shellNow);
        break;
      case "game.bpCard": {
        const id = String(m.args.id), n = Number(id.slice(1)) || 0, nm = names[n] ?? "Game";
        reply(m.id, { id, title: nm, hero: art(nm, n, 1920, 1080), hasHero: true, logo: null, playTime: `${n * 3 + 2} h`, lastPlayed: n === 0 ? "Today" : `${n} days ago`, minutes: (n * 3 + 2) * 60,
          mods: n % 2 === 0 ? [{ short: "Opti", name: "OptiScaler", color: "#3fb950", detail: "OptiScaler 0.9.4", tab: "opti", version: "0.9.4" }, { short: "RS", name: "ReShade", color: "#F07F2A", detail: "ReShade 6.2", tab: "mods", version: "6.2.0" }] : [],
          ach: { unlocked: 12 + n, total: 48, percent: Math.round(((12 + n) / 48) * 100), bronze: 8, silver: 3, gold: 1 + (n % 2), platinum: false },
          api: "DirectX 12", storeLabel: stores[n % 3], fav: n % 3 === 0, notInstalled: false, installing: false, hltb: { main: 12, extra: 20, comp: 38 }, postGame: null });
        return;
      }
      case "game.bpDetails": {
        const id = String(m.args.id);
        reply(m.id, { id, shortDesc: "A moody harbor city after dark, a missing lighthouse keeper and a ferry that never docks where it should.", developers: "Lamplight Studio", publishers: "Harbor Games", genres: "Action, Adventure", release: "12 Mar 2024", metacritic: 84, size: "64.2 GB",
          screenshots: [0, 1, 2, 3, 4].map((i) => ({ thumb: art("Shot " + i, i, 320, 180), full: art("Screenshot " + i, i + 2, 1280, 720) })),
          requirements: { min: [{ name: "OS", value: "Windows 10 64-bit" }, { name: "Processor", value: "Ryzen 5 2600" }, { name: "Memory", value: "8 GB" }, { name: "Graphics", value: "RTX 2060" }], rec: [{ name: "OS", value: "Windows 11" }, { name: "Processor", value: "Ryzen 7 5800X" }, { name: "Memory", value: "16 GB" }, { name: "Graphics", value: "RTX 3070" }] },
          achievements: [0, 1, 2, 3, 4, 5].map((i) => ({ key: "a" + i, name: ["The Bright Lord", "Harbor Rat", "Last Ferry", "Keeper", "Night Owl", "Lantern"][i], description: "Find something about the past of the Wraith.", unlocked: i < 3, percent: [71.9, 40.2, 8.5, 22, 5, 60][i], tier: (["Bronze", "Silver", "Gold"] as const)[i % 3], icon: art("A" + i, i, 64, 64) })),
          tech: [{ text: "DLSS 4", frameGen: false }, { text: "FSR 3.1", frameGen: true }],
          runCheck: mockRunCheck, deck: "verified", deckLabel: "Verified", controller: "Full, with DualSense",
          features: ["Single-player", "Steam Achievements", "Full controller support", "Steam Cloud", "HDR available", "Family Sharing"] });
        return;
      }
      case "game.bpFeed": {
        const ev = (i: number) => ({ gid: "e" + i, title: ["Update 1.4.2 is out now", "Winter event", "Patch 1.4.1", "Dev diary"][i], url: "x", kind: ["Update", "Event", "SmallUpdate", "News"][i], kindName: ["Update", "Event", "Small update", "News"][i], update: i !== 1 && i !== 3, day: ["Yesterday", "3 days ago", "Last week", "Last month"][i], summary: "Fixes for the ferry quest and a new photo mode, plus controller fixes.", image: art("News " + i, i + 4, 640, 360), build: null, buildUrl: null, version: i === 0 ? "1.4.2" : null, outline: [], points: i === 0 ? ["Ferry quest fixes", "Photo mode", "Controller fixes"] : [] });
        reply(m.id, { id: String(m.args.id), spotlight: ev(0), news: [1, 2, 3].map(ev), history: null, scores: { metascore: 84, criticVerdict: "Generally favorable", criticReviews: "62 critic reviews", userScore: 7.9, userRatings: "1,204 ratings", url: "x", notes: null }, reviews: { label: "Very Positive", recentLabel: "Positive", up: 8200, down: 900, share: 0.9, url: "x" } });
        return;
      }
      case "opti.wiki": {
        const L = (t: string) => ({ runs: [{ t, b: false, i: false, c: false, l: null }], level: 0, heading: false, image: null });
        reply(m.id, { found: true, title: "Night Harbor", url: "x", listUrl: "y",
          summary: [{ name: "Status", value: "Working" }, { name: "Upscalers", value: "DLSS, FSR 2/3, XeSS" }, { name: "Frame generation", value: "OptiFG, Nukem" }, { name: "Tested on", value: "0.9.4" }],
          cards: [
            { name: "Setup", glyph: "E713", tone: "", lines: [L("Rename OptiScaler.dll to dxgi.dll and put it next to the game exe."), L("Turn on the overlay with Insert.")] },
            { name: "Known issues", glyph: "E7BA", tone: "partial", lines: [L("The HUD flickers with frame generation on; turn on HUDfix."), L("Motion blur smears with FSR 3.1.")] },
            { name: "Frame generation", glyph: "E9F5", tone: "", lines: [L("OptiFG works with the game's own DLSS inputs. Nukem's mod also works but needs the DLSSG spoof."), L("Lock the frame rate below the refresh rate for the best pacing."), L("A third line to make this part taller than its neighbour.")] },
            { name: "Notes", glyph: "E70B", tone: "", lines: [L("Tested on an RX 9070 XT and an RTX 4070.")] },
          ] });
        return;
      }
      case "hw.refresh":
        event("hardware", mockHw);
        break;
      case "hw.setNightLight":
        mockHw = { ...mockHw, switches: { ...mockHw.switches, nightLight: !!m.args.on } };
        event("hardware", mockHw);
        break;
      case "dl.games":
        d = { ...d, games: { ...d.games, open: !!m.args.open } };
        if (m.args.open) event("downloads.owned", owned());
        event("downloads", d);
        break;
    }
    if (m.id) reply(m.id, null);
  };
}


function modsState(id: string) {
  const chk = (ok: boolean | null, title: string, detail: string | null = null) => ({ ok, title, detail });
  const dx = { github: "https://github.com/doitsujin/dxvk", compactReason: null, tips: [], checks: [chk(true, "DirectX 11 game: DXVK applies")], flavors: [{ id: "dxvk", name: "DXVK" }, { id: "async", name: "DXVK-gplasync" }], flavor: "dxvk", apis: [{ id: "d3d11", name: "Direct3D 11" }], api: "d3d11", releases: [{ version: "2.5.1", label: "2.5.1 (newest)" }], version: "2.5.1", hint: "Translates Direct3D to Vulkan.", canInstall: true, canUninstall: false, installedSame: false, options: null };
  const setup = { method: "amd", ready: false, done: 1, total: 3, title: "Setup", sub: "", actionLabel: null, actionDirect: null, parts: [] };
  return {
    id, dir: "C:\Games\Night Harbor", reading: false, subtitle: "2 mods  ·  23 files  ·  no conflicts", checkedAt: "Checked at 14:02", canUninstallAll: true, ignoredCount: 0,
    rows: [
      { key: "opti", name: "OptiScaler", tint: "#B38BFF", section: "opti/install", version: "0.9.4", loaded: "as dxgi.dll, loaded by Windows", byHybrid: true, problemCount: 0, broken: false, statusText: "Working", canUninstall: true, noUninstallTip: "", files: [{ file: "dxgi.dll", what: "OptiScaler", version: "0.9.4", how: "loaded by Windows", problem: false }, { file: "OptiScaler.ini", what: "Settings", version: "", how: "read by OptiScaler", problem: false }] },
      { key: "reshade", name: "ReShade", tint: "#F07F2A", section: "mods/reshade", version: "6.2.0", loaded: "as ReShade64.dll, loaded by OptiScaler", byHybrid: true, problemCount: 0, broken: false, statusText: "Working", canUninstall: true, noUninstallTip: "", files: [] },
      { key: "luma", name: "Luma", tint: "#FF8A3D", section: "mods/luma", version: "", loaded: "by hand", byHybrid: false, problemCount: 1, broken: true, statusText: "Problem", canUninstall: false, noUninstallTip: "Put in by hand", files: [] },
    ],
    problems: [{ id: "p1", title: "Luma is loaded twice", detail: "ReShade64.dll and Luma.addon64 both hook the same call.", fix: "Fix it" }],
    otherFiles: [{ file: "d3d11.dll", what: "Windows", version: "10.0", how: "system" }],
    job: null,
    reshade: { installed: true, tone: "good", title: "ReShade 6.2.0", sub: "Loaded through OptiScaler", footprint: "42 MB", versions: [{ version: "6.2.0", label: "6.2.0" }], selectedVersion: "6.2.0", addon: false, editionHint: "", optiIni: true, throughOpti: true, optiReplaced: false, optiDllMissing: false, presets: [], hasPresetsDir: false, ini: null, hasIni: true, hasShaders: true, hasLog: false, saved: [], busy: false },
    renodx: { loaded: true, failed: false, wikiUrl: "x", engine: "Unreal", checks: [chk(true, "ReShade is installed")], cards: [], hidden: 0, installed: [], catalog: [], busy: false },
    luma: { loaded: true, failed: false, checks: [], cards: [], hidden: 0, catalog: [], busy: false },
    dxvk: dx, vkd3d: { ...dx, github: "https://github.com/HansKristian-Work/vkd3d-proton" },
    dlss5: { hasAmdTab: true, busy: null, locked: false, summary: "Off", activePill: "Off", activeOn: false, setupOverview: setup, setupAmd: setup, setupF5: setup, gpuName: "AMD Radeon RX 9060 XT", gpuTier: "ok", gpuTone: "good", driver: null, methods: [], noAmdNote: false, model: { stored: false, detail: "", fits: [], rtxNote: false, globalOn: false, gameOn: false }, amd: { way: "opti", installedOpti: true, installedReShade: false, stageTag: null, stageNetworks: null, stageHasReShade: false, rsTitle: null, rsDetail: null, routes: [], route: "", optiBlocked: null, optiTitle: null, optiDetail: null, canPutReShade: false, canPutOpti: true, settings: null }, f5: { hasAmd: true, rtx: false, backend: "auto", backendNow: "auto", f5Low: false, ini: null }, logs: [], targetDir: null },
  };
}

let mockSettingsTab = "appearance";
function settingsState() {
  const lang = [{ key: "auto", label: "Automatic" }, { key: "en", label: "English" }, { key: "it", label: "Italiano" }];
  const tint = (g: string) => ({ id: g, name: g, info: "", glyph: "", tint: "#9A7CFF", on: true });
  return {
    tab: mockSettingsTab,
    appearance: { language: "auto", languages: lang, needsRestart: false, palette: "hybrid", palettes: [{ key: "hybrid", name: "Hybrid", description: "The launcher's own palette", bg: "#1b1530", accent: "#9a5cff" }, { key: "dark", name: "Dark", description: "Neutral dark", bg: "#202020", accent: "#60cdff" }], myColours: { accent: "#9a5cff", tint: "#9a5cff", background: "#1b1530", backdropOn: false, text: "#ffffff", textOn: false }, material: true, shading: false, interfaceSize: 1, interfaceSizes: [0.9, 1, 1.1, 1.25], scrollBarsShown: false, webUi: true, tabIcons: "colored", iconSpots: [{ key: "tabs", label: "Game page tabs", description: "An icon before each tab", on: true }], pageParts: [{ key: "tags", label: "Tags under the title", on: true }, { key: "hdr", label: "HDR button", on: true }] },
    features: { hardwareAccel: true, pauseInGame: true, backgroundSaver: true, featuresSummary: "", closeToTray: true, hideWhilePlaying: false, startWithWindows: false, startOpensWindow: true, startInBigPicture: false, tabs: [tint("auto"), tint("opti")], showCoverOverlays: true, coverTags: [{ key: "tech", label: "Upscaler tags", on: true }, { key: "opti", label: "OptiScaler", on: true }], github: { signedIn: true, canSignIn: true, cliLogin: null, limited: false, about: "Signed in as LorenzoKy" }, backupGameFiles: true, modBackupsMode: "smart", modBackupsModes: [{ key: "smart", label: "Smart" }, { key: "all", label: "Everything" }], showHltb: true, showMetacritic: true, scanSteam: true, scanEpic: true, scanGog: true, scanXbox: false, scanUbisoft: false, scanEa: false, scanRockstar: false, libraries: ["C:\Library"], customGames: [], hiddenGames: [] },
    controller: { connected: "No controller", gamepadInput: true, buttons: [{ action: "back", name: "Back", description: "Go back", button: "B" }], choices: [{ key: "B", label: "B" }], buttonsChanged: false, homeButton: true, homeTrigger: "press", homeOpens: "home", homeGoesBack: false, homePlayStation: false },
    achievements: { popupsOn: true, previewGames: [{ id: "g0", title: "Night Harbor" }], look: "ps5", corner: "bottomRight", placeX: 0, placeY: 0, screen: "primary", size: "medium", style: "ps5", customColor: "#9a5cff", seconds: 6, showRarity: true, lookBack: "#000000", lookText: "#ffffff", lookColours: {}, text: { steam: "", local: "", xbox: "", gog: "", epic: "", epicCheck: "", folders: "", foldersMore: "", xboxWho: "", screenshot: "", history: "" }, opacity: 100, soundMode: "ps5", soundVolume: 60, soundPresets: [], matchedPreset: null, canSavePreset: false, tiers: [], sources: { steam: true, steamAvailable: true, local: true, localCount: 2, localRootsCount: 1, localFolders: [], xbox: false, xboxAvailable: false, xboxSignedIn: false, xboxGamertag: "", xboxLivePopups: false, gog: true, gogSignedIn: false, epic: true, epicSignedIn: false, epicRefused: false }, extras: { screenshot: false, screenshotWithPopup: false, screenshotDir: "", screenshotCustom: false, progressOn: true, progressStep: 10, rumble: false, historyOn: true, historyCount: 12, historyLatest: "" } },
    notifications: { showBell: true, keepDays: 30, inboxCount: 1, optiFollowCount: 1, optiFollowText: "", optiInbox: true, optiPopup: true, ultraInbox: true, ultraPopup: false, appInbox: true, appPopup: true, quietWhilePlaying: true },
    cloud: { enabled: false, oneDriveFolder: null, oneDriveEmail: null, oneDriveUse: false, megaSignedIn: false, megaEmail: null, megaUse: false, folderPath: null, folderExists: false, folderUse: false, keepVersions: 5, canSyncAll: false, syncConfig: false, configKey: "", lastSync: null, oneDriveText: "", megaText: "", configText: "", syncState: null },
    storage: { autoUpdateGames: true, shortcutOnInstall: false, savedVersionsSummary: "6 versions", savedVersions: [], oldNightliesCount: 0, oldNightliesSize: "0 MB", cacheBudgetGb: 2, budgetChoices: [1, 2, 5], pageCacheText: "", customBuildsDir: "", customBuildsIsDefault: true, dataRoot: "", cacheText: "", customBuildsText: "", oldNightliesText: "", oldNightliesButton: "" },
    about: { version: "3.0.0", friendlyVersion: "3.0.0-rc.1", updateVersion: null, checkAppUpdates: true, updateStatus: "Up to date" },
  };
}

const mockOpti = { id: "", channel: "Stable" as "Stable" | "Nightly" | "Fork" | "Custom", notifyOn: false };
function optiState(id: string) {
  mockOpti.id = id;
  return {
    id, state: "installed", pill: "Installed", headline: "OptiScaler 0.9.4 final", headlineTip: null, build: "Official stable release", detail: "", tag: "v0.9.4",
    dll: "dxgi.dll", built: "13 Nov 2026, 07:30", date: null, nr: false, files: "202 MB in 19 files", update: null,
    swap: [{ name: "dxgi.dll", text: "", current: true, enabled: true }, { name: "winmm.dll", text: "", current: false, enabled: true }],
    channel: mockOpti.channel, versions: ["Latest (v0.9.4)", "v0.9.3", "v0.9.2"], version: 0, placeholder: "Loading versions…",
    forks: [{ repo: "example/OptiScaler-fork", name: "Example fork", user: false }], fork: null,
    hint: "Tested releases, published less often than nightly builds.", customTip: null,
    notify: { on: mockOpti.notifyOn, text: "A Windows notification when a new Stable version comes out. Only this one: the other channels and forks are turned on apart." },
    setup: { dll: "dxgi.dll", dlls: ["dxgi.dll", "winmm.dll", "version.dll"], gpu: 0, gpuHint: "The setup asks which GPU you use. Detected: AMD / Intel.", nvidia: false, spoofing: true, patcher: true, patcherSupported: false, patcherHint: "This game is not in OptiPatcher's list, so the setup will skip it. Asked only on AMD / Intel.", oldFiles: true, summary: ["dxgi.dll", "AMD / Intel", "spoofing on", "OptiPatcher if supported"], starTip: null },
    step: "", installLabel: "Reinstall", installHint: "v0.9.4 is installed. Reinstalling keeps your settings.", canInstall: true, canUninstall: true, ini: true, busy: false, job: null, log: "", logFailed: false, releasesUrl: "x", customDir: "",
  };
}

const mockHdr = { smart: false };
const autoTicks: Record<string, boolean> = { opti: true, reshade: true, dlss5: false };
let autoDetails = false;
function autoState() {
  const mk = (id: string, name: string, why: string, extra: Record<string, unknown> = {}) => ({
    id, name, state: "none", inGame: false, checked: !!autoTicks[id], canTick: true, locked: false, replaceable: false, why, pill: null, pillTone: null,
    generic: null, target: id === "opti" ? "opti" : "mods", matchNote: null, settings: autoDetails ? ["Settings: DLSS inputs, Output scaling 1.0", "File name: dxgi.dll"] : [], options: null, ...extra,
  });
  return {
    id: "g0", missingDir: false,
    facts: [{ text: "DX12", tone: "neutral", tip: null }, { text: "DLSS 4 found", tone: "good", tip: null }, { text: "RTX card", tone: "accent", tip: null }, { text: "Anti-cheat: none", tone: "good", tip: null }, { text: "Game is running", tone: "partial", tip: null }],
    apiNote: "Reads the game's folder: DirectX 12, upscalers DLSS 4 and FSR 3.1.",
    items: [
      mk("opti", "OptiScaler", "Adds FSR, XeSS and DLSS upscalers and frame generation to any game that has one.", { inGame: true, pill: "Installed", pillTone: "good", options: { sources: [{ key: "stable", name: "OptiScaler (stable)" }, { key: "nightly", name: "OptiScaler (nightly)" }], source: "stable", versions: [{ tag: "v0.8", label: "0.8.1 (newest)" }, { tag: "v0.7", label: "0.7.9" }], version: "v0.8", dlls: [{ value: "dxgi.dll", label: "dxgi.dll" }, { value: "winmm.dll", label: "winmm.dll" }], dll: "dxgi.dll" } }),
      mk("reshade", "ReShade", "Post-processing shaders; goes in as ReShade64.dll so OptiScaler loads it.", { options: { addon: false, addonLocked: false, versions: ["6.2.0", "6.1.1"], version: "6.2.0" } }),
      mk("dlss5", "DLSS 5", "Neural rendering for supported games; needs an OptiScaler build with F5.", { pill: "Select a method", pillTone: "partial", options: { ways: [{ id: "f5", name: "F5 (janblade)" }, { id: "amd", name: "DLSSNR-AMD" }], pending: true, modelText: "No model file yet", hasModel: false } }),
      mk("renodx", "RenoDX", "HDR for this game. A generic mod covers its engine.", { generic: "Unreal", options: { mods: [{ name: "renodx-ue", label: "Unreal Engine (generic)" }], mod: "renodx-ue" } }),
      mk("dxvk", "DXVK", "Vulkan translation for DX9-11 games.", { options: { releases: [{ key: "2.5", label: "2.5.1" }], release: "2.5" } }),
    ],
    notHere: [{ name: "Ultra+", why: "No profile for this game" }, { name: "Luma", why: "No mod for this game" }],
    resolved: ["ReShade goes in as ReShade64.dll so OptiScaler can load it."],
    details: autoDetails, custom: true, running: false, busy: false, status: "Ready: 2 mods ticked.",
    canGo: true, goLabel: "Install 2 mods", canUninstall: true, uninstallLabel: "Uninstall 1",
    results: [{ id: "opti", name: "OptiScaler", ok: true, text: "Installed 0.8.1 as dxgi.dll", target: "opti" }, { id: "reshade", name: "ReShade", ok: false, text: "The download failed: no network", target: "mods" }],
  };
}

/** A made-up installed game for the game page (?route=game). */
function mockGame(): GameState {
  return {
    id: "g0", title: "Night Harbor", store: "Steam", storeLabel: "Steam", storeTip: "Open in Steam", hero: art("Night Harbor", 0, 1920, 620), hasHero: true, logo: null,
    meta: "Action adventure  ·  2024", api: "DX12", apiTip: "DirectX 12", exeLine: "", exeAlert: false, notInstalled: false, installing: false, mode: "play",
    lastPlayed: "Yesterday", playTime: "42 hours", playTip: "", download: null, update: true, updateTip: "Version 1.4.2 is available",
    hdr: { smart: mockHdr.smart, windowsOn: true, capable: true, enabled: true, tip: "HDR" }, args: "", argsShown: false, argsOk: true, fav: true,
    cloud: { busy: false, glyph: "", color: "#4FC3F7", text: "Synced", synced: true, tip: "Cloud saves" },
    folder: { size: "58.2 GB", tip: "Game folder", saves: { size: "120 MB", tip: "Saves" }, config: { size: "4 MB", tip: "Config" } },
    ach: { unlocked: 18, total: 48, platinum: false, summary: "18 of 48" },
    postGame: { key: "s1", when: "Yesterday, 21:40", duration: "1 h 25 min", minutes: 85, unlockedCount: 18, totalCount: 48, unlocks: [0, 1, 2].map((i) => ({ key: "a" + i, name: ["The Bright Lord", "Harbor Rat", "Last Ferry"][i], description: "Find something.", percent: [71.9, 40.2, 8.5][i], tier: ["Bronze", "Silver", "Gold"][i], icon: art("A" + i, i, 64, 64), when: "Yesterday" })) },
    links: [{ kind: "steam", label: "Steam" }, { kind: "wiki", label: "Wiki" }, { kind: "pcgw", label: "PCGamingWiki" }],
    tech: [{ text: "DLSS 4", frameGen: false, tip: "" }, { text: "FSR 3.1", frameGen: false, tip: "" }, { text: "DLSS MFG", frameGen: true, tip: "" }],
    badges: [{ name: "OptiScaler", detail: "0.8", tab: "opti", color: "#3fb950" }, { name: "ReShade", detail: "6.2", tab: "mods", color: "#E05CB8" }],
    modProblems: 0,
    tabs: [
      { id: "overview", name: "Overview", info: "", glyph: "", tint: "#9A7CFF", web: true, home: true },
      { id: "auto", name: "Auto", info: "", glyph: "", tint: "#F2B82E", web: true, home: true },
      { id: "opti", name: "OptiScaler", info: "", glyph: "", tint: "#3FC26A", web: true, home: false, subtabs: [{ id: "install", label: "Install", glyph: "", tint: "#3FC26A" }, { id: "plugins", label: "Plugins & DLLs", glyph: "", tint: "#3FC26A" }, { id: "quick", label: "Quick Panel", glyph: "", tint: "#3FC26A" }, { id: "settings", label: "Settings", glyph: "", tint: "#3FC26A" }, { id: "wiki", label: "Wiki", glyph: "", tint: "#3FC26A" }, { id: "notes", label: "Release notes", glyph: "", tint: "#3FC26A" }] },
      { id: "mods", name: "Mods", info: "", glyph: "", tint: "#E05CB8", web: true, home: false },
      { id: "ach", name: "Achievements", info: "", glyph: "trophy", tint: "#F2B82E", web: true, home: false },
      { id: "notes", name: "Notes", info: "", glyph: "", tint: "#4FC3F7", web: true, home: false },
    ],
    tab: "overview",
  };
}
