// Big Picture's built-in sounds, synthesized cleanly sample-by-sample with phase-coherent crystal-velvet partials,
// gentle droplet pitch settling, air-cushion transients, and zero-feedback early stereo diffusion (no comb ringing).
//
// Three distinct PlayStation-inspired-but-original prototypes switchable live in Big Picture -> Settings -> Sound:
// 1. "aura"    — Velvet Glass: silky matte-glass body with weightless harmonic sheen (Ebmaj9 / Bb6sus4).
// 2. "quartz"  — Soft Droplet: clean acoustic water-drop tocks and ceramic chimes (Dmaj7 / A6).
// 3. "horizon" — Horizon Prism: lush warm harp-crystal blooms with soft low cushion (Cmaj9 / G6).

export type ToneShape = "sine" | "velvet" | "glass" | "droplet";
export type BpSoundStyle = "aura" | "quartz" | "horizon" | "switch" | "wii" | "xmb";
export const BP_SOUND_STYLES: BpSoundStyle[] = ["aura", "quartz", "horizon", "switch", "wii", "xmb"];

export type Partial = {
  f: number;
  a: number;
  on: number;
  pk: number;
  d20: number;
  d40: number;
  ph?: number;
  shape?: ToneShape;
  sweep?: number;
  sweepMs?: number;
  pan?: number;
};

export type Recipe = {
  parts: Partial[];
  peakDb: number;
  pitch?: number;
  time?: number;
  decay?: number;
  sub?: number;
  air?: number;
  diffuse?: number;
};

export const HOUSE_TRANSPOSE = 1;

const P = (
  f: number,
  a: number,
  on: number,
  pk: number,
  d20: number,
  d40: number,
  opts?: { shape?: ToneShape; sweep?: number; sweepMs?: number; pan?: number; ph?: number },
): Partial => ({ f, a, on, pk, d20, d40, ...opts });

/** Prototype 1: Velvet Glass — PlayStation-inspired smooth silky cushion with original Ebmaj9 crystal shimmer. */
const AURA_PACK: Record<string, Recipe> = {
  nav: {
    peakDb: -14.8, diffuse: 0.09, air: 0.12,
    parts: [
      P(311.1, 1.0, 0, 2.5, 34, 72, { shape: "velvet", sweep: 1.07, sweepMs: 6 }),
      P(622.3, 0.34, 0, 2.5, 22, 48, { shape: "sine", sweep: 1.03, sweepMs: 5 }),
      P(932.3, 0.08, 0, 3, 14, 30, { shape: "sine" }),
    ],
  },
  select: {
    peakDb: -5.6, diffuse: 0.22, air: 0.14,
    parts: [
      P(233.1, 0.78, 0, 12, 165, 360, { shape: "velvet" }),
      P(349.2, 0.96, 12, 22, 185, 410, { shape: "velvet", pan: -0.14 }),
      P(587.3, 0.84, 24, 38, 195, 430, { shape: "glass", pan: 0.14 }),
      P(1046.5, 0.22, 32, 48, 110, 250, { shape: "sine", pan: 0.22 }),
    ],
  },
  toggle: {
    peakDb: -8.6, diffuse: 0.11, air: 0.14,
    parts: [
      P(349.2, 0.8, 0, 3, 46, 102, { shape: "velvet", sweep: 1.05, sweepMs: 6 }),
      P(523.3, 0.98, 14, 18, 62, 138, { shape: "glass", pan: 0.12 }),
    ],
  },
  back: {
    peakDb: -6.4, diffuse: 0.18,
    parts: [
      P(466.2, 0.68, 0, 10, 115, 250, { shape: "velvet", pan: 0.12 }),
      P(311.1, 1.0, 20, 34, 155, 340, { shape: "velvet", sweep: 0.96, sweepMs: 90, pan: -0.1 }),
      P(155.6, 0.44, 20, 44, 175, 380, { shape: "sine" }),
    ],
  },
  tab: {
    peakDb: -12.2, diffuse: 0.22, air: 0.24,
    parts: [
      P(389.0, 0.78, 0, 16, 105, 235, { shape: "velvet", sweep: 1.04, sweepMs: 12, pan: -0.16 }),
      P(587.3, 0.92, 18, 36, 125, 275, { shape: "glass", pan: 0.16 }),
      P(1174.7, 0.2, 30, 50, 75, 165, { shape: "sine", pan: 0.24 }),
    ],
  },
  launch: {
    peakDb: -5.4, diffuse: 0.30, sub: 0.28, air: 0.18,
    parts: [
      P(155.6, 0.72, 0, 38, 460, 960, { shape: "sine" }),
      P(233.1, 0.88, 18, 56, 430, 900, { shape: "velvet", pan: -0.15 }),
      P(349.2, 0.95, 36, 76, 410, 860, { shape: "velvet", pan: 0.12 }),
      P(587.3, 0.82, 54, 96, 380, 800, { shape: "glass", pan: -0.18 }),
      P(932.3, 0.44, 74, 116, 320, 690, { shape: "sine", pan: 0.22 }),
    ],
  },
  error: {
    peakDb: -7.2, diffuse: 0.08,
    parts: [
      P(220.0, 0.9, 0, 6, 62, 140, { shape: "velvet", sweep: 0.95, sweepMs: 40 }),
      P(174.6, 1.0, 78, 86, 86, 190, { shape: "velvet", sweep: 0.94, sweepMs: 55 }),
    ],
  },
  qamOpen: {
    peakDb: -11.2, diffuse: 0.24, air: 0.16,
    parts: [
      P(311.1, 0.72, 0, 14, 185, 410, { shape: "velvet", pan: -0.16 }),
      P(466.2, 0.92, 22, 36, 200, 440, { shape: "glass", pan: 0.1 }),
      P(698.5, 0.76, 44, 60, 210, 460, { shape: "sine", pan: 0.2 }),
    ],
  },
  qamClose: {
    peakDb: -11.8, diffuse: 0.18,
    parts: [
      P(698.5, 0.56, 0, 10, 145, 320, { shape: "sine", pan: 0.18 }),
      P(466.2, 0.86, 20, 32, 165, 365, { shape: "glass", pan: -0.1 }),
      P(311.1, 1.0, 42, 56, 190, 415, { shape: "velvet" }),
    ],
  },
  notify: {
    peakDb: -11.8, diffuse: 0.26,
    parts: [
      P(466.2, 0.78, 0, 10, 220, 490, { shape: "velvet", pan: -0.14 }),
      P(698.5, 0.94, 58, 68, 240, 530, { shape: "glass", pan: 0.14 }),
      P(1046.5, 0.64, 116, 128, 270, 590, { shape: "sine", pan: 0.2 }),
    ],
  },
  enter: {
    peakDb: -12.0, diffuse: 0.30, sub: 0.26, air: 0.14,
    parts: [
      P(155.6, 0.72, 0, 80, 480, 1020, { shape: "sine" }),
      P(233.1, 0.86, 20, 82, 450, 950, { shape: "velvet", pan: -0.14 }),
      P(349.2, 0.92, 44, 104, 420, 890, { shape: "velvet", pan: 0.12 }),
      P(587.3, 0.78, 68, 128, 390, 830, { shape: "glass", pan: 0.2 }),
      P(932.3, 0.38, 92, 150, 340, 720, { shape: "sine", pan: -0.18 }),
    ],
  },
  exit: {
    peakDb: -12.4, diffuse: 0.24,
    parts: [
      P(587.3, 0.62, 0, 32, 280, 610, { shape: "sine", pan: 0.16 }),
      P(466.2, 0.82, 28, 60, 310, 670, { shape: "glass", pan: -0.12 }),
      P(311.1, 0.98, 58, 94, 345, 740, { shape: "velvet" }),
      P(155.6, 0.5, 58, 110, 370, 790, { shape: "sine" }),
    ],
  },
};

