// Spike: the game page drawn with Fluent UI React v9 (the same design system as WinUI), to see whether it looks like the
// WinUI page without redrawing every control by hand. The state is the same GameState the Game page uses; the Overview
// body below is sample content for now. Open it with ?route=game&fluent in the browser.
import { useEffect, useRef, useState } from "react";
import {
  Badge, Button, Card, createDarkTheme, FluentProvider, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, ProgressBar, Tab, TabList,
  Text, ToggleButton, Tooltip, makeStyles, mergeClasses, tokens, type BrandVariants, type Theme,
} from "@fluentui/react-components";
import {
  ArrowDownload20Regular, ArrowSync20Filled, Cloud20Regular, Flash20Regular, Folder20Regular, Heart20Filled, Heart20Regular,
  Home20Regular, MoreHorizontal20Regular, Note20Regular, Open16Regular, PuzzlePiece20Regular, Rocket20Regular, Settings20Regular,
  Play20Filled, Stop20Filled, Trophy20Regular, WeatherSunny20Regular,
} from "@fluentui/react-icons";
import { fire, openProps, useStore } from "../bridge";
import type { GameState } from "../types";
import { Dashboard } from "./game/Dashboard";
import { Achievements, LinksTab, NotesTab, PcgwTab, QuickTab } from "./game/tabs";
import { AutoTab } from "./game/Auto";
import { ModsTab } from "./game/Mods";
import { OptiTab } from "./game/Opti";
import { UltraTab } from "./game/Ultra";
import { PostGameSummary } from "../components/PostGameSummary";

// ---------- theme: Fluent dark, the app's violet, near-black surfaces, no outlines ----------

const brand: BrandVariants = {
  10: "#070410", 20: "#160d2b", 30: "#221246", 40: "#2e175f", 50: "#3b1c7a", 60: "#4a2296", 70: "#5b29b3", 80: "#6f35d6",
  90: "#8446ee", 100: "#9a5cff", 110: "#a672ff", 120: "#b288ff", 130: "#bf9eff", 140: "#cbb3ff", 150: "#d8c8ff", 160: "#e5dcff",
};

const base = createDarkTheme(brand);
const theme: Theme = {
  ...base,
  fontFamilyBase: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
  colorNeutralBackground1: "#16161b",
  colorNeutralBackground1Hover: "#1d1d24",
  colorNeutralBackground1Pressed: "#121216",
  colorNeutralBackground2: "#101014",
  colorNeutralBackground3: "#0c0c0f",
  colorNeutralBackground4: "#0c0c0f",
  colorNeutralBackground5: "#0a0a0d",
  colorNeutralBackground6: "#0a0a0d",
  colorSubtleBackgroundHover: "rgba(255,255,255,0.07)",
  colorSubtleBackgroundPressed: "rgba(255,255,255,0.045)",
  colorNeutralBackgroundAlpha: "rgba(18,18,24,0.6)",
  colorNeutralBackgroundAlpha2: "rgba(18,18,24,0.72)",
  colorNeutralStroke1: "rgba(255,255,255,0.05)",
  colorNeutralStroke2: "rgba(255,255,255,0.036)",
  colorNeutralStrokeAccessible: "rgba(255,255,255,0.5)",
  colorNeutralForeground2: "rgba(255,255,255,0.86)",
  colorNeutralForeground3: "rgba(255,255,255,0.62)",
  borderRadiusMedium: "8px",
  borderRadiusLarge: "10px",
  borderRadiusXLarge: "16px",
};

// ---------- styles ----------

