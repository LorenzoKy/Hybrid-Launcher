// Downloads (DownloadsPage): the header (title, what is going on, Check for updates, Accounts, read again), the download in
// progress on its big card with the speed graph, the queue, the updates found, the finished ones, then every game owned on
// the linked launchers behind the Your games bar (filtered, searched and sorted here, made only as they come on screen).
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { fire, useStore } from "../bridge";
import { Glyph, StoreMark, StoreTile } from "../icons";
import { Combo, FlyItem, Flyout, FlyoutHere } from "../components/Flyout";
import { Meter, SectionLabel, toneVar } from "../components/bits";
import { OwnedCover } from "../components/Cover";
import { VirtualGrid } from "../components/VirtualGrid";
import { sharp, useSize } from "../hooks";
import { f, t } from "../strings";
import type { Account, DownloadsState, Job, OwnedList, Root, Tone } from "../types";
import { fs, toPage } from "../scale";

const MIN_TILE = 150, MAX_TILE = 230, GAP = 16, DONE_SHOWN = 3;

function StatePill({ text, tone }: { text: string; tone: Tone }) {
  const c = toneVar(tone);
  return <span className="pill" style={{ background: `color-mix(in srgb, ${c} 25%, transparent)`, color: "var(--text)" }}>{text}</span>;
}

// ---------- a download's buttons ----------

function JobActions({ j, hero }: { j: Job; hero: boolean }) {
  const [menu, setMenu] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const round = hero ? "btn round" : "btn flat icon";
  const closeTip = j.live ? t("cancelDownload") : t("removeFromList");
  return (
    <div className="row" style={{ gap: hero ? 8 : 4, position: "relative" }} onClick={(e) => e.stopPropagation()}>
      {j.canPlay && (
        <button className="btn accent" style={{ padding: "0 16px 0 14px" }} onClick={() => fire("dl.play", { id: j.id })}>
          <Glyph code="E768" size={13} /> {t("play")}
        </button>
      )}
      {j.live && j.direct && (
        j.queued ? (
          <button className="btn" disabled={j.cancelling} title={t("startNowTip")} onClick={() => fire("dl.startNow", { id: j.id })}>
            <Glyph code="EDB5" size={13} /> {t("startNow")}
          </button>
        ) : j.state === "paused" && j.error ? (
          <button className="btn accent" disabled={j.cancelling} onClick={() => fire("dl.resume", { id: j.id })}>
            <Glyph code="E72C" size={13} /> {t("retry")}
          </button>
        ) : (
          <button
            className={round}
            disabled={j.cancelling}
            title={j.state === "paused" ? t("resume") : t("pause")}
            onClick={() => fire(j.state === "paused" ? "dl.resume" : "dl.pause", { id: j.id })}
          >
            <Glyph code={j.state === "paused" ? "E768" : "E769"} size={hero ? 15 : 14} />
          </button>
        )
      )}
      {j.live && !j.direct && (
        <>
          <button ref={menuBtn} className={round} title={t("more")} onClick={() => setMenu((m) => !m)}>
            <Glyph code="E712" size={hero ? 15 : 14} />
          </button>
          {menu && (
            <Flyout anchor={menuBtn} placement="bottom-end" onClose={() => setMenu(false)}>
              <FlyItem glyph="E8A7" onSelect={() => fire("dl.launcher", { id: j.id })}>{j.launcherLabel}</FlyItem>
              <FlyItem glyph="E7E8" onSelect={() => fire("dl.remove", { id: j.id })}>{t("stopFollowing")}</FlyItem>
            </Flyout>
          )}
        </>
      )}
      <button
        className={round}
        disabled={j.cancelling}
        title={closeTip}
        aria-label={closeTip}
        onClick={() => fire(j.live ? "dl.cancel" : "dl.remove", { id: j.id })}
      >
        <Glyph code="E711" size={hero ? 15 : 13} />
      </button>
    </div>
  );
}

// ---------- the download in progress ----------

