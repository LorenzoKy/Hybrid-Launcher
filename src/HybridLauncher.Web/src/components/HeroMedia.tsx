import { useEffect, useRef, useState } from "react";
import { useStore } from "../bridge";

export const isWebmUrl = (src?: string | null) => !!src && /\.webm(\?|&|$)/i.test(src);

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
  const mayLoop = useStore((s) => s.shell?.window.mayLoop ?? true);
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
        className={className}
        src={src}
        autoPlay={mayLoop}
        loop
        muted
        playsInline
        disablePictureInPicture
        onCanPlay={(e) => { if (mayLoop) void e.currentTarget.play().catch(() => {}); }}
        onError={onError}
      />
    );
  }
  return <img decoding="async" className={className} src={src} alt="" draggable={false} onError={onError} />;
}
