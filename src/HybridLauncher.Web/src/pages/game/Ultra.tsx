// The Ultra+ tab (Views/UltraPlusView.cs): supported/unsupported match + picker, install & versions, add-ons, and settings.
import { useEffect, useState } from "react";
import { fire, useStore } from "../../bridge";
import { Glyph } from "../../icons";
import { Combo } from "../../components/Flyout";
import { fs } from "../../scale";
import { f, t } from "../../strings";
import type { GameState } from "../../types";
import { ModCheck } from "./Mods";
import { Card, FoldSection, Loading } from "./tabs";

const upDo = (action: string, extra: Record<string, unknown> = {}) => fire("ultra.do", { action, ...extra });

export function UltraTab({ game }: { game: GameState }) {
  const u = useStore((s) => s.ultra);
  const [pickOpen, setPickOpen] = useState(false);
  const [addonPick, setAddonPick] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [customText, setCustomText] = useState<string | null>(null);
  const [sliderDraft, setSliderDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    fire("ultra.open", { id: game.id });
    setCustomText(null);
    setSliderDraft({});
    return () => fire("ultra.close", {});
  }, [game.id]);

  if (!u || u.id !== game.id || u.loading) return <Loading />;

  if (!u.supported) {
    return (
      <Card glyph="E8B9" tint="#4FD6B0" title={u.emptyTitle ?? t("upTitle")} sub={u.emptyDetail}
        right={<button className="btn ghost icon-btn" onClick={() => upDo("refresh")}><Glyph code="E72C" size={14} /></button>}>
        {u.games && u.games.length > 0 && (
          <div className="row wrap" style={{ gap: 8 }}>
            <Combo
              value={u.pickedKey ?? ""}
              options={[{ value: "", label: t("upPickLabel") }, ...u.games.map((g) => ({ value: g.key, label: g.name }))]}
              onChange={(v) => upDo("pickGame", { arg: v })}
            />
          </div>
        )}
      </Card>
    );
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      <div id="sec-ultra-install">
      <Card
        glyph="E8B9"
        tint="#4FD6B0"
        title={u.name ?? t("upTitle")}
        sub={u.reason}
        right={
          <div className="row" style={{ gap: 6 }}>
            {u.generic && <span className="pill partial">{t("rdxGeneric")}</span>}
            <button className="btn ghost icon-btn" onClick={() => upDo("refresh")}><Glyph code="E72C" size={14} /></button>
          </div>
        }
      >
        <div className="col" style={{ gap: 10 }}>
          <div className="row wrap" style={{ gap: 10 }}>
            <button className="link" onClick={() => setPickOpen(!pickOpen)}>{t("upPickWrong")}</button>
            {u.pickedKey && !u.installed && <button className="link" onClick={() => upDo("pickGame", { arg: "" })}>{t("upMatchAuto")}</button>}
          </div>
          {pickOpen && u.games && (
            <Combo
              value={u.pickedKey ?? ""}
              options={[{ value: "", label: t("upPickLabel") }, ...u.games.map((g) => ({ value: g.key, label: g.name }))]}
              onChange={(v) => { setPickOpen(false); upDo("pickGame", { arg: v }); }}
            />
          )}

          {u.checks?.map((c, i) => <ModCheck key={i} ok={c.ok} title={c.title} detail={c.detail} />)}
          {u.updateText && <div className="dash-wiki-note good">{u.updateText}</div>}
          {u.note && <div className="dash-wiki-note partial">{u.note}</div>}

          {u.job && (
            <div className="op-progress">
              <div className="small">{u.job.stage}</div>
              <div className={"op-bar" + (u.job.fraction > 0 ? "" : " busy")}>
                <i style={{ width: u.job.fraction > 0 ? `${Math.round(u.job.fraction * 100)}%` : undefined }} />
              </div>
            </div>
          )}

          <div className="row wrap" style={{ gap: 10 }}>
            <Combo
              style={{ minWidth: 280 }}
              value={u.selectedFile ?? ""}
              options={(u.versions ?? []).map((v) => ({ value: v.file, label: v.label }))}
              onChange={(v) => upDo("setVersion", { arg: v })}
            />
            <button className="btn accent" disabled={!u.canInstall} onClick={() => upDo("install")}>
              <Glyph code="E896" size={14} /> {u.installLabel}
            </button>
            {u.installed && (
              <button className="btn" disabled={u.busy} onClick={() => upDo("uninstall")}>
                <Glyph code="E74D" size={14} /> {t("dxUninstallBtn")}
              </button>
            )}
          </div>

          <div className="row wrap" style={{ gap: 16 }}>
            <label className="row small" style={{ gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={!!u.ownUe4ss} onChange={(e) => upDo("ownUe4ss", { on: e.target.checked })} />
              <span>{t("upOwnUe4ss")}</span>
            </label>
            <label className="row small" style={{ gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={!!u.betas} onChange={(e) => upDo("betas", { on: e.target.checked })} />
              <span>{t("upBetas")}</span>
            </label>
            <label className="row small" style={{ gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={!!u.autoUpdate} onChange={(e) => upDo("autoUpdate", { on: e.target.checked })} />
              <span>{t("upAutoUpdate")}</span>
            </label>
            <label className="row small" style={{ gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={!!u.notify} onChange={(e) => upDo("notify", { on: e.target.checked })} />
              <span>{t("upNotify")}</span>
            </label>
          </div>
        </div>
      </Card>
      </div>

      {u.addons && u.addons.length > 0 && (
        <div id="sec-ultra-addons">
        <Card glyph="E71D" tint="#E05CB8" title={t("upAddonsHead")} sub={t("upAddonsSub")}>
          {!u.installed && <ModCheck ok={false} title={t("upNeedFirst")} />}
          <div className="mod-addons-grid">
            {u.addons.map((ad) => {
              const sel = addonPick[ad.key] ?? ad.defaultBuild;
              return (
                <div key={ad.key} className="mod-card-inner">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <b style={{ fontSize: fs(15) }}>{ad.name}</b>
                    {ad.installed && <span className="pill good">{ad.installed}</span>}
                    {ad.update && <span className="pill accent">{ad.update}</span>}
                    {ad.replaces && <span className="chip">{ad.replaces}</span>}
                  </div>
                  {ad.desc && <div className="muted small">{ad.desc}</div>}
                  <div className="row wrap" style={{ gap: 8, marginTop: "auto" }}>
                    <Combo
                      value={sel}
                      options={ad.builds.map((b) => ({ value: b.file, label: b.label }))}
                      onChange={(v) => setAddonPick((p) => ({ ...p, [ad.key]: v }))}
                    />
                    <button className={"btn small" + (ad.installed ? "" : " accent")} disabled={!u.installed || u.busy} onClick={() => upDo("installAddon", { arg: sel })}>
                      {ad.installed ? t("upReinstall") : t("install")}
                    </button>
                    {ad.installed && (
                      <button className="btn small" disabled={u.busy} onClick={() => upDo("removeAddon", { arg: ad.key })}>{t("d5Remove")}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        </div>
      )}

      {u.settings && (
        <div id="sec-ultra-settings">
        <Card
          glyph="E9E9"
          tint="#3D9BFF"
          title={t("upSettingsHead")}
          sub={t("upSettingsSub")}
          right={<button className="link" onClick={() => upDo("openConfig")}>{t("upOpenFile")} <Glyph code="E8A7" size={11} /></button>}
        >
          <div className="col" style={{ gap: 12 }}>
            <div className="group-header">{t("upPresets")}</div>
            <div className="row wrap" style={{ gap: 8 }}>
              {u.settings.shipped.map((p) => (
                <button key={p.id} className="btn small" onClick={() => upDo("applyPreset", { arg: p.id })}>{p.name}</button>
              ))}
              <button className="btn small" onClick={() => upDo("applyDefaults")}>{t("upDefaults")}</button>
              {u.settings.canUndo && <button className="btn small" onClick={() => upDo("undoPreset")}>{t("upUndo")}</button>}
            </div>
            {u.settings.own.length > 0 && (
              <div className="row wrap" style={{ gap: 8 }}>
                {u.settings.own.map((pn) => (
                  <span key={pn} className="row" style={{ gap: 4 }}>
                    <button className="btn small" onClick={() => upDo("loadOwnPreset", { arg: pn })}>{pn}</button>
                    <button className="btn ghost icon-btn" onClick={() => upDo("deleteOwnPreset", { arg: pn })}><Glyph code="E74D" size={11} /></button>
                  </span>
                ))}
              </div>
            )}
            <div><button className="btn small" onClick={() => upDo("saveOwnPreset")}>{t("upSaveAs")}</button></div>
            <div className="muted small">{t("upPresetNote")}</div>

            <div className="row wrap" style={{ gap: 12 }}>
              <input data-search="true" className="text-box" style={{ minWidth: 280 }} placeholder={f("upSearchSettings", u.settings.count)} value={query} onChange={(e) => setQuery(e.target.value)} />
              <label className="row small" style={{ gap: 6, cursor: "pointer" }}>
                <input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
                <span>{t("upChangedOnly")}</span>
              </label>
            </div>

            <div className="gp-folds">
              {u.settings.groups.map((grp) => {
                const q = query.trim().toLowerCase();
                const rows = grp.items.filter((s) =>
                  (q.length === 0 || s.name.toLowerCase().includes(q) || s.key.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q))
                  && (!changedOnly || s.changed));
                if (rows.length === 0) return null;
                return (
                  <FoldSection key={grp.key} title={grp.key} badge={rows.length} defaultOpen>
                    <div className="col" style={{ gap: 6 }}>
                      {rows.map((st) => {
                        const val = sliderDraft[st.key] ?? st.value;
                        const isGame = st.numeric && Number.isNaN(Number(val));
                        return (
                          <div key={st.key} className="mod-ini-row">
                            <div className="grow min-0">
                              <div className="row" style={{ gap: 6 }}>
                                <b style={{ fontWeight: 600 }}>{st.name}</b>
                                {st.changed && <i className="mod-dot" style={{ background: "#4FD6B0" }} title={t("upChangedTip")} />}
                                {st.hotkey && <span className="chip">{st.hotkey}</span>}
                              </div>
                              {st.desc && <div className="muted small">{st.desc}</div>}
                            </div>
                            {st.numeric ? (
                              <div className="row" style={{ gap: 8, width: 320, flex: "none" }}>
                                <label className="row small" style={{ gap: 4 }} title={t("upGameTip")}>
                                  <input type="checkbox" checked={isGame} onChange={(e) => {
                                    const nv = e.target.checked ? "game" : String(!Number.isNaN(Number(st.default)) ? st.default : st.min);
                                    upDo("setConfig", { arg: st.key, value: nv });
                                  }} />
                                  <span>{t("upGameDefault")}</span>
                                </label>
                                <input
                                  type="range"
                                  className="ini-range grow"
                                  min={st.min}
                                  max={st.max}
                                  step={st.step}
                                  disabled={isGame}
                                  value={isGame ? st.min : Number(val)}
                                  style={{ "--pct": `${isGame || st.max <= st.min ? 0 : Math.max(0, Math.min(100, ((Number(val) - st.min) / (st.max - st.min)) * 100))}%` } as React.CSSProperties}
                                  onChange={(e) => setSliderDraft((d) => ({ ...d, [st.key]: e.target.value }))}
                                  onMouseUp={(e) => upDo("setConfig", { arg: st.key, value: (e.target as HTMLInputElement).value })}
                                />
                                <span className="mono" style={{ minWidth: 38, textAlign: "right" }}>{isGame ? "—" : val}</span>
                              </div>
                            ) : (
                              <Combo
                                style={{ minWidth: 200 }}
                                value={st.value}
                                options={st.options.map((o) => ({ value: o.value, label: o.label }))}
                                onChange={(v) => upDo("setConfig", { arg: st.key, value: v })}
                              />
                            )}
                            <button className="btn ghost icon-btn" title={t("upResetOneTip")} onClick={() => upDo("setConfig", { arg: st.key, value: st.default })}>
                              <Glyph code="E777" size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </FoldSection>
                );
              })}
            </div>

            <div className="col" style={{ gap: 6, marginTop: 6 }}>
              <b>{t("upCustomTitle")}</b>
              <div className="muted small">{t("upCustomNote")}</div>
              <textarea
                className="text-box mono"
                rows={4}
                placeholder="r.Shadow.MaxResolution=8192"
                value={customText ?? u.settings.custom}
                onChange={(e) => setCustomText(e.target.value)}
              />
              <div>
                <button className="btn small" onClick={() => upDo("saveCustom", { text: customText ?? u.settings!.custom })}>{t("save")}</button>
              </div>
            </div>
          </div>
        </Card>
        </div>
      )}
    </div>
  );
}
