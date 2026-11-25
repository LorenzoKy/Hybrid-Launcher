import { useCallback, useEffect, useRef, useState } from "react";
import { fire, useStore } from "../bridge";
import { Glyph } from "../icons";
import { t, tx, useTx } from "../strings";
import type { AutoItemState, AutoState } from "../types";
import { playBpSound } from "./bpAudio";

const auDo = (action: string, extra: Record<string, unknown> = {}) => fire("auto.do", { action, ...extra });

const MOD_LOOK: Record<string, { glyph: string; tint: string }> = {
  opti: { glyph: "E740", tint: "#9A7CFF" },
  dlss5: { glyph: "E945", tint: "#76B900" },
  reshade: { glyph: "E790", tint: "#F07F2A" },
  renodx: { glyph: "E706", tint: "#F2B82E" },
  luma: { glyph: "E793", tint: "#FF8A3D" },
  ultra: { glyph: "E8B9", tint: "#4FD6B0" },
  dxvk: { glyph: "E7F4", tint: "#E84A5F" },
};

const look = (id: string) => MOD_LOOK[id] ?? { glyph: "EA86", tint: "#9A7CFF" };

export function BpAutoSetup({ gameId }: { gameId: string }) {
  useTx();
  const a = useStore((s) => s.auto);

  useEffect(() => {
    fire("auto.open", { id: gameId });
    return () => fire("auto.close", {});
  }, [gameId]);

  if (!a || a.id !== gameId) {
    return (
      <div className="bp-panel bp-empty">
        <div className="spinner" />
      </div>
    );
  }

  if (a.missingDir) {
    return (
      <div className="bp-panel bp-auto-hero">
        <div className="bp-panel-title">{t("auTitle")}</div>
        <div className="muted" style={{ fontSize: 15.5 }}>{t("auPickExe")}</div>
      </div>
    );
  }

  return <BpAutoPlan a={a} />;
}

