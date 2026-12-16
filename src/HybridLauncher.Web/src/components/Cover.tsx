// A cover of the Library (LibraryPage.CoverTile) and of a game owned but not installed (OwnedLibrary.Tile): the art with
// its light, the tags the app reads for covers on screen, the pop under the pointer with the Play / Install pill in the
// middle, the name and the launcher under it. A click opens the game's page, a right-click the app's own menu.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { call, fire, mergeExtras, openMenu, useStore } from "../bridge";
import { Glyph, Oct, StoreMark, Trophy } from "../icons";
import { t } from "../strings";
import type { Extras } from "../types";
import { LaunchPill } from "./LaunchPill";
import { isWebmUrl, useAnimatedCrossfade } from "./HeroMedia";
import { Meter, TechTags } from "./bits";
import { fs } from "../scale";

// ---------- what the app reads for covers on screen ----------

const asked = new Set<string>();
let batch: string[] = [];
let timer = 0;

/** Asks the app for a cover's tags once it is (nearly) on screen; covers coming in together are asked in one call. */
function wantExtras(id: string) {
  if (asked.has(id)) return;
  asked.add(id);
  batch.push(id);
  if (timer) return;
  timer = window.setTimeout(async () => {
    const ids = batch;
    batch = [];
    timer = 0;
    try {
      mergeExtras(await call<Record<string, Extras>>("library.extras", { ids }));
    } catch {
      ids.forEach((i) => asked.delete(i));
    }
  }, 30);
}

/** A new library (filters, a new session, Edit artwork): the covers' tags are read again as they come on screen. */
export function forgetExtras() {
  asked.clear();
}
if (typeof window !== "undefined") window.addEventListener("hl-forget-extras", forgetExtras);

const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const id = (e.target as HTMLElement).dataset.id;
      if (id) wantExtras(id);
      observer!.unobserve(e.target);
    }
  },
  { rootMargin: "400px 0px" },
);

function useOnScreen(id: string, enabled: boolean, epoch: number) {
  const ref = useRef<HTMLDivElement>(null);
  const inLibrary = useStore((s) => s.route === "library");
  useEffect(() => {
    if (!enabled || !inLibrary || !ref.current || !observer) return;
    const el = ref.current;
    observer.observe(el);
    return () => observer.unobserve(el);
  }, [id, enabled, epoch, inLibrary]);
  return ref;
}

// ---------- the picture ----------

/**
 * A picture's address at the width it shows (the app scales it down once, so the browser never holds covers at their full
 * size): in steps of 80 pixels of the screen, with room for the pop, as the XAML pages decode theirs.
 */
export function sized(src: string, width: number) {
  const w = Math.min(3840, Math.ceil((width * devicePixelRatio * 1.25) / 80) * 80);
  return src.startsWith("https://hl.files/") ? `${src}${src.includes("?") ? "&" : "?"}w=${w}` : src;
}

function Art({ src, animSrc, animate, title, light, topShade, bottomShade }: { src: string; animSrc?: string | null; animate?: boolean; title: string; light?: boolean; topShade?: boolean; bottomShade?: boolean }) {
  const [state, setState] = useState<"wait" | "in" | "landscape" | "none">("wait");
  const mayLoop = useStore((s) => s.shell?.window.mayLoop ?? true);
  const imgRef = useRef<HTMLImageElement>(null);
  const vidRef = useRef<HTMLVideoElement>(null);
  const isVideo = isWebmUrl(src);
  const shouldPlayPrimary = mayLoop && (animate ?? true);
  const showOverlayAnim = !!(animSrc && animSrc !== src && animate && mayLoop);
  const animIsVideo = isWebmUrl(animSrc);
  const { renderAnim, animVisible, animVidRef, animImgRef, markReady, markFailed } = useAnimatedCrossfade(showOverlayAnim, animSrc);

  useEffect(() => {
    const v = vidRef.current;
    if (!v) return;
    if (shouldPlayPrimary) void v.play().catch(() => {});
    else v.pause();
  }, [shouldPlayPrimary, isVideo, src]);

  useLayoutEffect(() => {
    if (isVideo) { setState("wait"); return; }
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setState(img.naturalWidth > img.naturalHeight * 1.05 ? "landscape" : "in");
    } else {
      setState("wait");
    }
  }, [src, isVideo]);
  return (
    <div className="face">
      {state !== "in" && <div className={"placeholder" + (state === "wait" ? " loading" : "")} style={{ opacity: state === "landscape" ? 0 : state === "wait" ? undefined : 0.85 }}>{title}</div>}
      {state !== "none" && (isVideo ? (
        <video
          ref={vidRef}
          className={"pic" + (state === "in" || state === "landscape" ? " in" : "") + (state === "landscape" ? " landscape" : "")}
          src={src}
          autoPlay={shouldPlayPrimary}
          loop
          muted
          playsInline
          disablePictureInPicture
          onLoadedData={(e) => {
            const v = e.currentTarget;
            setState(v.videoWidth > v.videoHeight * 1.05 ? "landscape" : "in");
            if (shouldPlayPrimary) void v.play().catch(() => {});
            else v.pause();
          }}
          onError={() => setState("none")}
        />
      ) : (
        <img
          ref={imgRef}
          className={"pic" + (state === "in" || state === "landscape" ? " in" : "") + (state === "landscape" ? " landscape" : "")}
          src={src}
          decoding="async"
          alt=""
          onLoad={(e) => {
            const img = e.currentTarget;
            // Games without a portrait capsule get their landscape header, shown whole on the dark fill.
            setState(img.naturalWidth > img.naturalHeight * 1.05 ? "landscape" : "in");
          }}
          onError={() => setState("none")}
        />
      ))}
      {renderAnim && animSrc && animSrc !== src && mayLoop && (animIsVideo ? (
        <video
          ref={animVidRef}
          className={"pic anim-layer" + (animVisible ? " in" : "")}
          src={animSrc!}
          autoPlay
          loop
          muted
          playsInline
          disablePictureInPicture
          onLoadedData={markReady}
          onCanPlay={markReady}
          onError={markFailed}
        />
      ) : (
        <img
          ref={animImgRef}
          className={"pic anim-layer" + (animVisible ? " in" : "")}
          src={animSrc!}
          decoding="async"
          alt=""
          onLoad={markReady}
          onError={markFailed}
        />
      ))}
      {light && <div className="light" />}
      {topShade && <div className="shade-top" />}
      {bottomShade && <div className="shade-bottom" />}
    </div>
  );
}