/** Prototype 2: Soft Droplet — organic water-drop pitch-settle and clean acoustic marimba-glass ticks (Dmaj7 / A6). */
const QUARTZ_PACK: Record<string, Recipe> = {
  nav: {
    peakDb: -14.6, diffuse: 0.08,
    parts: [
      P(370.0, 1.0, 0, 2, 28, 62, { shape: "droplet", sweep: 0.88, sweepMs: 6 }),
      P(740.0, 0.22, 0, 2, 16, 36, { shape: "sine" }),
    ],
  },
  select: {
    peakDb: -5.4, diffuse: 0.18,
    parts: [
      P(293.7, 0.86, 0, 4, 125, 280, { shape: "droplet", sweep: 0.91, sweepMs: 7 }),
      P(440.0, 1.0, 16, 22, 150, 330, { shape: "glass", pan: -0.12 }),
      P(659.3, 0.68, 34, 42, 165, 360, { shape: "sine", pan: 0.16 }),
    ],
  },
  toggle: {
    peakDb: -8.6, diffuse: 0.10,
    parts: [
      P(440.0, 0.84, 0, 2.5, 38, 86, { shape: "droplet", sweep: 0.9, sweepMs: 6 }),
      P(587.3, 0.96, 14, 18, 52, 118, { shape: "glass", sweep: 0.94, sweepMs: 5, pan: 0.1 }),
    ],
  },
  back: {
    peakDb: -6.2, diffuse: 0.15,
    parts: [
      P(440.0, 0.72, 0, 4, 88, 195, { shape: "droplet", sweep: 1.05, sweepMs: 8 }),
      P(293.7, 1.0, 18, 25, 130, 285, { shape: "droplet", sweep: 1.07, sweepMs: 12 }),
      P(146.8, 0.36, 18, 30, 140, 300, { shape: "sine" }),
    ],
  },
  tab: {
    peakDb: -12.0, diffuse: 0.16, air: 0.16,
    parts: [
      P(554.4, 0.8, 0, 3, 68, 155, { shape: "droplet", sweep: 0.92, sweepMs: 7, pan: -0.14 }),
      P(880.0, 0.88, 18, 23, 88, 195, { shape: "glass", pan: 0.16 }),
    ],
  },
  launch: {
    peakDb: -5.4, diffuse: 0.24, sub: 0.24, air: 0.12,
    parts: [
      P(146.8, 0.74, 0, 18, 380, 810, { shape: "sine" }),
      P(293.7, 0.92, 14, 24, 340, 740, { shape: "droplet", sweep: 0.92, sweepMs: 8, pan: -0.12 }),
      P(440.0, 0.96, 30, 42, 320, 700, { shape: "glass", pan: 0.12 }),
      P(659.3, 0.78, 48, 60, 290, 640, { shape: "sine", pan: -0.18 }),
      P(1108.7, 0.32, 66, 78, 230, 510, { shape: "sine", pan: 0.2 }),
    ],
  },
  error: {
    peakDb: -7.0, diffuse: 0.08,
    parts: [
      P(246.9, 0.9, 0, 3, 46, 104, { shape: "droplet", sweep: 1.08, sweepMs: 10 }),
      P(185.0, 1.0, 70, 76, 62, 138, { shape: "droplet", sweep: 1.08, sweepMs: 12 }),
    ],
  },
  qamOpen: {
    peakDb: -11.2, diffuse: 0.18,
    parts: [
      P(293.7, 0.76, 0, 6, 160, 360, { shape: "droplet", sweep: 0.92, sweepMs: 7, pan: -0.14 }),
      P(440.0, 0.94, 20, 28, 175, 390, { shape: "glass", pan: 0.08 }),
      P(659.3, 0.8, 40, 48, 190, 420, { shape: "sine", pan: 0.18 }),
    ],
  },
  qamClose: {
    peakDb: -11.6, diffuse: 0.14,
    parts: [
      P(659.3, 0.62, 0, 6, 125, 280, { shape: "sine", pan: 0.16 }),
      P(440.0, 0.88, 18, 26, 145, 320, { shape: "glass", pan: -0.08 }),
      P(293.7, 1.0, 38, 46, 170, 370, { shape: "droplet", sweep: 1.05, sweepMs: 12 }),
    ],
  },
  notify: {
    peakDb: -11.8, diffuse: 0.20,
    parts: [
      P(440.0, 0.82, 0, 6, 185, 410, { shape: "droplet", sweep: 0.93, sweepMs: 6, pan: -0.12 }),
      P(587.3, 0.94, 52, 58, 205, 450, { shape: "glass", pan: 0.12 }),
      P(880.0, 0.7, 104, 112, 235, 520, { shape: "sine", pan: 0.18 }),
    ],
  },
  enter: {
    peakDb: -12.0, diffuse: 0.24, sub: 0.24,
    parts: [
      P(146.8, 0.7, 0, 60, 420, 890, { shape: "sine" }),
      P(293.7, 0.9, 0, 38, 380, 810, { shape: "droplet", sweep: 0.93, sweepMs: 8, pan: -0.14 }),
      P(440.0, 0.92, 26, 62, 360, 770, { shape: "glass", pan: 0.12 }),
      P(659.3, 0.7, 54, 88, 330, 710, { shape: "sine", pan: 0.2 }),
    ],
  },
  exit: {
    peakDb: -12.4, diffuse: 0.18,
    parts: [
      P(587.3, 0.62, 0, 24, 260, 560, { shape: "sine", pan: 0.14 }),
      P(440.0, 0.84, 24, 50, 290, 620, { shape: "glass", pan: -0.1 }),
      P(293.7, 0.98, 50, 78, 325, 700, { shape: "droplet", sweep: 1.04, sweepMs: 14 }),
      P(146.8, 0.48, 50, 96, 350, 740, { shape: "sine" }),
    ],
  },
};

