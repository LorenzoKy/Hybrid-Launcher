import { createRoot } from "react-dom/client";
import { App } from "./App";
import { callWithFiles, connect, fire } from "./bridge";
import "./test";
import { watchStalls } from "./timing";
import "./styles.css";
import "./game.css";
import "./dash.css";

// The achievement pop-up's page (Web/OverlayHost) is the same build with ?popup=1: only the toast, on a see-through page.
const popup = new URLSearchParams(location.search).has("popup");
if (popup) {
  document.documentElement.classList.add("popup-page");
  import("./popup").then(({ PopupApp }) =>
    createRoot(document.getElementById("root")!).render(<PopupApp />));
} else {
  createRoot(document.getElementById("root")!).render(<App />);
  connect();
  watchStalls();
}

// The browser's own keys that make no sense in an app page (reload, find, print, zoom) do nothing; the app's own shortcuts:
// Alt+Left / Alt+Right walk the page history, Ctrl+F puts the cursor in the game list's search (Settings: its own search).
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault();
    fire(e.key === "ArrowLeft" ? "shell.back" : "shell.forward");
    return;
  }
  const focusSearch = () => {
    const own = document.querySelector<HTMLInputElement>(".page:not(.hidden) .settings-search input, .page:not(.hidden) input[data-search]");
    if (own) {
      own.focus();
      own.select();
    } else {
      window.dispatchEvent(new CustomEvent("hl-focus-sidebar-search"));
    }
  };
  if ((e.ctrlKey || e.metaKey) && k === "f") {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector(".bp-root")) {
    const el = e.target as HTMLElement | null;
    const editable = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    if (!editable) {
      e.preventDefault();
      focusSearch();
      return;
    }
  }
  if (e.key === "Escape") {
    const el = e.target as HTMLElement | null;
    if (el instanceof HTMLInputElement && el.matches(".settings-search input, input[data-search], .sidebar input")) {
      el.blur();
    }
  }
  if (e.key === "F5" || (e.ctrlKey && ["r", "p", "g", "+", "-", "=", "0"].includes(k))) e.preventDefault();
});

// The mouse's back and forward buttons walk the page history, as in a browser.
window.addEventListener("mouseup", (e) => {
  if (e.button === 3 || e.button === 4) {
    e.preventDefault();
    fire(e.button === 3 ? "shell.back" : "shell.forward");
  }
});
window.addEventListener("mousedown", (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });

// Files dropped anywhere a page does not take them itself: a game's .exe is added as a game, a folder as a games folder.
window.addEventListener("dragover", (e) => {
  if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "link";
});
window.addEventListener("drop", (e) => {
  if (e.defaultPrevented || !e.dataTransfer?.files.length) return;
  e.preventDefault();
  callWithFiles("shell.drop", {}, e.dataTransfer.files).catch(() => {});
});