function BpAutoPlan({ a }: { a: AutoState }) {
  const items = a.items ?? [];
  const [selectedModId, setSelectedModId] = useState<string>(() => items[0]?.id ?? "");

  useEffect(() => {
    if (items.length > 0 && !items.some((i) => i.id === selectedModId)) {
      setSelectedModId(items[0].id);
    }
  }, [items, selectedModId]);

  const activeMod = items.find((i) => i.id === selectedModId) ?? items[0] ?? null;
  const ticked = items.filter((i) => i.checked).length;
  const toInstall = items.filter((i) => i.state === "Update" || (!i.inGame && i.checked));
  const toRemove = items.filter((i) => i.inGame && !i.replaceable && i.checked);
  const stepMap = new Map(toInstall.map((m, idx) => [m.id, idx + 1]));
  const running = !!a.running;

  return (
    <div className="bp-auto-wrap">
      {/* Cohesive Glass Hero + Install Order & Pad Action Bar */}
      <div className="bp-panel bp-auto-hero">
        <div className="bp-auto-hero-top">
          <div className="grow" style={{ minWidth: 260 }}>
            <div className="row wrap" style={{ gap: 10, alignItems: "center", marginBottom: 6 }}>
              <span className="bp-auto-ic" style={{ color: "var(--accentText, #be96ff)", background: "color-mix(in srgb, var(--accent, #783ce6) 22%, rgba(255,255,255,0.04))" }}>
                <Glyph code="E740" size={20} />
              </span>
              <div>
                <h3 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.015em" }}>{t("auTitle")}</h3>
                <div className="muted" style={{ fontSize: 14.5, marginTop: 2 }}>{t("auSub")}</div>
              </div>
            </div>

            {((a.facts && a.facts.length > 0) || a.reading) && (
              <div className="bp-hero-meta" style={{ marginTop: 12 }}>
                {a.facts?.map((f) => (
                  <span key={f.text} className={"bp-meta-pill" + (f.tone === "good" ? " score" : "")} title={f.tip ?? undefined}>
                    {f.text}
                  </span>
                ))}
                {a.reading && <span className="bp-meta-pill">{t("auReading")}</span>}
              </div>
            )}
          </div>

          <div className="bp-auto-plan-box">
            <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
              <span className="bp-auto-plan-lbl">{t("auPlan")}</span>
              {ticked > 0 && <span className="bp-meta-pill score">{ticked} selected</span>}
              {toInstall.map((m, idx) => (
                <span key={m.id} className="bp-meta-pill">
                  <span className="bp-mod-dot" style={{ background: look(m.id).tint }} />
                  <span>{idx + 1}. {m.name}</span>
                </span>
              ))}
              {toRemove.map((m) => (
                <span key={m.id} className="bp-meta-pill" style={{ borderColor: "rgba(255,95,95,0.48)", color: "#ff9d9d" }}>
                  <Glyph code="E74D" size={11} />
                  <span>{m.name}</span>
                </span>
              ))}
              {toInstall.length === 0 && toRemove.length === 0 && (
                <span className="muted small">{tx("Pick the mods to set up")}</span>
              )}
            </div>
            {a.status && <div className="muted small" style={{ marginTop: 8 }}>{a.status}</div>}
          </div>
        </div>

        <div className="bp-auto-toolbar" data-bp-zone="hub-actions" data-bp-flow="row">
          <button
            type="button"
            className="bp-play-btn"
            disabled={!a.canGo}
            onClick={() => {
              playBpSound("launch");
              auDo("run");
            }}
          >
            <Glyph code="E896" size={16} />
            <span>{a.goLabel}</span>
          </button>

          <button
            type="button"
            className="bp-action-btn"
            disabled={!!a.reading || running}
            onClick={() => {
              playBpSound("select");
              auDo("refresh");
            }}
          >
            <Glyph code="E72C" size={15} className={a.reading ? "spin-icon" : undefined} />
            <span>{t("auReadAgain")}</span>
          </button>

          <button
            type="button"
            className="bp-action-btn"
            disabled={ticked === 0 || !!a.busy}
            onClick={() => {
              playBpSound("tab");
              auDo("clear");
            }}
          >
            <Glyph code="E711" size={13} />
            <span>{t("auClearAll")}</span>
          </button>

          <button
            type="button"
            className="bp-action-btn"
            onClick={() => {
              playBpSound("tab");
              auDo("details");
            }}
          >
            <Glyph code={a.details ? "E70E" : "E70D"} size={14} />
            <span>{a.details ? t("auHideDetails") : t("auShowDetails")}</span>
          </button>

          {a.canUninstall && (
            <button
              type="button"
              className="bp-action-btn danger"
              onClick={() => {
                playBpSound("select");
                auDo("uninstallTicked");
              }}
            >
              <Glyph code="E74D" size={14} />
              <span>{a.uninstallLabel}</span>
            </button>
          )}

          <button
            type="button"
            className="bp-action-btn danger"
            disabled={!!a.busy}
            onClick={() => {
              playBpSound("select");
              auDo("uninstallAll");
            }}
          >
            <Glyph code="E74D" size={14} />
            <span>{t("mUninstallAll")}</span>
          </button>
        </div>

        {running && (
          <div className="bp-meter bp-dl-meter" style={{ marginTop: 14 }}>
            <div style={{ width: (a.progress ?? -1) >= 0 ? `${Math.round((a.progress ?? 0) * 100)}%` : "38%" }} />
          </div>
        )}
      </div>

      {/* Console Two-Column Mod Configurator */}
      {items.length > 0 && (
        <div className="bp-auto-shell">
          <aside className="bp-auto-nav" data-bp-zone="auto-nav" aria-label={tx("Available Mods")}>
            <div className="bp-auto-nav-head">
              <span>{tx("Compatible Mods")}</span>
              <span className="muted small">{tx("A to switch, right to set it up")}</span>
            </div>
            {items.map((it) => {
              const l = look(it.id);
              const isSelected = activeMod?.id === it.id;
              const isRemove = it.inGame && !it.replaceable && it.checked;
              const stepIdx = stepMap.get(it.id) ?? null;
              return (
                <button
                  key={it.id}
                  type="button"
                  className={
                    "bp-auto-mod-row"
                    + (isSelected ? " focused" : "")
                    + (it.checked ? " on" : "")
                    + (isRemove ? " remove" : "")
                  }
                  onFocus={() => setSelectedModId(it.id)}
                  onMouseEnter={() => setSelectedModId(it.id)}
                  onClick={() => {
                    setSelectedModId(it.id);
                    if (!it.canTick) return;
                    playBpSound("select");
                    auDo("tick", { id: it.id, on: !it.checked });
                  }}
                >
                  <span
                    className="bp-auto-ic"
                    style={{ color: l.tint, background: `color-mix(in srgb, ${l.tint} 18%, rgba(255,255,255,0.04))` }}
                  >
                    <Glyph code={l.glyph} size={18} />
                  </span>
                  <div className="bp-auto-mod-copy">
                    <div className="row wrap" style={{ gap: 6, alignItems: "center" }}>
                      <span className="bp-auto-mod-name">{it.name}</span>
                      {stepIdx != null && <span className="bp-mod-ver">#{stepIdx}</span>}
                    </div>
                    <div className="bp-auto-mod-sub">
                      {isRemove
                        ? t("oUninstall")
                        : it.pill
                          ? it.pill
                          : it.inGame
                            ? tx("In the game")
                            : tx("Not installed")}
                    </div>
                  </div>
                  <span className="bp-switch" aria-hidden />
                </button>
              );
            })}
          </aside>

          {activeMod && (
            <BpAutoModPane
              key={activeMod.id}
              it={activeMod}
              running={running}
              stepIndex={stepMap.get(activeMod.id) ?? null}
            />
          )}
        </div>
      )}

      {a.notHere && a.notHere.length > 0 && (
        <div className="bp-panel">
          <div className="bp-widgets-head" style={{ marginBottom: 10 }}>{t("auNotHere")}</div>
          <div className="bp-hero-meta">
            {a.notHere.map((nh) => (
              <span key={nh.name} className="bp-meta-pill" title={nh.why}>{nh.name}</span>
            ))}
          </div>
        </div>
      )}

      {((a.results?.length ?? 0) > 0 || (a.resolved?.length ?? 0) > 0) && (
        <div className="bp-detail-grid">
          {a.results && a.results.length > 0 && (
            <div className="bp-panel">
              <div className="bp-panel-title">{t("auResults")}</div>
              <div className="bp-mods-list">
                {a.results.map((r, i) => (
                  <div key={i} className="bp-mod-card" style={{ cursor: "default" }}>
                    <span className="bp-mod-bar" style={{ background: r.ok ? "#48d682" : "#ff6b6b" }} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <strong>{r.name}</strong>
                      <div className="muted small">{r.text}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {a.resolved && a.resolved.length > 0 && (
            <div className="bp-panel">
              <div className="bp-panel-title">{t("auResolved")}</div>
              <div className="bp-mods-list">
                {a.resolved.map((r, i) => (
                  <div key={i} className="bp-mod-card" style={{ cursor: "default" }}>
                    <span className="bp-mod-bar" style={{ background: "#f29d38" }} />
                    <div className="grow muted small">{r}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BpAutoModPane({ it, running, stepIndex }: { it: AutoItemState; running: boolean; stepIndex: number | null }) {
  const l = look(it.id);
  const op = it.options;
  const isRemove = it.inGame && !it.replaceable && it.checked;

  return (
    <section className="bp-panel bp-auto-body" data-bp-zone="auto-body" aria-label={it.name}>
      <div className="bp-auto-mod-hero">
        <span
          className="bp-auto-ic lg"
          style={{ color: l.tint, background: `color-mix(in srgb, ${l.tint} 22%, rgba(255,255,255,0.04))` }}
        >
          <Glyph code={l.glyph} size={24} />
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
            <h3 style={{ margin: 0, fontSize: 24, letterSpacing: "-0.015em" }}>{it.name}</h3>
            {it.pill && (
              <span className={"bp-mod-ver" + (it.pillTone === "good" ? " good" : "")}>
                {isRemove ? t("oUninstall") : it.pill}
              </span>
            )}
            {stepIndex != null && <span className="bp-mod-ver">Order #{stepIndex}</span>}
            {it.generic && <span className="bp-mod-ver">{t("rdxGeneric")} ({it.generic})</span>}
          </div>
          <div className="muted" style={{ marginTop: 6, fontSize: 15 }}>{it.why}</div>
        </div>
      </div>

      <button
        type="button"
        className={"bp-qam-toggle" + (it.checked ? " on" : "")}
        style={isRemove ? { borderColor: "rgba(255,105,105,0.5)", background: "rgba(255,80,80,0.12)" } : undefined}
        disabled={!it.canTick}
        onClick={() => {
          playBpSound("select");
          auDo("tick", { id: it.id, on: !it.checked });
        }}
      >
        <div>
          <div style={{ fontSize: 16.5, fontWeight: 700 }}>
            {isRemove
              ? t("oUninstall")
              : it.checked
                ? tx("Will be installed")
                : tx("Install it too")}
          </div>
          <div className="muted small" style={{ marginTop: 2 }}>
            {!it.canTick ? tx("Set up with the others") : tx("A to add or leave out")}
          </div>
        </div>
        <span className="bp-switch" aria-hidden />
      </button>

      {op && (
        <div className="bp-auto-opts">
          {op.sources && (
            <BpPick
              label={t("auBuild")}
              value={op.source}
              disabled={running || op.sources.length <= 1}
              options={op.sources.map((s) => ({ value: s.key, label: s.name }))}
              onChange={(v) => auDo("optiSource", { value: v })}
            />
          )}

          {it.id === "opti" && op.versions && (
            <BpPick
              label={t("auVersion")}
              value={op.version}
              disabled={running || op.versions.length === 0}
              options={op.versions.length === 0 ? [{ value: "", label: op.error ?? t("gpLoading") }] : op.versions.map((v) => ({ value: v.tag ?? "", label: v.label }))}
              onChange={(v) => auDo("optiVersion", { value: v })}
            />
          )}

          {it.id === "opti" && op.dlls && (
            <BpPick
              label={t("auFileName")}
              value={op.dll}
              disabled={running}
              options={op.dlls.map((d) => ({ value: d.value, label: d.label }))}
              onChange={(v) => auDo("optiDll", { value: v })}
            />
          )}

          {it.id === "reshade" && (
            <BpPick
              label={t("auBuild")}
              value={op.addon ? "1" : "0"}
              disabled={running || !!op.addonLocked}
              options={[{ value: "0", label: t("rsStandard") }, { value: "1", label: t("rsAddon") }]}
              onChange={(v) => auDo("rsAddon", { on: v === "1" })}
            />
          )}

          {it.id === "reshade" && op.versions && op.versions.length > 0 && (
            <BpPick
              label={t("auVersion")}
              value={op.version}
              disabled={running}
              options={op.versions.map((v) => ({ value: String(v), label: String(v) }))}
              onChange={(v) => auDo("rsVersion", { value: v })}
            />
          )}

          {op.ways && (
            <BpPick
              label={t("auMethod")}
              value={op.way ?? ""}
              disabled={running}
              options={[...(!op.way ? [{ value: "", label: t("auSelectOne") }] : []), ...op.ways.map((w) => ({ value: w.id, label: w.name }))]}
              onChange={(v) => auDo("dlss5Way", { value: v })}
            />
          )}

          {op.modelText !== undefined && (
            <button type="button" className="bp-stepper-btn" disabled={running} onClick={() => { playBpSound("select"); auDo("pickModel"); }}>
              <div className="bp-setting-copy">
                <span className="bp-stepper-label">nvngx_dlssnr.dll</span>
                <span className="muted small ellipsis">{op.modelText}</span>
              </div>
              <span className="bp-chip-btn primary">{op.hasModel ? t("d5Change") : t("auChooseFile")}</span>
            </button>
          )}

          {op.mods && op.mods.length > 0 && (
            <BpPick
              label={t("auMod")}
              value={op.mod}
              disabled={running}
              options={op.mods.map((m) => ({ value: m.name, label: m.label }))}
              onChange={(v) => auDo(it.id === "renodx" ? "renoMod" : "lumaMod", { value: v })}
            />
          )}

          {op.versions && (it.id === "luma" || it.id === "ultra") && op.versions.length > 0 && (
            <BpPick
              label={t("auVersion")}
              value={op.version}
              disabled={running}
              options={op.versions.map((v) => ({ value: v.url ?? v.file ?? "", label: v.label }))}
              onChange={(v) => auDo(it.id === "luma" ? "lumaVersion" : "ultraVersion", { value: v })}
            />
          )}

          {op.releases && (
            <BpPick
              label={t("auVersion")}
              value={op.release}
              disabled={running || op.releases.length === 0}
              options={op.releases.map((r) => ({ value: r.key, label: r.label }))}
              onChange={(v) => auDo("dxvkRelease", { value: v })}
            />
          )}
        </div>
      )}

      {op?.fixedWhy && <div className="muted small">{op.fixedWhy}</div>}
      {it.matchNote && <div className="muted small">{it.matchNote}</div>}

      {it.settings.length > 0 && (
        <ul className="bp-auto-settings">
          {it.settings.map((s, i) => <li key={i}>· {s}</li>)}
        </ul>
      )}

      {(it.id === "opti" || it.inGame) && (
        <div className="bp-auto-mod-actions" data-bp-flow="row">
          {it.id === "opti" && (
            <>
              <button type="button" className="bp-action-btn" disabled={running} onClick={() => { playBpSound("select"); auDo("importFolder"); }}>{t("auAddFolder")}</button>
              <button type="button" className="bp-action-btn" disabled={running} onClick={() => { playBpSound("select"); auDo("importArchive"); }}>{t("auAddArchive")}</button>
              <button type="button" className="bp-action-btn" disabled={running} onClick={() => { playBpSound("select"); auDo("addFork"); }}>{t("auAddFork")}</button>
            </>
          )}
          {it.inGame && (
            <button
              type="button"
              className="bp-action-btn danger"
              style={{ marginLeft: it.id === "opti" ? "auto" : undefined }}
              disabled={running}
              onClick={() => {
                playBpSound("select");
                auDo("uninstallOne", { id: it.id, name: it.name });
              }}
            >
              <Glyph code="E74D" size={14} />
              <span>{t("oUninstall")}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function BpPick({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string | undefined | null;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const curIdx = Math.max(0, options.findIndex((o) => o.value === (value ?? options[0]?.value)));
  const current = options[curIdx] ?? options[0] ?? { value: "", label: "—" };
  const canStep = !disabled && options.length > 1;

  const stepBy = useCallback((delta: number) => {
    if (!canStep) return;
    const nextIdx = (curIdx + delta + options.length) % options.length;
    const next = options[nextIdx];
    if (next && next.value !== current.value) onChange(next.value);
  }, [canStep, curIdx, options, current.value, onChange]);

  const stepRef = useRef(stepBy);
  stepRef.current = stepBy;

  useEffect(() => {
    const el = btnRef.current;
    if (!el) return;
    const onStep = (e: Event) => {
      const dir = (e as CustomEvent<{ dir?: number }>).detail?.dir ?? 1;
      stepRef.current(dir >= 0 ? 1 : -1);
    };
    el.addEventListener("bp-step", onStep);
    return () => el.removeEventListener("bp-step", onStep);
  }, []);

  return (
    <button
      ref={btnRef}
      type="button"
      className="bp-stepper-btn"
      data-bp-stepper="1"
      aria-label={`${label}: ${current.label}`}
      disabled={!canStep}
      onClick={() => {
        playBpSound("select");
        stepBy(1);
      }}
    >
      <span className="bp-stepper-label">{label}</span>
      <span className="bp-stepper-ctrl">
        {canStep && <span className="bp-stepper-arrow" aria-hidden>‹</span>}
        <span className="bp-stepper-val ellipsis">{current.label}</span>
        {options.length > 1 && <span className="bp-stepper-idx">{curIdx + 1}/{options.length}</span>}
        {canStep && <span className="bp-stepper-arrow" aria-hidden>›</span>}
      </span>
    </button>
  );
}