/** Prototype 3: Horizon Prism — deep resonant console glass & warm luminous bloom (Cmaj9 / G6). */
const HORIZON_PACK: Record<string, Recipe> = {
  nav: {
    peakDb: -14.6, diffuse: 0.11, air: 0.14,
    parts: [
      P(261.6, 1.0, 0, 3, 40, 86, { shape: "velvet", sweep: 1.05, sweepMs: 7 }),
      P(523.3, 0.3, 0, 3, 24, 54, { shape: "sine" }),
    ],
  },
  select: {
    peakDb: -5.4, diffuse: 0.24, sub: 0.16, air: 0.16,
    parts: [
      P(261.6, 0.82, 0, 14, 180, 390, { shape: "velvet" }),
      P(392.0, 0.96, 14, 26, 200, 435, { shape: "velvet", pan: -0.14 }),
      P(659.3, 0.78, 28, 42, 210, 460, { shape: "glass", pan: 0.16 }),
      P(1174.7, 0.2, 38, 54, 120, 260, { shape: "sine", pan: 0.22 }),
    ],
  },
  toggle: {
    peakDb: -8.6, diffuse: 0.12,
    parts: [
      P(392.0, 0.84, 0, 3, 50, 112, { shape: "velvet", sweep: 1.04, sweepMs: 6 }),
      P(587.3, 0.96, 14, 20, 68, 150, { shape: "glass", pan: 0.14 }),
    ],
  },
  back: {
    peakDb: -6.2, diffuse: 0.18,
    parts: [
      P(493.9, 0.68, 0, 10, 120, 260, { shape: "sine", pan: 0.12 }),
      P(261.6, 1.0, 20, 32, 165, 360, { shape: "velvet", sweep: 0.95, sweepMs: 90, pan: -0.1 }),
      P(130.8, 0.44, 20, 42, 180, 390, { shape: "sine" }),
    ],
  },
  tab: {
    peakDb: -12.0, diffuse: 0.22, air: 0.24,
    parts: [
      P(392.0, 0.8, 0, 16, 110, 245, { shape: "velvet", pan: -0.16 }),
      P(587.3, 0.9, 20, 38, 130, 285, { shape: "glass", pan: 0.16 }),
      P(1174.7, 0.22, 32, 52, 85, 185, { shape: "sine", pan: 0.22 }),
    ],
  },
  launch: {
    peakDb: -5.4, diffuse: 0.30, sub: 0.3, air: 0.18,
    parts: [
      P(130.8, 0.76, 0, 40, 480, 1000, { shape: "sine" }),
      P(196.0, 0.88, 18, 56, 440, 920, { shape: "velvet", pan: -0.15 }),
      P(293.7, 0.92, 38, 76, 420, 880, { shape: "velvet", pan: 0.12 }),
      P(493.9, 0.82, 58, 96, 390, 820, { shape: "glass", pan: -0.18 }),
      P(784.0, 0.48, 78, 118, 330, 710, { shape: "sine", pan: 0.22 }),
    ],
  },
  error: {
    peakDb: -7.2, diffuse: 0.10,
    parts: [
      P(196.0, 0.9, 0, 6, 66, 148, { shape: "velvet", sweep: 0.95, sweepMs: 42 }),
      P(164.8, 1.0, 78, 86, 88, 195, { shape: "velvet", sweep: 0.94, sweepMs: 55 }),
    ],
  },
  qamOpen: {
    peakDb: -11.2, diffuse: 0.24, air: 0.16,
    parts: [
      P(261.6, 0.72, 0, 14, 195, 430, { shape: "velvet", pan: -0.16 }),
      P(392.0, 0.92, 22, 36, 205, 450, { shape: "glass", pan: 0.1 }),
      P(587.3, 0.76, 44, 60, 215, 470, { shape: "sine", pan: 0.2 }),
    ],
  },
  qamClose: {
    peakDb: -11.8, diffuse: 0.18,
    parts: [
      P(587.3, 0.56, 0, 10, 150, 330, { shape: "sine", pan: 0.18 }),
      P(392.0, 0.86, 20, 32, 170, 375, { shape: "glass", pan: -0.1 }),
      P(261.6, 1.0, 42, 56, 195, 425, { shape: "velvet" }),
    ],
  },
  notify: {
    peakDb: -11.8, diffuse: 0.26,
    parts: [
      P(392.0, 0.78, 0, 12, 225, 500, { shape: "velvet", pan: -0.14 }),
      P(587.3, 0.94, 58, 70, 245, 540, { shape: "glass", pan: 0.14 }),
      P(880.0, 0.64, 116, 130, 275, 600, { shape: "sine", pan: 0.2 }),
    ],
  },
  enter: {
    peakDb: -12.0, diffuse: 0.30, sub: 0.28, air: 0.14,
    parts: [
      P(130.8, 0.72, 0, 82, 490, 1030, { shape: "sine" }),
      P(196.0, 0.86, 22, 84, 460, 960, { shape: "velvet", pan: -0.14 }),
      P(293.7, 0.92, 46, 106, 430, 900, { shape: "velvet", pan: 0.12 }),
      P(493.9, 0.78, 70, 130, 400, 840, { shape: "glass", pan: 0.2 }),
      P(784.0, 0.4, 96, 154, 345, 730, { shape: "sine", pan: -0.18 }),
    ],
  },
  exit: {
    peakDb: -12.4, diffuse: 0.24,
    parts: [
      P(493.9, 0.62, 0, 34, 290, 630, { shape: "sine", pan: 0.16 }),
      P(392.0, 0.82, 28, 62, 320, 690, { shape: "glass", pan: -0.12 }),
      P(261.6, 0.98, 58, 96, 355, 760, { shape: "velvet" }),
      P(130.8, 0.5, 58, 114, 380, 810, { shape: "sine" }),
    ],
  },
};

