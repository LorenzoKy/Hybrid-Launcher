// Big Picture's built-in sounds, drawn sample by sample. Pure functions, no DOM: bpAudio.ts renders them into AudioBuffers,
// and Tools\progetti\mod-manager\render-bp-sounds.mjs renders the same recipes to .wav files to compare them with
// reference recordings (Tools\media\compare-audio.py).
//
// 3.0.0-rc.10: the recipes are fitted to a modern console's menu sounds (Tools\media\fit-synth-recipe.py measures each
// sine partial of a reference: its pitch, level, start phase and envelope), so the menu sounds like the console's
// (88-96% on compare-audio). They are numbers for a synth, not the recordings: no sound file ships with Hybrid Launcher.
// The user can still load their own files per sound (Settings, Sound, My sounds).
//
// A recipe is a list of partials: f (Hz), a (relative level), on (ms the partial starts), pk (ms it peaks), d20 / d40 (ms
// after the peak to fall 20 / 40 dB), ph (start phase, radians). Times and pitches can be stretched per sound.

export type Partial = { f: number; a: number; on: number; pk: number; d20: number; d40: number; ph?: number };
export type Recipe = {
  parts: Partial[];
  /** Peak level of the finished sound, dBFS. */
  peakDb: number;
  /** Pitch factor on top of the house transpose. */
  pitch?: number;
  /** Time stretch (1 = as written). */
  time?: number;
  /** Decay stretch only. */
  decay?: number;
  /** Add a soft sub-octave under the lowest partial at this relative level. */
  sub?: number;
  /** Room mix 0..1. */
  room?: number;
  /** Detune of each partial's pair of voices in cents (0 = one clean voice per partial, panned). */
  det?: number;
};

/** No transpose since 3.0.0-rc.10: the recipes are fitted to sound like the console's own menu. */
export const HOUSE_TRANSPOSE = 1;

const P = (f: number, a: number, on: number, pk: number, d20: number, d40: number, ph?: number): Partial => ({ f, a, on, pk, d20, d40, ph });