function Graph({ j }: { j: Job }) {
  const span = j.span ?? 300;
  const h = 92;
  const samples = j.history ?? [];
  const max = Math.max(j.peakValue ?? 0, ...samples, 1) * 1.15;
  const x0 = span - 1 - (samples.length - 1);
  const pts = samples.map((v, i) => `${x0 + i},${h - (v / max) * (h - 4)}`).join(" ");
  if (samples.length < 2) return null;
  return (
    <svg className="graph" viewBox={`0 0 ${span - 1} ${h}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`${Math.max(0, x0)},${h} ${pts} ${span - 1},${h}`} fill="url(#area)" />
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeOpacity="0.88" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Figure({ glyph, label, value }: { glyph: string; label: string; value: string }) {
  return (
    <div className="figure">
      <Glyph code={glyph} size={15} style={{ opacity: 0.7 }} />
      <div>
        <div style={{ fontSize: fs(10), fontWeight: 600, letterSpacing: "0.06em", opacity: 0.65, lineHeight: 1.3 }}>{label}</div>
        <div style={{ fontSize: fs(17), fontWeight: 600, lineHeight: 1.294 }}>{value}</div>
      </div>
    </div>
  );
}

function Img({ src, fallback, className, style }: { src: string | null | undefined; fallback?: string | null; className?: string; style?: CSSProperties }) {
  const [url, setUrl] = useState(src);
  const [ok, setOk] = useState(true);
  useEffect(() => { setUrl(src); setOk(true); }, [src]);
  if (!url || !ok) return null;
  return (
    <img
      className={className}
      style={style}
      src={url}
      alt=""
      decoding="async"
      onError={() => (fallback && url !== fallback ? setUrl(fallback) : setOk(false))}
    />
  );
}

function Hero({ j }: { j: Job }) {
  return (
    <div className="dl-hero">
      <Img className="dl-hero-art" src={j.wide} fallback={j.wideFallback} />
      <div className="dl-hero-shade" />
      <Graph j={j} />
      <div className="dl-hero-layout">
        <button className="dl-cover" style={{ width: 136, height: 204 }} onClick={() => fire("dl.open", { id: j.id })}>
          <Img src={j.cover} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </button>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, justifyContent: "center", maxWidth: 760, flex: "3 1 0", minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <StoreTile store={j.store} size={18} />
            <span style={{ fontSize: fs(11), fontWeight: 600, letterSpacing: "0.08em", opacity: 0.75 }}>{j.storeLabel.toUpperCase()}</span>
            <StatePill text={j.stateText} tone={j.tone} />
          </div>
          <button className="ellipsis dl-name" style={{ fontSize: fs(28), lineHeight: 1.214, fontWeight: 700, marginTop: -4 }} onClick={() => fire("dl.open", { id: j.id })}>{j.name}</button>
          <div className="row" style={{ gap: 14 }}>
            <div className="grow"><Meter value={j.fraction} height={10} tone={j.barTone} busy={j.indeterminate} /></div>
            <span style={{ fontSize: fs(22), fontWeight: 700 }}>{j.percent}</span>
          </div>
          <div className="muted ellipsis" style={{ marginTop: -6 }} title={j.words}>{j.words}</div>
          <div className="row" style={{ gap: 10 }}>
            <Figure glyph="E896" label={t("speed")} value={j.speed ?? "—"} />
            <Figure glyph="E916" label={t("timeLeft")} value={j.left ?? "—"} />
            <Figure glyph="E9D9" label={t("peak")} value={j.peak ?? "—"} />
          </div>
        </div>
        <div style={{ flex: "1 1 0" }} />
        <div style={{ alignSelf: "flex-start" }}>
          <JobActions j={j} hero />
        </div>
      </div>
    </div>
  );
}

function JobRow({ j }: { j: Job }) {
  const finished = j.state === "done" || j.state === "failed";
  return (
    <div className="card row" style={{ padding: "10px 12px", gap: 16 }}>
      <button className="dl-cover" style={{ width: finished ? 36 : 48, height: finished ? 54 : 72, borderRadius: 6 }} onClick={() => fire("dl.open", { id: j.id })}>
        <Img src={j.cover} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </button>
      <div style={{ flex: "1 1 0", maxWidth: 760, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
          <button className="ellipsis dl-name" style={{ fontWeight: 600, fontSize: fs(15) }} onClick={() => fire("dl.open", { id: j.id })}>{j.name}</button>
          <StatePill text={j.stateText} tone={j.tone} />
        </div>
        {!finished && <Meter value={j.fraction} height={6} tone={j.barTone} busy={j.indeterminate} />}
        <div className="muted ellipsis" title={j.words}>{j.words}</div>
      </div>
      {!finished && <span style={{ fontSize: fs(15), fontWeight: 600, opacity: 0.85, marginLeft: 4 }}>{j.percent}</span>}
      <div className="grow" />
      <JobActions j={j} hero={false} />
    </div>
  );
}

function Jobs({ d }: { d: DownloadsState }) {
  const [showAll, setShowAll] = useState(false);
  const [hero, ...queue] = d.live;
  const done = showAll ? d.done : d.done.slice(0, DONE_SHOWN);
  const nothing = d.live.length === 0 && d.pending.length === 0 && d.done.length === 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {hero && (
        <>
          <SectionLabel glyph="E896" text={t("nowDownloading")} />
          <Hero j={hero} />
        </>
      )}
      {queue.length > 0 && (
        <>
          <SectionLabel glyph="E8CB" text={t("upNext")} count={queue.length} />
          {queue.map((j) => <JobRow key={j.id} j={j} />)}
        </>
      )}
      {d.pending.length > 0 && (
        <>
          <div style={{ marginTop: d.live.length > 0 ? 10 : 0 }}>
            <SectionLabel
              glyph="E896"
              text={t("updatesAvailable")}
              count={d.pending.length}
              right={d.pending.length > 1 ? <button className="link" onClick={() => fire("dl.updateAll")}>{t("updateAll")}</button> : undefined}
            />
          </div>
          {d.pending.map((p) => (
            <div key={p.id} className="row" style={{ gap: 16, padding: "12px 14px", borderRadius: 10, background: "var(--card)" }}>
              <span style={{ width: 56, height: 56, borderRadius: 12, background: "var(--subtle2)", overflow: "hidden", flex: "none" }}>
                <Img src={p.cover} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              </span>
              <div className="grow">
                <div className="ellipsis" style={{ fontSize: fs(17), fontWeight: 600, lineHeight: 1.294 }}>{p.name}</div>
                <div className="row" style={{ gap: 7, marginTop: 3 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: "var(--blue)" }} />
                  <span className="ellipsis" style={{ fontSize: fs(12), opacity: 0.75 }}>{t("newVersion")}</span>
                </div>
              </div>
              <button className="btn accent" onClick={() => fire("dl.update", { id: p.id })}>{t("update")}</button>
            </div>
          ))}
        </>
      )}
      {d.done.length > 0 && (
        <>
          <div style={{ marginTop: d.live.length > 0 || d.pending.length > 0 ? 10 : 0 }}>
            <SectionLabel
              glyph="E73E"
              text={t("completed")}
              count={d.done.length}
              right={
                <span className="row" style={{ gap: 2 }}>
                  {d.done.length > DONE_SHOWN && (
                    <button className="link" onClick={() => setShowAll((s) => !s)}>{showAll ? t("showFewer") : f("showAll", d.done.length)}</button>
                  )}
                  <button className="link" onClick={() => fire("dl.clear")}>{t("clearAll")}</button>
                </span>
              }
            />
          </div>
          {done.map((j) => <JobRow key={j.id} j={j} />)}
        </>
      )}
      {nothing && (
        <div className="card row" style={{ padding: "12px 14px", gap: 16 }}>
          <span className="row" style={{ width: 44, height: 44, borderRadius: 22, justifyContent: "center", background: "color-mix(in srgb, var(--accent) 15%, transparent)" }}>
            <Glyph code="E896" size={18} style={{ color: "var(--accentText)" }} />
          </span>
          <div>
            <div style={{ fontSize: fs(16), fontWeight: 600, lineHeight: 1.375 }}>{t("nothingDownloading")}</div>
            <div style={{ fontSize: fs(12), opacity: 0.7 }}>{d.idle}</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- accounts ----------

/** A panel under its button (the accounts), on the app's one Flyout surface. */
function Popover({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return <FlyoutHere onClose={onClose} role="dialog" placement="bottom-end" className="hl-fly-panel" minWidth={452}>{children}</FlyoutHere>;
}

function AccountRow({ a }: { a: Account }) {
  return (
    <div className="row" style={{ gap: 12, alignItems: "flex-start", opacity: a.linked ? 1 : 0.7 }}>
      <StoreTile store={a.store} size={32} />
      <div className="grow">
        <div className="ellipsis" style={{ fontWeight: 600 }}>{a.label}</div>
        {a.signedLine && <div className="muted" style={{ color: "var(--success)" }}>{a.signedLine}</div>}
        <div className="muted">{a.detail}</div>
        {a.canSign && (
          <div style={{ margin: "2px 0 0 -8px" }}>
            <button className="link" title={a.signTip} onClick={() => fire("acct.sign", { store: a.store })}>{a.signLabel}</button>
          </div>
        )}
      </div>
      <button
        className={"switch" + (a.linked ? " on" : "")}
        title={a.linked ? t("linked") : t("off")}
        role="switch"
        aria-checked={a.linked}
        onClick={() => fire("acct.link", { store: a.store, on: !a.linked })}
      />
    </div>
  );
}

function RootRow({ r }: { r: Root }) {
  return (
    <div style={{ marginTop: 4 }}>
      <div className="row" style={{ gap: 8, fontSize: fs(13) }}>
        <StoreMark store={r.store} size={14} />
        {r.label}
      </div>
      <div className="muted ellipsis" title={r.path}>{r.path}</div>
      <div className="row" style={{ gap: 6, justifyContent: "flex-end", marginTop: 4 }}>
        <button className="btn" title={r.changeTip} onClick={() => fire("root.change", { store: r.store })}>{t("change")}</button>
        <button className="btn" title={r.launcherRoot} disabled={!r.chosen} onClick={() => fire("root.reset", { store: r.store })}>{t("launchersFolder")}</button>
      </div>
    </div>
  );
}

function Accounts({ d }: { d: DownloadsState }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <button className="btn" style={{ height: 34 }} title={t("linkedAccounts")} onClick={() => setOpen((o) => !o)}>
        <span className="row" style={{ marginRight: 2 }}>
          {d.linked.length === 0 ? <Glyph code="E716" size={14} /> : d.linked.map((s, i) => (
            <span key={s} style={{ marginLeft: i ? -4 : 0, borderRadius: 7, boxShadow: "0 0 0 1.5px var(--solidBase)", display: "inline-flex" }}><StoreTile store={s} size={20} /></span>
          ))}
        </span>
        {t("accounts")}
        <Glyph code="E70D" size={10} />
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: fs(16), fontWeight: 600 }}>{t("linkedAccounts")}</div>
            <div className="muted">{t("accountsIntro")}</div>
            {d.accounts.map((a) => <AccountRow key={a.store} a={a} />)}
            <div className="card" style={{ padding: "8px 12px 10px", borderRadius: 4, background: "var(--layer)" }}>
              <div style={{ fontWeight: 600 }}>{t("installFolders")}</div>
              <div className="muted">{t("installFoldersIntro")}</div>
              {d.roots.map((r) => <RootRow key={r.store} r={r} />)}
            </div>
          </div>
        </Popover>
      )}
    </div>
  );
}

// ---------- your games ----------

function GamesBar({ d, onToggle }: { d: DownloadsState; onToggle: () => void }) {
  const open = d.games.open;
  return (
    <button className="card row games-bar" style={{ padding: "12px 14px", gap: 16, width: "100%" }} onClick={onToggle} aria-label={t("yourGames")}>
      <span className="row" style={{ width: 44, height: 44, borderRadius: 12, justifyContent: "center", background: "color-mix(in srgb, var(--accent) 20%, transparent)" }}>
        <Glyph code="E7FC" size={20} style={{ color: "var(--accentText)" }} />
      </span>
      <span className="grow" style={{ textAlign: "left" }}>
        <span style={{ display: "block", fontSize: fs(16), fontWeight: 600, lineHeight: 1.375 }}>{t("yourGames")}</span>
        <span className="ellipsis" style={{ display: "block", fontSize: fs(12), opacity: 0.7 }}>{d.games.summary}</span>
      </span>
      <span className="row" style={{ gap: 6, opacity: 0.8 }}>
        {d.games.logos.map((s) => <StoreMark key={s} store={s} size={16} />)}
      </span>
      <span className="row" style={{ gap: 8, padding: "6px 12px 7px 14px", borderRadius: 15, fontWeight: 600, background: open ? "var(--control2)" : "color-mix(in srgb, var(--accent) 25%, transparent)" }}>
        {open ? t("hideGames") : t("showGames")}
        <Glyph code="E70D" size={11} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 0.15s" }} />
      </span>
    </button>
  );
}

const YourGames = memo(function YourGames({ list, tile, cols }: { list: OwnedList | null; tile: number; cols: number }) {
  const [show, setShow] = useState(0);
  const [store, setStore] = useState("all");
  const [sort, setSort] = useState(0);
  const [search, setSearch] = useState("");
  // Typing waits for the covers: the list follows a moment later, never freezing the box.
  const q = useDeferredValue(search.trim().toLowerCase());
  const items = list?.items ?? [];
  const stores = list?.stores ?? [];
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of items) m.set(g.store, (m.get(g.store) ?? 0) + 1);
    return m;
  }, [items]);
  const pickedStore = stores.some((s) => s.store === store) ? store : "all";
  const shown = useMemo(() => {
    const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
    const r = items.filter((g) =>
      (pickedStore === "all" || g.store === pickedStore)
      && (q.length === 0 || g.name.toLowerCase().includes(q))
      && (show === 0 ? !g.installed : show === 1 ? g.installed : true));
    return r.sort((a, b) => (sort === 1 ? a.store.localeCompare(b.store) : 0) || collator.compare(a.name, b.name));
  }, [items, pickedStore, q, show, sort]);

  const chosen = stores.find((s) => s.store === pickedStore);
  const empty = !list?.loaded ? null
    : !list.anyLinked ? t("emptyNoLink")
    : q.length > 0 ? t("emptySearch")
    : chosen?.installedOnly && chosen.problem ? (show === 0 ? chosen.problem : f("emptyStore", chosen.label, chosen.problem))
    : show === 0 ? t("emptyAllInstalled")
    : t("emptyNone");

  return (
    <div className="reveal" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="row" style={{ flexWrap: "wrap", gap: 10, padding: "10px 12px", borderRadius: 4, background: "var(--layer)", boxShadow: "inset 0 0 0 1px var(--cardStroke)" }}>
        <div className="seg">
          {[t("notInstalledShow"), t("installedShow"), t("allGames")].map((label, i) => (
            <button key={i} className={show === i ? "on" : ""} onClick={() => setShow(i)}>{label}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button className={"chip-toggle" + (pickedStore === "all" ? " on" : "")} onClick={() => setStore("all")}>
            {t("all")} <span className="count">{items.length}</span>
          </button>
          {stores.map((s) => (
            <button key={s.store} className={"chip-toggle" + (pickedStore === s.store ? " on" : "")} onClick={() => setStore(s.store)}>
              <StoreMark store={s.store} size={14} /> {s.label} <span className="count">{counts.get(s.store) ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="search" style={{ width: 240 }}>
          <input value={search} placeholder={t("searchGames")} onChange={(e) => setSearch(e.target.value)} />
          <Glyph code="E721" size={14} style={{ opacity: 0.7 }} />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <Glyph code="E8CB" size={14} style={{ opacity: 0.7 }} />
          <Combo
            style={{ minWidth: 150 }}
            value={sort}
            options={[
              { value: 0, label: t("sortName") },
              { value: 1, label: t("sortLauncher") },
            ]}
            onChange={(v) => setSort(Number(v))}
          />
        </div>
      </div>
      {!list?.loaded && <span className="spinner" />}
      {list?.loaded && shown.length === 0 && <div className="muted" style={{ fontSize: fs(14) }}>{empty}</div>}
      <VirtualGrid
        items={shown}
        cols={cols}
        cellWidth={tile}
        cellHeight={Math.round(tile * 1.5) + 58}
        gapX={GAP}
        gapY={GAP}
        keyOf={(g) => g.id}
        render={(g) => <OwnedCover {...g} label={stores.find((s) => s.store === g.store)?.label ?? g.store} width={tile} page="downloads" />}
      />
    </div>
  );
});

// ---------- the page ----------

export function Downloads({ active }: { active: boolean }) {
  const d = useStore((s) => s.downloads);
  const owned = useStore((s) => s.owned);
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const { width } = useSize(page);
  // Opened here at once; the app saves it and lists the games.
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => setOpen(null), [d?.games.open]);

  const avail = Math.max(MIN_TILE, width - 56);
  const cols = Math.max(1, Math.floor((avail + GAP) / (MIN_TILE + GAP)));
  const tile = Math.floor(Math.min(MAX_TILE, (avail - GAP * (cols - 1)) / cols));
  const rootWidth = cols * (tile + GAP) - GAP;
  const left = sharp(Math.max(0, width - rootWidth) / 2);

  const gamesOpen = open ?? d?.games.open ?? false;
  const toggle = () => {
    const next = !gamesOpen;
    setOpen(next);
    fire("dl.games", { open: next });
    // Opened, the bar goes to the top so the covers fill the screen under it.
    if (next && bar.current && page.current) {
      const y = toPage(bar.current.getBoundingClientRect().top - page.current.getBoundingClientRect().top) + page.current.scrollTop - 12;
      requestAnimationFrame(() => page.current?.scrollTo({ top: Math.max(0, y), behavior: "smooth" }));
    }
  };

  return (
    <div ref={page} className={"page" + (active ? "" : " hidden")}>
      {d && width > 0 && (
        <div style={{ width: rootWidth, marginLeft: left, padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: 22 }}>
          <div className="row" style={{ gap: 12 }}>
            <div className="grow">
              <h1 className="title small">{t("downloads")}</h1>
              <div className="muted">{d.count}</div>
            </div>
            {d.canCheck && (
              <button className="btn" style={{ height: 34, padding: "0 14px 0 12px" }} disabled={d.checking} title={t("checkTip")} onClick={() => fire("dl.check")}>
                {d.checking ? <span className="spinner small" /> : <Glyph code="E895" size={14} />}
                {d.checking ? t("checking") : t("checkUpdates")}
              </button>
            )}
            <Accounts d={d} />
            <button className="btn icon" style={{ height: 34, width: 38 }} title={t("reloadTip")} onClick={() => fire("dl.reload")}>
              {d.loading ? <span className="spinner small" /> : <Glyph code="E72C" size={14} />}
            </button>
          </div>
          <Jobs d={d} />
          <div ref={bar} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <GamesBar d={{ ...d, games: { ...d.games, open: gamesOpen } }} onToggle={toggle} />
            {gamesOpen && <YourGames list={owned} tile={tile} cols={cols} />}
          </div>
        </div>
      )}
    </div>
  );
}