/** Prototype 4: Switch Click — inspired by Nintendo Switch Home (dry, matte hollow-woody low-mid clicks, zero harsh highs). */
const SWITCH_PACK: Record<string, Recipe> = {
  nav: {
    peakDb: -15.4, diffuse: 0.03,
    parts: [
      P(261.6, 1.0, 0, 1.6, 15, 32, { shape: "sine", sweep: 1.24, sweepMs: 5 }),
      P(196.0, 0.55, 0, 2.0, 18, 38, { shape: "sine" }),
    ],
  },
  select: {
    peakDb: -7.4, diffuse: 0.08,
    parts: [
      P(293.7, 0.85, 0, 2.2, 26, 56, { shape: "sine", sweep: 1.14, sweepMs: 5, pan: -0.06 }),
      P(440.0, 1.0, 26, 30, 68, 145, { shape: "droplet", sweep: 0.92, sweepMs: 6, pan: 0.06 }),
      P(220.0, 0.42, 26, 32, 72, 150, { shape: "sine" }),
    ],
  },
  back: {
    peakDb: -8.8, diffuse: 0.06,
    parts: [
      P(329.6, 0.78, 0, 2.5, 34, 72, { shape: "sine", sweep: 0.92, sweepMs: 10 }),
      P(220.0, 0.96, 20, 24, 58, 122, { shape: "velvet", sweep: 0.94, sweepMs: 12 }),
    ],
  },
  tab: {
    peakDb: -12.8, diffuse: 0.05,
    parts: [
      P(293.7, 0.88, 0, 2.0, 20, 42, { shape: "sine", sweep: 1.16, sweepMs: 5, pan: -0.08 }),
      P(392.0, 0.86, 18, 21, 34, 72, { shape: "droplet", sweep: 0.94, sweepMs: 5, pan: 0.08 }),
    ],
  },
  toggle: {
    peakDb: -10.4, diffuse: 0.05,
    parts: [
      P(329.6, 0.86, 0, 1.8, 18, 38, { shape: "sine", sweep: 1.18, sweepMs: 4 }),
      P(493.9, 0.82, 20, 23, 38, 80, { shape: "droplet", sweep: 0.94, sweepMs: 5 }),
    ],
  },
  qamOpen: {
    peakDb: -12.0, diffuse: 0.12,
    parts: [
      P(261.6, 0.78, 0, 6, 95, 200, { shape: "velvet", pan: -0.1 }),
      P(329.6, 0.88, 22, 28, 115, 245, { shape: "droplet", pan: 0.04 }),
      P(392.0, 0.84, 44, 52, 135, 285, { shape: "sine", pan: 0.12 }),
    ],
  },
  qamClose: {
    peakDb: -12.6, diffuse: 0.10,
    parts: [
      P(392.0, 0.72, 0, 5, 75, 160, { shape: "droplet", pan: 0.1 }),
      P(261.6, 0.92, 22, 28, 105, 220, { shape: "velvet", pan: -0.08 }),
    ],
  },
  launch: {
    peakDb: -7.2, diffuse: 0.18, sub: 0.22,
    parts: [
      P(196.0, 0.82, 0, 8, 185, 395, { shape: "velvet" }),
      P(293.7, 0.92, 24, 32, 210, 445, { shape: "droplet", pan: -0.1 }),
      P(392.0, 0.9, 48, 58, 240, 510, { shape: "velvet", pan: 0.1 }),
      P(523.3, 0.56, 72, 84, 245, 520, { shape: "sine" }),
    ],
  },
  enter: {
    peakDb: -12.6, diffuse: 0.18, sub: 0.18,
    parts: [
      P(261.6, 0.86, 0, 14, 220, 465, { shape: "velvet", pan: -0.1 }),
      P(392.0, 0.9, 32, 46, 245, 520, { shape: "droplet", pan: 0.08 }),
      P(523.3, 0.66, 64, 80, 260, 550, { shape: "sine", pan: 0.14 }),
    ],
  },
  exit: {
    peakDb: -13.0, diffuse: 0.14,
    parts: [
      P(392.0, 0.74, 0, 10, 145, 310, { shape: "droplet", pan: 0.08 }),
      P(329.6, 0.82, 28, 40, 175, 370, { shape: "velvet", pan: -0.06 }),
      P(261.6, 0.92, 56, 70, 210, 445, { shape: "sine" }),
    ],
  },
  error: {
    peakDb: -9.2, diffuse: 0.05,
    parts: [
      P(196.0, 0.92, 0, 3, 42, 90, { shape: "sine", sweep: 0.92, sweepMs: 12 }),
      P(155.6, 0.96, 58, 62, 62, 132, { shape: "velvet", sweep: 0.90, sweepMs: 14 }),
    ],
  },
  notify: {
    peakDb: -12.2, diffuse: 0.16,
    parts: [
      P(392.0, 0.84, 0, 6, 130, 275, { shape: "droplet", pan: -0.08 }),
      P(523.3, 0.92, 54, 62, 175, 370, { shape: "velvet", pan: 0.08 }),
    ],
  },
};

