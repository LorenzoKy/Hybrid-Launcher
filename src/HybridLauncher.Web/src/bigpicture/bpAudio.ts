// Big Picture's sounds: the built-in ones are drawn in the page (bpSynth.ts) into 48 kHz stereo AudioBuffers, since no
// sound files ship (console sounds belong to their owners). The user can load their own files instead (Settings, Sound,
// My sounds; BpSounds.cs keeps them and serves them as https://hl.files/bpsound/<kind>): a sound with a file plays that
// file, the others keep the built-in one.
import { RECIPES, recipeSeconds, renderRecipe } from "./bpSynth";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const bufferCache = new Map<string, AudioBuffer>();

let enabled = true;
let testMuted = false;
let volume = 0.8;
let lastNavMs = 0;
let lastToggleMs = 0;

try {
  if (window.localStorage.getItem("hl.bp.sounds") === "0") enabled = false;
  const v = Number(window.localStorage.getItem("hl.bp.soundVolume"));
  if (window.localStorage.getItem("hl.bp.soundVolume") !== null && Number.isFinite(v)) {
    volume = Math.max(0, Math.min(1, v));
  }
} catch {
  /* private window */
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

function audio(allowOutsideBp: boolean): AudioContext | null {
  if (testMuted || !enabled || volume <= 0 || typeof window === "undefined") return null;
  if (!allowOutsideBp && !document.querySelector(".bp-root")) return null;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor({ latencyHint: "interactive" });
      bufferCache.clear();
    }
    if (ctx.state === "suspended") void ctx.resume();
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
  let buf = bufferCache.get(key);
  if (!buf) {
    const r = RECIPES[key];
    const sr = ac.sampleRate;
    buf = ac.createBuffer(2, Math.max(1, Math.ceil((r ? recipeSeconds(r) : 0.05) * sr)), sr);
    if (r) renderRecipe(r, buf.getChannelData(0), buf.getChannelData(1), sr);
    bufferCache.set(key, buf);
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
  } catch {
    /* Web Audio refused: no sound */
  }
}
