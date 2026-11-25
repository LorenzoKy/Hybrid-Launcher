// The Auto tab (Views/AutoView.cs): one-click setup plan, colored facts chips, per-mod options,
// Install / Uninstall ticked / Uninstall all, Good to know, and last-run results, backed by Web/AutoFeed.cs ("auto").
import { useEffect, useState, type CSSProperties, type MouseEvent } from "react";
import { fire, useStore } from "../../bridge";
import { Glyph } from "../../icons";
import { Combo, FlyItem, FlySep, Flyout } from "../../components/Flyout";
import { fs } from "../../scale";
import { t } from "../../strings";
import type { AutoItemState, GameState, GameTabInfo } from "../../types";
import { ModCheck } from "./Mods";
import { Card, FoldSection, Loading, OfflineCard } from "./tabs";

const auDo = (action: string, extra: Record<string, unknown> = {}) => fire("auto.do", { action, ...extra });

const MOD_LOOK: Record<string, { glyph: string; tint: string; openKey: "auOpenOpti" | "auOpenUltra" | "auOpenMods" }> = {
  opti: { glyph: "E740", tint: "#9A7CFF", openKey: "auOpenOpti" },
  dlss5: { glyph: "E945", tint: "#76B900", openKey: "auOpenMods" },
  reshade: { glyph: "E790", tint: "#F07F2A", openKey: "auOpenMods" },
  renodx: { glyph: "E706", tint: "#F2B82E", openKey: "auOpenMods" },
  luma: { glyph: "E793", tint: "#FF8A3D", openKey: "auOpenMods" },
  ultra: { glyph: "E8B9", tint: "#4FD6B0", openKey: "auOpenUltra" },
  dxvk: { glyph: "E7F4", tint: "#E84A5F", openKey: "auOpenMods" },
};

