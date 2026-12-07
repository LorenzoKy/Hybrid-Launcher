import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call } from "../bridge";
import { Glyph } from "../icons";
import { tx } from "../strings";
import { playBpSound } from "./bpAudio";
import { bpFocusElement, bpScrollElementIntoView, padActions } from "./bpPad";
import { PadGlyph, PadPrompt, type PadLayout } from "./GamepadGlyphs";

interface PickerShortcut {
  name: string;
  path: string;
  kind: "shortcut";
}

interface PickerDrive {
  name: string;
  label: string;
  letter: string;
  path: string;
  detail: string;
  kind: "drive";
}

interface PickerEntry {
  name: string;
  path: string;
  kind: "dir" | "exe";
}

interface PickerRootsResponse {
  shortcuts: PickerShortcut[];
  drives: PickerDrive[];
}

interface PickerListResponse {
  path: string;
  parent: string | null;
  entries: PickerEntry[];
  error: string | null;
}

interface AddGameResponse {
  ok: boolean;
  cancelled?: boolean;
  id?: string;
  title?: string;
  path?: string;
  error?: string;
}

export interface BpAddGamePickerProps {
  open: boolean;
  padLayout: PadLayout;
  backRef: React.MutableRefObject<(() => void) | null>;
  pageRef: React.MutableRefObject<((dir: -1 | 1) => void) | null>;
  onClose: () => void;
  onAdded: (id: string, title: string) => void;
}