/** Prototype 5: Wii Warm — inspired by Nintendo Wii / Wii U Home (cozy rounded bubble-marimba taps and warm F major chimes). */
const WII_PACK: Record<string, Recipe> = {
  nav: {
    peakDb: -15.4, diffuse: 0.10,
    parts: [
      P(293.7, 1.0, 0, 3.5, 26, 56, { shape: "droplet", sweep: 0.87, sweepMs: 9 }),
      P(146.8, 0.34, 0, 4, 24, 52, { shape: "sine" }),
    ],
  },
  select: {
    peakDb: -7.2, diffuse: 0.18,
    parts: [
      P(261.6, 0.86, 0, 6, 130, 280, { shape: "droplet", sweep: 0.90, sweepMs: 8, pan: -0.08 }),
      P(392.0, 0.98, 22, 30, 165, 355, { shape: "velvet", sweep: 0.93, sweepMs: 8, pan: 0.08 }),
      P(523.3, 0.48, 42, 52, 175, 375, { shape: "sine", pan: 0.12 }),
    ],
  },
  back: {
    peakDb: -8.6, diffuse: 0.14,
    parts: [
      P(349.2, 0.78, 0, 5, 78, 165, { shape: "droplet", sweep: 1.05, sweepMs: 12 }),
      P(261.6, 0.96, 22, 30, 120, 255, { shape: "velvet", sweep: 1.04, sweepMs: 14 }),
      P(130.8, 0.34, 22, 34, 130, 275, { shape: "sine" }),
    ],
  },
  tab: {
    peakDb: -12.6, diffuse: 0.14,
    parts: [
      P(293.7, 0.84, 0, 4, 42, 90, { shape: "droplet", sweep: 0.89, sweepMs: 8, pan: -0.1 }),
      P(349.2, 0.9, 22, 28, 60, 128, { shape: "velvet", sweep: 0.92, sweepMs: 8, pan: 0.1 }),
    ],
  },
  toggle: {
    peakDb: -10.2, diffuse: 0.12,
    parts: [
      P(349.2, 0.86, 0, 3.5, 32, 70, { shape: "droplet", sweep: 0.88, sweepMs: 8 }),
      P(440.0, 0.88, 24, 30, 54, 118, { shape: "velvet", sweep: 0.92, sweepMs: 7 }),
    ],
  },
  qamOpen: {
    peakDb: -12.0, diffuse: 0.20,
    parts: [
      P(261.6, 0.78, 0, 10, 145, 310, { shape: "velvet", pan: -0.12 }),
      P(329.6, 0.88, 24, 36, 165, 355, { shape: "droplet", pan: 0.04 }),
      P(392.0, 0.82, 48, 62, 185, 395, { shape: "sine", pan: 0.14 }),
    ],
  },
  qamClose: {
    peakDb: -12.4, diffuse: 0.16,
    parts: [
      P(392.0, 0.68, 0, 8, 105, 225, { shape: "droplet", pan: 0.1 }),
      P(329.6, 0.82, 22, 32, 130, 280, { shape: "velvet", pan: -0.06 }),
      P(261.6, 0.88, 44, 56, 155, 330, { shape: "sine" }),
    ],
  },
  launch: {
    peakDb: -7.0, diffuse: 0.24, sub: 0.24,
    parts: [
      P(174.6, 0.8, 0, 18, 270, 580, { shape: "sine" }),
      P(261.6, 0.92, 22, 36, 265, 565, { shape: "velvet", pan: -0.12 }),
      P(329.6, 0.88, 48, 64, 280, 600, { shape: "droplet", pan: 0.1 }),
      P(392.0, 0.74, 74, 92, 295, 630, { shape: "sine", pan: 0.16 }),
    ],
  },
  enter: {
    peakDb: -12.6, diffuse: 0.22, sub: 0.2,
    parts: [
      P(174.6, 0.78, 0, 24, 290, 620, { shape: "sine" }),
      P(220.0, 0.86, 28, 50, 280, 600, { shape: "velvet", pan: -0.1 }),
      P(261.6, 0.9, 58, 82, 290, 620, { shape: "droplet", pan: 0.08 }),
      P(349.2, 0.72, 88, 114, 305, 650, { shape: "sine", pan: 0.14 }),
    ],
  },
  exit: {
    peakDb: -13.0, diffuse: 0.18,
    parts: [
      P(329.6, 0.72, 0, 14, 175, 375, { shape: "droplet", pan: 0.1 }),
      P(261.6, 0.84, 30, 46, 205, 440, { shape: "velvet", pan: -0.08 }),
      P(174.6, 0.92, 62, 82, 245, 520, { shape: "sine" }),
    ],
  },
  error: {
    peakDb: -9.2, diffuse: 0.10,
    parts: [
      P(220.0, 0.88, 0, 5, 65, 140, { shape: "droplet", sweep: 0.92, sweepMs: 14 }),
      P(174.6, 0.94, 66, 74, 98, 210, { shape: "velvet", sweep: 0.90, sweepMs: 18 }),
    ],
  },
  notify: {
    peakDb: -12.2, diffuse: 0.20,
    parts: [
      P(349.2, 0.84, 0, 8, 145, 310, { shape: "droplet", pan: -0.1 }),
      P(440.0, 0.88, 54, 66, 175, 375, { shape: "velvet", pan: 0.06 }),
      P(523.3, 0.68, 108, 122, 205, 440, { shape: "sine", pan: 0.14 }),
    ],
  },
};