export function AutoTab({ game, info, onOpenTab }: { game: GameState; info: GameTabInfo; onOpenTab: (id: string) => void }) {
  const a = useStore((s) => s.auto);

  useEffect(() => {
    fire("auto.open", { id: game.id });
    return () => fire("auto.close", {});
  }, [game.id]);

  if (game.notInstalled) {
    return (
      <OfflineCard game={game} info={info} />
    );
  }
  if (!a || a.id !== game.id) return <Loading />;
  if (a.missingDir) {
    return (
      <Card glyph="E9F5" tint="#2EC7F0" title={t("auTitle")} sub={t("auSub")}>
        <ModCheck ok={false} title={t("auPickExe")} />
      </Card>
    );
  }

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card
        glyph="E9F5"
        tint="#2EC7F0"
        title={t("auTitle")}
        sub={t("auSub")}
        right={
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="pill partial">{t("auExperimental")}</span>
            <button type="button" className="btn small" disabled={!!a.reading || !!a.running} onClick={() => auDo("refresh")}>
              <span>{t("auReadAgain")}</span>
              <Glyph code="E72C" size={12} />
            </button>
          </div>
        }
      >
        {a.facts && a.facts.length > 0 && (
          <div className="row wrap" style={{ gap: 6 }}>
            {a.facts.map((fc) => (
              <span key={fc.text} className={"au-fact " + (fc.tone ?? "neutral")} title={fc.tip ?? undefined}>
                {fc.text}
              </span>
            ))}
          </div>
        )}

        {a.running && (
          <div className="op-progress">
            <div className="small">{a.status}</div>
            <div className={"op-bar" + ((a.progress ?? -1) >= 0 ? "" : " busy")}>
              <i style={{ width: (a.progress ?? -1) >= 0 ? `${Math.round((a.progress ?? 0) * 100)}%` : undefined }} />
            </div>
          </div>
        )}
        {!a.running && a.status && <div className="muted small">{a.status}</div>}
      </Card>

      <div className="au-plan-bar">
        <span className="gp-h">{t("auPlan")}</span>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn accent" disabled={!a.canGo} onClick={() => auDo("run")}>
            <Glyph code="E896" size={14} /> {a.goLabel}
          </button>
          <button className="btn" disabled={!a.canUninstall} onClick={() => auDo("uninstallTicked")}>
            <Glyph code="E74D" size={14} /> {a.uninstallLabel}
          </button>
          <button className="btn" disabled={a.busy} onClick={() => auDo("uninstallAll")}>
            <Glyph code="E74D" size={13} /> {t("mUninstallAll")}
          </button>
          <button className="btn" onClick={() => auDo("details")}>
            <Glyph code={a.details ? "E70E" : "E70D"} size={11} /> {a.details ? t("auHideDetails") : t("auShowDetails")}
          </button>
        </div>
      </div>

      <div className="au-grid">
        {a.items?.map((it) => <AutoRow key={it.id} it={it} running={!!a.running} onOpenTab={onOpenTab} />)}
      </div>

      {a.notHere && a.notHere.length > 0 && (
        <div className="au-not-here">
          <span className="muted small" style={{ flex: "none" }}>{t("auNotHere")}</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {a.notHere.map((nh) => <span key={nh.name} className="au-fact neutral" title={nh.why}>{nh.name}</span>)}
          </div>
        </div>
      )}

      {a.resolved && a.resolved.length > 0 && (
        <Card glyph="E7BA" tint="#F07F2A" title={t("auResolved")}>
          <div className="col" style={{ gap: 6 }}>
            {a.resolved.map((r, i) => <ModCheck key={i} ok title={r} />)}
          </div>
        </Card>
      )}

      {a.results && a.results.length > 0 && (
        <Card glyph="E9D5" tint="#2EC7F0" title={t("auResults")}>
          <div className="col" style={{ gap: 6 }}>
            {a.results.map((r, i) => (
              <ModCheck
                key={i}
                ok={r.ok}
                title={r.name}
                detail={r.text}
                action={!r.ok ? { label: t("open"), onClick: () => onOpenTab(r.target) } : undefined}
              />
            ))}
          </div>
        </Card>
      )}

      <section className="gp-card" style={{ padding: 0, overflow: "hidden" }}>
        <FoldSection title={t("auGoodToKnow")} glyph="E82F" tint="var(--text2)">
          <div className="col" style={{ gap: 6 }}>
            {(["auTip1", "auTip2", "auTip3", "auTip4", "auTip5", "auTip6", "auTip7", "auTip8"] as const).map((k) => (
              <div key={k} className="muted small" style={{ lineHeight: 1.5 }}>{t(k)}</div>
            ))}
          </div>
        </FoldSection>
      </section>
    </div>
  );
}

function hasOptionsControls(it: AutoItemState): boolean {
  const op = it.options;
  if (!op) return false;
  return Boolean(
    op.sources
    || (it.id === "opti" && (op.versions || op.dlls))
    || op.ways
    || op.modelText !== undefined
    || it.id === "reshade"
    || (op.mods && op.mods.length > 0)
    || (op.versions && (it.id === "luma" || it.id === "ultra") && op.versions.length > 0)
    || op.releases
  );
}