const coverHeight = (w: number) => Math.round(w * 1.5);
const pillSize = (w: number) => Math.min(46, Math.max(36, Math.round(w * 0.19)));

const REDUCED_MOTION = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Real 3D physical case rotation when Cover3DCases is enabled (no glare/crease gimmicks). */
function useCase3D(enabled: boolean) {
  const artRef = useRef<HTMLDivElement>(null);
  const raf = useRef(0);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabled || e.pointerType !== "mouse" || REDUCED_MOTION()) return;
    const el = artRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    // Natural physical case pivot: always angles slightly to reveal the 3D left spine, tilting smoothly with cursor.
    const ry = (14 + (px - 0.5) * 14).toFixed(2);
    const rx = ((0.5 - py) * 9).toFixed(2);
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      el.style.setProperty("--rx", `${rx}deg`);
      el.style.setProperty("--ry", `${ry}deg`);
      el.classList.add("tilting");
    });
  }, [enabled]);

  const onPointerLeave = useCallback(() => {
    if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; }
    const el = artRef.current;
    if (!el) return;
    el.classList.remove("tilting");
    el.style.removeProperty("--rx");
    el.style.removeProperty("--ry");
  }, []);

  return { artRef, onPointerMove, onPointerLeave };
}

/**
 * Achievements unlocked / total with a thin bar along the bottom of a cover (LibraryPage.LoadAchievementsAsync), sized with
 * the cover as SizeAch does: text 10-17 px, the trophy 1.3 times the text, the bar 3-5 px.
 */
function AchLine({ unlocked, total, width }: { unlocked: number; total: number; width: number }) {
  const font = Math.round(Math.min(17, Math.max(10, width * 0.036)) * 2) / 2;
  const bar = Math.round(Math.min(5, Math.max(3, width / 100)));
  const share = unlocked / total;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: Math.round(Math.min(8, Math.max(4, font * 0.45))) }}>
      <div className="row" style={{ fontSize: fs(font), fontWeight: 600, color: "#fff", fontVariantNumeric: "tabular-nums" }}>
        <span className="row" style={{ gap: Math.round(font * 0.5) }}>
          <Trophy size={Math.round(font * 1.3)} tier={unlocked === total ? "Platinum" : "Gold"} />
          {unlocked} / {total}
        </span>
        <span className="grow" />
        <span style={{ opacity: 0.85 }}>{Math.round(share * 100)}%</span>
      </div>
      <div style={{ height: bar, borderRadius: bar / 2, background: "rgba(255,255,255,0.22)", overflow: "hidden" }}>
        <div style={{ height: bar, borderRadius: 2.5, width: `${Math.max(share, 0.0001) * 100}%`, background: "var(--accent)" }} />
      </div>
    </div>
  );
}

// ---------- an installed game ----------

