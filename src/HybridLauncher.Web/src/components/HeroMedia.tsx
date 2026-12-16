import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../bridge";

export const isWebmUrl = (src?: string | null) => !!src && /\.webm(\?|&|$)/i.test(src);

/**
 * Coordinates a bidirectional opacity crossfade for an animated cover layer mounted above a still image:
 * defers visibility until two animation frames after mount/load so Chromium always paints the opacity:0 start state,
 * and keeps the layer mounted (without rewinding video mid-fade) until the 460ms CSS fade-out completes.
 */
export function useAnimatedCrossfade(showAnim: boolean, animSrc?: string | null) {
  const [animReady, setAnimReady] = useState(false);
  const [renderAnim, setRenderAnim] = useState(showAnim && !!animSrc);
  const [paintVisible, setPaintVisible] = useState(false);
  const animVidRef = useRef<HTMLVideoElement>(null);
  const animImgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setAnimReady(false);
    setPaintVisible(false);
  }, [animSrc]);

  useEffect(() => {
    if (showAnim && animSrc) {
      setRenderAnim(true);
      return;
    }
    setPaintVisible(false);
    const v = animVidRef.current;
    if (v) v.pause();
    const timer = window.setTimeout(() => {
      const vid = animVidRef.current;
      if (vid) {
        try { vid.currentTime = 0; } catch { /* ignore */ }
      }
      setRenderAnim(false);
    }, 520);
    return () => window.clearTimeout(timer);
  }, [showAnim, animSrc]);

  useLayoutEffect(() => {
    if (!renderAnim || !animSrc || isWebmUrl(animSrc)) return;
    const img = animImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) setAnimReady(true);
  }, [renderAnim, animSrc]);

  useEffect(() => {
    if (!showAnim || !animSrc || !renderAnim || !animReady) {
      setPaintVisible(false);
      return;
    }
    const v = animVidRef.current;
    if (v) void v.play().catch(() => {});
    let raf1 = 0, raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setPaintVisible(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [showAnim, animSrc, renderAnim, animReady]);

  return {
    renderAnim: renderAnim && !!animSrc,
    animVisible: showAnim && animReady && paintVisible,
    animVidRef,
    animImgRef,
    markReady: () => setAnimReady(true),
    markFailed: () => setAnimReady(false),
  };
}

function tinyHeroUrl(src: string) {
  return src.startsWith("https://hl.files/") ? `${src}${src.includes("?") ? "&" : "?"}w=96` : src;
}

/**
 * Subtle static ambient color wash bleeding from the viewed game's hero banner into the Desktop background.
 * Uses a tiny downscaled thumbnail (or a single captured frame for .webm banners) so it costs ~0 GPU/CPU per frame.
 */
export function BannerAmbient({ hero, hasHero }: { hero?: string | null; hasHero?: boolean }) {
  const [ready, setReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isVideo = isWebmUrl(hero);

  useEffect(() => {
    setReady(false);
    if (!hasHero || !hero || !isVideo) return;
    let dead = false;
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";
    const capture = () => {
      if (dead) return;
      const c = canvasRef.current;
      if (c && v.videoWidth > 0 && v.videoHeight > 0) {
        const ctx = c.getContext("2d");
        if (ctx) {
          try {
            ctx.drawImage(v, 0, 0, c.width, c.height);
            setReady(true);
          } catch {
            // Tainted canvas fallback: keep subtle accent wash.
          }
        }
      }
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
    v.addEventListener("loadeddata", capture, { once: true });
    v.src = hero;
    return () => {
      dead = true;
      v.removeEventListener("loadeddata", capture);
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, [hero, hasHero, isVideo]);

  if (!hasHero || !hero) return null;

  return (
    <div className="gp-ambient" aria-hidden>
      {isVideo ? (
        <canvas
          ref={canvasRef}
          width={48}
          height={24}
          className={"gp-ambient-media" + (ready ? " in" : "")}
        />
      ) : (
        <img
          key={hero}
          src={tinyHeroUrl(hero)}
          decoding="async"
          alt=""
          draggable={false}
          className={"gp-ambient-media" + (ready ? " in" : "")}
          onLoad={() => setReady(true)}
        />
      )}
    </div>
  );
}

/**
 * Steam-style smooth, high-resolution vertical mirror reflection placed directly beneath the crisp bottom edge of the
 * hero banner inside the unified frosted-glass page body. Reflects static banners directly via GPU-composited <img>
 * (flipped with scaleY(-1)) and captures a crisp single frame for .webm banners so it costs ~0 GPU/CPU per frame.
 */
export function HeroMirror({ hero, hasHero }: { hero?: string | null; hasHero?: boolean }) {
  const mayLoop = useStore((s) => (s.shell?.window.mayLoop ?? true) && !s.shell?.window.bigPicture && s.route === "game");
  const [ready, setReady] = useState(false);
  const vidRef = useRef<HTMLVideoElement>(null);
  const isVideo = isWebmUrl(hero);

  useEffect(() => {
    setReady(false);
  }, [hero, hasHero, isVideo]);

  useEffect(() => {
    const v = vidRef.current;
    if (!v || !isVideo) return;
    if (mayLoop) void v.play().catch(() => {});
    else v.pause();
  }, [mayLoop, isVideo, hero]);

  if (!hasHero || !hero) return null;

  return (
    <div className="gp-mirror" aria-hidden>
      <div className="gp-mirror-flip">
        {isVideo ? (
          <video
            key={hero}
            ref={vidRef}
            src={hero}
            autoPlay={mayLoop}
            loop
            muted
            playsInline
            disablePictureInPicture
            className={"gp-mirror-media hl-hero-video" + (ready ? " in" : "")}
            onLoadedData={(e) => {
              setReady(true);
              if (mayLoop) void e.currentTarget.play().catch(() => {});
            }}
            onCanPlay={(e) => {
              if (mayLoop) void e.currentTarget.play().catch(() => {});
            }}
          />
        ) : (
          <img
            key={hero}
            src={hero}
            decoding="async"
            alt=""
            draggable={false}
            className={"gp-mirror-media" + (ready ? " in" : "")}
            onLoad={() => setReady(true)}
          />
        )}
      </div>
    </div>
  );
}

/** Renders a game banner/backdrop as a GPU-decoded looping <video> for .webm or an async <img> for static artwork. */
export function HeroMedia({
  src,
  className,
  onError,
}: {
  src: string;
  className?: string;
  onError?: () => void;
}) {
  const mayLoop = useStore((s) => (s.shell?.window.mayLoop ?? true) && !s.shell?.window.bigPicture && s.route === "game");
  const vidRef = useRef<HTMLVideoElement>(null);
  const isVideo = isWebmUrl(src);

  useEffect(() => {
    const v = vidRef.current;
    if (!v) return;
    if (mayLoop) void v.play().catch(() => {});
    else v.pause();
  }, [mayLoop, isVideo, src]);

  if (isVideo) {
    return (
      <video
        key={src}
        ref={vidRef}
        className={(className ? className + " " : "") + "hl-hero-video"}
        src={src}
        autoPlay={mayLoop}
        loop
        muted
        playsInline
        disablePictureInPicture
        onLoadedData={(e) => { if (mayLoop) void e.currentTarget.play().catch(() => {}); }}
        onCanPlay={(e) => { if (mayLoop) void e.currentTarget.play().catch(() => {}); }}
        onError={onError}
      />
    );
  }
  return <img decoding="async" className={className} src={src} alt="" draggable={false} onError={onError} />;
}