/** Prototype 6: PlayStation Calm — inspired by PS4 / PS5 Home (deep matte-velvet low-mid ticks and serene floating fifths). */
const XMB_PACK: Record<string, Recipe> = {
  nav: {
    peakDb: -15.6, diffuse: 0.08,
    parts: [
      P(220.0, 1.0, 0, 2.2, 22, 48, { shape: "velvet", sweep: 1.10, sweepMs: 5 }),
      P(110.0, 0.42, 0, 3.0, 24, 52, { shape: "sine" }),
    ],
  },
  select: {
    peakDb: -7.4, diffuse: 0.22, sub: 0.16,
    parts: [
      P(196.0, 0.86, 0, 10, 180, 385, { shape: "velvet" }),
      P(293.7, 0.96, 18, 30, 210, 450, { shape: "velvet", pan: -0.12 }),
      P(440.0, 0.42, 34, 48, 215, 460, { shape: "sine", pan: 0.14 }),
    ],
  },
  back: {
    peakDb: -8.6, diffuse: 0.16,
    parts: [
      P(293.7, 0.72, 0, 8, 105, 225, { shape: "velvet", sweep: 0.96, sweepMs: 32, pan: 0.08 }),
      P(196.0, 0.96, 22, 34, 155, 330, { shape: "velvet", sweep: 0.95, sweepMs: 42, pan: -0.08 }),
      P(98.0, 0.4, 22, 40, 165, 355, { shape: "sine" }),
    ],
  },
  tab: {
    peakDb: -12.8, diffuse: 0.16,
    parts: [
      P(246.9, 0.82, 0, 6, 75, 160, { shape: "velvet", pan: -0.12 }),
      P(329.6, 0.86, 20, 28, 95, 205, { shape: "sine", pan: 0.12 }),
    ],
  },
  toggle: {
    peakDb: -10.4, diffuse: 0.10,
    parts: [
      P(261.6, 0.86, 0, 3, 38, 82, { shape: "velvet", sweep: 1.06, sweepMs: 6 }),
      P(329.6, 0.82, 18, 24, 56, 120, { shape: "sine" }),
    ],
  },
  qamOpen: {
    peakDb: -12.0, diffuse: 0.24,
    parts: [
      P(196.0, 0.8, 0, 14, 190, 410, { shape: "velvet", pan: -0.14 }),
      P(246.9, 0.88, 22, 38, 210, 450, { shape: "velvet", pan: 0.06 }),
      P(329.6, 0.76, 44, 62, 230, 495, { shape: "sine", pan: 0.16 }),
    ],
  },
  qamClose: {
    peakDb: -12.6, diffuse: 0.18,
    parts: [
      P(329.6, 0.66, 0, 10, 130, 280, { shape: "sine", pan: 0.14 }),
      P(246.9, 0.82, 22, 34, 160, 345, { shape: "velvet", pan: -0.06 }),
      P(196.0, 0.9, 44, 58, 190, 405, { shape: "velvet" }),
    ],
  },
  launch: {
    peakDb: -7.0, diffuse: 0.28, sub: 0.26,
    parts: [
      P(146.8, 0.82, 0, 24, 340, 730, { shape: "sine" }),
      P(220.0, 0.9, 24, 50, 355, 760, { shape: "velvet", pan: -0.14 }),
      P(293.7, 0.92, 50, 78, 370, 790, { shape: "velvet", pan: 0.12 }),
      P(440.0, 0.52, 76, 108, 360, 770, { shape: "sine" }),
    ],
  },
  enter: {
    peakDb: -12.6, diffuse: 0.28, sub: 0.24,
    parts: [
      P(146.8, 0.78, 0, 36, 360, 770, { shape: "sine" }),
      P(196.0, 0.88, 30, 66, 350, 750, { shape: "velvet", pan: -0.14 }),
      P(293.7, 0.86, 62, 98, 360, 770, { shape: "velvet", pan: 0.12 }),
      P(392.0, 0.56, 94, 130, 350, 750, { shape: "sine", pan: 0.16 }),
    ],
  },
  exit: {
    peakDb: -13.0, diffuse: 0.22,
    parts: [
      P(293.7, 0.72, 0, 18, 210, 450, { shape: "sine", pan: 0.12 }),
      P(246.9, 0.84, 30, 50, 245, 525, { shape: "velvet", pan: -0.08 }),
      P(196.0, 0.94, 62, 86, 285, 610, { shape: "velvet" }),
    ],
  },
  error: {
    peakDb: -9.4, diffuse: 0.10,
    parts: [
      P(174.6, 0.88, 0, 5, 68, 145, { shape: "velvet", sweep: 0.94, sweepMs: 20 }),
      P(146.8, 0.94, 68, 76, 95, 205, { shape: "velvet", sweep: 0.92, sweepMs: 24 }),
    ],
  },
  notify: {
    peakDb: -12.2, diffuse: 0.22,
    parts: [
      P(329.6, 0.84, 0, 10, 175, 375, { shape: "velvet", pan: -0.1 }),
      P(440.0, 0.88, 56, 70, 215, 460, { shape: "sine", pan: 0.1 }),
    ],
  },
};

