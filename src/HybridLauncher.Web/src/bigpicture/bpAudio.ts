// Big Picture's sounds, pre-rendered in the page into 48 kHz stereo AudioBuffers via Web Audio
// (no sound files ship: console sounds belong to their owners).
//
// Acoustic target: silky, cushioned, modern PS5 & Steam Big Picture UI feedback that accompanies navigation
// without harsh transients or punchy low-end thumps. Soft raised-cosine attacks (7-12 ms on melodic cues),
// rounded glass-bead resonance (440-560 Hz core for nav), damped modal harmonics, pink-noise air, and warm stereo room.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const bufferCache = new Map<string, AudioBuffer>();

let enabled = true;
let testMuted = false;
let volume = 0.8;
let navStep = 0;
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

export type BpSoundKind = "nav" | "select" | "back" | "tab" | "toggle" | "qamOpen" | "qamClose" | "launch" | "enter" | "exit" | "error";

/** Every sound, in the order the Sounds list in Settings plays them. */
export const BP_SOUND_KINDS: BpSoundKind[] = ["nav", "select", "back", "tab", "toggle", "qamOpen", "qamClose", "launch", "enter", "exit", "error"];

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

/* ---------- Offline Stereo DSP Helpers ---------- */

function cosineAtk(t: number, atk: number): number {
  if (t <= 0) return 0;
  if (t >= atk) return 1;
  return 0.5 * (1 - Math.cos((Math.PI * t) / atk));
}

function expEnv(t: number, atk: number, tau: number): number {
  if (t <= 0) return 0;
  const a = cosineAtk(t, atk);
  const d = t > atk ? Math.exp(-(t - atk) / tau) : 1;
  return a * d;
}