export const RECIPES: Record<string, Recipe> = {
  // Moving the focus.
  nav: {
    peakDb: -14.5,
    room: 0,
    parts: [
      P(173.6, 0.155, 0, 28, 97, 192, 0.07), P(319.9, 0.056, 0, 6, 28, 485, 5.37),
      P(325.9, 0.094, 0, 6, 245, 456, 4.58), P(331.2, 0.125, 0, 6, 196, 64, 3.82),
      P(335.1, 0.105, 0, 6, 224, 384, 3.45), P(346.4, 0.63, 0, 6, 197, 612, 2.65), P(350.7, 1, 0, 9, 231, 438, 1.43),
      P(354.8, 0.896, 0, 6, 223, 699, 0.21), P(361.4, 0.36, 0, 6, 443, 481, 4.92),
      P(370.7, 0.105, 0, 6, 218, 468, 3.45), P(521.7, 0.181, 0, 34, 95, 139, 2.22),
      P(676.2, 0.102, 0, 51, 94, 325, 2.15), P(689.9, 0.234, 0, 24, 201, 537, 3.62),
      P(697.7, 0.507, 0, 59, 213, 265, 0.17), P(706.1, 0.282, 0, 23, 21, 416, 2.62),
      P(717.9, 0.083, 0, 15, 259, 339, 5.14),
    ],
  },
  // A pick.
  select: {
    peakDb: -3.5,
    room: 0,
    parts: [
      P(197.6, 0.067, 0, 159, 355, 96, 3.24), P(204.5, 0.134, 0, 174, 328, 657, 0.14),
      P(211.6, 0.24, 0, 212, 308, 939, 2.93), P(218.1, 0.711, 0, 85, 411, 821, 1.55),
      P(223.7, 0.901, 0, 235, 289, 771, 1.44), P(227.2, 0.491, 0, 135, 47, 768, 3.19),
      P(241.8, 0.1, 0, 12, 544, 922, 4.62), P(249.3, 0.12, 0, 91, 457, 825, 5.88),
      P(257.7, 0.572, 0, 9, 465, 912, 0.25), P(262, 0.612, 0, 11, 436, 1042, 4.15),
      P(268.3, 0.647, 0, 2, 48, 743, 2.06), P(270.7, 0.336, 0, 96, 459, 979, 5.54),
      P(277.9, 0.105, 0, 92, 407, 1017, 0.24), P(659.2, 1, 0, 76, 404, 808, 5.85),
      P(666.9, 0.261, 0, 86, 418, 881, 6.17), P(786.3, 0.912, 0, 92, 4, 793, 1.44),
    ],
  },
  // A switch: the pick, softer and shorter.
  toggle: {
    peakDb: -8.5,
    room: 0,
    decay: 0.6,
    parts: [] as Partial[],
  },
  // Back.
  back: {
    peakDb: -4.7,
    room: 0,
    parts: [
      P(42.9, 0.023, 0, 553, 317, 59, 3.1), P(48.9, 0.02, 0, 33, 443, 88, 0.13),
      P(56.4, 0.023, 0, 581, 322, 417, 3.37), P(60.9, 0.017, 0, 147, 629, 1154, 5.31),
      P(66.2, 0.018, 0, 154, 774, 1285, 5.75), P(82, 0.03, 0, 25, 73, 796, 2.39),
      P(89.9, 0.023, 0, 5, 936, 1197, 1.8), P(97.1, 0.03, 0, 265, 408, 797, 4.04),
      P(101.3, 0.023, 0, 206, 577, 983, 4.25), P(122.8, 0.031, 0, 262, 523, 811, 0.28),
      P(128, 0.054, 0, 315, 138, 755, 4.2), P(136.6, 0.065, 0, 279, 124, 753, 2.62),
      P(142.2, 0.082, 0, 249, 652, 672, 0.25), P(148.2, 0.177, 51, 285, 391, 783, 3.07),
      P(154.5, 0.985, 0, 176, 414, 998, 5.93), P(158.5, 1, 0, 283, 349, 849, 0.1),
      P(161.4, 0.245, 0, 263, 475, 683, 1.58), P(169.7, 0.106, 0, 84, 384, 768, 1.33),
      P(176.4, 0.11, 0, 91, 463, 1062, 2.58), P(182.3, 0.406, 0, 9, 478, 919, 4.81),
      P(190.1, 0.604, 0, 297, 481, 639, 1.83), P(196.9, 0.086, 0, 103, 509, 97, 1.27),
      P(462.8, 0.161, 0, 21, 838, 1047, 4.68), P(467.3, 0.832, 0, 103, 51, 956, 1.02),
      P(470, 0.275, 0, 19, 459, 1251, 5.01), P(550.8, 0.076, 0, 6, 548, 1095, 3.68),
      P(556.2, 0.974, 0, 107, 421, 841, 5.63), P(559.5, 0.16, 0, 7, 629, 1027, 3.06),
    ],
  },
  // Switching tab (LB / RB) and a pop-up question.
  tab: {
    peakDb: -13,
    room: 0,
    parts: [
      P(397.1, 0.075, 0, 6, 118, 599, 0.96), P(415.4, 1.000, 0, 53, 186, 703, 3.69), P(429.1, 0.116, 0, 6, 156, 588, 0.45),
      P(454.7, 0.016, 0, 6, 418, 673, 5.89), P(526.6, 0.007, 0, 63, 385, 698, 2.96), P(553.8, 0.016, 0, 139, 47, 545, 3.79),
      P(574.9, 0.012, 0, 131, 201, 349, 0.40), P(603.4, 0.068, 0, 127, 43, 450, 4.63), P(622.6, 0.447, 0, 160, 75, 505, 3.02),
      P(639.3, 0.053, 0, 119, 162, 272, 2.91), P(683.3, 0.009, 0, 182, 130, 669, 5.97), P(742.4, 0.009, 0, 175, 60, 662, 1.99),
      P(778.3, 0.005, 0, 144, 355, 930, 4.08), P(829.0, 0.023, 0, 56, 82, 669, 2.37), P(887.8, 0.012, 84, 155, 41, 563, 5.79),
      P(935.7, 0.085, 73, 229, 118, 576, 0.78), P(1245.1, 0.028, 90, 127, 151, 559, 0.19), P(1659.1, 0.089, 0, 80, 98, 117, 0.75),
      P(2489.1, 0.254, 86, 130, 45, 73, 1.50), P(4016.8, 0.011, 0, 161, 110, 514, 2.17),
    ],
  },
  // Play, and saying yes to a question.
  launch: {
    peakDb: -6,
    room: 0,
    parts: [
      P(39.7, 0.072, 0, 6, 84, 679, 4.70), P(44.7, 0.127, 0, 6, 43, 587, 4.72), P(50.8, 0.085, 0, 6, 72, 676, 4.79),
      P(59.2, 0.035, 0, 6, 450, 809, 4.70), P(66.9, 0.018, 0, 6, 760, 1030, 4.74), P(75.7, 0.103, 0, 6, 55, 659, 4.78),
      P(84.5, 0.034, 0, 6, 631, 764, 4.81), P(91.7, 0.028, 0, 6, 414, 795, 4.74), P(100.1, 0.097, 0, 6, 63, 613, 4.77),
      P(104.7, 0.101, 0, 6, 61, 559, 4.74), P(112.6, 0.134, 0, 7, 40, 543, 4.75), P(112.0, 0.030, 0, 6, 692, 756, 4.73),
      P(145.4, 0.128, 0, 7, 37, 507, 4.77), P(153.1, 0.024, 0, 6, 592, 814, 4.77), P(188.1, 0.044, 0, 6, 418, 790, 4.74),
      P(200.4, 0.047, 0, 6, 530, 1050, 4.66), P(207.3, 1.000, 0, 292, 333, 523, 0.38), P(212.7, 0.072, 0, 235, 492, 728, 4.17),
      P(221.4, 0.024, 0, 6, 645, 985, 4.78), P(253.3, 0.175, 1, 7, 10, 528, 4.80), P(276.8, 0.803, 37, 252, 232, 632, 5.83),
      P(285.4, 0.044, 0, 274, 479, 517, 4.67), P(305.6, 0.168, 0, 195, 329, 567, 4.12), P(312.7, 0.511, 0, 271, 60, 593, 0.10),
      P(352.7, 0.150, 1, 7, 10, 569, 4.84), P(366.0, 0.122, 0, 6, 44, 623, 4.88), P(400.7, 0.161, 39, 197, 65, 558, 5.93),
      P(414.7, 0.941, 0, 152, 239, 415, 3.81), P(438.3, 0.080, 0, 185, 44, 595, 3.79), P(538.2, 0.056, 0, 147, 377, 640, 2.75),
      P(554.1, 0.706, 0, 171, 436, 480, 5.38), P(579.4, 0.072, 0, 187, 46, 624, 5.17), P(621.5, 0.775, 0, 126, 247, 790, 3.91),
      P(636.1, 0.120, 0, 135, 42, 550, 5.69), P(849.2, 0.266, 0, 85, 340, 673, 0.03), P(929.7, 0.059, 0, 242, 459, 714, 4.41),
      P(1044.3, 0.169, 1, 7, 10, 601, 4.97), P(1104.1, 0.313, 0, 157, 131, 603, 5.09), P(1257.6, 0.167, 0, 110, 135, 699, 4.00),
      P(1672.5, 0.242, 1, 7, 10, 520, 4.77),
    ],
  },
  // Not possible, and saying no to a question.
  error: {
    peakDb: -4.4,
    room: 0,
    parts: [
      P(178, 0.087, 0, 283, 2, 556, 4.71), P(184.8, 0.513, 0, 317, 465, 602, 6.08),
      P(190.4, 0.052, 0, 6, 592, 1009, 0.37), P(203.8, 0.107, 0, 28, 305, 716, 2.92),
      P(206.7, 0.814, 0, 148, 645, 77, 5.54), P(271, 0.137, 0, 265, 438, 645, 6.27),
      P(275.7, 0.442, 0, 164, 58, 822, 5.66), P(279.7, 0.096, 0, 6, 917, 937, 0.74),
      P(365.6, 0.437, 0, 89, 33, 634, 5.41), P(369.4, 0.82, 0, 112, 314, 604, 2.02),
      P(372.4, 0.66, 0, 83, 41, 744, 5.47), P(379.9, 0.221, 0, 153, 112, 495, 5.51),
      P(411.5, 0.345, 0, 163, 301, 812, 4.62), P(413.8, 0.512, 0, 182, 29, 843, 1.88),
      P(418.3, 0.272, 0, 131, 312, 981, 3.59), P(424.8, 0.146, 0, 6, 348, 693, 5.32),
      P(543, 0.122, 0, 177, 236, 702, 1.42), P(546.3, 0.241, 0, 158, 26, 731, 4.39),
      P(551.8, 0.716, 0, 89, 574, 596, 5.19), P(556.4, 1, 0, 146, 276, 552, 0.86),
      P(564.8, 0.368, 0, 165, 242, 676, 4.5), P(568.7, 0.288, 0, 109, 26, 489, 0.74),
      P(620, 0.116, 0, 6, 615, 927, 5.78), P(624.9, 0.063, 0, 6, 674, 967, 5.64),
      P(743.9, 0.182, 0, 75, 308, 769, 0.21), P(831.8, 0.11, 0, 6, 576, 793, 4.91),
      P(835.1, 0.129, 0, 134, 319, 692, 2.88), P(1116, 0.153, 0, 123, 481, 499, 6.19),
    ],
  },
  // The Hub opening.
  qamOpen: {
    peakDb: -12.2,
    room: 0,
    parts: [
      P(40.5, 0.084, 0, 187, 392, 766, 0.8), P(53.8, 0.107, 0, 13, 465, 874, 5.22),
      P(67.5, 0.036, 0, 327, 317, 574, 0.13), P(74.7, 0.097, 0, 75, 58, 875, 4.67),
      P(84.4, 0.075, 0, 108, 429, 797, 1.54), P(105.3, 0.095, 0, 43, 483, 886, 1.67),
      P(147.8, 0.238, 0, 6, 694, 1113, 5), P(156.4, 0.645, 0, 467, 374, 503, 3.08),
      P(164.6, 0.24, 0, 9, 257, 94, 3.22), P(175.8, 0.093, 0, 92, 356, 694, 2.22),
      P(211.5, 0.052, 0, 171, 406, 726, 4.89), P(226.3, 0.12, 0, 87, 604, 851, 3.45),
      P(231.2, 0.452, 0, 209, 43, 853, 3.76), P(234.1, 0.445, 0, 468, 317, 544, 1.89),
      P(238.6, 0.051, 0, 121, 722, 1339, 3.32), P(309.2, 0.232, 0, 68, 536, 1017, 2.06),
      P(314.5, 0.168, 0, 6, 654, 1153, 5.1), P(319.6, 0.075, 0, 6, 457, 892, 4.1),
      P(338.8, 0.193, 0, 29, 508, 864, 4.17), P(349, 1, 0, 238, 346, 673, 0.39),
      P(352.6, 0.448, 0, 245, 376, 709, 0.13), P(357.9, 0.178, 0, 274, 338, 893, 3.92),
      P(367.9, 0.066, 0, 163, 355, 706, 1.72), P(413, 0.035, 0, 306, 261, 488, 4.75),
      P(422.7, 0.042, 0, 338, 133, 643, 6.17), P(433.9, 0.055, 0, 337, 116, 58, 5.69),
      P(440.6, 0.056, 0, 282, 274, 597, 0.37), P(445.3, 0.075, 0, 318, 124, 581, 4.84),
      P(452.4, 0.085, 0, 28, 254, 912, 4.88), P(459, 0.195, 0, 222, 474, 821, 0.57),
      P(465.6, 0.637, 0, 103, 615, 865, 1.26), P(468.7, 0.503, 0, 49, 569, 969, 5.19),
      P(474.5, 0.477, 0, 357, 121, 663, 5.38), P(479.9, 0.094, 0, 306, 179, 684, 2.22),
      P(491.9, 0.069, 0, 324, 86, 59, 6.25), P(625.7, 0.246, 0, 182, 287, 695, 3.37),
      P(680.5, 0.052, 0, 61, 436, 87, 2.48), P(690.5, 0.204, 0, 76, 395, 788, 5.04),
      P(696.6, 0.593, 0, 94, 351, 689, 0.86), P(699.9, 0.695, 0, 85, 303, 863, 4.45),
      P(710.1, 0.227, 0, 4, 435, 819, 5.04), P(712.9, 0.327, 0, 299, 182, 552, 1.31),
      P(717.2, 0.136, 0, 2, 39, 493, 1.01), P(778.3, 0.075, 0, 136, 371, 741, 4.34),
      P(921.7, 0.061, 0, 263, 344, 797, 3.17), P(925.9, 0.212, 0, 303, 282, 514, 1.57),
      P(934.1, 0.209, 0, 231, 308, 664, 0.13), P(939.1, 0.384, 0, 56, 376, 749, 4.36),
      P(946, 0.288, 0, 109, 358, 67, 5.07), P(952.6, 0.293, 0, 327, 164, 55, 5.43),
      P(1043.6, 0.053, 0, 271, 607, 645, 3.73), P(1406.2, 0.155, 0, 292, 245, 414, 0.66),
      P(1409.6, 0.08, 0, 283, 246, 712, 1.32), P(1876.6, 0.127, 0, 154, 366, 614, 5.27),
      P(1881.5, 0.169, 0, 133, 307, 61, 0.55), P(1885.1, 0.18, 0, 181, 179, 588, 3.18),
    ],
  },
  // The Hub closing.
  qamClose: {
    peakDb: -12.9,
    room: 0,
    parts: [
      P(133.2, 0.182, 0, 224, 6, 847, 0.4), P(139.6, 1, 0, 317, 522, 651, 1), P(143.8, 0.219, 0, 13, 652, 862, 3.57),
      P(201.8, 0.221, 0, 173, 592, 817, 2.97), P(206.8, 0.441, 0, 167, 462, 921, 1.68),
      P(211.1, 0.439, 0, 91, 461, 92, 3.07), P(267.9, 0.145, 0, 234, 298, 771, 4.02),
      P(273.5, 0.343, 0, 262, 501, 642, 1.86), P(277.7, 0.878, 0, 389, 212, 592, 0.56),
      P(282.6, 0.511, 0, 264, 18, 686, 4.77), P(349.4, 0.807, 12, 85, 143, 57, 5.78),
      P(411.1, 0.175, 0, 279, 574, 828, 2.87), P(413.2, 0.414, 0, 375, 38, 639, 5.24),
      P(418.2, 0.709, 0, 329, 531, 581, 2.92), P(424.9, 0.184, 0, 292, 128, 774, 4.73),
      P(467.4, 0.526, 0, 88, 469, 485, 3.33), P(549.3, 0.286, 0, 262, 312, 52, 5.01),
      P(558.1, 0.136, 0, 267, 367, 732, 2.05), P(565.2, 0.207, 0, 277, 381, 619, 2.28),
      P(620.6, 0.271, 0, 112, 351, 692, 2.16), P(625.8, 0.386, 0, 151, 211, 738, 3.92),
      P(821.9, 0.104, 0, 324, 309, 598, 0.5), P(826.9, 0.263, 0, 375, 96, 585, 3.53),
      P(835.6, 0.227, 0, 225, 299, 598, 2.53), P(848.3, 0.282, 62, 341, 189, 538, 3.33),
      P(1115.5, 0.342, 9, 284, 231, 423, 4.28), P(1258.8, 0.271, 45, 136, 331, 63, 1.26),
      P(1672.4, 0.122, 112, 325, 278, 538, 5.03),
    ],
  },
  // A notification or an achievement.
  notify: {
    peakDb: -13.8,
    room: 0,
    parts: [
      P(335.9, 0.032, 0, 6, 644, 863, 1.05), P(347.3, 0.163, 0, 6, 364, 726, 0.66),
      P(349.6, 0.699, 0, 101, 402, 664, 5.42), P(351.6, 0.078, 0, 6, 305, 1013, 3.77),
      P(469, 0.037, 0, 48, 641, 657, 1.43), P(487.3, 0.108, 0, 103, 81, 555, 3.99),
      P(504.2, 0.076, 0, 32, 334, 814, 1.91), P(509.3, 0.133, 0, 19, 392, 544, 5.37),
      P(514, 0.174, 0, 33, 287, 572, 2.84), P(520.1, 0.425, 0, 73, 246, 788, 5.63),
      P(523.9, 1, 0, 176, 352, 555, 2.35), P(527.7, 0.303, 0, 37, 377, 755, 5.35),
      P(533.9, 0.107, 0, 39, 371, 734, 1.9), P(563.7, 0.123, 44, 91, 39, 528, 5.52),
      P(706.6, 0.04, 0, 6, 441, 821, 1.07), P(755.3, 0.009, 0, 333, 291, 654, 4.88),
      P(761.5, 0.01, 0, 318, 349, 686, 5.76), P(772, 0.031, 0, 15, 371, 741, 5.87),
      P(781, 0.173, 0, 176, 273, 806, 3.02), P(785.5, 0.421, 0, 236, 293, 585, 3.72),
      P(796.6, 0.04, 0, 87, 566, 837, 2.09), P(804.9, 0.053, 0, 119, 264, 786, 2.84),
      P(1039.2, 0.031, 0, 6, 457, 902, 0.69), P(1045.4, 0.195, 0, 6, 752, 79, 5.52),
      P(1049.2, 0.659, 0, 103, 481, 637, 3.21), P(1053.8, 0.087, 0, 6, 433, 935, 0.84),
      P(1064.5, 0.044, 0, 6, 414, 787, 5.23), P(4194.4, 0.029, 0, 142, 346, 579, 6.15),
    ],
  },
};