const useStyles = makeStyles({
  root: {
    minHeight: "100%", backgroundColor: tokens.colorNeutralBackground2, color: tokens.colorNeutralForeground1,
    userSelect: "none", paddingBottom: "56px",
  },
  hero: { position: "relative", height: "clamp(360px, 30vw, 520px)", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "flex-end" },
  art: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" },
  shade: {
    position: "absolute", inset: 0,
    backgroundImage: `linear-gradient(0deg, ${tokens.colorNeutralBackground2} 0%, rgba(16,16,20,0.55) 34%, rgba(16,16,20,0) 70%), linear-gradient(35deg, rgba(0,0,0,0.45), rgba(0,0,0,0) 55%)`,
  },
  topRight: { position: "absolute", top: "16px", right: "20px", display: "flex", gap: "4px", padding: "4px", borderRadius: tokens.borderRadiusLarge, backgroundColor: "rgba(16,16,20,0.55)", backdropFilter: "blur(18px)" },
  titleBlock: { position: "relative", padding: "0 32px 20px", display: "flex", flexDirection: "column", gap: "12px" },
  title: { fontSize: "44px", lineHeight: "48px", fontWeight: 700, letterSpacing: "-0.01em", textShadow: "0 2px 18px rgba(0,0,0,0.5)" },
  chips: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" },
  meta: { color: tokens.colorNeutralForeground3 },
  bar: { position: "relative", display: "flex", alignItems: "center", gap: "10px", padding: "4px 32px 20px", flexWrap: "wrap" },
  play: { minWidth: "148px", height: "44px", fontSize: tokens.fontSizeBase400, fontWeight: 600, borderRadius: tokens.borderRadiusLarge },
  stat: { display: "flex", flexDirection: "column", padding: "0 14px", lineHeight: "1.25" },
  statLabel: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  grow: { flexGrow: 1 },
  tabsWrap: { position: "sticky", top: 0, zIndex: 5, padding: "0 24px", backgroundColor: "rgba(16,16,20,0.86)", backdropFilter: "blur(18px)" },
  content: { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: "20px", padding: "20px 32px 0", "@media (max-width: 1100px)": { gridTemplateColumns: "minmax(0, 1fr)" } },
  col: { display: "flex", flexDirection: "column", gap: "20px", minWidth: 0 },
  card: { padding: "18px 20px", gap: "12px", boxShadow: "none", backgroundColor: tokens.colorNeutralBackground1, borderRadius: tokens.borderRadiusXLarge },
  cardHead: { display: "flex", alignItems: "center", gap: "8px" },
  media: { aspectRatio: "16 / 9", borderRadius: tokens.borderRadiusXLarge, overflow: "hidden", position: "relative", backgroundImage: "linear-gradient(135deg, #2a1d57, #0d1a33 60%, #101014)" },
  mediaPlay: { position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)" },
  thumbs: { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px" },
  thumb: { aspectRatio: "16 / 9", borderRadius: tokens.borderRadiusLarge, backgroundImage: "linear-gradient(135deg, #1f2a4a, #14141b)" },
  news: { display: "flex", gap: "14px", padding: "10px 0" },
  newsPic: { width: "120px", height: "68px", flexShrink: 0, borderRadius: tokens.borderRadiusMedium, backgroundImage: "linear-gradient(135deg, #3a2468, #14141b)" },
  rows: { display: "flex", flexDirection: "column", gap: "10px" },
  row: { display: "flex", justifyContent: "space-between", gap: "12px" },
  dim: { color: tokens.colorNeutralForeground3 },
  green: { color: "#6ccb5f" },
});

const tabIcon = (id: string) =>
  id === "overview" ? <Home20Regular /> : id === "auto" ? <Flash20Regular /> : id === "opti" ? <Rocket20Regular /> : id === "mods" ? <PuzzlePiece20Regular />
  : id === "ach" ? <Trophy20Regular /> : id === "notes" ? <Note20Regular /> : undefined;

// ---------- the page ----------

export function GameFluent({ active }: { active: boolean }) {
  const game = useStore((s) => s.game);
  const routeId = useStore((s) => s.routeId);
  const ref = useRef<HTMLDivElement>(null);
  const shown = !!game && game.id === routeId;
  return (
    <div className={"page" + (active ? "" : " hidden")} ref={ref}>
      <FluentProvider theme={theme} style={{ background: "transparent", minHeight: "100%" }}>
        {shown && game ? <Body game={game} /> : null}
      </FluentProvider>
    </div>
  );
}

function Body({ game }: { game: GameState }) {
  const s = useStyles();
  const [tab, setTab] = useState(game.tab);
  useEffect(() => setTab(game.tab), [game.tab]);
  const info = game.tabs.find((x) => x.id === tab) ?? game.tabs[0];
  const open = (id: string) => {
    const [base, sec] = id.includes("/") ? id.split("/", 2) : [id, ""];
    setTab(base);
    fire("game.tab", { tab: base, remember: true });
    if (sec) window.setTimeout(() => (document.getElementById(`sec-${base}-${sec}`) ?? document.getElementById(`${base}-${sec}`))?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  return (
    <div className={s.root}>
      <Hero game={game} />
      <LaunchBar game={game} />
      <div className={s.tabsWrap}>
        <TabList selectedValue={tab} onTabSelect={(_, d) => open(String(d.value))} size="large">
          {game.tabs.map((x) => <Tab key={x.id} value={x.id} icon={tabIcon(x.id)}>{x.id === "overview" ? "Overview" : x.name}</Tab>)}
        </TabList>
      </div>
      {tab === "sample" ? <Overview game={game} /> : (
        <div className="gp-content">
          {info?.id === "overview" && <PostGameSummary gameId={game.id} data={game.postGame} onOpenAch={() => open("ach")} />}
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
            : <Card className={s.card}><Text className={s.dim}>{info.name}: open it in the classic page.</Text><Button onClick={() => fire("game.classic", { tab: info.id })}>Open</Button></Card>}
        </div>
      )}
    </div>
  );
}

function Hero({ game }: { game: GameState }) {
  const s = useStyles();
  return (
    <div className={s.hero}>
      {game.hasHero && <img className={s.art} src={game.hero} alt="" draggable={false} />}
      <div className={s.shade} />
      <div className={s.topRight}>
        {game.links.map((l) => <Button key={l.kind} appearance="transparent" size="small" icon={<Open16Regular />} iconPosition="after" onClick={() => fire("game.link", { kind: l.kind })}>{l.label}</Button>)}
      </div>
      <div className={s.titleBlock}>
        <Text as="h1" className={s.title}>{game.title}</Text>
        <div className={s.chips}>
          <Badge appearance="tint" shape="rounded" size="large" color="informative" onClick={() => fire("game.store")}>{game.storeLabel}</Badge>
          {game.api && <Badge appearance="tint" shape="rounded" size="large" color="informative">{game.api}</Badge>}
          {(game.tech ?? []).map((x) => <Badge key={x.text} appearance="tint" shape="rounded" size="large" color={x.frameGen ? "success" : "brand"}>{x.text}</Badge>)}
          {game.meta && <Text size={200} className={s.meta}>{game.meta}</Text>}
        </div>
      </div>
    </div>
  );
}

function LaunchBar({ game }: { game: GameState }) {
  const s = useStyles();
  const m = game.mode;
  const running = m === "running";
  const word = m === "play" ? "Play" : m === "starting" ? "Starting" : running ? "Stop" : m === "stopping" ? "Closing" : m === "updating" ? "Updating" : m === "downloading" ? "Installing" : "Download";
  return (
    <div className={s.bar}>
      <Button
        appearance="primary" size="large" className={s.play} disabled={m === "stopping"}
        icon={m === "install" || m === "downloading" ? <ArrowDownload20Regular /> : running ? <Stop20Filled /> : <Play20Filled />}
        onClick={() => fire("game.play", { id: game.id })}
      >{word}</Button>
      {game.update && <Tooltip content={game.updateTip} relationship="label"><Button appearance="secondary" size="large" icon={<ArrowSync20Filled />} onClick={() => fire("game.update")}>Update</Button></Tooltip>}

      <div className={s.stat}><span className={s.statLabel}>Last played</span><Text weight="semibold">{game.lastPlayed}</Text></div>
      <div className={s.stat}><span className={s.statLabel}>Play time</span><Text weight="semibold">{game.playTime}</Text></div>

      <ToggleButton appearance="subtle" icon={<WeatherSunny20Regular />} checked={game.hdr.windowsOn} disabled={!game.hdr.enabled} onClick={() => fire("game.hdr", { on: !game.hdr.smart })}>HDR</ToggleButton>
      {game.cloud && <Button appearance="subtle" icon={<Cloud20Regular />}>{game.cloud.text || "Cloud"}</Button>}

      <span className={s.grow} />

      {game.folder && (
        <Menu>
          <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<Folder20Regular />}>{game.folder.size}</Button></MenuTrigger>
          <MenuPopover><MenuList>
            <MenuItem onClick={() => fire("game.folder", { kind: "install" })}>Game folder  ·  {game.folder.size}</MenuItem>
            {game.folder.saves && <MenuItem onClick={() => fire("game.folder", { kind: "saves" })}>Saves  ·  {game.folder.saves.size}</MenuItem>}
            {game.folder.config && <MenuItem onClick={() => fire("game.folder", { kind: "config" })}>Config  ·  {game.folder.config.size}</MenuItem>}
          </MenuList></MenuPopover>
        </Menu>
      )}
      {game.ach && <Button appearance="subtle" icon={<Trophy20Regular />}>{game.ach.unlocked} / {game.ach.total}</Button>}
      <Tooltip content={game.fav ? "Remove from favorites" : "Add to favorites"} relationship="label">
        <Button appearance="subtle" icon={game.fav ? <Heart20Filled style={{ color: "#ff5a6e" }} /> : <Heart20Regular />} onClick={() => fire("game.fav")} />
      </Tooltip>
      <Tooltip content="Game settings" relationship="label">
        <Button appearance="subtle" icon={<Settings20Regular />} onClick={() => openProps({ id: game.id, page: "general" })} />
      </Tooltip>
      <Button appearance="subtle" icon={<MoreHorizontal20Regular />} />
    </div>
  );
}

// ---------- Overview (sample content, kept for the look: tab "sample" is not offered) ----------

function Overview({ game }: { game: GameState }) {
  const s = useStyles();
  const pct = game.ach ? game.ach.unlocked / game.ach.total : 0;
  return (
    <div className={s.content}>
      <div className={s.col}>
        <div className={s.media}><Button className={s.mediaPlay} appearance="primary" shape="circular" size="large" icon={<Play20Filled />} /></div>
        <div className={s.thumbs}>{[0, 1, 2, 3].map((i) => <div key={i} className={s.thumb} />)}</div>

        <Card className={s.card}>
          <Text size={500} weight="semibold">About</Text>
          <Text className={s.dim}>A moody harbor city after dark, a missing lighthouse keeper and a ferry that never docks where it should. Follow the tide tables, trade favors with smugglers and decide what the lights guide home.</Text>
        </Card>

        <Card className={s.card}>
          <Text size={500} weight="semibold">News and updates</Text>
          {[["Update 1.4.2", "Fixes for the ferry quest and a new photo mode.", "Yesterday"], ["Winter event", "Lanterns light up the harbor until the end of the month.", "3 days ago"], ["Patch 1.4.1", "Performance work on the old town and controller fixes.", "Last week"]].map(([t, d, w]) => (
            <div key={t} className={s.news}>
              <div className={s.newsPic} />
              <div className={s.rows} style={{ gap: 2 }}>
                <Text weight="semibold">{t}</Text>
                <Text size={200} className={s.dim}>{d}</Text>
                <Text size={200} className={s.dim}>{w}</Text>
              </div>
            </div>
          ))}
        </Card>
      </div>

      <div className={s.col}>
        <Card className={s.card}>
          <div className={s.cardHead}><Trophy20Regular /><Text size={400} weight="semibold">Achievements</Text></div>
          <Text size={600} weight="semibold">{game.ach?.unlocked} <span className={s.dim} style={{ fontWeight: 400 }}>/ {game.ach?.total}</span></Text>
          <ProgressBar value={pct} thickness="large" shape="rounded" />
        </Card>

        <Card className={s.card}>
          <div className={s.cardHead}><PuzzlePiece20Regular /><Text size={400} weight="semibold">Mods</Text></div>
          <div className={s.rows}>
            {game.badges.map((b) => (
              <div key={b.name} className={s.row}><Text>{b.name}</Text><Text className={s.dim}>{b.detail}</Text></div>
            ))}
          </div>
        </Card>

        <Card className={s.card}>
          <Text size={400} weight="semibold">Details</Text>
          <div className={s.rows}>
            {[["Developer", "Lamplight Studio"], ["Publisher", "Harbor Games"], ["Release", "12 Mar 2024"], ["Genre", "Action adventure"], ["Size", game.folder?.size ?? ""]].map(([k, v]) => (
              <div key={k} className={mergeClasses(s.row)}><Text className={s.dim}>{k}</Text><Text>{v}</Text></div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