function hannWindow(t: number, dur: number): number {
  if (t <= 0 || t >= dur) return 0;
  const s = Math.sin((Math.PI * t) / dur);
  return s * s;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Paul Kellet 7-pole pink noise: natural -3 dB/oct slope for soft air & felt transients. */
function makePinkNoise(len: number, seed: number): Float32Array {
  const out = new Float32Array(len);
  const rand = makeRng(seed);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}

class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0;
  private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;

  setLP(sr: number, fc: number, q = 0.707) {
    const f = Math.min(sr * 0.45, Math.max(20, fc));
    const w0 = (2 * Math.PI * f) / sr;
    const cos = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cos) / 2) / a0;
    this.b1 = (1 - cos) / a0;
    this.b2 = this.b0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setBP(sr: number, fc: number, q = 1.1) {
    const f = Math.min(sr * 0.45, Math.max(20, fc));
    const w0 = (2 * Math.PI * f) / sr;
    const cos = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function addStereo(L: Float32Array, R: Float32Array, i: number, sample: number, pan: number) {
  const p = Math.max(-1, Math.min(1, pan));
  const angle = ((p + 1) * Math.PI) / 4;
  L[i] += sample * Math.cos(angle);
  R[i] += sample * Math.sin(angle);
}

/** Add a phase-accurate sine voice with smooth pitch glide and warm damped harmonics. */
function renderTone(
  L: Float32Array,
  R: Float32Array,
  sr: number,
  o: {
    at?: number;
    f0: number;
    f1?: number;
    glide?: number;
    atk: number;
    tau: number;
    amp: number;
    pan?: number;
    h2?: number;
    h3?: number;
    lpf?: number;
  },
) {
  const start = Math.max(0, Math.floor((o.at ?? 0) * sr));
  const len = Math.min(L.length - start, Math.ceil((o.atk + o.tau * 7.5) * sr));
  if (len <= 0) return;

  const lpf = o.lpf ? new Biquad() : null;
  if (lpf && o.lpf) lpf.setLP(sr, o.lpf, 0.65);

  const f1 = o.f1 ?? o.f0;
  const glide = Math.max(0.006, o.glide ?? 0.02);
  const pan = o.pan ?? 0;
  const h2 = o.h2 ?? 0;
  const h3 = o.h3 ?? 0;
  let phase = 0;

  for (let k = 0; k < len; k++) {
    const t = k / sr;
    const freq = f1 !== o.f0
      ? f1 + (o.f0 - f1) * Math.exp(-t / (glide * 0.45))
      : o.f0;
    phase += (2 * Math.PI * freq) / sr;
    let s = Math.sin(phase);
    if (h2 > 0) s += h2 * Math.sin(phase * 2) * Math.exp(-t / Math.max(0.015, o.tau * 0.52));
    if (h3 > 0) s += h3 * Math.sin(phase * 3) * Math.exp(-t / Math.max(0.01, o.tau * 0.32));
    s *= expEnv(t, o.atk, o.tau) * o.amp;
    if (lpf) s = lpf.process(s);
    addStereo(L, R, start + k, s, pan);
  }
}

/** Add a soft band-passed pink-noise air cushion or brush. */
function renderAir(
  L: Float32Array,
  R: Float32Array,
  sr: number,
  o: {
    at?: number;
    dur: number;
    f0: number;
    f1?: number;
    q?: number;
    amp: number;
    pan0?: number;
    pan1?: number;
    seed?: number;
    bell?: boolean;
    atk?: number;
    tau?: number;
  },
) {
  const start = Math.max(0, Math.floor((o.at ?? 0) * sr));
  const len = Math.min(L.length - start, Math.ceil(o.dur * sr));
  if (len <= 0) return;

  const pink = makePinkNoise(len, o.seed ?? 1337);
  const bp = new Biquad();
  const q = o.q ?? 1.1;
  const f1 = o.f1 ?? o.f0;
  const p0 = o.pan0 ?? 0;
  const p1 = o.pan1 ?? p0;

  for (let k = 0; k < len; k++) {
    const u = k / len;
    const t = k / sr;
    if ((k & 15) === 0) {
      const fc = o.f0 * Math.pow(f1 / Math.max(20, o.f0), u);
      bp.setBP(sr, fc, q);
    }
    const env = o.bell
      ? hannWindow(t, o.dur)
      : expEnv(t, o.atk ?? 0.005, o.tau ?? o.dur * 0.25);
    const s = bp.process(pink[k]) * env * o.amp;
    const pan = p0 + (p1 - p0) * u;
    addStereo(L, R, start + k, s, pan);
  }
}

/** Warm stereo early reflections + damped Schroeder room tail, then gentle soft-knee saturation. */
function applyRoomAndMaster(L: Float32Array, R: Float32Array, sr: number, wetMix: number, roomLpfHz: number, decay: number) {
  const n = L.length;
  if (wetMix > 0) {
    const combDelaysL = [0.021, 0.031, 0.041, 0.053].map((s) => Math.max(1, Math.round(s * sr)));
    const combDelaysR = [0.025, 0.034, 0.045, 0.057].map((s) => Math.max(1, Math.round(s * sr)));
    const combsL = combDelaysL.map((d) => ({ buf: new Float32Array(d), idx: 0, lp: 0 }));
    const combsR = combDelaysR.map((d) => ({ buf: new Float32Array(d), idx: 0, lp: 0 }));
    const gFb = Math.min(0.78, Math.max(0.38, decay));
    const damp = Math.exp((-2 * Math.PI * roomLpfHz) / sr);
    const outLpL = new Biquad();
    const outLpR = new Biquad();
    outLpL.setLP(sr, roomLpfHz, 0.58);
    outLpR.setLP(sr, roomLpfHz, 0.58);

    const earlyL = new Float32Array(n);
    const earlyR = new Float32Array(n);
    const t1 = Math.round(0.012 * sr);
    const t2 = Math.round(0.019 * sr);
    const t3 = Math.round(0.031 * sr);

    for (let i = 0; i < n; i++) {
      const inMono = 0.5 * (L[i] + R[i]);
      const eL = (i >= t1 ? R[i - t1] * 0.34 : 0) + (i >= t3 ? L[i - t3] * 0.22 : 0);
      const eR = (i >= t2 ? L[i - t2] * 0.32 : 0) + (i >= t3 ? R[i - t3] * 0.2 : 0);
      earlyL[i] = eL;
      earlyR[i] = eR;

      let sumL = 0;
      for (const c of combsL) {
        const y = c.buf[c.idx];
        c.lp = y * (1 - damp) + c.lp * damp;
        c.buf[c.idx] = inMono + c.lp * gFb;
        c.idx = (c.idx + 1) % c.buf.length;
        sumL += y;
      }
      let sumR = 0;
      for (const c of combsR) {
        const y = c.buf[c.idx];
        c.lp = y * (1 - damp) + c.lp * damp;
        c.buf[c.idx] = inMono + c.lp * gFb;
        c.idx = (c.idx + 1) % c.buf.length;
        sumR += y;
      }

      L[i] += wetMix * (earlyL[i] * 0.42 + outLpL.process(sumL * 0.25));
      R[i] += wetMix * (earlyR[i] * 0.42 + outLpR.process(sumR * 0.25));
    }
  }

  const tailFade = Math.min(Math.floor(sr * 0.018), n);
  for (let i = 0; i < n; i++) {
    const fade = i >= n - tailFade ? (n - i) / tailFade : 1;
    L[i] = Math.tanh(L[i] * fade * 1.08) / 1.08;
    R[i] = Math.tanh(R[i] * fade * 1.08) / 1.08;
  }
}

/* ---------- Sound Recipes (Silky PS5 + Steam Big Picture) ---------- */

const N = {
  D2: 73.42, A2: 110.0, E3: 164.81, Gs3: 207.65, A3: 220.0, B3: 246.94, Cs4: 277.18,
  D4: 293.66, Eb4: 311.13, E4: 329.63, Fs4: 369.99, G4: 392.0, A4: 440.0, B4: 493.88,
  D5: 587.33, E5: 659.26, Fs5: 739.99, A5: 880.0, B5: 987.77,
};

function createBuffer(ac: AudioContext, seconds: number, build: (L: Float32Array, R: Float32Array, sr: number) => void): AudioBuffer {
  const sr = ac.sampleRate;
  const len = Math.max(1, Math.ceil(seconds * sr));
  const buf = ac.createBuffer(2, len, sr);
  build(buf.getChannelData(0), buf.getChannelData(1), sr);
  return buf;
}

function buildSoundBuffer(ac: AudioContext, key: string): AudioBuffer {
  if (key.startsWith("nav:")) {
    const step = Number(key.slice(4)) || 0;
    const cents = [0, 4, -3][step % 3];
    const k = Math.pow(2, cents / 1200);
    return createBuffer(ac, 0.28, (L, R, sr) => {
      // Silky PS5 glass-bead hover/move: cushioned 8.5ms cosine attack, gentle upward lift (no low thump!), soft octave sheen & room glow
      renderTone(L, R, sr, { f0: 472 * k, f1: 494 * k, glide: 0.016, atk: 0.0085, tau: 0.044, amp: 0.13, h2: 0.12, lpf: 1650 });
      renderTone(L, R, sr, { at: 0.003, f0: 988 * k, atk: 0.007, tau: 0.024, amp: 0.024, lpf: 1850 });
      renderAir(L, R, sr, { dur: 0.046, f0: 1050 * k, f1: 820 * k, q: 1.0, atk: 0.004, tau: 0.009, amp: 0.052, seed: 101 + step });
      applyRoomAndMaster(L, R, sr, 0.24, 1600, 0.5);
    });
  }

  switch (key) {
    case "select":
      return createBuffer(ac, 0.54, (L, R, sr) => {
        // Warm, glowing PS5 confirm: cushioned fifth lift D4 -> A4 with velvety harmonic tail
        renderTone(L, R, sr, { at: 0, f0: N.D4 * 0.98, f1: N.D4, glide: 0.016, atk: 0.0075, tau: 0.082, amp: 0.115, h2: 0.14, pan: -0.08, lpf: 1750 });
        renderAir(L, R, sr, { at: 0, dur: 0.052, f0: 880, q: 1.1, atk: 0.004, tau: 0.01, amp: 0.042, pan0: -0.08, seed: 201 });
        renderTone(L, R, sr, { at: 0.048, f0: N.A4 * 0.985, f1: N.A4, glide: 0.018, atk: 0.008, tau: 0.118, amp: 0.105, h2: 0.15, pan: 0.1, lpf: 1850 });
        renderTone(L, R, sr, { at: 0.052, f0: N.D5, atk: 0.012, tau: 0.068, amp: 0.026, pan: 0.12, lpf: 1700 });
        applyRoomAndMaster(L, R, sr, 0.28, 1700, 0.56);
      });

    case "back":
      return createBuffer(ac, 0.42, (L, R, sr) => {
        // Soft descending resolve: A4 -> E4 over warm B3 cushion & silk air
        renderTone(L, R, sr, { at: 0, f0: N.A4, f1: N.G4, glide: 0.036, atk: 0.007, tau: 0.062, amp: 0.09, h2: 0.08, pan: 0.08, lpf: 1400 });
        renderTone(L, R, sr, { at: 0.044, f0: N.E4, atk: 0.008, tau: 0.098, amp: 0.1, h2: 0.08, pan: -0.08, lpf: 1300 });
        renderTone(L, R, sr, { at: 0.044, f0: N.B3, atk: 0.01, tau: 0.09, amp: 0.04, lpf: 680 });
        renderAir(L, R, sr, { at: 0.01, dur: 0.13, f0: 620, f1: 290, q: 1.0, bell: true, amp: 0.04, pan0: 0.08, pan1: -0.1, seed: 301 });
        applyRoomAndMaster(L, R, sr, 0.26, 1450, 0.52);
      });

    case "tab":
      return createBuffer(ac, 0.44, (L, R, sr) => {
        // Smooth, airy page glide with subtle warm breath
        renderAir(L, R, sr, { at: 0, dur: 0.27, f0: 300, f1: 1120, q: 1.05, bell: true, amp: 0.2, pan0: -0.22, pan1: 0.22, seed: 401 });
        renderTone(L, R, sr, { at: 0.025, f0: N.D4, f1: N.G4, glide: 0.18, atk: 0.048, tau: 0.058, amp: 0.045, pan: 0.05, lpf: 1150 });
        applyRoomAndMaster(L, R, sr, 0.25, 1600, 0.5);
      });

    case "toggle":
      return createBuffer(ac, 0.26, (L, R, sr) => {
        // Soft magnetic switch: gentle bead + warm D5 settle
        renderTone(L, R, sr, { at: 0, f0: 500, f1: 540, glide: 0.01, atk: 0.0055, tau: 0.024, amp: 0.1, h2: 0.08, lpf: 1450 });
        renderAir(L, R, sr, { at: 0, dur: 0.028, f0: 1250, q: 1.1, atk: 0.003, tau: 0.006, amp: 0.055, seed: 501 });
        renderTone(L, R, sr, { at: 0.036, f0: N.D5 * 0.985, f1: N.D5, glide: 0.01, atk: 0.006, tau: 0.042, amp: 0.095, h2: 0.12, lpf: 1900 });
        applyRoomAndMaster(L, R, sr, 0.2, 1650, 0.46);
      });

    case "qamOpen":
      return createBuffer(ac, 0.68, (L, R, sr) => {
        // Expanded overlay glide in with soft ascending D major warmth
        renderAir(L, R, sr, { at: 0, dur: 0.3, f0: 210, f1: 920, q: 1.05, bell: true, amp: 0.16, pan0: 0.34, pan1: 0.1, seed: 601 });
        renderTone(L, R, sr, { at: 0.012, f0: N.D4, atk: 0.018, tau: 0.115, amp: 0.075, h2: 0.08, pan: 0.18, lpf: 1350 });
        renderTone(L, R, sr, { at: 0.06, f0: N.Fs4, atk: 0.018, tau: 0.125, amp: 0.07, h2: 0.08, pan: 0.12, lpf: 1450 });
        renderTone(L, R, sr, { at: 0.11, f0: N.A4, atk: 0.02, tau: 0.155, amp: 0.08, h2: 0.1, pan: 0.06, lpf: 1550 });
        applyRoomAndMaster(L, R, sr, 0.31, 1650, 0.62);
      });

    case "qamClose":
      return createBuffer(ac, 0.52, (L, R, sr) => {
        // Smooth retract glide with descending settle
        renderAir(L, R, sr, { at: 0, dur: 0.24, f0: 860, f1: 200, q: 1.05, bell: true, amp: 0.14, pan0: 0.1, pan1: 0.34, seed: 602 });
        renderTone(L, R, sr, { at: 0.01, f0: N.A4, atk: 0.014, tau: 0.085, amp: 0.07, pan: 0.12, lpf: 1250 });
        renderTone(L, R, sr, { at: 0.056, f0: N.D4, atk: 0.016, tau: 0.12, amp: 0.078, pan: 0.22, lpf: 1100 });
        applyRoomAndMaster(L, R, sr, 0.27, 1450, 0.56);
      });

    case "launch":
      return createBuffer(ac, 1.65, (L, R, sr) => {
        // Deep warm sub cushion + lush Dmaj9 bloom + airy breath
        renderTone(L, R, sr, { at: 0, f0: N.D2, atk: 0.12, tau: 0.48, amp: 0.105, lpf: 300 });
        renderTone(L, R, sr, { at: 0.02, f0: N.A2, atk: 0.14, tau: 0.48, amp: 0.082, lpf: 420 });
        const padNotes: [number, number, number][] = [
          [N.D4 * 0.5, 0.06, -0.15],
          [N.A3, 0.056, 0.15],
          [N.E4, 0.052, -0.2],
          [N.Fs4, 0.048, 0.2],
          [N.A4, 0.042, 0],
        ];
        for (const [f, amp, pan] of padNotes) {
          renderTone(L, R, sr, { at: 0.04, f0: f * 0.9985, atk: 0.18, tau: 0.38, amp: amp * 0.58, pan: pan - 0.12, lpf: 1320 });
          renderTone(L, R, sr, { at: 0.04, f0: f * 1.0015, atk: 0.18, tau: 0.38, amp: amp * 0.58, pan: pan + 0.12, lpf: 1320 });
        }
        renderAir(L, R, sr, { at: 0.05, dur: 0.82, f0: 300, f1: 1200, q: 0.85, bell: true, amp: 0.065, seed: 701 });
        renderTone(L, R, sr, { at: 0.18, f0: N.D5, atk: 0.09, tau: 0.32, amp: 0.036, h2: 0.08, pan: -0.08, lpf: 1600 });
        renderTone(L, R, sr, { at: 0.26, f0: N.Fs5, atk: 0.1, tau: 0.34, amp: 0.024, pan: 0.12, lpf: 1650 });
        applyRoomAndMaster(L, R, sr, 0.34, 1650, 0.72);
      });

    case "enter":
      return createBuffer(ac, 2.65, (L, R, sr) => {
        // Warm next-gen console wake-up: deep A-add9 pad + silky air + 3 gentle reverbed droplets
        renderTone(L, R, sr, { at: 0, f0: N.A2 * 0.5, atk: 0.32, tau: 0.72, amp: 0.085, lpf: 250 });
        const chord: [number, number, number][] = [
          [N.A2, 0.08, 0],
          [N.E3, 0.072, -0.18],
          [N.A3, 0.068, 0.18],
          [N.B3, 0.048, -0.25],
          [N.Cs4, 0.05, 0.25],
          [N.E4, 0.042, 0],
        ];
        for (const [f, amp, pan] of chord) {
          renderTone(L, R, sr, { at: 0.04, f0: f * 0.998, atk: 0.38, tau: 0.64, amp: amp * 0.56, pan: pan - 0.15, lpf: 1200 });
          renderTone(L, R, sr, { at: 0.04, f0: f * 1.002, atk: 0.38, tau: 0.64, amp: amp * 0.56, pan: pan + 0.15, lpf: 1200 });
        }
        renderAir(L, R, sr, { at: 0.08, dur: 1.15, f0: 230, f1: 1320, q: 0.85, bell: true, amp: 0.058, pan0: -0.2, pan1: 0.2, seed: 801 });
        renderTone(L, R, sr, { at: 0.4, f0: N.E5, atk: 0.03, tau: 0.28, amp: 0.034, pan: -0.22, lpf: 1700 });
        renderTone(L, R, sr, { at: 0.58, f0: N.A5, atk: 0.032, tau: 0.3, amp: 0.028, pan: 0.22, lpf: 1750 });
        renderTone(L, R, sr, { at: 0.78, f0: N.B5, atk: 0.035, tau: 0.34, amp: 0.022, pan: 0, lpf: 1750 });
        applyRoomAndMaster(L, R, sr, 0.35, 1650, 0.74);
      });

    case "exit":
      return createBuffer(ac, 0.88, (L, R, sr) => {
        // Calm warm power-down resolve
        renderTone(L, R, sr, { at: 0, f0: N.A2, atk: 0.045, tau: 0.26, amp: 0.07, lpf: 400 });
        renderTone(L, R, sr, { at: 0, f0: N.E4, atk: 0.015, tau: 0.1, amp: 0.07, pan: 0.14, lpf: 1200 });
        renderTone(L, R, sr, { at: 0.08, f0: N.B3, atk: 0.018, tau: 0.13, amp: 0.075, pan: -0.14, lpf: 1050 });
        renderTone(L, R, sr, { at: 0.16, f0: N.A3, atk: 0.022, tau: 0.2, amp: 0.08, lpf: 900 });
        renderAir(L, R, sr, { at: 0.02, dur: 0.38, f0: 640, f1: 180, q: 0.95, bell: true, amp: 0.042, seed: 901 });
        applyRoomAndMaster(L, R, sr, 0.28, 1300, 0.58);
      });

    case "error":
      return createBuffer(ac, 0.36, (L, R, sr) => {
        // Polite softened double glass-knock
        renderTone(L, R, sr, { at: 0, f0: N.Eb4, f1: N.B3, glide: 0.018, atk: 0.006, tau: 0.044, amp: 0.105, h2: 0.1, lpf: 760 });
        renderTone(L, R, sr, { at: 0, f0: N.Eb4 * 0.5, atk: 0.006, tau: 0.038, amp: 0.045, lpf: 440 });
        renderTone(L, R, sr, { at: 0.088, f0: N.Cs4, f1: N.Gs3, glide: 0.018, atk: 0.006, tau: 0.056, amp: 0.1, h2: 0.09, lpf: 720 });
        renderTone(L, R, sr, { at: 0.088, f0: N.Cs4 * 0.5, atk: 0.006, tau: 0.046, amp: 0.042, lpf: 420 });
        applyRoomAndMaster(L, R, sr, 0.18, 1100, 0.46);
      });

    default:
      return createBuffer(ac, 0.1, () => {});
  }
}

function getBuffer(ac: AudioContext, key: string): AudioBuffer {
  let buf = bufferCache.get(key);
  if (!buf) {
    buf = buildSoundBuffer(ac, key);
    bufferCache.set(key, buf);
  }
  return buf;
}

export function playBpSound(kind: BpSoundKind): void {
  const ac = audio(kind === "enter" || kind === "exit");
  if (!ac || !master) return;
  try {
    let key: string = kind;
    let gainScale = 1;

    if (kind === "nav") {
      const now = performance.now();
      const gap = now - lastNavMs;
      if (gap < 40) return;
      lastNavMs = now;
      navStep = (navStep + 1) % 3;
      key = `nav:${navStep}`;
      if (gap < 130) gainScale = 0.72;
    } else if (kind === "toggle") {
      const now = performance.now();
      if (now - lastToggleMs < 40) return;
      lastToggleMs = now;
    }

    const buf = getBuffer(ac, key);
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