// Big Picture opening and closing use the Hub's sounds, a little lower.
RECIPES.toggle.parts = RECIPES.select.parts;
RECIPES.enter = { ...RECIPES.qamOpen, peakDb: RECIPES.qamOpen.peakDb - 2 };
RECIPES.exit = { ...RECIPES.qamClose, peakDb: RECIPES.qamClose.peakDb - 2 };

/** Two-slope decay that falls 20 dB after d20 seconds and 40 dB after d40. */
function decayShape(d20: number, d40: number): { w: number; t1: number; t2: number } {
  const LN10 = Math.log(10);
  d20 = Math.max(0.01, d20);
  d40 = Math.max(d20 * 1.15, d40);
  // A single exponential reaching -20 at d20 reaches -40 at 2*d20; a longer d40 needs a tail.
  if (d40 <= 2 * d20) return { w: 0, t1: d40 / (2 * LN10), t2: 1 };
  const t2 = (d40 - d20) / LN10;
  const w = Math.min(0.12, 0.01 * Math.exp(d40 / t2));
  // Solve (1-w)·e^(-d20/t1) + w·e^(-d20/t2) = 0.1 for t1.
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
  return Math.min(3.5, end + 0.12 + (r.room ?? 0) * 0.5);
}

/** Renders a recipe into a stereo pair of buffers (already sized; see recipeSeconds) at sample rate sr. */
export function renderRecipe(r: Recipe, L: Float32Array, R: Float32Array, sr: number): void {
  const ts = r.time ?? 1;
  const ds = r.decay ?? 1;
  const pitch = HOUSE_TRANSPOSE * (r.pitch ?? 1);
  const parts = [...r.parts];
  if (r.sub) {
    const low = parts.reduce((m, p) => (p.f < m.f ? p : m), parts[0]);
    parts.push({ ...low, f: low.f / 2, a: low.a * r.sub, pk: low.pk * 1.3 });
  }
  const n = L.length;
  const phase = (idx: number) => (idx * 1.7) % (2 * Math.PI);
  parts.forEach((p, idx) => {
    const f = p.f * pitch;
    const on = (p.on * ts) / 1000;
    const pk = Math.max(on + 0.006, (p.pk * ts) / 1000);
    const { w, t1, t2 } = decayShape((p.d20 * ts * ds) / 1000, (p.d40 * ts * ds) / 1000);
    const spread = 0.18 + 0.1 * ((idx % 3) - 1);
    const pan = idx % 2 === 0 ? -spread : spread;
    const det = Math.pow(2, (r.det ?? 0) / 1200);
    const fa = f * det;
    const fb = f / det;
    // equal-power pans of the two voices of the pair, mirrored
    const angA = ((pan + 1) * Math.PI) / 4;
    const angB = ((-pan * 0.6 + 1) * Math.PI) / 4;
    const s0 = Math.floor(on * sr);
    const sPk = Math.min(n, Math.max(s0, Math.ceil(pk * sr)));
    // Same start phase on both voices: with no detune the pair is one clean sine (as fitted). The sines run as rotating
    // vectors and the decay as two multiplied exponentials, so a long chord renders in a few ms (no sin / exp per sample).
    const ph0 = p.ph ?? phase(idx);
    const ph1 = ph0 + (2 * Math.PI * fa * s0) / sr;
    const ph2 = ph0 + (2 * Math.PI * fb * s0) / sr;
    let sa = Math.sin(ph1), ca = Math.cos(ph1);
    let sb = Math.sin(ph2), cb = Math.cos(ph2);
    const dA = (2 * Math.PI * fa) / sr;
    const dB = (2 * Math.PI * fb) / sr;
    const cdA = Math.cos(dA), sdA = Math.sin(dA), cdB = Math.cos(dB), sdB = Math.sin(dB);
    const amp = p.a * 0.5;
    const lA = Math.cos(angA) * amp, rA = Math.sin(angA) * amp, lB = Math.cos(angB) * amp, rB = Math.sin(angB) * amp;
    const rise = Math.max(1, (pk - on) * sr);
    const k1 = Math.exp(-1 / (t1 * sr));
    const k2 = Math.exp(-1 / (t2 * sr));
    let e1 = 1 - w;
    let e2 = w;
    for (let i = s0; i < n; i++) {
      let env: number;
      if (i < sPk) env = rcos((i - s0) / rise);
      else {
        env = e1 + e2;
        e1 *= k1;
        e2 *= k2;
        if (env < 1e-4) break;
      }
      const va = sa * env;
      const vb = sb * env;
      L[i] += va * lA + vb * lB;
      R[i] += va * rA + vb * rB;
      const na = sa * cdA + ca * sdA;
      ca = ca * cdA - sa * sdA;
      sa = na;
      const nb = sb * cdB + cb * sdB;
      cb = cb * cdB - sb * sdB;
      sb = nb;
    }
  });
  room(L, R, sr, r.room ?? 0.2);
  normalize(L, R, r.peakDb);
}

