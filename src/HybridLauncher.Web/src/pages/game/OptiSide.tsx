// The OptiScaler tab's side column and bottom wiki / release-notes sections (Controls/SavedVersionsList, OptiWikiView, OptiNotesView).
import { useEffect, useRef, useState } from "react";
import { call, fire } from "../../bridge";
import { TechTag } from "../../components/bits";
import { GI } from "../../components/LIcon";
import { f, t } from "../../strings";
import type { OptiState, RichLineData, SettingsState } from "../../types";
import { FlyConfirm } from "../../components/Flyout";
import { Card, Loading, open, Rich, useFold, useSection } from "./tabs";

type SavedData = {
  summary: string;
  items: SettingsState["storage"]["savedVersions"];
  oldCount: number;
  oldText: string;
  oldButton: string;
};

type WikiPreviewData = {
  opti: { facts: string; chips: { text: string; fg: boolean }[]; note: string | null; tone: string | null } | null;
};

type WikiFullData = {
  found: boolean;
  title: string;
  url?: string;
  listUrl: string;
  summary?: { name: string; value: string }[];
  cards?: { name: string; glyph: string; tone: string; lines: RichLineData[] }[];
};


type CommitBlock = { kind: "commit"; hash: string; url: string; lines: RichLineData[]; author: string | null; color: string | null; detail?: RichLineData[] };
type RichBlock = { kind: "rich"; lines: RichLineData[] };
type NotesRelease = { tag: string; title: string; date: string; installed: boolean; commits: string; pageUrl: string; blocks: (CommitBlock | RichBlock)[] };
type NotesFullData = { sources: { channel: string; repo: string; label: string; active: boolean }[]; releases: NotesRelease[]; error: string | null };

const CHIP_COLOUR: Record<string, string> = {
  Stable: "#2EA04355",
  Nightly: "#D2992255",
  Custom: "#9A5CFF55",
  Fork: "#229AD255",
};

