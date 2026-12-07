import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call, callWithFiles, openProps, useStore } from "../bridge";
import { Glyph } from "../icons";
import { t, tx, useTx } from "../strings";
import { playBpSound } from "./bpAudio";
import { bpEnsureFocus } from "./bpPad";

interface Control {
  kind: "button" | "switch" | "none";
  label?: string;
  action?: string;
  arg?: string;
  danger?: boolean;
  enabled?: boolean;
  on?: boolean;
}

interface Item {
  title?: string;
  detail?: string;
  control?: Control;
  heading?: string;
  note?: string;
  input?: string;
  placeholder?: string;
  action?: string;
  enabled?: boolean;
  link?: string;
}

interface PropsData {
  id: string;
  title: string;
  close: string;
  pages: { id: string; title: string; items: Item[] }[];
}

interface ArtKindInfo {
  kind: string;
  name: string;
  hint: string;
  mine: boolean;
  source: string;
  src: string;
  pick: number | null;
}

interface ArtState {
  title: string;
  kinds: ArtKindInfo[];
  hasKey: boolean;
  match: string;
  keyPage: string;
  words: Record<string, string>;
  status?: string;
}

interface SgdbAsset {
  id: number;
  url: string;
  thumb: string;
  tip: string;
  author: string | null;
  animated: boolean;
}

interface AssetPage {
  assets?: SgdbAsset[];
  more?: boolean;
  match?: string;
  status?: string | null;
  needKey?: boolean;
  noMatch?: boolean;
}

const PAGE_GLYPH: Record<string, string> = {
  general: "E713",
  files: "E8B7",
  library: "E8F1",
  custom: "E77F",
  artwork: "EB9F",
};

const KIND_ASPECT: Record<string, { ratio: number; fit: "cover" | "contain" }> = {
  Cover: { ratio: 1.5, fit: "cover" },
  Banner: { ratio: 0.34, fit: "cover" },
  Logo: { ratio: 0.5625, fit: "contain" },
  Icon: { ratio: 1, fit: "contain" },
};

const KIND_GLYPH: Record<string, string> = {
  Cover: "E8B9",
  Banner: "EB9F",
  Logo: "E8D2",
  Icon: "E8A9",
};

export function BpProperties() {
  useTx();
  const target = useStore((s) => s.props);
  const artAt = useStore((s) => s.artAt);
  const [data, setData] = useState<PropsData | null>(null);
  const [page, setPage] = useState("general");
  const [choosingPage, setChoosingPage] = useState(false);

  useEffect(() => {
    setData(null);
    setChoosingPage(false);
    if (!target) return;
    setPage(target.page === "custom" ? "artwork" : target.page === "properties" ? "general" : target.page);
    let alive = true;
    call<PropsData | null>("props.get", { id: target.id })
      .then((res) => { if (alive) setData(res); })
      .catch(() => {});
    return () => { alive = false; };
  }, [target]);

  useEffect(() => {
    if (!target || !artAt) return;
    let alive = true;
    call<PropsData | null>("props.get", { id: target.id })
      .then((res) => { if (alive) setData(res); })
      .catch(() => {});
    return () => { alive = false; };
  }, [artAt, target]);

  useEffect(() => {
    if (!target || !data) return;
    const id = window.setTimeout(() => bpEnsureFocus(".bp-props-cat.on, .bp-props-nav button"), 50);
    return () => window.clearTimeout(id);
  }, [target, !!data]);

  if (!target || !data) return null;

  const navPages = [
    ...data.pages.map((p) => ({ id: p.id, title: p.title, glyph: PAGE_GLYPH[p.id] ?? "E713" })),
    { id: "artwork", get title() { return tx("Artwork"); }, glyph: PAGE_GLYPH.artwork },
  ];

  const run = async (action: string, arg = "") => {
    playBpSound("select");
    if (action === "artwork") {
      setPage("artwork");
      return;
    }
    if (action === "choosePage") {
      setChoosingPage(true);
      return;
    }
    const res = await call<PropsData | null>("props.do", { id: data.id, action, arg }).catch(() => null);
    if (action === "hide" || action === "partsEverywhere") {
      openProps(null);
      return;
    }
    if (res) setData(res);
  };

  const activeNav = navPages.find((p) => p.id === page) ?? navPages[0];
  const shownDataPage = data.pages.find((p) => p.id === activeNav.id);

  // On body, not inside .shell-root: its `container: inline-size` makes it the box `position: fixed` is measured from, so
  // the window was centred in a narrow column and cut off at the left edge.
  return createPortal(
    <div
      className="bp-modal bp-props-modal"
      role="dialog"
      aria-label={data.title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) openProps(null);
      }}
    >
      <div className="bp-props-shell">
        <aside className="bp-props-nav" data-bp-zone="props-nav" aria-label={tx("Properties")}>
          <div>
            <div className="bp-props-game-tag">{tx("Game Properties")}</div>
            <h2 className="bp-props-game-title ellipsis">{data.title}</h2>
          </div>

          {navPages.map((p) => {
            const on = activeNav.id === p.id && !choosingPage;
            return (
              <button
                key={p.id}
                type="button"
                className={"bp-props-cat" + (on ? " on" : "")}
                onFocus={() => {
                  if (choosingPage) setChoosingPage(false);
                  setPage(p.id);
                }}
                onClick={() => {
                  playBpSound("tab");
                  setChoosingPage(false);
                  setPage(p.id);
                }}
              >
                <Glyph code={p.glyph} size={18} />
                <span className="grow ellipsis">{p.title}</span>
              </button>
            );
          })}

          <div style={{ marginTop: "auto", paddingTop: 12 }}>
            <button
              type="button"
              className="bp-props-cat"
              onClick={() => {
                playBpSound("back");
                openProps(null);
              }}
            >
              <Glyph code="E711" size={16} />
              <span>{tx("Close Properties")}</span>
            </button>
          </div>
        </aside>

        <section className="bp-props-body" data-bp-zone="props-body" aria-label={activeNav.title}>
          {choosingPage ? (
            <BpChoosePage
              id={data.id}
              onClose={() => {
                playBpSound("back");
                setChoosingPage(false);
              }}
              onSaved={() => {
                playBpSound("select");
                setChoosingPage(false);
                openProps(null);
              }}
            />
          ) : activeNav.id === "artwork" ? (
            <BpSteamGridDb id={data.id} />
          ) : (
            <>
              <div className="bp-props-head">
                <h2>{activeNav.title}</h2>
                <span className="muted small">← Categories · A Toggle / Action</span>
              </div>
              {shownDataPage?.items.map((it, i) => (
                <BpPropRow key={shownDataPage.id + "-" + i} it={it} run={run} />
              ))}
            </>
          )}
        </section>
      </div>
    </div>,
    document.body,
  );
}