export const GameCover = memo(function GameCover({ id, width }: { id: string; width: number }) {
  const game = useStore((s) => s.library?.games[id]);
  const extras = useStore((s) => s.extras[id]);
  const epoch = useStore((s) => s.extrasEpoch);
  const tags = useStore((s) => s.library?.coverTags);
  const ref = useOnScreen(id, !!tags && Object.values(tags).some(Boolean), epoch);
  const busy = useStore((s) => !!s.live.sessions[id] || !!s.live.jobs[id]);
  const cover3d = useStore((s) => !!s.library?.cover3d);
  const animateOnHover = useStore((s) => s.library?.animateOnHover ?? true);
  const [hovered, setHovered] = useState(false);
  const tilt = useCase3D(cover3d);
  if (!game) return null;
  const shouldAnimate = game.animOnly || !animateOnHover || hovered;
  const on = (k: string) => !!tags?.[k];
  const modKey = (m: { key?: string; short: string }) =>
    m.key ?? (m.short === "Opti" ? "opti" : m.short === "RS" ? "rs" : m.short === "RDX" ? "rdx" : m.short === "U+" ? "uplus" : "dxvk");
  const time = on("time") && extras?.time ? (width >= 230 ? extras.time : extras.timeShort) : null;
  const pin = on("pin") && game.pinned;
  const mods = (extras?.mods ?? []).filter((m) => on(modKey(m)));
  const techTags = on("tech") ? extras?.tags ?? [] : [];
  const ach = on("ach") ? extras?.ach : null;
  const topShade = !!time || pin || mods.length > 0;
  const bottomShade = techTags.length > 0 || !!ach;

  return (
    <div
      ref={ref}
      data-id={id}
      className={"cover" + (cover3d ? " case-3d" : "")}
      style={{ width }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onClick={() => fire("library.open", { id })}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ id, owned: false, x: e.clientX, y: e.clientY });
      }}
    >
      <div
        ref={tilt.artRef}
        className="cover-art"
        style={{ width, height: coverHeight(width) }}
        onPointerMove={tilt.onPointerMove}
        onPointerLeave={tilt.onPointerLeave}
      >
        {cover3d && (
          <>
            <div className="cover-box-spine" aria-hidden>
              <span className="cover-box-spine-txt">{game.title}</span>
            </div>
            <div className="cover-box-back" aria-hidden />
            <div className="cover-box-top" aria-hidden />
          </>
        )}
        <Art
          src={sized(game.cover, width)}
          animSrc={game.animCover ? sized(game.animCover, width) : null}
          animate={shouldAnimate}
          title={game.title}
          light
          topShade={topShade}
          bottomShade={bottomShade}
        />
        {topShade && (
          <div className="chips-top">
            {time && (
              <span className="chip time" title={extras?.timeTip ?? undefined}>
                <Oct name="clock" size={11} />
                {time}
              </span>
            )}
            <span className="grow" />
            {mods.map((m) => (
              <span key={m.short} className="chip" title={m.detail}>
                <span className="dot" style={{ background: m.color }} />
                {m.short}
              </span>
            ))}
            {pin && (
              <span className="chip">
                <Glyph code="EB52" size={10} style={{ color: "#FF5A6E" }} />
              </span>
            )}
          </div>
        )}
        {bottomShade && (
          <div className="chips-bottom">
            {techTags.length > 0 && <TechTags tags={techTags} width={width} />}
            {ach && <AchLine unlocked={ach.unlocked} total={ach.total} width={width} />}
          </div>
        )}
        {!game.installing && (
          <div className={"launch" + (busy ? " busy" : "")}>
            <LaunchPill id={id} size={pillSize(width)} />
          </div>
        )}
      </div>
      <div className="name ellipsis">{game.title}</div>
      <div className="sub muted ellipsis">{game.label}</div>
    </div>
  );
});

// ---------- a game owned but not installed ----------

export const OwnedCover = memo(function OwnedCover({
  id, name, store, label, cover, installed, width, page: _page,
}: { id: string; name: string; store: string; label: string; cover: string; installed: boolean; width: number; page: "library" | "downloads" }) {
  const job = useStore((s) => s.live.jobs[id]);
  const active = !!job;
  return (
    <div
      className="cover plain"
      style={{ width }}
      onClick={() => fire("owned.open", { id })}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ id, owned: true, x: e.clientX, y: e.clientY });
      }}
    >
      <div className="cover-art" style={{ width, height: coverHeight(width) }}>
        <Art src={sized(cover, width)} title={name} />
        <div className="chips-top">
          <span className="chip" style={{ padding: "3px 5px" }}>
            <StoreMark store={store} size={12} color="#fff" />
          </span>
          <span className="grow" />
          {installed && (
            <span className="chip">
              <Glyph code="E73E" size={10} style={{ color: "var(--good)" }} />
              {t("installed")}
            </span>
          )}
        </div>
        {active ? (
          <>
            <div className="shade-bottom" style={{ height: 70 }} />
            <div className="cover-progress">
              <span className="ellipsis">
                {job.text}
                {job.known ? `  ${Math.round(job.fraction * 100)}%` : ""}
              </span>
              <Meter value={job.fraction} height={4} tone={job.error ? "bad" : job.state === "paused" || job.queued ? "partial" : "accent"} busy={(job.state === "waiting" && !job.queued) || (job.state === "downloading" && !job.known)} />
            </div>
          </>
        ) : (
          <div className="launch">
            <LaunchPill id={id} size={pillSize(width)} owned={!installed} />
          </div>
        )}
      </div>
      <div className="name ellipsis">{name}</div>
      <div className="sub muted ellipsis">{label}</div>
    </div>
  );
});
