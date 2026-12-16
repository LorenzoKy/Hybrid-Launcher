// The Mods tab (GamePage.Mods, ModViews, DxvkView, GamePage.Dlss5): Installed mods overview, conflicts & fixes, ReShade,
// RenoDX, Luma, DLSS 5, DXVK, and VKD3D-Proton. Backed by Web/ModsFeed*.cs ("mods").
import { useEffect, useState } from "react";
import { fire, useStore } from "../../bridge";
import { Glyph } from "../../icons";
import { f, t } from "../../strings";
import type { GameState, GameTabInfo } from "../../types";
import { Loading, OfflineCard } from "./tabs";
import { DxvkSection, LumaSection, RenoDxSection, ReShadeSection } from "./ModsSections";
import { Dlss5Section } from "./ModsDlss5";

const doOverview = (action: string, arg = "") => fire("mods.overview.do", { action, arg });

export function ModsTab({ game, info, onOpenTab }: { game: GameState; info: GameTabInfo; onOpenTab: (id: string) => void }) {
  const m = useStore((s) => s.mods);
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const [othersOpen, setOthersOpen] = useState(false);

  useEffect(() => {
    fire("mods.open", { id: game.id });
    return () => fire("mods.close", {});
  }, [game.id]);

  if (game.notInstalled) {
    return (
      <OfflineCard game={game} info={info} />
    );
  }
  if (!m || m.id !== game.id) return <Loading />;

  const toggle = (key: string) => setOpenRows((o) => ({ ...o, [key]: !o[key] }));

  return (
    <div className="mod-stack">
      <section id="sec-mods-installed" className="gp-card" style={{ background: "radial-gradient(ellipse 68% 58% at 0% 0%, rgba(240, 127, 42, 0.10), transparent 72%), var(--card)" }}>
        <div className="gp-card-head">
          <span className="gp-tab-badge" style={{ color: "#F07F2A", background: "transparent", boxShadow: "none" }}><Glyph code="E8FD" size={22} /></span>
          <div className="grow">
            <div className="gp-h">{t("mInstalledMods")}</div>
            <div className="muted small">{m.subtitle}</div>
          </div>
          {m.dir && (
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn" title={t("mCheckTip")} onClick={() => doOverview("check")}>
                <Glyph code="E9D5" size={13} /> {t("mCheckConflicts")}
              </button>
              <button className="btn" onClick={() => doOverview("openFolder")}>
                <Glyph code="E838" size={13} /> {t("mOpenFolder")}
              </button>
              {m.canUninstallAll && (
                <button className="btn" title={t("mUninstallAllTip")} onClick={() => doOverview("uninstallAll")}>
                  <Glyph code="E74D" size={13} /> {t("mUninstallAll")}
                </button>
              )}
            </div>
          )}
        </div>

        {m.job && (
          <div className="op-progress" style={{ marginBottom: 12 }}>
            <div className="row" style={{ gap: 8 }}><span className="grow small">{m.job.what}: {m.job.stage}</span></div>
            <div className={"op-bar" + (m.job.fraction > 0 ? "" : " busy")}>
              <i style={{ width: m.job.fraction > 0 ? `${Math.round(m.job.fraction * 100)}%` : undefined }} />
            </div>
          </div>
        )}

        {m.reading && m.rows.length === 0 ? <Loading /> : m.rows.length > 0 && (
          <div className="mod-table">
            <div className="mod-tr head group-header">
              <span />
              <span>{t("mColMod")}</span>
              <span>{t("mColVersion")}</span>
              <span>{t("mColLoaded")}</span>
              <span>{t("mColBy")}</span>
              <span>{t("mColState")}</span>
              <span />
            </div>
            {m.rows.map((r) => {
              const isOpen = !!openRows[r.key];
              return (
                <div key={r.key} className="col" style={{ gap: 4 }}>
                  <div
                    className={"mod-tr row-item" + (r.files.length > 0 ? " clickable" : "")}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("button") || r.files.length === 0) return;
                      toggle(r.key);
                    }}
                  >
                    <Glyph code={isOpen ? "E70D" : "E76C"} size={11} style={{ opacity: r.files.length > 0 ? 0.8 : 0.25 }} />
                    <span className="row" style={{ gap: 8, minWidth: 0 }}>
                      <i className="mod-dot" style={{ background: r.tint }} />
                      <b className="ellipsis">{r.name}</b>
                    </span>
                    <span className="muted ellipsis" title={r.version || undefined}>{r.version || "—"}</span>
                    <span className="muted ellipsis" title={r.loaded}>{r.loaded}</span>
                    <span className="muted ellipsis">{r.byHybrid ? "Hybrid Launcher" : t("mByHand")}</span>
                    <span>
                      <span className={"pill " + (r.broken ? "bad" : "good")}>{r.statusText}</span>
                    </span>
                    <span className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                      {r.section && (
                        <button className="btn small" onClick={() => onOpenTab(r.section)}>{t("open")}</button>
                      )}
                      <button
                        className="btn ghost icon-btn"
                        disabled={!r.canUninstall}
                        title={r.noUninstallTip}
                        onClick={() => doOverview("uninstallRow", r.key)}
                      >
                        <Glyph code="E74D" size={14} />
                      </button>
                    </span>
                  </div>
                  {isOpen && (
                    <div className="mod-files">
                      {r.files.length === 0 ? (
                        <div className="muted small">{t("mOptiFilesNote")}</div>
                      ) : r.files.map((fl) => (
                        <div key={fl.file + fl.what} className="mod-file-row">
                          <span className="mono">{fl.file}</span>
                          <span className="grow ellipsis">{fl.what}</span>
                          {fl.version && <span className="muted small">{fl.version}</span>}
                          <span className="muted small">{fl.how}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {m.dir && (
          <div className="col" style={{ gap: 8, marginTop: 14 }}>
            <div className="group-header">{t("mConflictsTitle").toUpperCase()}</div>
            {m.problems.length === 0 ? (
              <ModCheck ok title={t("mNoConflicts")} detail={m.checkedAt} />
            ) : m.problems.map((p) => (
              <div key={p.id} className="mod-problem">
                <Glyph code="E7BA" size={15} style={{ color: "var(--partial)", marginTop: 2, flex: "none" }} />
                <div className="grow min-0">
                  <div style={{ fontWeight: 600 }}>{p.title}</div>
                  <div className="muted small">{p.detail}</div>
                </div>
                <div className="row" style={{ gap: 6, flex: "none" }}>
                  {p.fix && <button className="btn accent small" onClick={() => doOverview("fixProblem", p.id)}>{p.fix}</button>}
                  <button className="btn small" title={t("mIgnoreTip")} onClick={() => doOverview("ignoreProblem", p.id)}>{t("mIgnore")}</button>
                </div>
              </div>
            ))}
            {m.ignoredCount > 0 && (
              <div>
                <button className="link" onClick={() => doOverview("showIgnored")}>
                  {m.ignoredCount === 1 ? t("mShow1Ignored") : f("mShowNIgnored", m.ignoredCount)}
                </button>
              </div>
            )}
          </div>
        )}

        {m.otherFiles.length > 0 && (
          <div className="col" style={{ gap: 6, marginTop: 12 }}>
            <button className="link row" style={{ gap: 8 }} onClick={() => setOthersOpen(!othersOpen)}>
              <Glyph code={othersOpen ? "E70D" : "E76C"} size={11} />
              <span>{f("mOtherFiles", m.otherFiles.length)}</span>
            </button>
            {othersOpen && (
              <div className="mod-files">
                {m.otherFiles.map((fl) => (
                  <div key={fl.file} className="mod-file-row">
                    <span className="mono">{fl.file}</span>
                    <span className="grow ellipsis">{fl.what}</span>
                    {fl.version && <span className="muted small">{fl.version}</span>}
                    <span className="muted small">{fl.how}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="sec-rule" style={{ "--tint": "#F07F2A" } as React.CSSProperties} />
      <ReShadeSection m={m} />
      <div className="sec-rule" style={{ "--tint": "#F2B82E" } as React.CSSProperties} />
      <RenoDxSection m={m} onOpenTab={onOpenTab} />
      <div className="sec-rule" style={{ "--tint": "#FF8A3D" } as React.CSSProperties} />
      <LumaSection m={m} />
      <div className="sec-rule" style={{ "--tint": "#76B900" } as React.CSSProperties} />
      <Dlss5Section m={m} />
      <div className="sec-rule" style={{ "--tint": "#E84A5F" } as React.CSSProperties} />
      <DxvkSection m={m} vkd3d={false} />
      <div className="sec-rule" style={{ "--tint": "#B84AE8" } as React.CSSProperties} />
      <DxvkSection m={m} vkd3d />
    </div>
  );
}

export function ModCheck({ ok, title, detail, action }: { ok: boolean | null; title: string; detail?: string | null; action?: { label: string; onClick: () => void } }) {
  const glyph = ok === true ? "E73E" : ok === false ? "E711" : "E946";
  const color = ok === true ? "var(--good)" : ok === false ? "var(--bad)" : "var(--partial)";
  return (
    <div className="mod-check-flat">
      <Glyph code={glyph} size={13} style={{ color, marginTop: 3, flex: "none" }} />
      <div className="grow min-0 col" style={{ gap: 3 }}>
        <div style={{ fontWeight: 400 }}>{title}</div>
        {detail && <div className="muted small">{detail}</div>}
        {action && (
          <div style={{ marginTop: 4 }}>
            <button className="btn" onClick={action.onClick}>{action.label}</button>
          </div>
        )}
      </div>
    </div>
  );
}