function BpPropRow({ it, run }: { it: Item; run: (action: string, arg?: string) => void }) {
  const [text, setText] = useState(it.input ?? "");
  useEffect(() => {
    setText(it.input ?? "");
  }, [it.input]);

  if (it.heading) return <div className="bp-props-heading">{it.heading}</div>;
  if (it.note) return <div className="muted small" style={{ padding: "0 4px" }}>{it.note}</div>;

  if (it.link) {
    return (
      <button type="button" className="bp-action-btn" onClick={() => run(it.action!)}>
        <Glyph code="E8A7" size={15} />
        <span>{it.link}</span>
      </button>
    );
  }

  if (it.input !== undefined) {
    return (
      <div className="bp-props-row">
        <input
          className="bp-props-input"
          value={text}
          disabled={it.enabled === false}
          placeholder={it.placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") run(it.action!, text);
          }}
        />
        <button
          type="button"
          className="bp-chip-btn primary"
          disabled={it.enabled === false}
          onClick={() => run(it.action!, text)}
        >
          Apply
        </button>
      </div>
    );
  }

  const c = it.control;
  if (c?.kind === "switch") {
    return (
      <button
        type="button"
        className={"bp-qam-toggle" + (c.on ? " on" : "")}
        disabled={c.enabled === false}
        onClick={() => run(c.action!, c.on ? "0" : "1")}
      >
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="bp-props-row-title">{it.title}</div>
          {it.detail && <div className="bp-props-row-detail">{it.detail}</div>}
        </div>
        <span className="bp-switch" aria-hidden />
      </button>
    );
  }

  return (
    <div className="bp-props-row">
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="bp-props-row-title">{it.title}</div>
        {it.detail && <div className="bp-props-row-detail">{it.detail}</div>}
      </div>
      {c?.kind === "button" && (
        <button
          type="button"
          className={"bp-action-btn" + (c.danger ? " danger" : "")}
          disabled={c.enabled === false}
          onClick={() => run(c.action!, c.arg)}
        >
          {c.label}
        </button>
      )}
    </div>
  );
}

