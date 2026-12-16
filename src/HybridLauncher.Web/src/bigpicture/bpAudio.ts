// Big Picture's sounds: the built-in ones are drawn in the page (bpSynth.ts) into 48 kHz stereo AudioBuffers, since no
// sound files ship (console sounds belong to their owners). The user can load their own files instead (Settings, Sound,
// My sounds; BpSounds.cs keeps them and serves them as https://hl.files/bpsound/<kind>): a sound with a file plays that
// file, the others keep the built-in one.
import { fire } from "../bridge";
import { BP_SOUND_STYLES, SOUND_PACKS, recipeSeconds, renderRecipe, type BpSoundStyle } from "./bpSynth";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const bufferCache = new Map<string, AudioBuffer>();

let enabled = true;
let testMuted = false;
let volume = 0.8;
let style: BpSoundStyle = "aura";
let lastNavMs = 0;
let lastToggleMs = 0;
let audioInitialized = false;
let startupAudioLogged = false;
let listenersAttached = false;

try {
  if (window.localStorage.getItem("hl.bp.sounds") === "0") enabled = false;
  const v = Number(window.localStorage.getItem("hl.bp.soundVolume"));
  if (window.localStorage.getItem("hl.bp.soundVolume") !== null && Number.isFinite(v)) {
    volume = Math.max(0, Math.min(1, v));
  }
  const st = window.localStorage.getItem("hl.bp.soundStyle") as BpSoundStyle | null;
  if (st && BP_SOUND_STYLES.includes(st)) style = st;
} catch {
  /* private window */
}

export function getBpSoundStyle(): BpSoundStyle {
  return style;
}

export function setBpSoundStyle(next: BpSoundStyle): void {
  if (!BP_SOUND_STYLES.includes(next)) return;
  style = next;
  try {
    window.localStorage.setItem("hl.bp.soundStyle", next);
  } catch {
    /* private window */
  }
}

/** A test started by the test scripts (HL_MUTE_SOUNDS=1): every sound stays silent, whatever the settings say. */
export function setBpTestMuted(on: boolean): void {
  testMuted = on;
}

export function isBpSoundEnabled(): boolean {
  return enabled;
}

export function setBpSoundEnabled(on: boolean): void {
  enabled = on;
  try {
    window.localStorage.setItem("hl.bp.sounds", on ? "1" : "0");
  } catch {
    /* private window */
  }
}

/** 0..1, the level of every Big Picture sound. */
export function getBpSoundVolume(): number {
  return volume;
}

export function setBpSoundVolume(v: number): void {
  volume = Math.max(0, Math.min(1, v));
  if (master && ctx) master.gain.setTargetAtTime(masterGain(), ctx.currentTime, 0.02);
  try {
    window.localStorage.setItem("hl.bp.soundVolume", String(volume));
  } catch {
    /* private window */
  }
}

export type BpSoundKind = "nav" | "select" | "back" | "tab" | "toggle" | "qamOpen" | "qamClose" | "launch" | "enter" | "exit" | "error" | "notify";

/** Every sound, in the order the Sounds list in Settings plays them. */
export const BP_SOUND_KINDS: BpSoundKind[] = ["nav", "select", "back", "tab", "toggle", "qamOpen", "qamClose", "launch", "enter", "exit", "error", "notify"];

function masterGain(): number {
  return 0.86 * volume * volume;
}

function reportStartupAudio(): void {
  if (startupAudioLogged) return;
  startupAudioLogged = true;
  try {
    fire("web.audio", {
      state: ctx ? ctx.state : "none",
      sampleRate: ctx ? ctx.sampleRate : 0,
    });
  } catch {
    /* bridge not ready */
  }
}

function ensureContext(allowOutsideBp: boolean): AudioContext | null {
  if (testMuted || !enabled || volume <= 0 || typeof window === "undefined") return null;
  if (!allowOutsideBp && !document.querySelector(".bp-root")) return null;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor({ latencyHint: "interactive" });
      bufferCache.clear();
    }
    if (!master) {
      master = ctx.createGain();
      master.gain.setValueAtTime(masterGain(), ctx.currentTime);
      master.connect(ctx.destination);
    }
    return ctx;
  } catch {
    return null;
  }
}

/** Resumes a suspended AudioContext (creating it when needed). */
export function resumeBpAudio(): void {
  const ac = ensureContext(true);
  if (ac && ac.state === "suspended") void ac.resume().catch(() => {});
}