function AutoRow({ it, running, onOpenTab }: { it: AutoItemState; running: boolean; onOpenTab: (id: string) => void }) {
  const op = it.options;
  const showOptions = hasOptionsControls(it);
  const look = MOD_LOOK[it.id] ?? { glyph: "EA86", tint: "var(--accentText)", openKey: "auOpenMods" as const };
  const [buildMenu, setBuildMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!buildMenu) return;
    const close = () => setBuildMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setBuildMenu(null); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", onKey); };
  }, [buildMenu]);

  const handleCardClick = (e: MouseEvent<HTMLElement>) => {
    if (!it.canTick) return;
    const target = e.target as HTMLElement | null;
    if (!target || !e.currentTarget.contains(target)) return;
    if (target.closest('button, a, input, select, .combo, [role="switch"], [role="combobox"], [data-no-toggle]')) return;
    auDo("tick", { id: it.id, on: !it.checked });
  };

  return (
    <section
      onClick={handleCardClick}
      style={{ "--mod-tint": look.tint } as CSSProperties}
      className={
        "gp-card au-card"
        + (it.checked ? (it.inGame ? " remove" : " on") : "")
        + (it.inGame ? " in-game" : "")
        + (it.canTick ? " clickable" : "")
      }
    >
      <div className="au-card-top">
        <span
          className="au-mod-ic"
          style={{
            color: look.tint,
            background: `color-mix(in srgb, ${look.tint} 14%, transparent)`,
            boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${look.tint} 26%, transparent)`,
          }}
        >
          <Glyph code={look.glyph} size={16} />
        </span>
        <div className="grow min-0 col" style={{ gap: 2 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <b style={{ fontSize: fs(15) }}>{it.name}</b>
            {it.pill && <span className={"pill " + (it.pillTone ?? "")}>{it.pill}</span>}
            {it.generic && <span className="pill partial">{t("rdxGeneric")} ({it.generic})</span>}
          </div>
          <div className="muted small">{it.why}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={it.checked}
          aria-label={it.name}
          disabled={!it.canTick}
          className={"switch" + (it.checked ? (it.inGame ? " on danger" : " on") : "")}
          onClick={() => auDo("tick", { id: it.id, on: !it.checked })}
        />
      </div>

      {showOptions && op && (
        <div data-no-toggle className="au-opts">
          {op.sources && (
            <div className="au-opts-row">
              <div className="col grow" style={{ gap: 3, minWidth: 0 }}>
                <span className="muted small">{t("auBuild")}</span>
                <Combo
                  disabled={running || op.sources.length <= 1}
                  value={op.source}
                  options={op.sources.map((s) => ({ value: s.key, label: s.name }))}
                  onChange={(v) => auDo("optiSource", { value: v })}
                />
              </div>
              {it.id === "opti" && (
                <div className="col" style={{ gap: 3, justifyContent: "flex-end" }}>
                  <span className="muted small">&nbsp;</span>
                  <button
                    type="button"
                    className="btn"
                    disabled={running}
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = e.currentTarget.getBoundingClientRect();
                      setBuildMenu(buildMenu ? null : { x: r.left, y: r.bottom + 4 });
                    }}
                  >
                    <Glyph code="E710" size={12} /> {t("auAddBuild")}
                  </button>
                </div>
              )}
            </div>
          )}

          {it.id === "opti" && (op.versions || op.dlls) && (
            <div className="au-opts-row">
              {op.versions && (
                <div className="col grow" style={{ gap: 3, minWidth: 0 }}>
                  <span className="muted small">{t("auVersion")}</span>
                  <Combo
                    disabled={running || op.versions.length === 0}
                    value={op.version}
                    options={op.versions.length === 0 ? [{ value: "", label: op.error ?? t("gpLoading") }]
                      : op.versions.map((v) => ({ value: v.tag ?? "", label: v.label }))}
                    onChange={(v) => auDo("optiVersion", { value: v })}
                  />
                </div>
              )}
              {op.dlls && (
                <div className="col" style={{ gap: 3, minWidth: 145 }}>
                  <span className="muted small">{t("auFileName")}</span>
                  <Combo
                    disabled={running}
                    value={op.dll}
                    options={op.dlls.map((d) => ({ value: d.value, label: d.label }))}
                    onChange={(v) => auDo("optiDll", { value: v })}
                  />
                </div>
              )}
            </div>
          )}

          {op.ways && (
            <div className="col" style={{ gap: 3 }}>
              <span className="muted small">{t("auMethod")}</span>
              <Combo
                disabled={running}
                value={op.way ?? ""}
                options={[
                  ...(!op.way ? [{ value: "", label: t("auSelectOne") }] : []),
                  ...op.ways.map((w) => ({ value: w.id, label: w.name })),
                ]}
                onChange={(v) => auDo("dlss5Way", { value: v })}
              />
            </div>
          )}
          {op.modelText !== undefined && (
            <div className="col" style={{ gap: 3 }}>
              <span className="muted small">nvngx_dlssnr.dll</span>
              <div className="row" style={{ gap: 8 }}>
                <span className="small grow ellipsis" style={{ opacity: op.hasModel ? 1 : 0.7 }}>{op.modelText}</span>
                <button className="btn small" disabled={running} onClick={() => auDo("pickModel")}>{op.hasModel ? t("d5Change") : t("auChooseFile")}</button>
              </div>
            </div>
          )}
          {it.id === "reshade" && (
            <div className="au-opts-row">
              <div className="col grow" style={{ gap: 3, minWidth: 0 }}>
                <span className="muted small">{t("auBuild")}</span>
                <Combo
                  disabled={running || !!op.addonLocked}
                  value={op.addon ? "1" : "0"}
                  options={[
                    { value: "0", label: t("rsStandard") },
                    { value: "1", label: t("rsAddon") },
                  ]}
                  onChange={(v) => auDo("rsAddon", { on: v === "1" })}
                />
              </div>
              {op.versions && op.versions.length > 0 && (
                <div className="col grow" style={{ gap: 3, minWidth: 0 }}>
                  <span className="muted small">{t("auVersion")}</span>
                  <Combo
                    disabled={running}
                    value={op.version}
                    options={op.versions.map((v) => ({ value: String(v), label: String(v) }))}
                    onChange={(v) => auDo("rsVersion", { value: v })}
                  />
                </div>
              )}
            </div>
          )}
          {op.mods && op.mods.length > 0 && (
            <div className="col" style={{ gap: 3 }}>
              <span className="muted small">{t("auMod")}</span>
              <Combo
                disabled={running}
                value={op.mod}
                options={op.mods.map((m) => ({ value: m.name, label: m.label }))}
                onChange={(v) => auDo(it.id === "renodx" ? "renoMod" : "lumaMod", { value: v })}
              />
            </div>
          )}
          {op.versions && (it.id === "luma" || it.id === "ultra") && op.versions.length > 0 && (
            <div className="col" style={{ gap: 3 }}>
              <span className="muted small">{t("auVersion")}</span>
              <Combo
                disabled={running}
                value={op.version}
                options={op.versions.map((v) => ({ value: v.url ?? v.file ?? "", label: v.label }))}
                onChange={(v) => auDo(it.id === "luma" ? "lumaVersion" : "ultraVersion", { value: v })}
              />
            </div>
          )}
          {op.releases && (
            <div className="col" style={{ gap: 3 }}>
              <span className="muted small">{t("auVersion")}</span>
              <Combo
                disabled={running || op.releases.length === 0}
                value={op.release}
                options={op.releases.map((r) => ({ value: r.key, label: r.label }))}
                onChange={(v) => auDo("dxvkRelease", { value: v })}
              />
            </div>
          )}
        </div>
      )}
      {op?.fixedWhy && <div className="muted small">{op.fixedWhy}</div>}
      {it.matchNote && <div className="muted small">{it.matchNote}</div>}
      {it.settings.length > 0 && (
        <div className="au-settings">
          {it.settings.map((s, idx) => <div key={idx} className="small">· {s}</div>)}
        </div>
      )}

      <div data-no-toggle className="au-card-foot">
        <span className="grow" />
        <button type="button" className="btn small" onClick={() => onOpenTab(it.target)}>
          <Glyph code="E8A7" size={11} /> {t(look.openKey)}
        </button>
        {it.inGame && (
          <button
            type="button"
            className="btn ghost icon-btn"
            disabled={running}
            title={t("dxUninstallBtn")}
            onClick={() => auDo("uninstallOne", { id: it.id, name: it.name })}
          >
            <Glyph code="E74D" size={14} />
          </button>
        )}
      </div>

      {buildMenu && (
        <Flyout at={{ x: buildMenu.x, y: buildMenu.y }} onClose={() => setBuildMenu(null)}>
          <FlyItem glyph="E8B7" onSelect={() => { setBuildMenu(null); auDo("importFolder"); }}>{t("auAddFolder")}</FlyItem>
          <FlyItem glyph="F012" onSelect={() => { setBuildMenu(null); auDo("importArchive"); }}>{t("auAddArchive")}</FlyItem>
          <FlySep />
          <FlyItem glyph="E71B" onSelect={() => { setBuildMenu(null); auDo("addFork"); }}>{t("auAddFork")}</FlyItem>
        </Flyout>
      )}
    </section>
  );
}
