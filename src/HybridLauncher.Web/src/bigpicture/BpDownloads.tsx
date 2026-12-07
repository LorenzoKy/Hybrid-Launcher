// Big Picture's Downloads (3.0.0-rc.9), laid out as Settings: sections on the left (Queue, Updates, Your games, Storage),
// the open one on the right, flat rows on the background. What is downloading now leads the Queue as one wide band;
// Your games is a grid of covers with filters for the store, the size, "runs on this PC" and Steam Deck Verified
// (the facts come from the app in the background: RunInfo.cs), A installs the game under the focus and Y opens its page.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import "./bp-settings.css";
import "./bp-downloads.css";
import { fire, openMenu, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { ftx, t, tx } from "../strings";
import { playBpSound } from "./bpAudio";
import { padActions } from "./bpPad";
import { DeckMark } from "../components/DeckMark";
import type { OwnedItem } from "../types";

export type DlSection = "queue" | "updates" | "games" | "storage";

type SizeFilter = "any" | "s" | "m" | "l" | "xl";
type SortBy = "name" | "size";

const SIZE_TEST: Record<SizeFilter, (gb: number) => boolean> = {
  any: () => true,
  s: (gb) => gb < 10,
  m: (gb) => gb >= 10 && gb < 30,
  l: (gb) => gb >= 30 && gb < 70,
  xl: (gb) => gb >= 70,
};

const sizeText = (gb: number | null | undefined) => (gb == null ? "" : gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`);

export function BpDownloads({ onOpenOwned }: { onOpenOwned: (id: string) => void }) {
  const downloads = useStore((s) => s.downloads);
  const owned = useStore((s) => s.owned);
  const hw = useStore((s) => s.hardware);
  const live = downloads?.live ?? [];
  const pending = downloads?.pending ?? [];
  const done = downloads?.done ?? [];
  const drives = hw?.drives ?? [];
  const notInstalled = useMemo(() => (owned?.items ?? []).filter((g) => !g.installed), [owned?.items]);

  const [sec, setSec] = useState<DlSection>(() => (live.length > 0 ? "queue" : pending.length > 0 ? "updates" : "games"));
  const [store, setStore] = useState("all");
  const [size, setSize] = useState<SizeFilter>("any");
  const [deck, setDeck] = useState(false);
  const [sort, setSort] = useState<SortBy>("name");

  useEffect(() => {
    fire("dl.owned");
  }, []);

  const games = useMemo(() => {
    const list = notInstalled.filter(
      (g) =>
        (store === "all" || g.store === store) &&
        (size === "any" || (g.sizeGb != null && SIZE_TEST[size](g.sizeGb))) &&
        (!deck || g.deck === "verified"),
    );
    return sort === "size"
      ? [...list].sort((a, b) => (a.sizeGb ?? 1e9) - (b.sizeGb ?? 1e9))
      : [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [notInstalled, store, size, deck, sort]);

  const sections: { id: DlSection; glyph: string; label: string; count: number }[] = [
    { id: "queue", glyph: "E896", label: tx("Queue"), count: live.length },
    { id: "updates", glyph: "E895", label: tx("Updates"), count: pending.length },
    { id: "games", glyph: "E8F1", label: tx("Your games"), count: notInstalled.length },
    { id: "storage", glyph: "EDA2", label: tx("Storage"), count: drives.length },
  ];
  const pick = (id: DlSection) => {
    if (id === sec) return;
    playBpSound("tab");
    setSec(id);
  };
  const checking = (owned?.factsTotal ?? 0) > 0 && (owned?.factsDone ?? 0) < (owned?.factsTotal ?? 0);
  const anyFilter = store !== "all" || size !== "any" || deck;

  return (
    <div className="bp-ps-settings bp-dl2" ref={padActions({ y: { label: tx("Refresh"), run: () => { fire("dl.reload"); fire("dl.owned"); } } })}>
      <h1 className="bp-ps-title">{tx("Downloads")}</h1>
      <div className="bp-ps-page">
        <nav className="bp-ps-rail" data-bp-zone="dl-nav" aria-label={tx("Downloads")}>
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              className={"bp-ps-cat bp-dl-subtab" + (s.id === sec ? " on" : "")}
              onClick={() => pick(s.id)}
              onFocus={() => pick(s.id)}
            >
              <span className="bp-ps-icon"><Glyph code={s.glyph} size={24} /></span>
              <span className="bp-ps-label">{s.label}</span>
              {s.count > 0 && <span className="bp-dl2-count">{s.count}</span>}
            </button>
          ))}
        </nav>

        <div className="bp-ps-body" data-bp-zone="dl-body" key={sec}>
          {sec === "queue" && (
            <>
              {live.length === 0 ? (
                <div className="bp-dl2-empty">
                  <b>{tx("Nothing is downloading")}</b>
                  <span>{downloads?.idle || tx("Games you install from Your games show here while they download.")}</span>
                  <div className="row" style={{ gap: 12 }} data-bp-zone="dl-empty" data-bp-flow="row">
                    <button type="button" className="bp-action-btn" onClick={() => pick("games")}>
                      <Glyph code="E8F1" size={16} />
                      <span>{ftx("Your games ({0})", notInstalled.length)}</span>
                    </button>
                  </div>
                </div>
              ) : (
                live.map((job, i) => (
                  <div
                    key={job.id}
                    className={"bp-dl2-job" + (i === 0 ? " lead" : "")}
                    data-bp-zone={`dl-live-${job.id}`}
                    data-bp-flow="row"
                    ref={job.direct ? padActions({
                      x: job.queued ? { label: tx("Start Now"), run: () => fire("dl.startNow", { id: job.id }) }
                        : job.state === "paused" ? { label: tx("Resume"), run: () => fire("dl.resume", { id: job.id }) }
                        : { label: tx("Pause"), run: () => fire("dl.pause", { id: job.id }) },
                    }) : padActions({
                      x: { label: job.launcherLabel || tx("Open"), run: () => fire("dl.launcher", { id: job.id }) },
                    })}
                  >
                    {job.cover ? <img src={job.cover} alt="" className="bp-dl2-cover" /> : <span className="bp-dl2-cover blank" />}
                    <div className="bp-dl2-job-copy">
                      <div className="bp-dl2-job-top">
                        <b className="ellipsis">{job.name}</b>
                        <span className="bp-dl2-pct">{job.percent}</span>
                      </div>
                      <div className={"bp-dl2-bar" + (job.state === "paused" ? " paused" : "") + (job.error ? " bad" : "")}>
                        <span style={{ width: `${Math.round(job.fraction * 100)}%` }} />
                      </div>
                      <div className="bp-dl2-job-meta">
                        <span>{job.queued ? tx("Waiting") : (job.speed && job.speed !== "—" ? job.speed : job.stateText)}</span>
                        {job.left && job.left !== "—" && <span>{ftx("{0} left", job.left)}</span>}
                        <span className="ellipsis">{job.words}</span>
                      </div>
                    </div>
                    {job.direct ? (
                      <div className="bp-dl2-job-acts">
                        {job.queued ? (
                          <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("select"); fire("dl.startNow", { id: job.id }); }}>{tx("Start Now")}</button>
                        ) : job.state === "paused" ? (
                          <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("select"); fire("dl.resume", { id: job.id }); }}>{tx("Resume")}</button>
                        ) : (
                          <button type="button" className="bp-chip-btn" onClick={() => { playBpSound("select"); fire("dl.pause", { id: job.id }); }}>{tx("Pause")}</button>
                        )}
                        <button type="button" className="bp-chip-btn" onClick={() => { playBpSound("back"); fire("dl.cancel", { id: job.id }); }}>{tx("Cancel")}</button>
                      </div>
                    ) : (
                      <div className="bp-dl2-job-acts">
                        {job.launcherLabel && (
                          <button type="button" className="bp-chip-btn" onClick={() => { playBpSound("select"); fire("dl.launcher", { id: job.id }); }}>{job.launcherLabel}</button>
                        )}
                        <button type="button" className="bp-chip-btn" onClick={() => { playBpSound("back"); fire("dl.remove", { id: job.id }); }}>{t("stopFollowing")}</button>
                      </div>
                    )}
                  </div>
                ))
              )}
              {done.length > 0 && (
                <div className="bp-ps-group">
                  <div className="bp-ps-head">{tx("Finished")}</div>
                  {done.slice(0, 8).map((j) => (
                    <div key={j.id} className="bp-dl2-row">
                      {j.cover ? <img src={j.cover} alt="" className="bp-dl2-thumb" /> : <span className="bp-dl2-thumb blank" />}
                      <span className="bp-dl2-row-copy">
                        <b className="ellipsis">{j.name}</b>
                        <span>{j.stateText}</span>
                      </span>
                      {j.canPlay && (
                        <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("launch"); fire("dl.play", { id: j.id }); }}>{t("play")}</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {sec === "updates" && (
            <>
              <div className="bp-dl2-toolbar" data-bp-zone="dl-update-tools" data-bp-flow="row">
                <span className="bp-dl2-hint">{pending.length > 0 ? ftx(pending.length === 1 ? "{0} game has an update" : "{0} games have an update", pending.length) : tx("Every installed game is up to date")}</span>
                <span className="grow" />
                {downloads?.canCheck && (
                  <button type="button" className="bp-action-btn" disabled={downloads.checking} onClick={() => { playBpSound("select"); fire("dl.check"); }}>
                    <Glyph code="E72C" size={15} className={downloads.checking ? "spin-icon" : undefined} />
                    <span>{downloads.checking ? tx("Checking…") : tx("Check for updates")}</span>
                  </button>
                )}
                {pending.length > 1 && (
                  <button type="button" className="bp-play-btn" onClick={() => { playBpSound("launch"); fire("dl.updateAll"); }}>
                    <span>{ftx("Update all ({0})", pending.length)}</span>
                  </button>
                )}
              </div>
              {pending.map((p) => (
                <div key={p.id} className="bp-dl2-row" data-bp-flow="row" ref={padActions({ y: { label: tx("Update"), run: () => fire("dl.update", { id: p.id }) } })}>
                  {p.cover ? <img src={p.cover} alt="" className="bp-dl2-thumb" /> : <span className="bp-dl2-thumb blank" />}
                  <span className="bp-dl2-row-copy">
                    <b className="ellipsis">{p.name}</b>
                    <span>{tx("Update ready")}</span>
                  </span>
                  <button type="button" className="bp-chip-btn primary" onClick={() => { playBpSound("launch"); fire("dl.update", { id: p.id }); }}>{tx("Update")}</button>
                </div>
              ))}
            </>
          )}

          {sec === "games" && (
            <>
              <div className="bp-dl2-filters" data-bp-zone="dl-filters" data-bp-flow="row">
                <FilterChip on={store === "all"} onClick={() => setStore("all")}>{tx("All stores")}</FilterChip>
                {(owned?.stores ?? []).map((st) => (
                  <FilterChip key={st.store} on={store === st.store} onClick={() => setStore(st.store)}>
                    <StoreMark store={st.store} size={14} /> {st.label}
                  </FilterChip>
                ))}
                <span className="bp-dl2-filters-sep" />
                <FilterChip on={deck} onClick={() => setDeck(!deck)}>
                  <DeckMark size={15} /> {tx("Steam Deck Verified")}
                </FilterChip>
              </div>
              <div className="bp-dl2-filters" data-bp-zone="dl-filters-2" data-bp-flow="row">
                <span className="bp-dl2-flabel">{tx("Size")}</span>
                {(["any", "s", "m", "l", "xl"] as SizeFilter[]).map((k) => (
                  <FilterChip key={k} on={size === k} onClick={() => setSize(k)}>
                    {k === "any" ? tx("Any size") : k === "s" ? tx("Under 10 GB") : k === "m" ? "10–30 GB" : k === "l" ? "30–70 GB" : tx("Over 70 GB")}
                  </FilterChip>
                ))}
                <span className="bp-dl2-filters-sep" />
                <span className="bp-dl2-flabel">{tx("Sort")}</span>
                <FilterChip on={sort === "name"} onClick={() => setSort("name")}>{tx("Name")}</FilterChip>
                <FilterChip on={sort === "size"} onClick={() => setSort("size")}>{tx("Size")}</FilterChip>
              </div>
              <div className="bp-dl2-hint">
                {ftx(games.length === 1 ? "{0} game" : "{0} games", games.length)}
                {checking && <> · {ftx("checking sizes and requirements, {0} of {1}", owned?.factsDone ?? 0, owned?.factsTotal ?? 0)}</>}
                {anyFilter && (
                  <button type="button" className="bp-dl2-clear" onClick={() => { playBpSound("back"); setStore("all"); setSize("any"); setDeck(false); }}>
                    {tx("Clear the filters")}
                  </button>
                )}
              </div>
              {!owned?.loaded ? (
                <div className="bp-empty"><div className="spinner" /></div>
              ) : games.length === 0 ? (
                <div className="bp-dl2-empty"><span>{!owned.anyLinked ? t("emptyNoLink") : anyFilter ? tx("No game fits these filters.") : t("emptyAllInstalled")}</span></div>
              ) : (
                <div className="bp-dl2-grid" data-bp-zone="dl-owned" data-bp-flow="grid">
                  {games.slice(0, 240).map((g) => <GameTile key={g.id} g={g} onOpen={() => onOpenOwned(g.id)} />)}
                </div>
              )}
            </>
          )}

          {sec === "storage" && (
            <>
              <div className="bp-ps-group">
                <div className="bp-ps-head">{tx("Drives")}</div>
                {drives.length === 0 && <div className="bp-dl2-hint">{tx("Checking free space")}</div>}
                {drives.map((d) => (
                  <div key={d.title} className="bp-dl2-drive" data-bp-focusable tabIndex={0}>
                    <div className="bp-dl2-drive-top">
                      <b>{d.title}</b>
                      <span>{ftx("{0}% used", Math.round(d.ratio * 100))}</span>
                    </div>
                    <div className={"bp-dl2-bar" + (d.ratio > 0.9 ? " bad" : "")}><span style={{ width: `${Math.round(d.ratio * 100)}%` }} /></div>
                    <span className="bp-dl2-drive-sub">{d.detail}</span>
                  </div>
                ))}
              </div>
              {(downloads?.roots.length ?? 0) > 0 && (
                <div className="bp-ps-group">
                  <div className="bp-ps-head">{tx("Install folders")}</div>
                  {downloads!.roots.map((r) => (
                    <div key={r.store} className="bp-dl2-row" data-bp-focusable tabIndex={0}>
                      <span className="bp-dl2-mark"><StoreMark store={r.store} size={22} /></span>
                      <span className="bp-dl2-row-copy">
                        <b>{r.label}</b>
                        <span className="ellipsis">{r.path}</span>
                      </span>
                      <span className="bp-dl2-tag">{r.chosen ? tx("Your folder") : tx("The store's folder")}</span>
                    </div>
                  ))}
                </div>
              )}
              {(downloads?.accounts.length ?? 0) > 0 && (
                <div className="bp-ps-group">
                  <div className="bp-ps-head">{tx("Store accounts")}</div>
                  {downloads!.accounts.map((acc) => (
                    <div key={acc.store} className="bp-dl2-row" data-bp-focusable tabIndex={0}>
                      <span className="bp-dl2-mark"><StoreMark store={acc.store} size={22} /></span>
                      <span className="bp-dl2-row-copy">
                        <b>{acc.label}</b>
                        <span className="ellipsis">{acc.signedLine || acc.detail}</span>
                      </span>
                      <span className={"bp-dl2-tag" + (acc.linked || acc.signedIn ? " good" : "")}>
                        {acc.signedIn ? tx("Signed in") : acc.linked ? tx("Linked") : tx("Not linked")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={"bp-dl2-chip" + (on ? " on" : "")}
      onClick={() => {
        playBpSound("toggle");
        onClick();
      }}
    >
      {children}
    </button>
  );
}

function GameTile({ g, onOpen }: { g: OwnedItem; onOpen: () => void }) {
  const showDeck = !!useStore((s) => s.library?.coverTags?.deck);
  return (
    <button
      type="button"
      data-bp-owned={g.id}
      data-bp-tile=""
      className="bp-dl2-tile"
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ id: g.id, owned: true, x: e.clientX, y: e.clientY });
      }}
    >
      <span className="bp-dl2-tile-art">
        <img src={g.cover} alt="" loading="lazy" decoding="async" />
        {showDeck && g.deck === "verified" && <span className="bp-dl2-tile-deck" title={tx("Steam Deck Verified")}><DeckMark size={14} /></span>}
      </span>
      <span className="bp-dl2-tile-name ellipsis">{g.name}</span>
      <span className="bp-dl2-tile-meta">
        <StoreMark store={g.store} size={12} />
        {g.sizeGb != null && <span>{sizeText(g.sizeGb)}</span>}
      </span>
    </button>
  );
}
