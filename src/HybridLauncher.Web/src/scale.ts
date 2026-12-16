// The pages' scale, matched to the XAML pages.
//
// WebView2 applies Windows' text size (Settings → Accessibility → Text size) as a zoom of the whole page: at 130 % every
// box, icon and gap was 1.3 times what the XAML pages draw, so the web pages looked zoomed in. WinUI scales text only, and
// big text less than small text (measured on the XAML pages at 130 %: 12-15 px text x1.3, 26 px x1.14, 32 px x1.1;
// FontIcon glyphs grow the same way, Path icons not at all). So the page is zoomed back to the window's own scale (CSS zoom on the root) times the app's
// Interface size, and text alone grows with the text size, through font sizes written with fs() / the --tsx variable.
//
// Coordinates: with a zoom on the root, getBoundingClientRect, clientX/Y and innerWidth are in the viewport's pixels, while
// style lengths, offsetWidth and scrollTop are in the page's own (authored) pixels. toPage() turns the first into the
// second; toHost() turns a viewport point into the browser element's coordinates, which the app's menus are placed in.

export interface Scale {
  /** The window's display scale (XamlRoot.RasterizationScale). */
  raster: number;
  /** Interface size (Settings → Appearance), 1 = 100 %. */
  ui: number;
  /** Windows' text size, 1 = 100 %. */
  text: number;
}

let current: Scale | null = null;
let zoom = 1;
let hostRatio = 1;
const listeners = new Set<() => void>();

/** How much text of this size grows with the text size, as WinUI does it (1 = fully, small text). */
export function textGrowth(px: number): number {
  return Math.min(1, Math.pow(16.7 / px, 1.7));
}

/** A font size in px that follows Windows' text size as the XAML pages' text does. */
export function fs(px: number): string {
  const g = textGrowth(px);
  return `calc(${px}px * (1 + var(--tsx, 0) * ${g.toFixed(3)}))`;
}

/** The root's zoom now (authored px → viewport px). */
export function pageZoom(): number {
  return zoom;
}

/** A length or point measured in viewport pixels (getBoundingClientRect, clientX, innerWidth) in the page's own pixels. */
export function toPage(v: number): number {
  return v / zoom;
}

/** A point in viewport pixels in the browser element's coordinates (the app's menus and lists open there). */
export function toHost(v: number): number {
  return v * hostRatio;
}

/** The page's width in its own pixels (what the window's width is to the XAML layout). */
export function pageWidth(): number {
  return window.innerWidth / zoom;
}

export function onScaleChange(run: () => void): () => void {
  listeners.add(run);
  return () => listeners.delete(run);
}

function apply() {
  const s = current ?? { raster: window.devicePixelRatio, ui: 1, text: 1 };
  const dpr = window.devicePixelRatio || 1;
  zoom = (s.raster * s.ui) / dpr;
  // Not a visible change below a hundredth: no zoom at all keeps text on the device's pixel grid.
  if (Math.abs(zoom - 1) < 0.005) zoom = 1;
  hostRatio = dpr / s.raster;
  const root = document.documentElement;
  root.style.zoom = zoom === 1 ? "" : String(zoom);
  root.style.setProperty("--page-zoom", String(zoom));
  root.style.setProperty("--tsx", String(Math.max(0, s.text - 1)));
  // One device pixel in the page's own pixels: moves written in it land on whole pixels at any scale (crisp text).
  root.style.setProperty("--dev", `${1 / ((window.devicePixelRatio || 1) * zoom)}px`);
  for (const run of listeners) run();
}

let watching: MediaQueryList | null = null;

/** The device pixel ratio changes with the monitor (and with the text size): the zoom is worked out again. */
function watchRatio() {
  watching?.removeEventListener("change", onRatio);
  watching = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  watching.addEventListener("change", onRatio);
}

function onRatio() {
  apply();
  watchRatio();
}

export function setScale(s: Scale | null | undefined) {
  if (s) current = { raster: s.raster || 1, ui: s.ui || 1, text: s.text || 1 };
  apply();
  if (!watching) watchRatio();
}

/** The size of an authored pixel in device pixels (the window's scale times the page zoom). */
function devicePerPx(): number {
  return (window.devicePixelRatio || 1) * zoom;
}

/** A length in authored px, moved to the nearest whole device pixel: small boxes and text drawn at a fraction of a pixel go soft. */
export function snap(px: number): number {
  const k = devicePerPx();
  return Math.max(1 / k, Math.round(px * k) / k);
}

/** A font size that follows Windows' text size (as fs does) and lands on whole device pixels, for tags and chips that must stay crisp. */
export function fsSnap(px: number): number {
  const tsx = parseFloat(document.documentElement.style.getPropertyValue("--tsx")) || 0;
  return snap(px * (1 + tsx * textGrowth(px)));
}