export const SOUND_PACKS: Record<BpSoundStyle, Record<string, Recipe>> = {
  aura: AURA_PACK,
  quartz: QUARTZ_PACK,
  horizon: HORIZON_PACK,
  switch: SWITCH_PACK,
  wii: WII_PACK,
  xmb: XMB_PACK,
};

export const RECIPES: Record<string, Recipe> = AURA_PACK;

function decayShape(d20: number, d40: number): { w: number; t1: number; t2: number } {
  const LN10 = Math.log(10);
  d20 = Math.max(0.01, d20);
  d40 = Math.max(d20 * 1.15, d40);
  if (d40 <= 2 * d20) return { w: 0, t1: d40 / (2 * LN10), t2: 1 };
  const t2 = (d40 - d20) / LN10;
  const w = Math.min(0.12, 0.01 * Math.exp(d40 / t2));
  const rest = Math.max(1e-4, (0.1 - w * Math.exp(-d20 / t2)) / (1 - w));
  const t1 = d20 / -Math.log(rest);
  return { w, t1, t2 };
}

function rcos(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x);
}

/** Length of a recipe in seconds. */
export function recipeSeconds(r: Recipe): number {
  const ts = r.time ?? 1;
  const ds = r.decay ?? 1;
  let end = 0;
  for (const p of r.parts) end = Math.max(end, (p.pk * ts + p.d40 * ts * ds * 1.25) / 1000);
  return Math.min(3.2, end + 0.08 + (r.diffuse ?? 0) * 0.25);
}

function sampleShape(phase: number, shape: ToneShape, bright: number): number {
  const s1 = Math.sin(phase);
  if (shape === "sine") return s1;
  if (shape === "droplet") {
    // Pure liquid body + gentle damped second harmonic.
    return s1 + bright * 0.08 * Math.sin(phase * 2.0);
  }
  if (shape === "velvet") {
    // Smooth warm body + fast-fading octave warmth (zero harshness).
    return s1 + bright * (0.14 * Math.sin(phase * 2.0) + 0.025 * Math.sin(phase * 3.0));
  }
  // glass: pure octave + soft 12th crystal bloom
  return s1 + bright * (0.2 * Math.sin(phase * 2.0) + 0.075 * Math.sin(phase * 3.0));
}