/** Called once when the page bridge is ready: initializes/resumes AudioContext, logs startup state once, and wires focus/visibility/input listeners. */
export function initBpAudio(): void {
  if (!listenersAttached && typeof window !== "undefined") {
    listenersAttached = true;
    window.addEventListener("focus", () => {
      if (ctx && ctx.state === "suspended") resumeBpAudio();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && ctx && ctx.state === "suspended") {
        resumeBpAudio();
      }
    });
    window.addEventListener("hl-pad-input", () => {
      if (!ctx || ctx.state === "suspended") resumeBpAudio();
    });
    window.addEventListener("hl-pointer-wake", () => {
      if (!ctx || ctx.state === "suspended") resumeBpAudio();
    });
    window.addEventListener("keydown", () => {
      if (!ctx || ctx.state === "suspended") resumeBpAudio();
    }, { passive: true });
  }
  if (audioInitialized) return;
  audioInitialized = true;
  const ac = ensureContext(true);
  if (!ac) {
    reportStartupAudio();
    return;
  }
  if (ac.state === "suspended") {
    void ac.resume().finally(reportStartupAudio);
  } else {
    reportStartupAudio();
  }
}

/** Called on native pad input: ensures AudioContext is created and resumed when suspended. */
export function noteBpPadInput(): void {
  if (!ctx || ctx.state === "suspended") resumeBpAudio();
}

function audio(allowOutsideBp: boolean): AudioContext | null {
  const ac = ensureContext(allowOutsideBp);
  if (ac && ac.state === "suspended") void ac.resume();
  return ac;
}

/* ---------- The user's own files ---------- */

let ownKinds = new Set<string>();
let ownStamp = "";
const ownBuffers = new Map<string, AudioBuffer | "loading" | "failed">();

/** Which sounds have the user's own file (from bpSounds.list); called when Big Picture opens and after a folder is loaded. */
export function setBpOwnSounds(kinds: string[], stamp: string): void {
  if (stamp !== ownStamp) ownBuffers.clear();
  ownStamp = stamp;
  ownKinds = new Set(kinds);
}

export function bpOwnSoundKinds(): string[] {
  return [...ownKinds];
}

function ownBuffer(ac: AudioContext, kind: string): AudioBuffer | null {
  if (!ownKinds.has(kind)) return null;
  const have = ownBuffers.get(kind);
  if (have instanceof AudioBuffer) return have;
  if (!have) {
    ownBuffers.set(kind, "loading");
    void fetch(`https://hl.files/bpsound/${kind}?s=${ownStamp}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ac.decodeAudioData(b))
      .then((buf) => ownBuffers.set(kind, buf))
      .catch(() => ownBuffers.set(kind, "failed"));
  }
  return null;
}

/** Decodes the user's files ahead of time so the first press already plays them. */
export function warmBpOwnSounds(): void {
  const ac = audio(true);
  if (!ac) return;
  for (const k of ownKinds) ownBuffer(ac, k);
}

/* ---------- Built-in sounds ---------- */

function getBuffer(ac: AudioContext, key: string): AudioBuffer {
  const cacheKey = `${style}:${key}`;
  let buf = bufferCache.get(cacheKey);
  if (!buf) {
    const r = SOUND_PACKS[style][key];
    const sr = ac.sampleRate;
    buf = ac.createBuffer(2, Math.max(1, Math.ceil((r ? recipeSeconds(r) : 0.05) * sr)), sr);
    if (r) renderRecipe(r, buf.getChannelData(0), buf.getChannelData(1), sr);
    bufferCache.set(cacheKey, buf);
  }
  return buf;
}

export function playBpSound(kind: BpSoundKind): void {
  const ac = audio(kind === "enter" || kind === "exit" || kind === "notify");
  if (!ac || !master) return;
  try {
    let key: string = kind;
    let gainScale = 1;

    if (kind === "nav") {
      const now = performance.now();
      const gap = now - lastNavMs;
      if (gap < 40) return;
      lastNavMs = now;
      if (gap < 130) gainScale = 0.72;
    } else if (kind === "toggle") {
      const now = performance.now();
      if (now - lastToggleMs < 40) return;
      lastToggleMs = now;
    }

    const buf = ownBuffer(ac, key) ?? getBuffer(ac, key);
    const playNow = () => {
      if (!master) return;
      const src = ac.createBufferSource();
      src.buffer = buf;
      if (gainScale !== 1) {
        const g = ac.createGain();
        g.gain.setValueAtTime(gainScale, ac.currentTime);
        src.connect(g).connect(master);
      } else {
        src.connect(master);
      }
      src.start(ac.currentTime);
    };
    if (ac.state === "suspended") {
      const queuedAt = performance.now();
      void ac.resume()
        .then(() => {
          if (ac.state === "running" && performance.now() - queuedAt < 500) playNow();
        })
        .catch(() => {});
    } else {
      playNow();
    }
  } catch {
    /* Web Audio refused: no sound */
  }
}