export function OptiWikiPreviewCard({ gameId, onOpen }: { gameId: string; onOpen: () => void }) {
  const wikis = useSection<WikiPreviewData>(gameId, "wikis");
  return (
    <Card
      glyph="E736"
      tint="#22B8B0"
      title={t("dashWikisOpti")}
      right={<button className="btn small" onClick={onOpen}>{t("open")} <GI code="E76C" size={12} /></button>}
    >
      {wikis === undefined ? <Loading /> : wikis?.opti ? (
        <div className="col" style={{ gap: 8 }}>
          {wikis.opti.facts && <div className="muted small">{wikis.opti.facts}</div>}
          {wikis.opti.chips.length > 0 && (
            <div className="row wrap" style={{ gap: 5 }}>
              {wikis.opti.chips.map((c, i) => <TechTag key={i} text={c.text} frameGen={c.fg} font={11} padX={7} />)}
            </div>
          )}
          {wikis.opti.note && (
            <div className={"dash-wiki-note " + (wikis.opti.tone ?? "accent")}>
              {wikis.opti.tone === "partial" && <GI code="E7BA" size={13} style={{ color: "var(--partial)", flex: "none", marginTop: 2 }} />}
              <span>{wikis.opti.note}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="muted small">{t("dashWikisNoOpti")}</div>
      )}
    </Card>
  );
}

export function SavedVersionsCard({ o }: { o: OptiState }) {
  const [data, setData] = useState<SavedData | null>(null);
  const fold = useFold("opti-versions");
  const [armedOld, setArmedOld] = useState(false);
  const [askDelete, setAskDelete] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; original: string; value: string } | null>(null);

  const reload = async (refresh = false) => {
    const r = await call<SavedData | null>("opti.saved", { refresh }).catch(() => null);
    if (r) setData(r);
  };

  useEffect(() => {
    void reload(false);
  }, [o.id, o.state, o.tag, o.busy]);

  const act = async (action: string, arg = "") => {
    const r = await call<SavedData | null>("opti.savedDo", { action, arg }).catch(() => null);
    if (r) setData(r);
  };

  return (
    <Card
      title={t("oSavedVersions")}
      fold={fold}
      right={
        <button className="btn ghost icon-btn" title={t("oSavedRefresh")} onClick={() => void reload(true)}>
          <GI code="E72C" size={14} />
        </button>
      }
    >
      {!data ? <Loading /> : (
        <div className="col" style={{ gap: 8 }}>
          <div className="muted small">{data.summary}</div>
          {data.oldCount > 0 && (
            <div className="saved-clean">
              <span className="muted small">{data.oldText}</span>
              <button
                className={"btn small" + (armedOld ? " accent" : "")}
                onClick={() => {
                  if (!armedOld) setArmedOld(true);
                  else { setArmedOld(false); void act("deleteOldNightlies"); }
                }}
              >
                {armedOld ? data.oldButton : t("sRemoveThem")}
              </button>
            </div>
          )}
          {data.items.map((v) => {
            const key = `${v.channel}|${v.id}|${v.fileName}`;
            const isRenaming = renaming?.path === v.path;
            return (
              <div key={key} className="col" style={{ gap: 4 }}>
                <div className="saved-row compact" title={v.path}>
                  <span className="saved-chip" style={{ background: CHIP_COLOUR[v.kind] ?? "#2EA04355" }}>{v.channel.toUpperCase()}</span>
                  <div className="grow min-0">
                    <div className="ellipsis" style={{ fontWeight: 600 }}>{v.name}</div>
                    <div className="muted small ellipsis">{v.line}</div>
                  </div>
                  <span className={"op-row-actions" + (askDelete === key ? " pinned" : "")}>
                    <button
                      className="btn ghost icon-btn"
                      disabled={o.busy}
                      title={t("oInstallTip")}
                      onClick={() => fire("opti.do", { action: "installSaved", arg: v.path })}
                    >
                      <GI code="E896" size={14} />
                    </button>
                    <button
                      className="btn ghost icon-btn"
                      title={t("sRenameTip")}
                      onClick={() => setRenaming(isRenaming ? null : { path: v.path, original: v.original, value: v.renamed ? v.name : "" })}
                    >
                      <GI code="E8AC" size={14} />
                    </button>
                    <span style={{ position: "relative" }}>
                      <button
                        className="btn ghost icon-btn op-uninstall"
                        title={f("sDeleteTip", v.renamed ? `${v.name} (${v.original})` : v.original)}
                        onClick={() => setAskDelete(askDelete === key ? null : key)}
                      >
                        <GI code="E74D" size={14} />
                      </button>
                      {askDelete === key && (
                        <FlyConfirm text={v.deleteText} button={v.deleteButton} onClose={() => setAskDelete(null)} onConfirm={() => void act("deleteVersion", key)} />
                      )}
                    </span>
                  </span>
                </div>
                {isRenaming && (
                  <form
                    className="row"
                    style={{ gap: 6, padding: "2px 4px" }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = renaming.value;
                      setRenaming(null);
                      void act("renameVersion", `${renaming.path}\n${val}`);
                    }}
                  >
                    <input
                      autoFocus
                      className="text-box grow"
                      placeholder={renaming.original}
                      value={renaming.value}
                      onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                    />
                    <button type="submit" className="btn small primary">{t("save")}</button>
                    <button type="button" className="btn small" onClick={() => setRenaming(null)}>{t("cancel")}</button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function OptiWikiSection({ gameId }: { gameId: string }) {
  const [wiki, setWiki] = useState<WikiFullData | null>(null);
  useEffect(() => {
    setWiki(null);
    let alive = true;
    call<WikiFullData | null>("opti.wiki")
      .then((r) => { if (alive) setWiki(r); })
      .catch(() => {});
    return () => { alive = false; };
  }, [gameId]);

  if (!wiki) return <div id="sec-opti-wiki"><Card glyph="E736" tint="#22B8B0" title={t("dashWikisOpti")}><Loading /></Card></div>;
  if (!wiki.found) {
    return (
      <div id="sec-opti-wiki">
        <Card
          glyph="E736"
          tint="#22B8B0"
          title={t("dashWikisOpti")}
          right={<button className="link" onClick={() => open(wiki.listUrl)}>{t("oCompatList")} <GI code="E8A7" size={12} /></button>}
        >
          <div>{f("oWikiMissing", wiki.title)}</div>
          <div className="muted small">{t("oWikiMissingHint")}</div>
        </Card>
      </div>
    );
  }
  // One card: the facts in a row at the top, then the page's parts as flat sections that flow in columns (each as tall as
  // its own text, never stretched to the one beside it); a part that warns keeps an amber line on its left.
  return (
    <div id="sec-opti-wiki">
      <Card
        glyph="E736"
        tint="#22B8B0"
        title={wiki.title}
        sub={t("oWikiSub")}
        right={wiki.url ? <button className="btn" onClick={() => open(wiki.url)}>{t("oOpenGithub")} <GI code="E8A7" size={12} /></button> : null}
      >
        {wiki.summary && wiki.summary.length > 0 && (
          <div className="ow-facts">
            {wiki.summary.map((s) => (
              <div key={s.name} className="ow-fact">
                <span className="ow-fact-k">{s.name}</span>
                <span className="ow-fact-v selectable">{s.value}</span>
              </div>
            ))}
          </div>
        )}
        {wiki.cards && wiki.cards.length > 0 && (
          <div className="ow-parts">
            {wiki.cards.map((c) => (
              <section key={c.name} className={"ow-part" + (c.tone === "partial" ? " warn" : "")}>
                <div className="ow-part-head">
                  <GI code={c.glyph} size={16} />
                  <span>{c.name}</span>
                </div>
                <div className="ow-part-body selectable"><Rich lines={c.lines} /></div>
              </section>
            ))}
          </div>
        )}
        <div className="muted small">{t("oWikiFooter")}</div>
      </Card>
    </div>
  );
}

export function OptiNotesSection({ o }: { o: OptiState }) {
  const [data, setData] = useState<NotesFullData | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const lastGame = useRef(o.id);
  const reqId = useRef(0);

  const load = async (channel = "", repo = "", reset = false) => {
    const seq = ++reqId.current;
    if (reset) setData(null);
    else setBusy(true);
    try {
      const r = await call<NotesFullData | null>("opti.notes", { channel, repo }).catch(() => null);
      if (seq !== reqId.current) return;
      if (r) {
        setData(r);
        setPicked(null);
      }
    } finally {
      if (seq === reqId.current) setBusy(false);
    }
  };

  useEffect(() => {
    const newGame = lastGame.current !== o.id;
    lastGame.current = o.id;
    void load("", "", newGame);
  }, [o.id, o.channel]);

  // One release read at a time: the newest unless picked in the list (the installed one is marked there).
  const releases = data?.releases ?? [];
  const r = releases.find((x) => x.tag === picked) ?? releases[0];

  return (
    <div id="sec-opti-notes" style={{ opacity: busy ? 0.78 : 1, transition: "opacity var(--duration-quick) var(--ease-smooth-out)" }}>
      <Card
        glyph="E8F2"
        tint="#22B8B0"
        title={t("oReleaseNotes")}
        sub={t("oNotesSub")}
        right={
          <button className="btn" onClick={() => open("https://github.com/optiscaler/OptiScaler/releases")}>
            {t("oAllReleases")} <GI code="E8A7" size={12} />
          </button>
        }
      >
        {data && data.sources.length > 0 && (
          <div className="ini-views compact" role="tablist">
            {data.sources.map((s) => (
              <button
                key={s.channel + s.repo}
                role="tab"
                aria-selected={s.active}
                className={"ini-view" + (s.active ? " on" : "")}
                onClick={() => void load(s.channel, s.repo)}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
        {!data ? <Loading /> : data.error ? (
          <div className="muted">{data.error}</div>
        ) : releases.length === 0 || !r ? (
          <div className="muted">{t("oNoChannelReleases")}</div>
        ) : (
          <div className="rn">
            <div className="rn-list" role="listbox" aria-label={t("oReleaseNotes")}>
              {releases.map((x) => (
                <button
                  key={x.tag}
                  role="option"
                  aria-selected={x.tag === r.tag}
                  className={"rn-item" + (x.tag === r.tag ? " on" : "")}
                  onClick={() => setPicked(x.tag)}
                >
                  <span className="rn-item-title ellipsis">{x.title}</span>
                  <span className="rn-item-meta">
                    <span className="ellipsis">{x.date}</span>
                    {x.installed && <span className="rn-installed">{t("oInstalledBadge")}</span>}
                  </span>
                </button>
              ))}
            </div>
            <article className="rn-read" key={r.tag}>
              <header className="rn-head">
                <div className="grow min-0">
                  <h3 className="rn-title">{r.title}</h3>
                  <div className="rn-meta">
                    {r.tag !== r.title && <span className="rn-tag">{r.tag}</span>}
                    <span>{r.date}</span>
                    {r.commits && <span className="rn-commits">{r.commits}</span>}
                  </div>
                </div>
                {r.pageUrl && (
                  <button className="btn" onClick={() => open(r.pageUrl)}>{t("oOpenGithub")} <GI code="E8A7" size={11} /></button>
                )}
              </header>
              <div className="rn-body selectable">
                {r.blocks.length === 0 ? (
                  <div className="muted">{t("oNoNotes")}</div>
                ) : r.blocks.map((b, bi) => b.kind === "rich" ? (
                  <div key={bi} className="rn-rich"><Rich lines={b.lines} /></div>
                ) : (
                  <div key={bi} className="rn-commit">
                    <span className="rn-dot" style={{ background: b.color ?? "#22B8B0" }} />
                    <div className="grow min-0">
                      <div className="rn-commit-msg"><Rich lines={b.lines} /></div>
                      {b.detail && b.detail.length > 0 && <div className="rn-commit-detail"><Rich lines={b.detail} /></div>}
                      <div className="rn-commit-meta">
                        <button className="link rn-hash" title={t("oOpenCommit")} onClick={() => open(b.url)}>{b.hash}</button>
                        {b.author && <span style={{ color: b.color ?? "#22B8B0" }}>{b.author}</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </article>
          </div>
        )}
      </Card>
    </div>
  );
}