/** A small, dark room: a few low-passed feedback combs per side plus two early reflections. */
function room(L: Float32Array, R: Float32Array, sr: number, mix: number): void {
  if (mix <= 0) return;
  const n = L.length;
  const make = (ms: number[]) => ms.map((m) => ({ buf: new Float32Array(Math.max(1, Math.round((m * sr) / 1000))), i: 0, lp: 0 }));
  const cl = make([29.7, 37.1, 41.1, 43.7]);
  const cr = make([30.9, 35.3, 40.3, 44.9]);
  const g = 0.72;
  const damp = 0.42;
  const e1 = Math.round(0.011 * sr);
  const e2 = Math.round(0.017 * sr);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (L[i] + R[i]) * 0.5;
    let sl = 0;
    for (const c of cl) {
      const y = c.buf[c.i];
      c.lp = y * (1 - damp) + c.lp * damp;
      c.buf[c.i] = x + c.lp * g;
      c.i = (c.i + 1) % c.buf.length;
      sl += y;
    }
    let sr2 = 0;
    for (const c of cr) {
      const y = c.buf[c.i];
      c.lp = y * (1 - damp) + c.lp * damp;
      c.buf[c.i] = x + c.lp * g;
      c.i = (c.i + 1) % c.buf.length;
      sr2 += y;
    }
    outL[i] = sl * 0.18 + (i >= e1 ? R[i - e1] * 0.25 : 0);
    outR[i] = sr2 * 0.18 + (i >= e2 ? L[i - e2] * 0.25 : 0);
  }
  for (let i = 0; i < n; i++) {
    L[i] += outL[i] * mix;
    R[i] += outR[i] * mix;
  }
}

function normalize(L: Float32Array, R: Float32Array, peakDb: number): void {
  let m = 0;
  for (let i = 0; i < L.length; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  if (m <= 0) return;
  const k = Math.pow(10, peakDb / 20) / m;
  const fade = Math.min(L.length, 900);
  for (let i = 0; i < L.length; i++) {
    const f = i >= L.length - fade ? (L.length - i) / fade : 1;
    L[i] *= k * f;
    R[i] *= k * f;
  }
}
