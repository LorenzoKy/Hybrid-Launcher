// The web pages. Each page is made the first time it is shown and then kept: going from one to the other, or back to one,
// only changes which shows (the snappy rule "a return never rebuilds"), and each keeps its scroll where it was left.
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fire, routeAt, useStore } from "./bridge";
import { ContextMenu } from "./components/ContextMenu";
import { CustomizeModal } from "./components/CustomizeModal";
import { Properties } from "./components/Properties";
import { FiltersPopover } from "./components/FiltersPopover";
import { FriendsModal } from "./components/FriendsModal";
import { ScrollToTop } from "./components/ScrollToTop";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { ToastStack } from "./components/ToastStack";
import { ModJobBar } from "./components/ModJobBar";
import { TooltipHost } from "./components/TooltipHost";
import { Downloads } from "./pages/Downloads";
import { GameShadcn } from "./pages/GameShadcn";
import { Home } from "./pages/Home";
import { Modals } from "./components/Modal";
import { Tour } from "./components/Tour";
import { FeaturePicker } from "./components/FeaturePicker";
import { Hardware } from "./pages/Hardware";
import { Library } from "./pages/Library";
import { ModsHub } from "./pages/ModsHub";
import { Profile } from "./pages/Profile";
import { Settings } from "./pages/Settings";
import { initBpAudio, playBpSound } from "./bigpicture/bpAudio";
import { measureShow } from "./timing";
import { onScaleChange, pageWidth } from "./scale";

const Game = lazy(() => import("./pages/Game").then((m) => ({ default: m.Game })));
const GameFluent = lazy(() => import("./pages/GameFluent").then((m) => ({ default: m.GameFluent })));
const loadBigPicture = () => import("./bigpicture/BigPicture");
const loadBpProperties = () => import("./bigpicture/BpProperties");
const BigPicture = lazy(() => loadBigPicture().then((m) => ({ default: m.BigPicture })));
const BpProperties = lazy(() => loadBpProperties().then((m) => ({ default: m.BpProperties })));

// Which drawing of the game page: the build's VITE_GAME_STYLE (fluent, shadcn or classic), or ?style= in the browser.
const gameStyle = new URLSearchParams(location.search).get("style") ?? (import.meta.env.VITE_GAME_STYLE as string | undefined) ?? "shadcn";

export function App() {
  const ready = useStore((s) => s.ready);
  const route = useStore((s) => s.route);
  const routeId = useStore((s) => s.routeId);
  const shell = useStore((s) => s.shell);
  const stageRef = useRef<HTMLElement>(null);
  const [made] = useState(() => new Set<string>(["library", "downloads"]));
  const [compact, setCompact] = useState(() => pageWidth() < 760);
  const [paneOpen, setPaneOpen] = useState(true);
  const [paneWidth, setPaneWidth] = useState(312);
  const [sbResizing, setSbResizing] = useState(false);

  useEffect(() => {
    if (shell?.sidebar) {
      setPaneOpen(shell.sidebar.open);
      setPaneWidth(shell.sidebar.width || 312);
    }
  }, [shell?.sidebar.open, shell?.sidebar.width]);

  useEffect(() => {
    const onResize = () => setCompact(pageWidth() < 760);
    window.addEventListener("resize", onResize);
    const off = onScaleChange(onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      off();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shell?.window.bigPicture) return;
      if (e.key === "F11" || (e.altKey && e.key === "Enter")) {
        e.preventDefault();
        fire("shell.bigPicture", { on: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shell?.window.bigPicture]);

  if (route) made.add(route);
  useLayoutEffect(() => {
    if (ready && route && routeAt() > 0) measureShow(route, routeAt());
  }, [ready, route]);
  const bigPicture = !!shell?.window.bigPicture;
  const prevBpRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!ready) return;
    initBpAudio();
    // Preload Big Picture chunks during idle time after initial Desktop paint so opening BP stays instant.
    const id = window.setTimeout(() => {
      void loadBigPicture();
      void loadBpProperties();
    }, 2500);
    return () => window.clearTimeout(id);
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    if ((prevBpRef.current === null && bigPicture) || (prevBpRef.current !== null && prevBpRef.current !== bigPicture)) {
      playBpSound(bigPicture ? "enter" : "exit");
    }
    prevBpRef.current = bigPicture;
  }, [ready, bigPicture]);

  if (!ready) return null;

  return (
    <div className={"shell-root" + (sbResizing ? " sb-resizing" : "")}>
      {!bigPicture && <TitleBar paneWidth={paneWidth} paneOpen={paneOpen} compact={compact} />}
      <div className="shell-body" style={bigPicture ? { display: "none" } : undefined}>
        {!bigPicture && (
          <Sidebar
            width={paneWidth}
            open={compact ? false : paneOpen}
            compact={compact}
            onResizingChange={setSbResizing}
            onWidthChange={(w, save) => {
              setPaneWidth(w);
              if (save) fire("shell.pane", { width: w, save: true });
            }}
            onToggleOpen={() => {
              const next = !paneOpen;
              setPaneOpen(next);
              fire("shell.pane", { open: next });
            }}
          />
        )}
        <main className="page-stage" ref={stageRef}>
          {made.has("library") && <Library active={route === "library"} />}
          {made.has("mods") && <ModsHub active={route === "mods"} />}
          {made.has("downloads") && <Downloads active={route === "downloads"} />}
          {made.has("hardware") && <Hardware active={route === "hardware"} />}
          {made.has("profile") && <Profile active={route === "profile"} />}
          {made.has("settings") && <Settings active={route === "settings"} />}
          {made.has("game") && (
            gameStyle === "shadcn"
              ? <GameShadcn active={route === "game"} />
              : <Suspense fallback={<div className="center-pad"><div className="spinner" /></div>}>
                  {gameStyle === "classic" ? <Game active={route === "game"} /> : <GameFluent active={route === "game"} />}
                </Suspense>
          )}
          {made.has("home") && <Home active={route === "home"} />}
          <ScrollToTop stageRef={stageRef} route={route} routeId={routeId} />
        </main>
      </div>
      {bigPicture && <Suspense fallback={null}><BigPicture /></Suspense>}
      <ContextMenu />
      <FiltersPopover />
      <FriendsModal />
      <ToastStack />
      <ModJobBar bigPicture={bigPicture} />
      <TooltipHost bigPicture={bigPicture} />
      {bigPicture ? <Suspense fallback={null}><BpProperties /></Suspense> : <Properties />}
      <CustomizeModal />
      <FeaturePicker />
      <Modals />
      <Tour />
    </div>
  );
}
