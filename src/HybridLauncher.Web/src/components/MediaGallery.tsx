// Modern Hydra-inspired Media Gallery, HLS/Progressive Video Player, and Portaled Fullscreen Lightbox.
// Shared by both the shadcn and classic game dashboards so screenshots and trailers behave identically everywhere.
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import type Hls from "hls.js";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { fire, useStore } from "../bridge";
import { FlyHead, FlyItem, Flyout, useFlyout } from "./Flyout";
import { t } from "../strings";
import type { Media, MediaMovie } from "../pages/game/tabs";
import "./media-gallery.css";

// ---------- media model & source resolution ----------

interface ProgressiveSource {
  label: string;
  src: string;
}

type GalleryItem =
  | {
      id: string;
      kind: "movie";
      name: string;
      thumb: string;
      url: string;
      hls: string | null;
      progressive: ProgressiveSource[];
    }
  | {
      id: string;
      kind: "shot";
      name: string;
      thumb: string;
      full: string;
      shotIdx: number;
    };

const toHttps = (url?: string | null): string | null => {
  if (!url) return null;
  return url.startsWith("http://") ? "https://" + url.slice(7) : url;
};

function resolveMovieSources(m: MediaMovie): { hls: string | null; progressive: ProgressiveSource[] } {
  const hlsRaw = toHttps(m.hls);
  const isHls = !!hlsRaw && (/\.m3u8(\?|$)/i.test(hlsRaw) || /hls/i.test(hlsRaw));
  const progressive: ProgressiveSource[] = [];
  const push = (label: string, src: string | null) => {
    if (src && !progressive.some((p) => p.src === src)) progressive.push({ label, src });
  };
  push("HD (MP4)", toHttps(m.mp4));
  push("480p (MP4)", toHttps(m.mp4_480));
  push("HD (WebM)", toHttps(m.webm));
  push("480p (WebM)", toHttps(m.webm_480));
  if (!isHls && hlsRaw) push("HD", hlsRaw);
  return { hls: isHls ? hlsRaw : null, progressive };
}

// ---------- shared volume persistence ----------

const VOL_KEY = "hl.trailerVolume";
const MUTE_KEY = "hl.trailerMuted";

function readStoredVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOL_KEY);
    const n = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.8;
  } catch {
    return 0.8;
  }
}

function readStoredMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveVolumePrefs(volume: number, muted: boolean) {
  try {
    window.localStorage.setItem(VOL_KEY, String(volume));
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* private window */
  }
}

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// ---------- drag-to-scroll helper for thumbnail strips ----------

function useDragScroll() {
  const [dragging, setDragging] = useState(false);
  const state = useRef<{ down: boolean; moved: boolean; startX: number; scrollLeft: number; el: HTMLElement | null }>({
    down: false,
    moved: false,
    startX: 0,
    scrollLeft: 0,
    el: null,
  });

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    state.current = { down: true, moved: false, startX: e.clientX, scrollLeft: el.scrollLeft, el };
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const s = state.current;
      if (!s.down || !s.el) return;
      const dx = e.clientX - s.startX;
      if (!s.moved && Math.abs(dx) > 5) {
        s.moved = true;
        setDragging(true);
      }
      if (s.moved) {
        s.el.scrollLeft = s.scrollLeft - dx;
      }
    };
    const onUp = () => {
      const s = state.current;
      if (!s.down) return;
      s.down = false;
      if (s.moved) {
        window.setTimeout(() => setDragging(false), 0);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  return { dragging, onPointerDown };
}

// ---------- seamless DOM-borrowing host for video players (inline <-> lightbox) ----------

class GalleryVideoHost {
  readonly container: HTMLDivElement;
  private home: HTMLElement | null = null;
  private borrowers: HTMLElement[] = [];

  constructor() {
    this.container = document.createElement("div");
    this.container.className = "hl-video-host";
  }

  setHome(slot: HTMLElement) {
    this.home = slot;
    this.place();
  }

  clearHome(slot: HTMLElement) {
    if (this.home === slot) this.home = null;
  }

  borrow(slot: HTMLElement) {
    if (!this.borrowers.includes(slot)) this.borrowers.push(slot);
    this.place();
  }

  release(slot: HTMLElement) {
    this.borrowers = this.borrowers.filter((x) => x !== slot);
    this.place();
  }

  private place() {
    const target = this.borrowers[this.borrowers.length - 1] ?? this.home;
    if (target && this.container.parentElement !== target) {
      target.appendChild(this.container);
    }
  }
}

function GalleryVideoSlot({ host, mode }: { host: GalleryVideoHost; mode: "home" | "borrow" }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    if (mode === "home") {
      host.setHome(slot);
      return () => host.clearHome(slot);
    }
    host.borrow(slot);
    return () => host.release(slot);
  }, [host, mode]);
  return <div ref={ref} className="hl-video-slot" />;
}

// ---------- custom HLS + progressive video player ----------

interface QualityOption {
  id: number;
  label: string;
}

interface VideoPlayerHandle {
  play: () => void;
  pause: () => void;
  release: () => void;
  togglePlay: () => void;
  seekBy: (seconds: number) => void;
  seekToRatio: (ratio: number) => void;
  changeVolume: (delta: number) => void;
  toggleMute: () => void;
  dismissMenu: () => boolean;
}

