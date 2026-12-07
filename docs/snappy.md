# Snappy: responsiveness rules and gate

Hybrid Launcher must feel immediate. Returning to a page never rebuilds it from scratch, and new content arrives without freezing frame pacing. This file records the 3.0 rules, how responsiveness is measured, and the regression gate.

## The rules

1. **A return never rebuilds.** Top-level Desktop routes (`Library`, `Downloads`, `ModsHub`, `Hardware`, `Profile`, `Settings`, `Game`) stay mounted in `App.tsx` (`made` set) once visited; switching routes toggles visibility and preserves scroll position.
2. **Feeds push only what changed.** `WebFeeds` (`WebBridge.cs`) coalesces bursts of backend state changes off the UI thread and skips redundant JSON pushes. Volatile settings (last opened route/game, window bounds, seen-notification flags) live in `SettingsKeys.Volatile` and never trigger unnecessary reloads.
3. **Heavy optional UI loads on demand.** Large optional modules (such as HLS video streaming and parked/secondary views) should not block initial startup parsing. Long lists use `VirtualGrid` or incremental reveal rather than dumping thousands of DOM nodes in a single frame.
4. **No file, network, process, or parsing work on the UI thread.** Read files, query processes, and parse JSON/INI/manifests inside `Task.Run` or after `ConfigureAwait(false)` in `HybridLauncher.Core` and `*Feed.cs`. Cache file-derived results by size and last-write timestamp. Take one process snapshot per check, never one per exe.
5. **GPU-friendly media and compositing.** Animated covers and banners stream directly from `https://hl.covers/` as hardware-decoded `.webm` rather than CPU-decoded animated WebP/GIF. Avoid stacking per-frame `backdrop-filter` over live video. Pause or release media when hidden (`hl-media-stop`, tray hide, game launch).
6. **Every slow spot gets measured.** Wrap costly C# UI-thread work in `UiPerf.Scope("Class.What")` and measure page transitions inside the real WebView2 build with `MainWindow.Snappy.cs` + `window.hlTest.time`.

## How it is measured

Run the snappy benchmark against a published build with no mouse or keyboard input on a throw-away copy of data in `%TEMP%\hl-perf` (never touching `%LOCALAPPDATA%\HybridLauncher`).

`MainWindow.Snappy.cs` drives actions via `window.hlTest.time` (`src/HybridLauncher.Web/src/test.ts`), measuring time to first painted DOM frame and watching the next 1.5 s of frames for missed frames, jank, and longest JS main-thread task (`busy`).

### Budgets (`MainWindow.Snappy.cs`)

| Kind | What it measures | First frame budget | Jank budget |
| --- | --- | --- | --- |
| `web-page` | First visit to Library, Downloads, My PC, Settings | 150 ms | 200 ms |
| `web-return` | Returning to visited top-level pages | 100 ms | 150 ms |
| `web-game` | First visit to six game pages | 250 ms | 350 ms |
| `web-gameback` | Returning to visited game pages | 120 ms | 200 ms |
| `web-tab` | Switching across every tab of a game page | 150 ms | 200 ms |
| `web-bp` | Opening Big Picture, switching sections (`RB`), and leaving | 200 ms | 300 ms |

Frame budget follows the active display refresh rate (e.g., 6 ms at 165 Hz, 16.7 ms at 60 Hz).

## The gate

`-Gate` compares each kind's median first-frame and jank against the latest `web-*` entry in [perf-history.md](perf-history.md). A regression worse by more than 25% and exceeding noise thresholds (15 ms first frame, 40 ms jank) exits with code 2 and fails `check-release.ps1` (which re-measures once to rule out background noise). Regressions are fixed before shipping.

## Reference baseline (3.0.0-rc.9, 165 Hz display)

- `web-page`: first frame median 21 ms, jank median 42 ms
- `web-return`: first frame median 21 ms, jank median 14 ms
- `web-game`: first frame median 14 ms, jank median 22 ms
- `web-gameback`: first frame median 21 ms, jank median 16 ms
- `web-tab`: first frame median 16 ms, jank median 5 ms
- `web-bp`: first frame median 57 ms, jank median 19 ms
- Verdict: **PASS (0 of 46 over budget)**; C# app memory 138 MB private.