function BpChoosePage({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [term, setTerm] = useState("");
  const [autoName, setAutoName] = useState("");
  const [choice, setChoice] = useState("auto");
  const [current, setCurrent] = useState("auto");
  const [pageName, setPageName] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; detail: string; image: string | null }[]>([]);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    call<{ autoName: string; current: string; pageName: string } | null>("props.pageInfo", { id })
      .then((r) => {
        if (!r) return;
        setAutoName(r.autoName);
        setTerm(r.autoName);
        setChoice(r.current);
        setCurrent(r.current);
        setPageName(r.pageName);
      })
      .catch(() => {});
  }, [id]);

  useEffect(() => {
    const q = term.trim();
    if (!q) {
      setHits([]);
      setStatus("");
      return;
    }
    setStatus(t("cpSearching"));
    const timer = window.setTimeout(() => {
      call<{ hits: { id: string; name: string; detail: string; image: string | null }[]; empty?: boolean; error?: string }>("props.pageSearch", { q })
        .then((r) => {
          setHits(r.hits ?? []);
          setStatus(r.error ? t("cpFailed") : r.empty ? t("cpNoHits") : "");
        })
        .catch(() => setStatus(t("cpFailed")));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [term]);

  const rows = [
    { id: "auto", name: t("cpAuto"), detail: t("cpAutoDesc"), image: null as string | null },
    { id: "none", name: t("cpNone"), detail: t("cpNoneDesc"), image: null as string | null },
    ...(current !== "auto" && current !== "none" && !hits.some((h) => h.id === current)
      ? [{ id: current, name: `Steam app ${current}`, detail: t("cpPrev"), image: null as string | null }]
      : []),
    ...hits,
  ];

  const save = async () => {
    setSaving(true);
    try {
      await call("props.pageSave", { id, appId: choice, name: pageName });
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="bp-props-head">
        <h2>{t("cpTitle")}</h2>
        <button type="button" className="bp-action-btn" onClick={onClose}>
          <Glyph code="E72B" size={14} />
          <span>{t("cancel")}</span>
        </button>
      </div>
      <div className="muted small">{t("cpIntro")}</div>
      <input className="bp-props-input" placeholder={t("cpSearch")} value={term} onChange={(e) => setTerm(e.target.value)} />
      {status && <div className="muted small">{status}</div>}
      <div className="bp-dl-catalog-list">
        {rows.map((r) => (
          <button
            key={r.id}
            type="button"
            className={"bp-props-cat" + (choice === r.id ? " on" : "")}
            onClick={() => {
              playBpSound("select");
              setChoice(r.id);
            }}
          >
            {r.image && <img src={r.image} alt="" style={{ width: 84, height: 39, objectFit: "cover", borderRadius: 8, flex: "none" }} />}
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>{r.name}</div>
              <div className="muted small ellipsis">{r.detail}</div>
            </div>
            {choice === r.id && <Glyph code="E73E" size={16} />}
          </button>
        ))}
      </div>
      <div className="bp-props-heading">{t("cpWikiName")}</div>
      <input className="bp-props-input" placeholder={autoName} value={pageName} onChange={(e) => setPageName(e.target.value)} />
      <div className="row" style={{ gap: 12, paddingTop: 6 }} data-bp-flow="row">
        <button type="button" className="bp-action-btn" onClick={onClose}>{t("cancel")}</button>
        <button type="button" className="bp-play-btn" disabled={saving} onClick={() => void save()}>{t("save")}</button>
      </div>
    </>
  );
}

function BpSteamGridDb({ id }: { id: string }) {
  const [st, setSt] = useState<ArtState | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [kind, setKind] = useState("Cover");
  const [assets, setAssets] = useState<SgdbAsset[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [needKey, setNeedKey] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [noMatch, setNoMatch] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [foundGames, setFoundGames] = useState<{ id: number; name: string; plain: string }[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [brokenIds, setBrokenIds] = useState<Set<number>>(() => new Set());
  const pageRef = useRef(0);
  const runRef = useRef(0);

  const fetchArtState = useCallback(() => {
    setLoadErr(false);
    void call<ArtState | null>("art.state", { id })
      .then((res) => {
        if (res) {
          setSt(res);
          setNeedKey(!res.hasKey);
        } else {
          setLoadErr(true);
        }
      })
      .catch(() => setLoadErr(true));
  }, [id]);

  useEffect(() => {
    setSt(null);
    fetchArtState();
  }, [fetchArtState]);

  const loadAssets = useCallback(async (append: boolean) => {
    const mine = ++runRef.current;
    const want = append ? pageRef.current + 1 : 0;
    setBusy(true);
    setFailed(null);
    if (!append) {
      setAssets([]);
      setBrokenIds(new Set());
      setMore(false);
      setNoMatch(false);
    }
    const r = await call<AssetPage>("art.assets", { id, kind, page: want }).catch(() => null);
    if (mine !== runRef.current) return;
    setBusy(false);
    if (!r) {
      setFailed(tx("Could not reach SteamGridDB."));
      return;
    }
    setNeedKey(!!r.needKey);
    setNoMatch(!!r.noMatch);
    if (r.assets) {
      pageRef.current = want;
      setAssets((old) => (append ? [...old, ...r.assets!.filter((a) => !old.some((o) => o.id === a.id))] : r.assets!));
      setMore(!!r.more);
      if (r.match) setSt((s) => (s ? { ...s, match: r.match! } : s));
    } else if (r.status && !r.needKey && !r.noMatch) {
      setFailed(r.status);
    }
  }, [id, kind]);

  useEffect(() => {
    if (st && !needKey) void loadAssets(false);
  }, [kind, !!st, needKey, loadAssets]);

  useEffect(() => {
    if (!searchOpen || searchText.trim().length < 2) {
      setFoundGames([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void call<{ id: number; name: string; plain: string }[]>("art.search", { text: searchText })
        .then(setFoundGames)
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchOpen, searchText]);

  const act = async (action: string, arg = "", files?: FileList) => {
    const args = { id, action, kind, arg };
    const res = await (files ? callWithFiles<ArtState>("art.do", args, files) : call<ArtState>("art.do", args)).catch(() => null);
    if (!res) return false;
    if (res.status) {
      setNote(res.status);
      return false;
    }
    setSt(res);
    setNeedKey(!res.hasKey);
    setNote(null);
    return true;
  };

  if (!st) {
    return (
      <>
        <div className="bp-props-head">
          <h2>{tx("Artwork")}</h2>
        </div>
        <div className="bp-empty">
          {loadErr ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
              <span>{tx("Could not load SteamGridDB artwork info.")}</span>
              <button type="button" className="bp-action-btn" onClick={fetchArtState}>{tx("Try again")}</button>
            </div>
          ) : (
            <div className="spinner" />
          )}
        </div>
      </>
    );
  }

  const w = st.words;
  const k = st.kinds.find((x) => x.kind === kind) ?? st.kinds[0];
  const spec = KIND_ASPECT[k.kind] ?? { ratio: 1.5, fit: "cover" as const };

  return (
    <>
      <div className="bp-props-head">
        <h2>{w.sgdb || "SteamGridDB"} &amp; Artwork</h2>
        {st.match && <span className="bp-meta-pill score">{(w.matched || "Matched to {0}").replace("{0}", st.match)}</span>}
      </div>

      {/* 4 Pad-Friendly Artwork Kind Tabs */}
      <div className="bp-sgdb-kinds" data-bp-zone="sgdb-kinds" data-bp-flow="row" role="tablist">
        {st.kinds.map((x) => {
          const on = x.kind === k.kind;
          return (
            <button
              key={x.kind}
              type="button"
              role="tab"
              aria-selected={on}
              className={"bp-sgdb-kind" + (on ? " on" : "")}
              onClick={() => {
                playBpSound("tab");
                setKind(x.kind);
                setNote(null);
              }}
            >
              <Glyph code={KIND_GLYPH[x.kind] ?? "E8B9"} size={18} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="bp-sgdb-kind-name">{x.name}</div>
                <div className="muted small ellipsis">{x.source}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Current Preview & Source Actions */}
      <div className="bp-sgdb-preview">
        <div className="bp-sgdb-thumb-box">
          <img src={k.src} alt="" style={{ objectFit: spec.fit }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} onLoad={(e) => { e.currentTarget.style.visibility = ""; }} />
        </div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row wrap" style={{ gap: 8, marginBottom: 6 }}>
            <span className="bp-meta-pill">{k.name}</span>
            <span className={"bp-mod-ver" + (k.mine ? " good" : "")}>{k.source}</span>
          </div>
          <div className="muted small" style={{ marginBottom: 12 }}>{k.hint}</div>
          <div className="row wrap" style={{ gap: 10 }} data-bp-flow="row">
            <button type="button" className="bp-action-btn" onClick={() => { playBpSound("select"); void act("file"); }}>
              {w.chooseFile || "Choose File"}
            </button>
            <button type="button" className="bp-action-btn" disabled={!k.mine} onClick={() => { playBpSound("select"); void act("reset"); }}>
              {w.useDefault || "Use Default"}
            </button>
            {!needKey && (
              <button
                type="button"
                className="bp-action-btn"
                onClick={() => {
                  playBpSound("select");
                  setSearchOpen((v) => !v);
                }}
              >
                {searchOpen ? (w.cancel || "Cancel") : (w.notThis || "Change Game")}
              </button>
            )}
            {!needKey && (
              <button
                type="button"
                className="bp-action-btn"
                onClick={() => {
                  playBpSound("select");
                  setNeedKey(true);
                }}
              >
                {w.changeKey || "API Key"}
              </button>
            )}
          </div>
        </div>
      </div>

      {note && <div className="bp-props-row muted small">{note}</div>}

      {/* Inline Game Search for SteamGridDB */}
      {(searchOpen || noMatch) && !needKey && (
        <div className="bp-panel" style={{ gap: 10 }}>
          <div className="bp-props-heading">{w.searchTip || "Search SteamGridDB Game"}</div>
          <input
            className="bp-props-input"
            placeholder={w.search || "Search another game"}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          {foundGames.length > 0 && (
            <div className="bp-dl-catalog-list">
              {foundGames.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="bp-props-cat"
                  onClick={async () => {
                    playBpSound("select");
                    setSearchOpen(false);
                    setSearchText("");
                    await act("game", `${g.id}|${g.plain}`);
                    void loadAssets(false);
                  }}
                >
                  <Glyph code="E721" size={15} />
                  <span className="grow ellipsis">{g.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* API Key Box or Visual Asset Grid */}
      {needKey ? (
        <div className="bp-panel" style={{ gap: 12 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{w.keyBox || "SteamGridDB API Key"}</div>
          <div className="muted small">{w.keyText}</div>
          <input
            className="bp-props-input"
            placeholder={w.keyBox || "Paste your SteamGridDB API key"}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
          <div className="row wrap" style={{ gap: 10 }} data-bp-flow="row">
            <button
              type="button"
              className="bp-play-btn"
              disabled={!keyInput.trim()}
              onClick={async () => {
                playBpSound("select");
                if (await act("key", keyInput.trim())) setNeedKey(false);
              }}
            >
              {w.saveKey || "Save Key"}
            </button>
            <button type="button" className="bp-action-btn" onClick={() => { playBpSound("select"); void act("getKey"); }}>
              {w.getKey || "Get Key"}
            </button>
            {st.hasKey && (
              <button type="button" className="bp-action-btn" onClick={() => { playBpSound("back"); setNeedKey(false); }}>
                {w.cancel || "Cancel"}
              </button>
            )}
          </div>
        </div>
      ) : busy && assets.length === 0 ? (
        <div className="bp-empty"><div className="spinner" /></div>
      ) : failed ? (
        <div className="bp-empty">
          <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
            <span>{failed}</span>
            <button type="button" className="bp-action-btn" onClick={() => void loadAssets(false)}>{w.retry || "Try again"}</button>
          </div>
        </div>
      ) : assets.length === 0 ? (
        <div className="bp-empty">{w.noResults || "No pictures on SteamGridDB yet."}</div>
      ) : (
        <>
          <div className={"bp-sgdb-grid kind-" + kind.toLowerCase()}>
            {assets.filter((a) => !brokenIds.has(a.id)).map((a) => {
              const selected = k.mine && k.pick === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  className={"bp-sgdb-tile" + (selected ? " on" : "")}
                  style={{ aspectRatio: `1 / ${spec.ratio}` }}
                  title={a.tip}
                  disabled={pendingId !== null}
                  onClick={async () => {
                    playBpSound("select");
                    setPendingId(a.id);
                    await act("use", `${a.id}|${a.url}`);
                    setPendingId(null);
                  }}
                >
                  <img
                    src={a.thumb}
                    alt=""
                    loading="lazy"
                    style={{ objectFit: spec.fit }}
                    onError={() => setBrokenIds((prev) => new Set(prev).add(a.id))}
                  />
                  {a.animated && <span className="bp-sgdb-badge">{w.animated || "Animated"}</span>}
                  {selected && <span className="bp-sgdb-badge" style={{ left: 8, right: "auto", background: "var(--accent, #783ce6)" }}>{tx("Active")}</span>}
                </button>
              );
            })}
          </div>
          {more && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}>
              <button
                type="button"
                className="bp-action-btn"
                disabled={busy}
                onClick={() => {
                  playBpSound("select");
                  void loadAssets(true);
                }}
              >
                {busy ? tx("Loading…") : tx("More pictures")}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
