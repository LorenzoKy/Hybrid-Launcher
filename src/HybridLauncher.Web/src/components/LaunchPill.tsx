// The Library's launch pill (Controls/LaunchChip.cs), drawn from the live state: Play, Starting…, Playing (Stop under the
// pointer), Closing…, Updating / Installing with the download filling it, or Install for a game owned but not installed.
// A click runs the app's own LaunchChip.ClickAsync ("library.launch"), so it asks before closing a game, opens Downloads
// during a download and starts an install, as the XAML pill does.
import { useState } from "react";
import { fire, useStore } from "../bridge";
import { downloadPath, Path16, playPath, stopPath } from "../icons";
import { t } from "../strings";
import { fs } from "../scale";

type Mode = "play" | "starting" | "running" | "stopping" | "updating" | "installing" | "install";

function rgb(css: string): [number, number, number] {
  const m = css.match(/[\d.]+/g)?.map(Number) ?? [];
  if (css.startsWith("#")) {
    const h = css.slice(1);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0];
}

export const mix = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

const css = (c: [number, number, number]) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

/** White or near-black ink, matching Helpers.Contrast (WCAG relative luminance > 0.30). */
const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const ink = (c: [number, number, number]) =>
  0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]) > 0.3 ? "#121216" : "#fff";

const BLUE: [number, number, number] = [0x2f, 0x8c, 0xf0];
const BLACK: [number, number, number] = [0, 0, 0];
const WHITE: [number, number, number] = [255, 255, 255];

export function LaunchPill({ id, size = 42, owned = false, installing = false }: { id: string; size?: number; owned?: boolean; installing?: boolean }) {
  const session = useStore((s) => s.live.sessions[id]);
  const job = useStore((s) => s.live.jobs[id]);
  const playColour = useStore((s) => s.theme?.play ?? "rgb(120,60,230)");
  const [over, setOver] = useState(false);

  let mode: Mode =
    session === "starting" ? "starting" : session === "running" ? "running" : session === "stopping" ? "stopping"
    : job ? (job.installing || installing ? "installing" : "updating")
    : owned ? "install"
    : installing ? "installing" : "play";

  const play = rgb(playColour);
  const stop: [number, number, number] = [255 - play[0], 255 - play[1], 255 - play[2]];
  const base = mode === "running" ? stop : mode === "stopping" ? mix(stop, BLACK, 0.18)
    : mode === "updating" || mode === "installing" ? mix(BLUE, BLACK, 0.35) : play;
  const face = over && mode !== "stopping" ? mix(base, WHITE, 0.14) : base;
  const color = ink(mode === "updating" || mode === "installing" ? BLUE : base);

  const height = Math.round(size);
  const font = Math.round(Math.min(15, Math.max(12, height * 0.36)));
  const iconSize = Math.round(font * 0.95);
  const radius = Math.round(Math.min(10, height * 0.26));
  const pct = job?.known ? ` ${Math.round(job.fraction * 100)}%` : "";
  const stopHint = mode === "running" && over;
  const word =
    mode === "starting" ? t("starting")
    : mode === "running" ? (stopHint ? t("stop") : t("playing"))
    : mode === "stopping" ? t("closing")
    : mode === "updating" ? (job?.state === "paused" ? t("paused") : t("updating")) + pct
    : mode === "installing" ? (job?.state === "paused" ? t("paused") : t("installing")) + pct
    : mode === "install" ? t("install")
    : t("play");
  const busy = mode === "starting" || mode === "stopping";
  const dot = mode === "running" && !stopHint;
  const path = mode === "running" || mode === "stopping" ? stopPath : mode === "updating" || mode === "installing" || mode === "install" ? downloadPath : playPath;
  const tip = mode === "running" ? t("stop") : mode === "updating" || mode === "installing" ? t("openDownloads") : word;

  return (
    <button
      className="launch-pill"
      title={tip}
      style={{
        height, minWidth: Math.round(height * 2.6), borderRadius: radius, background: css(face), color,
        fontSize: fs(font), opacity: busy ? 0.82 : 1, padding: `0 ${Math.round(height * 0.5)}px 0 ${Math.round(height * 0.42)}px`,
      }}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      onClick={(e) => {
        e.stopPropagation();
        if (mode !== "stopping") fire("library.launch", { id });
      }}
    >
      {(mode === "updating" || mode === "installing") && <span className="fill" style={{ width: `${(job?.fraction ?? 0) * 100}%` }} />}
      <span className="lp-face" style={{ gap: Math.round(font * 0.55) }}>
        {busy ? (
          <span className="ring" style={{ width: iconSize + 2, height: iconSize + 2 }} />
        ) : dot ? (
          <span className="live-dot" />
        ) : (
          <Path16 d={path} size={path === stopPath ? Math.round(iconSize * 0.84) : iconSize} style={{ marginLeft: path === playPath ? Math.round(iconSize * 0.12) : 0 }} />
        )}
        <span style={{ letterSpacing: "0.01em" }}>{word}</span>
      </span>
    </button>
  );
}
