// A game's artwork on the web (Web/PropsFeed "art.*"), drawn at the top of Properties → Customization as Hydra's game options
// show it in their Customization page, laid out as Hydra's artwork picker: the four kinds as tabs
// with a sliding underline, the picture in use in a frame (click to choose a file, drop one on it, or go back to the
// default), and SteamGridDB's pictures for the matched game in a grid that loads more as it scrolls. Tiles fade in when
// their picture arrives, skeletons hold the place until then, and the picture in use is outlined.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { call, callWithFiles, fire } from "../bridge";
import { Glyph } from "../icons";
import { tx } from "../strings";
import { SuggestList } from "./Flyout";
import { transcodeWebpToWebmBase64 } from "../lib/webpToWebm";

interface Kind { kind: string; name: string; hint: string; mine: boolean; source: string; size?: string | null; src: string; pick: number | null }
interface AnimatedCoverInfo { has: boolean; src: string | null; only: boolean; pick: number | null }
interface ArtState { title: string; kinds: Kind[]; animatedCover?: AnimatedCoverInfo; hasKey: boolean; match: string; keyPage: string; words: Record<string, string>; status?: string }
interface Asset { id: number; url: string; thumb: string; tip: string; author: string | null; animated: boolean; isVideo?: boolean }
interface AssetPage { assets?: Asset[]; more?: boolean; match?: string; status?: string | null; needKey?: boolean; noMatch?: boolean }

// Column width, picture shape (height / width) and the frame of the picture in use, per kind.
const GRID: Record<string, { min: number; ratio: number; max?: number; fit: "cover" | "contain"; frame: number }> = {
  Cover: { min: 150, ratio: 1.5, max: 9, fit: "cover", frame: 200 },
  Banner: { min: 300, ratio: 0.3229, fit: "cover", frame: 300 },
  Logo: { min: 210, ratio: 0.5625, fit: "contain", frame: 300 },
  Icon: { min: 104, ratio: 1, fit: "contain", frame: 140 },
};
const GAP = 10;