interface GalleryVideoPlayerProps {
  item: Extract<GalleryItem, { kind: "movie" }>;
  active: boolean;
  inLightbox: boolean;
  isFullscreen: boolean;
  viewerChromeHidden: boolean;
  autoStart: boolean;
  onHoldChromeChange?: (hold: boolean) => void;
  onToggleExpand: () => void;
}

const SEEK_STEP = 5;
const AUTO_QUALITY = -1;

const GalleryVideoPlayer = forwardRef<VideoPlayerHandle, GalleryVideoPlayerProps>(function GalleryVideoPlayer(
  { item, active, inLightbox, isFullscreen, viewerChromeHidden, autoStart, onHoldChromeChange, onToggleExpand },
  ref
) {
  const mutedForTests = useStore((s) => !!s.shell?.system?.mutedForTests);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const volRef = useRef<HTMLDivElement>(null);
  const idleTimer = useRef<number | null>(null);
  const seekTimer = useRef<number | null>(null);
  const qualityFlyout = useFlyout<HTMLButtonElement>();

  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [ended, setEnded] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(readStoredVolume);
  const [muted, setMuted] = useState(() => mutedForTests || readStoredMuted());
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [qualityId, setQualityId] = useState<number>(AUTO_QUALITY);
  const [progIdx, setProgIdx] = useState(0);
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [volDragging, setVolDragging] = useState(false);
  const [inlineHover, setInlineHover] = useState(false);
  const [inlineIdle, setInlineIdle] = useState(false);
  const [flash, setFlash] = useState<{ playing: boolean; id: number } | null>(null);
  const [seekBadge, setSeekBadge] = useState<{ dir: "back" | "forward"; amount: number; id: number } | null>(null);

  const effectiveMuted = mutedForTests || muted || volume === 0;
  const effectiveVolume = effectiveMuted ? 0 : volume;

  const destroyMedia = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    setStarted(false);
    setPaused(true);
    setEnded(false);
    setLoaded(false);
    setBuffering(false);
    setCurrentTime(0);
    setBufferedEnd(0);
    setQualities([]);
    setQualityId(AUTO_QUALITY);
  }, []);

  // Attach HLS or progressive source once playback starts.
  useEffect(() => {
    if (!started || !active) return;
    const video = videoRef.current;
    if (!video) return;

    setError(null);
    setBuffering(true);
    setLoaded(false);

    const tryProgressive = (idx: number) => {
      const p = item.progressive[idx];
      if (!p) {
        setBuffering(false);
        setError(t("mediaPlaybackFailed") || "Could not play this trailer in the app.");
        return;
      }
      setProgIdx(idx);
      setQualities(item.progressive.map((src, i) => ({ id: i, label: src.label })));
      setQualityId(idx);
      video.src = p.src;
      video.load();
      void video.play().catch(() => {
        /* autoplay policy fallback: user can click Play */
      });
    };

    if (item.hls) {
      let cancelled = false;
      let activeHls: Hls | null = null;
      void import("hls.js").then(({ default: HlsCtor }) => {
        if (cancelled) return;
        if (HlsCtor.isSupported()) {
          const hls = new HlsCtor({
            enableWorker: true,
            lowLatencyMode: false,
            maxBufferLength: 20,
            maxMaxBufferLength: 40,
          });
          activeHls = hls;
          hlsRef.current = hls;

          hls.on(HlsCtor.Events.MANIFEST_PARSED, (_ev, data) => {
            // Deduplicate by height, highest first, plus Auto at the top.
            const byHeight = new Map<number, number>();
            data.levels.forEach((lvl, idx) => {
              const h = lvl.height || 0;
              if (!h) return;
              const prev = byHeight.get(h);
              if (prev === undefined || lvl.bitrate > (data.levels[prev]?.bitrate ?? 0)) {
                byHeight.set(h, idx);
              }
            });
            const sorted = Array.from(byHeight.entries())
              .sort((a, b) => b[0] - a[0])
              .map(([h, idx]) => ({ id: idx, label: `${h}p` }));
            setQualities(sorted.length > 0 ? [{ id: AUTO_QUALITY, label: "Auto" }, ...sorted] : []);
            setQualityId(AUTO_QUALITY);
            void video.play().catch(() => {});
          });

          let networkRetries = 0;
          let mediaRetries = 0;
          hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
            if (!data.fatal) return;
            if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && networkRetries < 2) {
              networkRetries += 1;
              hls.startLoad();
              return;
            }
            if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
              mediaRetries += 1;
              hls.recoverMediaError();
              return;
            }
            hls.destroy();
            if (hlsRef.current === hls) hlsRef.current = null;
            if (item.progressive.length > 0) {
              tryProgressive(0);
            } else {
              setBuffering(false);
              setError(t("mediaPlaybackFailed") || "Could not play this trailer in the app.");
            }
          });

          hls.loadSource(item.hls!);
          hls.attachMedia(video);
          return;
        }
        if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = item.hls!;
          void video.play().catch(() => {});
          return;
        }
        if (item.progressive.length > 0) tryProgressive(0);
        else {
          setBuffering(false);
          setError(t("mediaPlaybackFailed") || "Could not play this trailer in the app.");
        }
      }).catch(() => {
        if (cancelled) return;
        if (item.progressive.length > 0) tryProgressive(0);
        else {
          setBuffering(false);
          setError(t("mediaPlaybackFailed") || "Could not play this trailer in the app.");
        }
      });
      return () => {
        cancelled = true;
        if (activeHls) {
          activeHls.destroy();
          if (hlsRef.current === activeHls) hlsRef.current = null;
        } else {
          video.pause();
          video.removeAttribute("src");
          video.load();
        }
      };
    }

    if (item.progressive.length > 0) {
      tryProgressive(0);
      return () => {
        video.pause();
        video.removeAttribute("src");
        video.load();
      };
    }

    setBuffering(false);
    setError(t("mediaPlaybackFailed") || "Could not play this trailer in the app.");
  }, [started, active, item.hls, item.progressive]);

  // Auto-start when user explicitly picked a trailer thumbnail.
  useEffect(() => {
    if (active && autoStart && !started) {
      setStarted(true);
    }
  }, [active, autoStart, started]);

  // Memory rule (docs/memory.md #5): release decoder/HLS whenever inactive, window hidden, or media.stop fires.
  useEffect(() => {
    if (!active && started) destroyMedia();
  }, [active, started, destroyMedia]);

  useEffect(() => {
    const onStop = () => destroyMedia();
    const onVis = () => {
      if (document.hidden) destroyMedia();
    };
    window.addEventListener("hl-media-stop", onStop);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("hl-media-stop", onStop);
      document.removeEventListener("visibilitychange", onVis);
      destroyMedia();
    };
  }, [destroyMedia]);

  // Sync volume & mute to HTMLVideoElement.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = effectiveMuted;
  }, [volume, effectiveMuted]);

  const wakeInline = useCallback(() => {
    setInlineIdle(false);
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setInlineIdle(true), 2400);
  }, []);

  useEffect(() => () => {
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    if (seekTimer.current !== null) window.clearTimeout(seekTimer.current);
  }, []);

  const triggerFlash = useCallback((isPlaying: boolean) => {
    setFlash({ playing: isPlaying, id: Date.now() });
  }, []);

  const play = useCallback(() => {
    setError(null);
    if (!started) {
      setStarted(true);
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.ended) v.currentTime = 0;
    void v.play().catch(() => {});
  }, [started]);

  const pause = useCallback(() => {
    videoRef.current?.pause();
  }, []);

  const togglePlay = useCallback(() => {
    if (!started) {
      setStarted(true);
      triggerFlash(true);
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (v.ended) v.currentTime = 0;
      void v.play().catch(() => {});
      triggerFlash(true);
    } else {
      v.pause();
      triggerFlash(false);
    }
    wakeInline();
  }, [started, triggerFlash, wakeInline]);

  const seekBy = useCallback((delta: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    v.currentTime = clamp(v.currentTime + delta, 0, v.duration);
    setCurrentTime(v.currentTime);
    const dir: "back" | "forward" = delta < 0 ? "back" : "forward";
    setSeekBadge((prev) => ({
      dir,
      amount: prev && prev.dir === dir ? prev.amount + Math.abs(delta) : Math.abs(delta),
      id: Date.now(),
    }));
    if (seekTimer.current !== null) window.clearTimeout(seekTimer.current);
    seekTimer.current = window.setTimeout(() => setSeekBadge(null), 700);
    wakeInline();
  }, [wakeInline]);

  const seekToRatio = useCallback((ratio: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    const tSec = clamp(ratio) * v.duration;
    v.currentTime = tSec;
    setCurrentTime(tSec);
    wakeInline();
  }, [wakeInline]);

  const changeVolume = useCallback((delta: number) => {
    setVolume((prev) => {
      const base = muted ? 0 : prev;
      const next = clamp(Math.round((base + delta) * 20) / 20);
      const nextMuted = next === 0;
      setMuted(nextMuted);
      saveVolumePrefs(next > 0 ? next : prev, nextMuted);
      return next > 0 ? next : prev;
    });
    wakeInline();
  }, [muted, wakeInline]);

  const toggleMute = useCallback(() => {
    if (mutedForTests) return;
    setMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) {
        setVolume(0.5);
        saveVolumePrefs(0.5, false);
      } else {
        saveVolumePrefs(volume, next);
      }
      return next;
    });
    wakeInline();
  }, [mutedForTests, volume, wakeInline]);

  const selectQuality = useCallback((id: number) => {
    setQualityId(id);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = id;
    } else if (item.progressive[id] && videoRef.current) {
      const v = videoRef.current;
      const wasPlaying = !v.paused;
      const at = v.currentTime;
      setProgIdx(id);
      v.src = item.progressive[id].src;
      v.load();
      v.currentTime = at;
      if (wasPlaying) void v.play().catch(() => {});
    }
  }, [item.progressive]);

  useImperativeHandle(
    ref,
    () => ({
      play,
      pause,
      release: destroyMedia,
      togglePlay,
      seekBy,
      seekToRatio,
      changeVolume,
      toggleMute,
      dismissMenu: () => {
        if (!qualityFlyout.open) return false;
        qualityFlyout.close();
        return true;
      },
    }),
    [play, pause, destroyMedia, togglePlay, seekBy, seekToRatio, changeVolume, toggleMute, qualityFlyout]
  );

  // Progress bar scrubbing
  const ratioOf = (el: HTMLElement | null, clientX: number) => {
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? clamp((clientX - r.left) / r.width) : 0;
  };

  const onProgressDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    const ratio = ratioOf(progressRef.current, e.clientX);
    setHoverProgress(ratio);
    seekToRatio(ratio);
  };

  const onProgressMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const ratio = ratioOf(progressRef.current, e.clientX);
    setHoverProgress(ratio);
    if (scrubbing) seekToRatio(ratio);
  };

  const onProgressUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setScrubbing(false);
  };

  // Volume bar dragging
  const applyVolRatio = (ratio: number) => {
    const v = clamp(ratio);
    const isMuted = v === 0;
    setVolume(v > 0 ? v : 0.05);
    setMuted(isMuted);
    saveVolumePrefs(v > 0 ? v : 0.05, isMuted);
  };

  const onVolDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || mutedForTests) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setVolDragging(true);
    applyVolRatio(ratioOf(volRef.current, e.clientX));
  };

  const onVolMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!volDragging) return;
    applyVolRatio(ratioOf(volRef.current, e.clientX));
  };

  const onVolUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!volDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setVolDragging(false);
  };

  const holdChrome = !started || paused || ended || scrubbing || volDragging || qualityFlyout.open || hoverProgress !== null;
  useEffect(() => {
    onHoldChromeChange?.(holdChrome);
  }, [holdChrome, onHoldChromeChange]);

  const controlsHidden = inLightbox
    ? viewerChromeHidden && !holdChrome
    : !holdChrome && (!inlineHover || inlineIdle);

  const showBigPlay = !scrubbing && (!started || ended);
  const showSpinner = started && !showBigPlay && (!loaded || buffering) && !error;
  const progressRatio = duration > 0 ? clamp(currentTime / duration) : 0;
  const bufferedRatio = duration > 0 ? clamp(bufferedEnd / duration) : 0;
  const currentQualityLabel = qualities.find((q) => q.id === qualityId)?.label ?? "Auto";

  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  return (
    <div
      className={"hl-vp" + (controlsHidden ? " controls-hidden" : "")}
      onPointerEnter={() => { setInlineHover(true); wakeInline(); }}
      onPointerMove={() => wakeInline()}
      onPointerLeave={() => { setInlineHover(false); setHoverProgress(null); }}
    >
      <video
        ref={videoRef}
        className="hl-vp-video"
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          setLoaded(true);
        }}
        onCanPlay={() => { setLoaded(true); setBuffering(false); }}
        onPlaying={() => { setPaused(false); setEnded(false); setBuffering(false); setLoaded(true); }}
        onPause={() => setPaused(true)}
        onWaiting={() => setBuffering(true)}
        onEnded={() => { setPaused(true); setEnded(true); setBuffering(false); }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrentTime(v.currentTime);
          if (v.buffered.length > 0) setBufferedEnd(v.buffered.end(v.buffered.length - 1));
        }}
        onProgress={(e) => {
          const v = e.currentTarget;
          if (v.buffered.length > 0) setBufferedEnd(v.buffered.end(v.buffered.length - 1));
        }}
        onError={() => {
          if (hlsRef.current) return; // hls.js handles its own errors
          if (progIdx + 1 < item.progressive.length && videoRef.current) {
            const next = progIdx + 1;
            setProgIdx(next);
            setQualityId(next);
            videoRef.current.src = item.progressive[next].src;
            videoRef.current.load();
            void videoRef.current.play().catch(() => {});
          } else if (started) {
            setBuffering(false);
            setError(t("mediaPlaybackFailed") || "Could not play this trailer in the app.");
          }
        }}
      />

      {(!started || !loaded) && item.thumb && (
        <img className="hl-vp-poster" src={item.thumb} alt="" draggable={false} />
      )}

      <button
        type="button"
        className="hl-vp-hit"
        aria-label={paused ? "Play" : "Pause"}
        onClick={togglePlay}
        onDoubleClick={(e) => { e.stopPropagation(); onToggleExpand(); }}
      />

      {showBigPlay && !error && (
        <button
          type="button"
          className="hl-vp-big-play"
          aria-label={ended ? "Replay trailer" : "Play trailer"}
          onClick={(e) => { e.stopPropagation(); play(); }}
        >
          {ended ? <RotateCcw size={28} /> : <Play size={30} fill="currentColor" style={{ marginLeft: 3 }} />}
        </button>
      )}

      {showSpinner && <div className="hl-vp-spinner" aria-hidden />}

      {flash && !showBigPlay && (
        <div key={flash.id} className="hl-vp-flash" aria-hidden onAnimationEnd={() => setFlash(null)}>
          {flash.playing ? <Play size={24} fill="currentColor" /> : <Pause size={24} fill="currentColor" />}
        </div>
      )}

      {seekBadge && (
        <div key={seekBadge.id} className={"hl-vp-seek-badge " + seekBadge.dir} aria-hidden>
          {seekBadge.dir === "back" ? `-${seekBadge.amount}s` : `+${seekBadge.amount}s`}
        </div>
      )}

      {error && (
        <div className="hl-vp-error" onClick={(e) => e.stopPropagation()}>
          <div className="hl-vp-error-title">{error}</div>
          <div className="hl-vp-error-actions">
            <button type="button" className="btn" onClick={() => { setError(null); setStarted(false); window.setTimeout(() => setStarted(true), 20); }}>
              <RotateCcw size={13} /> {t("retry") || "Retry"}
            </button>
            <button type="button" className="btn accent" onClick={() => fire("game.open", { url: item.url })}>
              <ExternalLink size={13} /> Steam
            </button>
          </div>
        </div>
      )}

      {started && !error && (
        <div className="hl-vp-controls" data-gallery-chrome="" onClick={(e) => e.stopPropagation()}>
          <div
            ref={progressRef}
            className={"hl-vp-progress" + (scrubbing ? " scrubbing" : "")}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onPointerDown={onProgressDown}
            onPointerMove={onProgressMove}
            onPointerUp={onProgressUp}
            onPointerLeave={() => { if (!scrubbing) setHoverProgress(null); }}
          >
            <div className="hl-vp-progress-track">
              <div className="hl-vp-progress-buffered" style={{ transform: `scaleX(${bufferedRatio})` }} />
              <div className="hl-vp-progress-fill" style={{ transform: `scaleX(${progressRatio})` }} />
            </div>
            <div className="hl-vp-progress-thumb" style={{ left: `${progressRatio * 100}%` }} />
            {hoverProgress !== null && duration > 0 && (
              <div className="hl-vp-progress-tip" style={{ left: `${clamp(hoverProgress, 0.04, 0.96) * 100}%` }}>
                {formatTime(hoverProgress * duration)}
              </div>
            )}
          </div>

          <div className="hl-vp-row">
            <button type="button" className="hl-vp-btn" title={paused ? "Play (Space)" : "Pause (Space)"} onClick={togglePlay}>
              {paused ? <Play size={17} fill="currentColor" /> : <Pause size={17} fill="currentColor" />}
            </button>

            <div className={"hl-vp-vol" + (volDragging ? " dragging" : "")}>
              <button type="button" className="hl-vp-btn" title={effectiveMuted ? "Unmute (M)" : "Mute (M)"} onClick={toggleMute}>
                <VolumeIcon size={18} />
              </button>
              <div
                ref={volRef}
                className="hl-vp-vol-slider"
                role="slider"
                aria-label="Volume"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(effectiveVolume * 100)}
                onPointerDown={onVolDown}
                onPointerMove={onVolMove}
                onPointerUp={onVolUp}
              >
                <div className="hl-vp-vol-track">
                  <div className="hl-vp-vol-fill" style={{ transform: `scaleX(${effectiveVolume})` }} />
                </div>
                <div className="hl-vp-vol-thumb" style={{ left: `${effectiveVolume * 100}%` }} />
              </div>
            </div>

            <div className="hl-vp-time">
              <span>{formatTime(currentTime)}</span>
              <span className="hl-vp-time-sep">/</span>
              <span>{formatTime(duration)}</span>
            </div>

            <div className="hl-vp-spacer" />

            {qualities.length > 1 && (
              <>
                <button
                  ref={qualityFlyout.ref}
                  type="button"
                  className="hl-vp-btn hl-vp-btn-text"
                  title="Quality"
                  onClick={qualityFlyout.toggle}
                >
                  <Settings size={15} />
                  <span>{currentQualityLabel}</span>
                </button>
                {qualityFlyout.open && (
                  <Flyout
                    anchor={qualityFlyout.ref}
                    onClose={qualityFlyout.close}
                    placement="top-end"
                    minWidth={148}
                  >
                    <FlyHead>Quality</FlyHead>
                    {qualities.map((q) => (
                      <FlyItem
                        key={q.id}
                        checked={q.id === qualityId}
                        onSelect={() => {
                          selectQuality(q.id);
                          qualityFlyout.close();
                        }}
                      >
                        {q.label}
                      </FlyItem>
                    ))}
                  </Flyout>
                )}
              </>
            )}

            <button
              type="button"
              className="hl-vp-btn"
              title={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
              onClick={onToggleExpand}
            >
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

// ---------- Portaled Lightbox Viewer (screenshots + trailers) ----------

interface MediaLightboxProps {
  items: GalleryItem[];
  index: number;
  startFullscreen: boolean;
  videoHosts: Map<string, GalleryVideoHost>;
  videoHoldsChrome: boolean;
  getVideoHandle: (id: string) => VideoPlayerHandle | undefined;
  onFullscreenStateChange: (fs: boolean, chromeHidden: boolean) => void;
  onNavigate: (next: number) => void;
  onClose: (finalIndex: number) => void;
}

function MediaLightbox({
  items,
  index,
  startFullscreen,
  videoHosts,
  videoHoldsChrome,
  getVideoHandle,
  onFullscreenStateChange,
  onNavigate,
  onClose,
}: MediaLightboxProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const filmstripRef = useRef<HTMLDivElement>(null);
  const filmstripDrag = useDragScroll();
  const idleTimer = useRef<number | null>(null);
  const pointerOverChrome = useRef(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [idle, setIdle] = useState(false);

  const item = items[index];
  const isVideo = item?.kind === "movie";
  const hasPrev = index > 0;
  const hasNext = index < items.length - 1;

  const holdChrome = isVideo ? videoHoldsChrome : !isFullscreen;
  const chromeHidden = idle && !holdChrome;

  useEffect(() => {
    onFullscreenStateChange(isFullscreen, chromeHidden);
  }, [isFullscreen, chromeHidden, onFullscreenStateChange]);

  const wake = useCallback(() => {
    setIdle(false);
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    if (pointerOverChrome.current) return;
    idleTimer.current = window.setTimeout(() => setIdle(true), isFullscreen ? 1400 : 2600);
  }, [isFullscreen]);

  useEffect(() => {
    wake();
    return () => {
      if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    };
  }, [wake]);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === rootRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      if (document.fullscreenElement === rootRef.current) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (startFullscreen && rootRef.current?.requestFullscreen) {
      void rootRef.current.requestFullscreen().catch(() => {});
    }
  }, [startFullscreen]);

  // Focus root & lock background scrolling while open
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  }, []);

  // Preload neighbor screenshots for zero-latency switching
  useEffect(() => {
    [items[index - 1], items[index + 1]].forEach((nb) => {
      if (nb?.kind === "shot") {
        const img = new Image();
        img.src = nb.full;
      }
    });
  }, [items, index]);

  // Auto-center active thumbnail in filmstrip
  useEffect(() => {
    const track = filmstripRef.current;
    const activeEl = track?.querySelector<HTMLElement>(".hl-lb-thumb.active");
    if (!track || !activeEl) return;
    track.scrollTo({
      left: activeEl.offsetLeft - (track.clientWidth - activeEl.clientWidth) / 2,
      behavior: "smooth",
    });
  }, [index, isFullscreen]);

  const navigate = useCallback((nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= items.length || nextIdx === index) return;
    const cur = items[index];
    if (cur?.kind === "movie") getVideoHandle(cur.id)?.pause();
    onNavigate(nextIdx);
  }, [items, index, getVideoHandle, onNavigate]);

  const close = useCallback(() => {
    if (document.fullscreenElement === rootRef.current) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose(index);
  }, [index, onClose]);

  // Keyboard shortcuts (Hydra-aligned)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as Element | null;
      if (target && target.closest("input, textarea, [contenteditable='true']")) return;
      const video = isVideo && item ? getVideoHandle(item.id) : undefined;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

      if (key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (video?.dismissMenu()) return;
        if (document.fullscreenElement === rootRef.current) {
          void document.exitFullscreen().catch(() => {});
          return;
        }
        close();
        return;
      }
      if (key === "f") {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (key === "ArrowLeft") {
        e.preventDefault();
        if (video && !e.shiftKey) { video.seekBy(-SEEK_STEP); wake(); }
        else navigate(index - 1);
        return;
      }
      if (key === "ArrowRight") {
        e.preventDefault();
        if (video && !e.shiftKey) { video.seekBy(SEEK_STEP); wake(); }
        else navigate(index + 1);
        return;
      }
      if (key === "PageUp") { e.preventDefault(); navigate(index - 1); return; }
      if (key === "PageDown") { e.preventDefault(); navigate(index + 1); return; }
      if (key === "Home") { e.preventDefault(); if (video) { video.seekToRatio(0); wake(); } else navigate(0); return; }
      if (key === "End") { e.preventDefault(); if (video) { video.seekToRatio(1); wake(); } else navigate(items.length - 1); return; }
      if (video && (key === " " || key === "k")) { e.preventDefault(); video.togglePlay(); wake(); return; }
      if (video && key === "m") { e.preventDefault(); video.toggleMute(); wake(); return; }
      if (video && key === "ArrowUp") { e.preventDefault(); video.changeVolume(0.05); wake(); return; }
      if (video && key === "ArrowDown") { e.preventDefault(); video.changeVolume(-0.05); wake(); return; }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isVideo, item, index, items.length, getVideoHandle, navigate, close, toggleFullscreen, wake]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      const track = filmstripRef.current;
      if (track && track.contains(e.target as Node)) {
        e.preventDefault();
        track.scrollLeft += e.deltaY + e.deltaX;
      }
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, []);

  if (!item) return null;
  const showFilmstrip = items.length > 1 && !(isFullscreen && isVideo);

  const onBackdropClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && !isFullscreen) close();
  };

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      tabIndex={-1}
      className={
        "hl-lightbox" +
        (isFullscreen ? " fullscreen" : "") +
        (chromeHidden ? " chrome-hidden" : "") +
        (showFilmstrip ? " with-filmstrip" : "")
      }
      onPointerMove={(e) => {
        pointerOverChrome.current = !!(e.target instanceof Element && e.target.closest("[data-gallery-chrome]"));
        wake();
      }}
      onPointerDown={wake}
    >
      <div className="hl-lb-stage" onClick={onBackdropClick}>
        <div
          className={"hl-lb-frame" + (isVideo ? " video-frame" : "")}
          onClick={onBackdropClick}
        >
          {item.kind === "movie" && videoHosts.has(item.id) ? (
            <GalleryVideoSlot host={videoHosts.get(item.id)!} mode="borrow" />
          ) : item.kind === "shot" ? (
            <img
              key={item.full}
              src={item.full}
              alt={item.name}
              draggable={false}
              className="hl-lb-img"
              onDoubleClick={toggleFullscreen}
            />
          ) : null}
        </div>
      </div>

      <div className="hl-lb-top hl-lb-chrome" data-gallery-chrome="">
        <div className="hl-lb-heading">
          <span className="hl-lb-counter">{index + 1} / {items.length}</span>
          <span className="hl-lb-title">{item.name}</span>
        </div>
        <div className="hl-lb-actions">
          {item.kind === "movie" && (
            <button
              type="button"
              className="hl-lb-icon-btn"
              title="Open on Steam"
              onClick={() => fire("game.open", { url: item.url })}
            >
              <ExternalLink size={16} />
            </button>
          )}
          <button
            type="button"
            className="hl-lb-icon-btn"
            title={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
          <button
            type="button"
            className="hl-lb-icon-btn"
            title={`${t("close") || "Close"} (Esc)`}
            onClick={close}
          >
            <X size={19} />
          </button>
        </div>
      </div>

      {items.length > 1 && (
        <>
          <button
            type="button"
            className="hl-lb-nav prev hl-lb-chrome"
            data-gallery-chrome=""
            disabled={!hasPrev}
            aria-label="Previous media"
            onClick={() => navigate(index - 1)}
          >
            <ChevronLeft size={24} />
          </button>
          <button
            type="button"
            className="hl-lb-nav next hl-lb-chrome"
            data-gallery-chrome=""
            disabled={!hasNext}
            aria-label="Next media"
            onClick={() => navigate(index + 1)}
          >
            <ChevronRight size={24} />
          </button>
        </>
      )}

      {showFilmstrip && (
        <div className="hl-lb-filmstrip hl-lb-chrome" data-gallery-chrome="">
          <div
            ref={filmstripRef}
            className={"hl-lb-filmstrip-track" + (filmstripDrag.dragging ? " dragging" : "")}
            onPointerDown={filmstripDrag.onPointerDown}
          >
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                className={"hl-lb-thumb" + (i === index ? " active" : "")}
                aria-label={it.name}
                aria-current={i === index}
                onClick={() => navigate(i)}
              >
                <img src={it.thumb} alt="" loading="lazy" draggable={false} />
                {it.kind === "movie" && (
                  <span className="hl-lb-thumb-play">
                    <Play size={11} fill="currentColor" style={{ marginLeft: 1 }} />
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}

// ---------- Main exported MediaGallery ----------

export function MediaGallery({ media }: { media: Media }) {
  const items = useMemo<GalleryItem[]>(() => {
    const out: GalleryItem[] = [];
    media.movies.forEach((m, idx) => {
      const { hls, progressive } = resolveMovieSources(m);
      if (!hls && progressive.length === 0 && !m.url) return;
      out.push({
        id: `movie-${idx}-${m.hls ?? m.mp4 ?? m.thumb}`,
        kind: "movie",
        name: m.name || `Trailer ${idx + 1}`,
        thumb: m.thumb,
        url: m.url,
        hls,
        progressive,
      });
    });
    media.shots.forEach((s, shotIdx) => {
      out.push({
        id: `shot-${shotIdx}-${s.full}`,
        kind: "shot",
        name: `${t("gpScreenshots") || "Screenshots"} ${shotIdx + 1}`,
        thumb: s.thumb,
        full: s.full,
        shotIdx,
      });
    });
    return out;
  }, [media.movies, media.shots]);

  // Open on the first screenshot (or first trailer if there are no screenshots) so opening a game page never auto-streams video.
  const defaultIndex = useMemo(() => {
    const firstShot = items.findIndex((i) => i.kind === "shot");
    return firstShot >= 0 ? firstShot : 0;
  }, [items]);

  const mediaSignature = items.map((i) => i.id).join("|");
  const [at, setAt] = useState(defaultIndex);
  const [autoPlayId, setAutoPlayId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ index: number; fullscreen: boolean } | null>(null);
  const [lbState, setLbState] = useState({ fullscreen: false, chromeHidden: false });
  const [videoHoldsChrome, setVideoHoldsChrome] = useState(true);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const stripRef = useRef<HTMLDivElement>(null);
  const stripDrag = useDragScroll();
  const videoHostsRef = useRef(new Map<string, GalleryVideoHost>());
  const playerHandlesRef = useRef(new Map<string, VideoPlayerHandle>());

  // Reset cleanly when switching to a different game's media
  useEffect(() => {
    setAt(defaultIndex);
    setAutoPlayId(null);
    setLightbox(null);
  }, [mediaSignature, defaultIndex]);

  const videoHosts = useMemo(() => {
    const hosts = videoHostsRef.current;
    const valid = new Set<string>();
    items.forEach((it) => {
      if (it.kind === "movie") {
        valid.add(it.id);
        if (!hosts.has(it.id)) hosts.set(it.id, new GalleryVideoHost());
      }
    });
    for (const key of Array.from(hosts.keys())) {
      if (!valid.has(key)) hosts.delete(key);
    }
    return hosts;
  }, [items]);

  const getVideoHandle = useCallback((id: string) => playerHandlesRef.current.get(id), []);

  const updateStripArrows = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateStripArrows();
    const el = stripRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateStripArrows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length, updateStripArrows]);

  // Center active thumbnail in inline strip
  useEffect(() => {
    const el = stripRef.current;
    const btn = el?.querySelector<HTMLElement>(".hl-gallery-thumb.active");
    if (!el || !btn) return;
    const elRect = el.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    if (btnRect.left < elRect.left || btnRect.right > elRect.right) {
      el.scrollTo({
        left: btn.offsetLeft - (el.clientWidth - btn.clientWidth) / 2,
        behavior: "smooth",
      });
    }
  }, [at]);

  const selectIndex = useCallback((nextIdx: number, startVideo = false) => {
    if (nextIdx < 0 || nextIdx >= items.length) return;
    const prev = items[at];
    const next = items[nextIdx];
    if (prev?.kind === "movie" && prev.id !== next?.id) {
      playerHandlesRef.current.get(prev.id)?.pause();
    }
    setAt(nextIdx);
    setAutoPlayId(startVideo && next?.kind === "movie" ? next.id : null);
  }, [items, at]);

  const openLightbox = useCallback((idx: number, fullscreen = false) => {
    const target = items[idx];
    if (target?.kind === "movie") setAutoPlayId(target.id);
    setLightbox({ index: idx, fullscreen });
  }, [items]);

  const handleFullscreenStateChange = useCallback((fullscreen: boolean, chromeHidden: boolean) => {
    setLbState((prev) => (prev.fullscreen === fullscreen && prev.chromeHidden === chromeHidden ? prev : { fullscreen, chromeHidden }));
  }, []);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [items.length]);

  const activeItem = items[at];
  if (!activeItem) return null;

  const activeIndexInViewer = lightbox?.index ?? null;
  const activeVideoId = lightbox ? items[lightbox.index]?.id : activeItem.id;

  return (
    <div className="hl-gallery">
      <div className="hl-gallery-stage">
        <div className="hl-gallery-slide">
          {activeItem.kind === "movie" && videoHosts.has(activeItem.id) ? (
            <GalleryVideoSlot host={videoHosts.get(activeItem.id)!} mode="home" />
          ) : activeItem.kind === "shot" ? (
            <>
              <button
                type="button"
                className="hl-gallery-shot-btn"
                title={t("gpScreenshots") || "View screenshot"}
                onClick={() => openLightbox(at, false)}
              >
                <img
                  key={activeItem.full}
                  src={activeItem.full}
                  alt={activeItem.name}
                  decoding="async"
                  draggable={false}
                  className="hl-gallery-shot-img"
                />
              </button>
              <button
                type="button"
                className="hl-gallery-expand"
                title="Fullscreen (F)"
                aria-label="Fullscreen"
                onClick={() => openLightbox(at, true)}
              >
                <Maximize2 size={17} />
              </button>
            </>
          ) : null}
        </div>

        {/* Mount video players into their stable DOM hosts so inline <-> lightbox borrowing never restarts playback */}
        {items.map((it) => {
          if (it.kind !== "movie") return null;
          const host = videoHosts.get(it.id);
          if (!host) return null;
          const isBorrowed = lightbox !== null && items[lightbox.index]?.id === it.id;
          const isThisActive = activeVideoId === it.id;
          return createPortal(
            <GalleryVideoPlayer
              key={it.id}
              ref={(h) => {
                if (h) playerHandlesRef.current.set(it.id, h);
                else playerHandlesRef.current.delete(it.id);
              }}
              item={it}
              active={isThisActive}
              inLightbox={isBorrowed}
              isFullscreen={isBorrowed && lbState.fullscreen}
              viewerChromeHidden={isBorrowed && lbState.chromeHidden}
              autoStart={autoPlayId === it.id}
              onHoldChromeChange={isBorrowed ? setVideoHoldsChrome : undefined}
              onToggleExpand={() => {
                if (isBorrowed) {
                  const el = document.querySelector(".hl-lightbox");
                  if (el) {
                    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
                    else if (el.requestFullscreen) void el.requestFullscreen().catch(() => {});
                  }
                } else {
                  openLightbox(at, false);
                }
              }}
            />,
            host.container
          );
        })}

        {activeItem.kind === "movie" && (
          <div className="hl-gallery-stage-pill visible">
            <Play size={11} fill="currentColor" />
            <span>{activeItem.name}</span>
          </div>
        )}

        {items.length > 1 && (
          <>
            <div className="hl-gallery-counter-pill">{at + 1} / {items.length}</div>
            <button
              type="button"
              className="hl-gallery-stage-nav prev"
              disabled={at <= 0}
              aria-label="Previous"
              onClick={() => selectIndex(at - 1, false)}
            >
              <ChevronLeft size={22} />
            </button>
            <button
              type="button"
              className="hl-gallery-stage-nav next"
              disabled={at >= items.length - 1}
              aria-label="Next"
              onClick={() => selectIndex(at + 1, false)}
            >
              <ChevronRight size={22} />
            </button>
          </>
        )}
      </div>

      {items.length > 1 && (
        <div className="hl-gallery-strip-wrap">
          <div
            ref={stripRef}
            className={"hl-gallery-strip" + (stripDrag.dragging ? " dragging" : "")}
            onPointerDown={stripDrag.onPointerDown}
            onScroll={updateStripArrows}
          >
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                className={"hl-gallery-thumb" + (i === at ? " active" : "")}
                title={it.name}
                aria-label={it.name}
                aria-current={i === at}
                onClick={() => selectIndex(i, it.kind === "movie")}
              >
                <img src={it.thumb} alt="" decoding="async" loading="lazy" draggable={false} />
                {it.kind === "movie" && (
                  <span className="hl-gallery-thumb-play">
                    <Play size={12} fill="currentColor" style={{ marginLeft: 1 }} />
                  </span>
                )}
              </button>
            ))}
          </div>
          {canScrollLeft && (
            <button
              type="button"
              className="hl-gallery-strip-arrow left"
              aria-label="Scroll thumbnails left"
              onClick={() => stripRef.current?.scrollBy({ left: -(stripRef.current.clientWidth * 0.75), behavior: "smooth" })}
            >
              <ChevronLeft size={16} />
            </button>
          )}
          {canScrollRight && (
            <button
              type="button"
              className="hl-gallery-strip-arrow right"
              aria-label="Scroll thumbnails right"
              onClick={() => stripRef.current?.scrollBy({ left: stripRef.current.clientWidth * 0.75, behavior: "smooth" })}
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      )}

      {lightbox !== null && activeIndexInViewer !== null && (
        <MediaLightbox
          items={items}
          index={activeIndexInViewer}
          startFullscreen={lightbox.fullscreen}
          videoHosts={videoHosts}
          videoHoldsChrome={videoHoldsChrome}
          getVideoHandle={getVideoHandle}
          onFullscreenStateChange={handleFullscreenStateChange}
          onNavigate={(nextIdx) => setLightbox((cur) => (cur ? { ...cur, index: nextIdx } : null))}
          onClose={(finalIdx) => {
            setLightbox(null);
            setAt(finalIdx);
          }}
        />
      )}
    </div>
  );
}