/** Renders a recipe into stereo buffers at sample rate sr without metallic comb ringing. */
export function renderRecipe(r: Recipe, L: Float32Array, R: Float32Array, sr: number): void {
  const ts = r.time ?? 1;
  const ds = r.decay ?? 1;
  const pitch = HOUSE_TRANSPOSE * (r.pitch ?? 1);
  const parts = [...r.parts];
  if (r.sub && parts.length > 0) {
    const low = parts.reduce((m, p) => (p.f < m.f ? p : m), parts[0]);
    parts.push({ ...low, f: low.f / 2, a: low.a * r.sub, pk: low.pk * 1.15, shape: "sine", sweep: 1, pan: 0 });
  }
  const n = L.length;

  // Feather-soft band-limited air cushion at attack (warm silk transient, zero hiss).
  if (r.air && r.air > 0) {
    const airSamples = Math.min(n, Math.ceil(0.014 * sr));
    let lp = 0;
    let seed = Math.round((parts[0]?.f ?? 300) * 13);
    const cutoff = Math.exp(-2 * Math.PI * (900 / sr));
    for (let i = 0; i < airSamples; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0x80000000) - 1;
      lp = lp * cutoff + white * (1 - cutoff);
      const env = rcos(i / Math.max(1, 0.002 * sr)) * Math.exp(-(i / sr) / 0.0038);
      const v = lp * env * r.air * 0.22;
      L[i] += v;
      R[i] += v;
    }
  }

  parts.forEach((p, idx) => {
    const f = p.f * pitch;
    const on = (p.on * ts) / 1000;
    const pk = Math.max(on + 0.0015, (p.pk * ts) / 1000);
    const { w, t1, t2 } = decayShape((p.d20 * ts * ds) / 1000, (p.d40 * ts * ds) / 1000);
    const pan = p.pan ?? 0;
    const ang = ((pan + 1) * Math.PI) / 4;
    const s0 = Math.floor(on * sr);
    const sPk = Math.min(n, Math.max(s0, Math.ceil(pk * sr)));
    const amp = p.a * 0.6;
    const gainL = Math.cos(ang) * amp;
    const gainR = Math.sin(ang) * amp;
    const rise = Math.max(1, (pk - on) * sr);
    const k1 = Math.exp(-1 / (t1 * sr));
    const k2 = Math.exp(-1 / (t2 * sr));
    const brightDecay = Math.exp(-1 / (Math.max(0.018, (p.d20 * ts) / 3200) * sr));
    const sweepRatio = p.sweep ?? 1;
    const sweepSamples = Math.max(1, Math.round(((p.sweepMs ?? 7) / 1000) * sr));
    const shape = p.shape ?? "sine";

    let ph = p.ph ?? ((idx * 0.65) % (2 * Math.PI));
    let e1 = 1 - w;
    let e2 = w;
    let bright = 1;
    for (let i = s0; i < n; i++) {
      let env: number;
      if (i < sPk) {
        env = rcos((i - s0) / rise);
      } else {
        env = e1 + e2;
        e1 *= k1;
        e2 *= k2;
        bright *= brightDecay;
        if (env < 1e-4) break;
      }
      const age = i - s0;
      const glide = sweepRatio !== 1 && age < sweepSamples
        ? 1 + (sweepRatio - 1) * Math.pow(1 - age / sweepSamples, 2)
        : 1;
      ph += (2 * Math.PI * f * glide) / sr;
      const v = sampleShape(ph, shape, bright) * env;
      L[i] += v * gainL;
      R[i] += v * gainR;
    }
  });

  airDiffuse(L, R, sr, r.diffuse ?? 0.14);
  normalize(L, R, r.peakDb);
}

/** Zero-feedback low-passed stereo micro-reflections: spacious console air without metallic comb ringing. */
function airDiffuse(L: Float32Array, R: Float32Array, sr: number, mix: number): void {
  if (mix <= 0) return;
  const n = L.length;
  const tapsL = [
    { d: Math.round(0.0065 * sr), g: 0.32 },
    { d: Math.round(0.0115 * sr), g: 0.22 },
    { d: Math.round(0.0185 * sr), g: 0.14 },
    { d: Math.round(0.0275 * sr), g: 0.08 },
  ];
  const tapsR = [
    { d: Math.round(0.0075 * sr), g: 0.32 },
    { d: Math.round(0.0130 * sr), g: 0.22 },
    { d: Math.round(0.0205 * sr), g: 0.14 },
    { d: Math.round(0.0305 * sr), g: 0.08 },
  ];
  const wetL = new Float32Array(n);
  const wetR = new Float32Array(n);
  const lpA = Math.exp(-2 * Math.PI * (3400 / sr));
  let stL = 0;
  let stR = 0;
  for (let i = 0; i < n; i++) {
    let accL = 0;
    let accR = 0;
    for (const t of tapsL) if (i >= t.d) accL += R[i - t.d] * t.g;
    for (const t of tapsR) if (i >= t.d) accR += L[i - t.d] * t.g;
    stL = stL * lpA + accL * (1 - lpA);
    stR = stR * lpA + accR * (1 - lpA);
    wetL[i] = stL;
    wetR[i] = stR;
  }
  for (let i = 0; i < n; i++) {
    L[i] += wetL[i] * mix;
    R[i] += wetR[i] * mix;
  }
}

function normalize(L: Float32Array, R: Float32Array, peakDb: number): void {
  let m = 0;
  for (let i = 0; i < L.length; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  if (m < 1e-6) return;
  const k = Math.pow(10, peakDb / 20) / m;
  for (let i = 0; i < L.length; i++) {
    L[i] *= k;
    R[i] *= k;
  }
  const f0 = Math.max(0, L.length - Math.round(0.012 * 48000));
  for (let i = f0; i < L.length; i++) {
    const t = 1 - (i - f0) / (L.length - f0);
    L[i] *= t;
    R[i] *= t;
  }
}