export function ArtworkPanel({ id }: { id: string }) {
  const [st, setSt] = useState<ArtState | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [kind, setKind] = useState("Cover");
  const [coverSlot, setCoverSlot] = useState<"static" | "animated">("static");
  const [artType, setArtType] = useState<"static" | "animated" | "static,animated">("static");
  const [assets, setAssets] = useState<Asset[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [needKey, setNeedKey] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<Set<number>>(() => new Set());
  const [width, setWidth] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const page = useRef(0);
  const run = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);

  const applyState = (s: ArtState) => { setSt(s); setLoadErr(false); setNeedKey(!s.hasKey); };
  const fetchState = useCallback(() => {
    setLoadErr(false);
    void call<ArtState | null>("art.state", { id })
      .then((res) => { if (res) applyState(res); else setLoadErr(true); })
      .catch(() => setLoadErr(true));
  }, [id]);
  useEffect(() => { setSt(null); fetchState(); }, [fetchState]);

  const load = useCallback(async (append: boolean) => {
    const mine = ++run.current;
    const want = append ? page.current + 1 : 0;
    setBusy(true);
    setFailed(null);
    if (!append) { setAssets([]); setLoaded(new Set()); setMore(false); setNoMatch(false); scroller.current?.scrollTo(0, 0); }
    const r = await call<AssetPage>("art.assets", { id, kind, page: want, types: artType }).catch(() => null);
    if (mine !== run.current) return;
    setBusy(false);
    if (!r) { setFailed(""); return; }
    setNeedKey(!!r.needKey);
    setNoMatch(!!r.noMatch);
    if (r.assets) {
      page.current = want;
      setAssets((old) => (append ? [...old, ...r.assets!.filter((a) => !old.some((o) => o.id === a.id))] : r.assets!));
      setMore(!!r.more);
      if (r.match) setSt((s) => (s ? { ...s, match: r.match! } : s));
    } else if (r.status && !r.needKey && !r.noMatch) setFailed(r.status);
  }, [id, kind, artType]);
  useEffect(() => { if (st && !needKey) void load(false); }, [kind, artType, !!st, needKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!st]); // eslint-disable-line react-hooks/exhaustive-deps

  // More pictures when the end is near, also when the first page does not fill the box.
  const maybeMore = useCallback(() => {
    const el = scroller.current;
    if (!el || !more || busy) return;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 360) void load(true);
  }, [more, busy, load]);
  useEffect(() => { maybeMore(); }, [assets, maybeMore]);

  const act = async (action: string, arg = "", files?: FileList) => {
    const args = { id, action, kind, arg };
    const res = await (files ? callWithFiles<ArtState>("art.do", args, files) : call<ArtState>("art.do", args)).catch(() => null);
    if (!res) return false;
    if (res.status) { setNote(res.status); return false; }
    applyState(res);
    setNote(null);
    return true;
  };

  if (!st) {
    return (
      <div className="aw" aria-label="Artwork">
        <div className="props-heading">Artwork &amp; SteamGridDB</div>
        <div className="aw-empty">
          {loadErr ? (
            <>
              <span>Could not load artwork settings.</span>
              <button className="btn" onClick={fetchState}>Try again</button>
            </>
          ) : (
            <span className="spinner" />
          )}
        </div>
      </div>
    );
  }
  const w = st.words;
  const k = st.kinds.find((x) => x.kind === kind) ?? st.kinds[0];
  const animInfo = st.animatedCover;
  const isCover = k.kind === "Cover";
  const animOnly = !!animInfo?.only;
  const isAnimSlot = isCover && (animOnly || coverSlot === "animated");
  const previewKind: Kind = isAnimSlot
    ? {
        ...k,
        mine: !!animInfo?.has,
        source: animInfo?.has ? tx("Animated") : tx("None yet"),
        src: animInfo?.src ?? "",
        pick: animInfo?.pick ?? null,
      }
    : k;
  const g = GRID[k.kind];
  const cols = Math.max(1, Math.min(g.max ?? 99, Math.floor((width + GAP) / (g.min + GAP))));
  const skeletons = busy ? (assets.length ? cols : cols * Math.max(2, Math.ceil(6 / cols) + 1)) : 0;

  return (
    <div className="aw" aria-label={w.artwork}>
        <div className="props-heading">{w.artwork}</div>
        <div className="aw-layout">
        <aside className="aw-side">
          <KindTabs kinds={st.kinds} kind={kind} onPick={(x) => { setKind(x); setNote(null); if (x !== "Cover") setCoverSlot("static"); }} />
          {isCover && (
            <div className="aw-cover-controls">
              {!animOnly && (
                <div className="aw-slot-bar" role="tablist" aria-label={tx("Cover slot")}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={coverSlot === "static"}
                    className={"aw-slot-btn" + (coverSlot === "static" ? " on" : "")}
                    onClick={() => { setCoverSlot("static"); setArtType("static"); }}
                  >
                    <span>{tx("Static")}</span>
                    {k.mine && <span className="aw-dot" />}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={coverSlot === "animated"}
                    className={"aw-slot-btn" + (coverSlot === "animated" ? " on" : "")}
                    onClick={() => { setCoverSlot("animated"); setArtType("animated"); }}
                  >
                    <span>{tx("Animated (hover)")}</span>
                    {animInfo?.has && <span className="aw-dot" />}
                  </button>
                </div>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={animOnly}
                className="aw-only-row"
                onClick={() => {
                  const nextOnly = !animOnly;
                  void act("coverMode", nextOnly ? "only" : "pair");
                  if (nextOnly) { setCoverSlot("animated"); setArtType("animated"); }
                }}
              >
                <span className="aw-only-copy">
                  <span className="aw-only-lbl">{tx("Animated cover only")}</span>
                  <span className="aw-only-sub">{animOnly ? tx("Always uses the animated cover") : tx("Static at rest · Animated on hover / focus")}</span>
                </span>
                <span className={"win-toggle" + (animOnly ? " on" : "")}><span className="win-toggle-knob" /></span>
              </button>
            </div>
          )}
          <Preview k={previewKind} frame={g.frame} ratio={g.ratio} fit={g.fit} w={w}
            onChoose={() => void act(isAnimSlot ? "fileAnim" : "file")}
            onDrop={(f) => void act(isAnimSlot ? "fileAnim" : "file", "", f)}
            onReset={() => void act(isAnimSlot ? "resetAnim" : "reset")} />
          {note && <div className="aw-note">{note}</div>}
        </aside>

        <div className="aw-body">
          <div className="aw-section">
            <span className="aw-section-title">{w.sgdb}</span>
            <span className="aw-rule" />
            {!needKey && (
              <span className="row" style={{ gap: 4 }}>
                {(
                  [
                    ["static", tx("Static")],
                    ["animated", tx("Animated")],
                    ["static,animated", tx("All")],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={"btn small" + (artType === val ? " accent" : "")}
                    onClick={() => setArtType(val)}
                  >
                    {label}
                  </button>
                ))}
              </span>
            )}
            {!needKey && <MatchLine st={st} w={w} noMatch={noMatch} onGame={async (gid, name) => { await act("game", `${gid}|${name}`); void load(false); }} />}
            {!needKey && <button className="aw-icon-btn" title={w.changeKey} onClick={() => setNeedKey(true)}><Glyph code="E192" size={13} /></button>}
          </div>

          {needKey ? (
            <KeyBox st={st} w={w} canCancel={st.hasKey} onCancel={() => setNeedKey(false)} onSave={async (key) => { if (await act("key", key)) setNeedKey(false); }} />
          ) : (
            <div className="aw-grid-shell">
              <div className={"aw-shade" + (scrolled ? " on" : "")} />
              <div className="aw-scroll" ref={scroller} onScroll={(e) => { setScrolled(e.currentTarget.scrollTop > 0); maybeMore(); }}>
                <div className="aw-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                  {assets.map((a) => (
                    <Tile key={a.id} a={a} ratio={g.ratio} fit={g.fit} active={previewKind.mine && previewKind.pick === a.id} pending={pending === a.id}
                      loaded={loaded.has(a.id)} disabled={pending !== null} w={w}
                      onLoaded={() => setLoaded((s) => (s.has(a.id) ? s : new Set(s).add(a.id)))}
                      onPick={async () => {
                        setPending(a.id);
                        const saveToAnim = isCover && (isAnimSlot || a.animated);
                        try {
                          if (a.animated && !/\.webm(\?|$)/i.test(a.url)) {
                            setNote(tx("Optimizing full-resolution animation for GPU…"));
                            const maxW = k.kind === "Banner" ? 3840 : k.kind === "Cover" ? 1200 : 512;
                            const proxyUrl = `https://hl.files/sgdb/x?u=${encodeURIComponent(a.url)}`;
                            const b64 = await transcodeWebpToWebmBase64(proxyUrl, maxW).catch(() => null);
                            if (b64) {
                              await act(saveToAnim ? "saveWebmAnim" : "saveWebm", `${a.id}|${b64}`);
                              if (saveToAnim && !animOnly) setCoverSlot("animated");
                              return;
                            }
                          }
                          await act(saveToAnim ? "useAnim" : "use", `${a.id}|${a.url}`);
                          if (saveToAnim && !animOnly) setCoverSlot("animated");
                        } finally {
                          setPending(null);
                        }
                      }} />
                  ))}
                  {Array.from({ length: skeletons }, (_, i) => <span key={"s" + i} className="aw-tile aw-skel" style={{ aspectRatio: `1 / ${g.ratio}` }} />)}
                </div>
                {!busy && failed !== null && (
                  <div className="aw-empty">
                    <span>{failed || w.noResults}</span>
                    <button className="btn" onClick={() => void load(false)}>{w.retry}</button>
                  </div>
                )}
                {!busy && failed === null && !noMatch && assets.length === 0 && <div className="aw-empty">{w.noResults}</div>}
              </div>
            </div>
          )}
        </div>
        </div>
    </div>
  );
}