export function BpAddGamePicker({
  open,
  padLayout,
  backRef,
  pageRef,
  onClose,
  onAdded,
}: BpAddGamePickerProps) {
  const [currentPath, setCurrentPath] = useState<string | null>(null);
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [shortcuts, setShortcuts] = useState<PickerShortcut[]>([]);
  const [drives, setDrives] = useState<PickerDrive[]>([]);
  const [entries, setEntries] = useState<PickerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const restorePathRef = useRef<string | null>(null);
  const reqSeqRef = useRef(0);

  const loadRoots = useCallback(() => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setCurrentPath(null);
    setParentPath(null);
    setEntries([]);
    setDirError(null);
    setStatusError(null);
    call<PickerRootsResponse>("bp.picker.roots")
      .then((res) => {
        if (reqSeqRef.current !== seq) return;
        setShortcuts(res?.shortcuts ?? []);
        setDrives(res?.drives ?? []);
      })
      .catch(() => {
        if (reqSeqRef.current !== seq) return;
        setShortcuts([]);
        setDrives([]);
        setDirError(tx("Could not read drives on this PC."));
      })
      .finally(() => {
        if (reqSeqRef.current === seq) setLoading(false);
      });
  }, []);

  const loadDir = useCallback((path: string) => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setCurrentPath(path);
    setDirError(null);
    setStatusError(null);
    call<PickerListResponse>("bp.picker.list", { path })
      .then((res) => {
        if (reqSeqRef.current !== seq) return;
        setCurrentPath(res?.path || path);
        setParentPath(res?.parent ?? null);
        setEntries(res?.entries ?? []);
        setDirError(res?.error ?? null);
      })
      .catch(() => {
        if (reqSeqRef.current !== seq) return;
        setEntries([]);
        setDirError(tx("This folder cannot be read."));
      })
      .finally(() => {
        if (reqSeqRef.current === seq) setLoading(false);
      });
  }, []);

  // Load roots fresh whenever the overlay opens
  useEffect(() => {
    if (!open) return;
    restorePathRef.current = null;
    setBusy(false);
    loadRoots();
  }, [open, loadRoots]);

  const handleGoUp = useCallback(() => {
    if (busy) return;
    if (currentPath === null) {
      onClose();
      return;
    }
    restorePathRef.current = currentPath;
    if (parentPath) {
      loadDir(parentPath);
    } else {
      loadRoots();
    }
  }, [busy, currentPath, parentPath, onClose, loadDir, loadRoots]);

  const handlePage = useCallback((dir: -1 | 1) => {
    const list = listRef.current;
    if (!list) return;
    const rows = Array.from(list.querySelectorAll<HTMLElement>("button.bp-picker-row:not([disabled])"));
    if (rows.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const curIdx = active ? rows.indexOf(active) : -1;
    const baseIdx = curIdx >= 0 ? curIdx : 0;
    const step = Math.max(4, Math.min(10, Math.floor(list.clientHeight / 58) - 1));
    const nextIdx = Math.max(0, Math.min(rows.length - 1, baseIdx + dir * step));
    const target = rows[nextIdx];
    if (!target) return;
    if (nextIdx !== curIdx) {
      playBpSound("nav");
      bpFocusElement(target);
    } else {
      bpScrollElementIntoView(target);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      backRef.current = null;
      pageRef.current = null;
      return;
    }
    backRef.current = handleGoUp;
    pageRef.current = handlePage;
    return () => {
      backRef.current = null;
      pageRef.current = null;
    };
  }, [open, backRef, pageRef, handleGoUp, handlePage]);

  // Move focus cleanly into the picker list whenever a directory/root finishes loading
  useEffect(() => {
    if (!open || loading) return;
    const raf = requestAnimationFrame(() => {
      const list = listRef.current;
      const modal = modalRef.current;
      if (!list || !modal) return;
      const keepPad = document.body.classList.contains("pad-focus");
      let target: HTMLElement | null = null;
      const wantedPath = restorePathRef.current;
      restorePathRef.current = null;
      if (wantedPath) {
        const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-picker-path]"));
        const norm = wantedPath.toLowerCase();
        target = rows.find((el) => (el.dataset.pickerPath ?? "").toLowerCase() === norm) ?? null;
      }
      if (!target) {
        target =
          list.querySelector<HTMLElement>("button.bp-picker-row:not([disabled])")
          ?? modal.querySelector<HTMLElement>("button:not([disabled])");
      }
      if (target) bpFocusElement(target, "auto", keepPad);
    });
    return () => cancelAnimationFrame(raf);
  }, [open, loading, currentPath, shortcuts.length, drives.length, entries.length]);

  const handlePickExe = async (path: string) => {
    if (busy) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await call<AddGameResponse>("bp.picker.addGame", { path });
      if (res?.ok && res.id) {
        playBpSound("select");
        onAdded(res.id, res.title ?? "");
      } else {
        setStatusError(res?.error || tx("Could not add the game."));
      }
    } catch {
      setStatusError(tx("Could not add the game."));
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseNative = async () => {
    if (busy) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await call<AddGameResponse>("bp.picker.browseNative");
      if (res?.ok && !res.cancelled && res.id) {
        playBpSound("select");
        onAdded(res.id, res.title ?? "");
      } else if (res && !res.ok && res.error) {
        setStatusError(res.error);
      }
    } catch {
      setStatusError(tx("Could not open the Windows file dialog."));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const atRoot = currentPath === null;
  const dirs = entries.filter((e) => e.kind === "dir");
  const exes = entries.filter((e) => e.kind === "exe");

  return createPortal(
    <div
      className="bp-modal-backdrop bp-picker-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tx("Add Game")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div ref={modalRef} className="bp-modal bp-picker-modal">
        <div className="bp-picker-head">
          <div className="bp-picker-head-copy">
            <h2 className="bp-picker-title">{tx("Add Game")}</h2>
            <div className="bp-picker-path ellipsis" title={currentPath ?? tx("Select a drive or folder")}>
              {atRoot ? tx("Select a drive or folder") : currentPath}
            </div>
          </div>
          <div className="bp-picker-head-meta">
            {!atRoot && !loading && (
              <span className="bp-picker-count">
                {dirs.length > 0 || exes.length > 0
                  ? `${dirs.length} ${dirs.length === 1 ? tx("folder") : tx("folders")} · ${exes.length} .exe`
                  : tx("Empty")}
              </span>
            )}
          </div>
        </div>

        {statusError && (
          <div className="bp-picker-banner" role="alert">
            <Glyph code="E783" size={16} />
            <span>{statusError}</span>
          </div>
        )}

        <div
          ref={listRef}
          className="bp-picker-list"
          data-bp-zone="picker-list"
          role="listbox"
          aria-label={atRoot ? tx("Drives and folders") : currentPath ?? tx("Files")}
        >
          {loading ? (
            <div className="bp-picker-state">
              <div className="spinner" />
              <span>{tx("Reading folder…")}</span>
            </div>
          ) : atRoot ? (
            <>
              {shortcuts.length > 0 && (
                <div className="bp-picker-group">
                  <div className="bp-picker-sec">{tx("Quick folders")}</div>
                  {shortcuts.map((sc) => (
                    <button
                      key={sc.path}
                      type="button"
                      className="bp-picker-row"
                      data-picker-path={sc.path}
                      disabled={busy}
                      ref={padActions({ a: tx("Open") })}
                      onClick={() => {
                        playBpSound("select");
                        loadDir(sc.path);
                      }}
                    >
                      <span className="bp-picker-ic"><Glyph code="E8B7" size={20} /></span>
                      <span className="bp-picker-copy">
                        <span className="bp-picker-name ellipsis">{sc.name}</span>
                        <span className="bp-picker-sub ellipsis">{sc.path}</span>
                      </span>
                      <span className="bp-picker-chevron"><Glyph code="E76C" size={14} /></span>
                    </button>
                  ))}
                </div>
              )}

              <div className="bp-picker-group">
                <div className="bp-picker-sec">{tx("Drives")}</div>
                {drives.length > 0 ? (
                  drives.map((d) => (
                    <button
                      key={d.path}
                      type="button"
                      className="bp-picker-row"
                      data-picker-path={d.path}
                      disabled={busy}
                      ref={padActions({ a: tx("Open") })}
                      onClick={() => {
                        playBpSound("select");
                        loadDir(d.path);
                      }}
                    >
                      <span className="bp-picker-ic"><Glyph code="EDA2" size={20} /></span>
                      <span className="bp-picker-copy">
                        <span className="bp-picker-name ellipsis">{d.name}</span>
                        {d.detail && <span className="bp-picker-sub ellipsis">{d.detail}</span>}
                      </span>
                      <span className="bp-picker-chevron"><Glyph code="E76C" size={14} /></span>
                    </button>
                  ))
                ) : (
                  <div className="bp-picker-empty">
                    {dirError || tx("No fixed drives were found.")}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="bp-picker-group">
              <button
                type="button"
                className="bp-picker-row bp-picker-up"
                disabled={busy}
                ref={padActions({ a: parentPath ? tx("Up one folder") : tx("Back to drives") })}
                onClick={() => {
                  playBpSound("back");
                  handleGoUp();
                }}
              >
                <span className="bp-picker-ic"><Glyph code="E74A" size={18} /></span>
                <span className="bp-picker-copy">
                  <span className="bp-picker-name ellipsis">..</span>
                  <span className="bp-picker-sub ellipsis">
                    {parentPath ? tx("Up to parent folder") : tx("Back to drives")}
                  </span>
                </span>
              </button>

              {entries.length === 0 ? (
                <div className="bp-picker-empty">
                  <Glyph code={dirError ? "E783" : "E8B7"} size={24} />
                  <span>{dirError || tx("No folders or .exe files in this folder.")}</span>
                </div>
              ) : (
                entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    className={"bp-picker-row" + (entry.kind === "exe" ? " is-exe" : "")}
                    data-picker-path={entry.path}
                    disabled={busy}
                    ref={padActions({ a: entry.kind === "dir" ? tx("Open") : tx("Add Game") })}
                    onClick={() => {
                      if (entry.kind === "dir") {
                        playBpSound("select");
                        loadDir(entry.path);
                      } else {
                        void handlePickExe(entry.path);
                      }
                    }}
                  >
                    <span className={"bp-picker-ic" + (entry.kind === "exe" ? " is-exe" : "")}>
                      <Glyph code={entry.kind === "dir" ? "E8B7" : "E756"} size={20} />
                    </span>
                    <span className="bp-picker-copy">
                      <span className="bp-picker-name ellipsis">{entry.name}</span>
                    </span>
                    {entry.kind === "dir" ? (
                      <span className="bp-picker-chevron"><Glyph code="E76C" size={14} /></span>
                    ) : (
                      <span className="bp-picker-tag">EXE</span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="bp-picker-foot" data-bp-zone="picker-actions" data-bp-flow="row">
          <div className="bp-picker-hints">
            <PadPrompt size={22} button="A" label={tx("Open / Add")} layout={padLayout} />
            <PadPrompt
              size={22}
              button="B"
              label={atRoot ? tx("Close") : tx("Up")}
              layout={padLayout}
            />
            <span className="bp-prompt bp-prompt-pair">
              <PadGlyph button="LB" layout={padLayout} size={22} />
              <PadGlyph button="RB" layout={padLayout} size={22} />
              <span>{tx("Page")}</span>
            </span>
          </div>

          <div className="bp-picker-actions">
            <button
              type="button"
              className="bp-picker-browse-btn"
              disabled={busy}
              ref={padActions({ a: tx("Browse with Windows...") })}
              onClick={() => {
                playBpSound("select");
                void handleBrowseNative();
              }}
            >
              <Glyph code="E8DA" size={16} />
              <span>{tx("Browse with Windows...")}</span>
            </button>
            <button
              type="button"
              className="bp-picker-close-btn"
              disabled={busy}
              onClick={() => {
                playBpSound("back");
                onClose();
              }}
            >
              {tx("Close")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
