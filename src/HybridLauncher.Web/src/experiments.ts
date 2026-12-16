// Non-final UI concept switches: flip any boolean to false (or set ?classic=1 / localStorage hl.exp.<key>=0) for instant revert.
export const EXPERIMENTS = {
  /** Compact inline bell toggle pill in OptiScaler's version row instead of a full-width card row. */
  optiCompactNotify: true,
} as const;

export type ExperimentKey = keyof typeof EXPERIMENTS;

export function isExperimentEnabled(key: ExperimentKey): boolean {
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get("classic") === "1") return false;
    const v = q.get(key) ?? window.localStorage.getItem(`hl.exp.${key}`);
    if (v === "0" || v === "false") return false;
    if (v === "1" || v === "true") return true;
  } catch {
    // Ignore storage/URL access errors in restricted contexts.
  }
  return EXPERIMENTS[key];
}