const KIND_GLYPH: Record<string, string> = { Cover: "E8B9", Banner: "EB9F", Logo: "E8D2", Icon: "E8A9" };

function KindTabs({ kinds, kind, onPick }: { kinds: Kind[]; kind: string; onPick: (k: string) => void }) {
  return (
    <div className="aw-kind-grid" role="tablist">
      {kinds.map((x) => {
        const on = x.kind === kind;
        return (
          <button key={x.kind} role="tab" aria-selected={on} className={"aw-kind-card" + (on ? " on" : "")} title={x.hint} onClick={() => onPick(x.kind)}>
            <span className={"aw-kind-ic" + (on ? " on" : "")}><Glyph code={KIND_GLYPH[x.kind] ?? "E8B9"} size={14} /></span>
            <span className="aw-kind-meta">
              <span className="aw-kind-title">{x.name}{x.mine && <span className="aw-dot" />}</span>
              <span className="aw-kind-sub ellipsis">{x.source}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Preview({ k, frame, ratio, fit, w, onChoose, onDrop, onReset }: {
  k: Kind; frame: number; ratio: number; fit: "cover" | "contain"; w: Record<string, string>;
  onChoose: () => void; onDrop: (files: FileList) => void; onReset: () => void;
}) {
  const [over, setOver] = useState(false);
  const [broken, setBroken] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => { setBroken(false); setShown(false); }, [k.src]);
  const empty = !k.src || broken;
  const accepts = (e: React.DragEvent) => Array.from(e.dataTransfer.items).some((i) => i.kind === "file");
  return (
    <div className="aw-preview">
      <button
        className={"aw-frame" + (over ? " over" : "") + (empty ? " empty" : "")}
        style={{ width: frame, aspectRatio: `1 / ${ratio}` }}
        title={w.choose}
        onClick={onChoose}
        onDragEnter={(e) => { if (accepts(e)) { e.preventDefault(); setOver(true); } }}
        onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) onDrop(e.dataTransfer.files); }}
      >
        {!empty && (/\.webm(\?|$)/i.test(k.src) ? (
          <video key={k.src} src={k.src} autoPlay loop muted playsInline disablePictureInPicture className={shown ? "in" : ""} style={{ objectFit: fit, width: "100%", height: "100%" }} onLoadedData={() => setShown(true)} onError={() => setBroken(true)} />
        ) : (
          <img key={k.src} src={k.src} alt="" className={shown ? "in" : ""} style={{ objectFit: fit }} onLoad={() => setShown(true)} onError={() => setBroken(true)} />
        ))}
        {empty && <span className="aw-frame-empty"><Glyph code="E8B9" size={20} /></span>}
        <span className="aw-frame-hover"><Glyph code={over ? "E896" : "E8E5"} size={18} /></span>
      </button>
      <div className="aw-preview-text">
        <span className="aw-source-pill">{k.source}{k.size ? ` · ${k.size}` : ""}</span>
        <div className="aw-kind-hint">{k.hint}</div>
        <div className="aw-preview-actions">
          <button className="btn accent" onClick={onChoose}>{w.chooseFile}</button>
          <button className="btn" disabled={!k.mine} onClick={onReset}>{w.useDefault}</button>
        </div>
        <div className="aw-kind-hint">{over ? w.dropNow : w.drop}</div>
      </div>
    </div>
  );
}

function Tile({ a, ratio, fit, active, pending, loaded, disabled, w, onLoaded, onPick }: {
  a: Asset; ratio: number; fit: "cover" | "contain"; active: boolean; pending: boolean; loaded: boolean; disabled: boolean;
  w: Record<string, string>; onLoaded: () => void; onPick: () => void;
}) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  const isVideo = !!a.isVideo || /\.webm(\?|$)/i.test(a.thumb);
  return (
    <button className={"aw-tile" + (active ? " on" : "") + (loaded ? "" : " aw-skel") + (fit === "contain" ? " contain" : "")}
      style={{ aspectRatio: `1 / ${ratio}` }} title={a.tip} disabled={disabled || !loaded} onClick={onPick}>
      {isVideo ? (
        <video src={a.thumb} autoPlay loop muted playsInline disablePictureInPicture className={loaded ? "in" : ""} style={{ objectFit: fit, width: "100%", height: "100%" }} onLoadedData={onLoaded} onError={() => setBroken(true)} />
      ) : (
        <img src={a.thumb} alt="" decoding="async" className={loaded ? "in" : ""} style={{ objectFit: fit }} onLoad={onLoaded} onError={() => setBroken(true)} />
      )}
      {a.animated && loaded && <span className="aw-badge">{w.animated}</span>}
      {pending && <span className="spinner small aw-spin" />}
    </button>
  );
}

function MatchLine({ st, w, noMatch, onGame }: { st: ArtState; w: Record<string, string>; noMatch: boolean; onGame: (id: number, name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const boxRef = useRef<HTMLSpanElement>(null);
  const [found, setFound] = useState<{ id: number; name: string; plain: string }[]>([]);
  useEffect(() => {
    if (text.trim().length < 2) { setFound([]); return; }
    const t = window.setTimeout(() => { void call<{ id: number; name: string; plain: string }[]>("art.search", { text }).then(setFound).catch(() => {}); }, 250);
    return () => window.clearTimeout(t);
  }, [text]);
  if (!open && !noMatch)
    return (
      <span className="aw-match">
        {st.match && <span className="aw-match-name">{w.matched.replace("{0}", st.match)}</span>}
        <button className="aw-link" onClick={() => { setText(""); setOpen(true); }}>{w.notThis}</button>
      </span>
    );
  return (
    <span ref={boxRef} className="aw-match aw-search">
      <input autoFocus className="modal-input" placeholder={w.search} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }} />
      {!noMatch && <button className="aw-link" onClick={() => setOpen(false)}>{w.cancel}</button>}
      <SuggestList anchor={boxRef} items={found} label={(g) => g.name} onPick={(g) => { setOpen(false); setText(""); void onGame(g.id, g.plain); }} />
    </span>
  );
}

function KeyBox({ st, w, canCancel, onCancel, onSave }: { st: ArtState; w: Record<string, string>; canCancel: boolean; onCancel: () => void; onSave: (key: string) => Promise<void> }) {
  const [key, setKey] = useState("");
  return (
    <div className="aw-key">
      <div className="aw-kind-hint">{w.keyText}</div>
      <div className="aw-key-row">
        <input className="modal-input grow" type="password" placeholder={w.keyBox} value={key} onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && key.trim()) void onSave(key); if (e.key === "Escape" && canCancel) { e.stopPropagation(); onCancel(); } }} />
        <button className="btn accent" disabled={!key.trim()} onClick={() => void onSave(key)}>{w.saveKey}</button>
        {canCancel && <button className="btn" onClick={onCancel}>{w.cancel}</button>}
      </div>
      <button className="aw-link" onClick={() => fire("game.open", { url: st.keyPage })}>{w.getKey}</button>
    </div>
  );
}
