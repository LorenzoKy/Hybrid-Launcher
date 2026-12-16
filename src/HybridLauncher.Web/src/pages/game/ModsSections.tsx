// ReShade, RenoDX, Luma, and DXVK/VKD3D-Proton sections of the Mods tab.
import { useRef, useState } from "react";
import { call, fire } from "../../bridge";
import { Glyph } from "../../icons";
import { Combo, SuggestList } from "../../components/Flyout";
import { fs } from "../../scale";
import { f, t } from "../../strings";
import type { ModsState } from "../../types";
import { ModCheck } from "./Mods";
import { Card, FoldSection, Loading, open } from "./tabs";

const rsDo = (action: string, arg = "", extra = "") => fire("mods.reshade.do", { action, arg, extra });
const rdxDo = (action: string, arg = "") => fire("mods.renodx.do", { action, arg });
const lumDo = (action: string, arg = "", extra = "") => fire("mods.luma.do", { action, arg, extra });
const dxDo = (vkd3d: boolean, action: string, extra: Record<string, unknown> = {}) => fire("mods.dxvk.do", { vkd3d, action, ...extra });

/** Shared per-game update notification toggle pill — matches OptiScaler's .op-notify-pill. */
function ModNotifyPill({ notify, onToggle }: { notify?: { on: boolean; text: string } | null; onToggle: (nextOn: boolean) => void }) {
  if (!notify) return null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={notify.on}
      aria-label={notify.text}
      title={notify.text}
      className={"btn op-notify-pill" + (notify.on ? " on" : "")}
      onClick={() => onToggle(!notify.on)}
    >
      <Glyph code="EA8F" size={14} />
      <span>{t("oUpdateAlerts")}</span>
      <span className="op-notify-dot" aria-hidden />
      <span className="op-notify-state">{notify.on ? t("xOn") : t("xOff")}</span>
    </button>
  );
}

const formatVk = (e: React.KeyboardEvent): string | null => {
  const vk = e.keyCode;
  if (!vk || [16, 17, 18, 91, 92].includes(vk)) return null;
  if (e.key === "Escape") return "ESC";
  return `${vk},${e.ctrlKey ? 1 : 0},${e.shiftKey ? 1 : 0},${e.altKey ? 1 : 0}`;
};

// ---------- ReShade ----------

/** The header's state colour (ReShadeView.Refresh): unknown when absent, partial when OptiScaler does not load it, good otherwise. */
const rsTint = (tone?: string) => (tone === "good" ? "var(--good)" : tone === "partial" ? "var(--partial)" : "var(--unknown)");

export function ReShadeSection({ m }: { m: ModsState }) {
  const rs = m.reshade;
  const [foldAllIni, setFoldAllIni] = useState(false);
  const [iniQuery, setIniQuery] = useState("");
  const [listeningKey, setListeningKey] = useState<string | null>(null);
  const [draftIni, setDraftIni] = useState<Record<string, string>>({});

  return (
    <div id="sec-mods-reshade" className="mod-two-col">
      <section className="gp-card" style={{ padding: 0, overflow: "hidden" }}>
        <div
          className="mod-rs-head"
          style={{
            background: `linear-gradient(100deg, color-mix(in srgb, ${rsTint(rs.tone)} 20%, transparent), transparent 64%)`,
          }}
        >
          {/* ReShade brand identity tile */}
          <span
            className="mod-rs-logo"
            style={{
              background: `color-mix(in srgb, ${rsTint(rs.tone)} 18%, var(--control))`,
              boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${rsTint(rs.tone)} 40%, transparent)`,
            }}
          >
            <img src="https://hl.files/brand/ReShade.png" alt="" draggable={false} />
          </span>
          <div className="grow min-0">
            <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
              <div className="gp-h">{rs.title}</div>
              {rs.updateAvailable && (
                <button className="op-update" disabled={rs.busy} title={f("modUpdateTip", rs.updateAvailable)} onClick={() => { rsDo("setVersion", rs.updateAvailable!); rsDo("install"); }}>
                  <Glyph code="E896" size={12} /> {f("modUpdateVersion", rs.updateAvailable)}
                </button>
              )}
            </div>
            <div className="muted small" style={{ marginTop: 2 }}>{rs.sub}</div>
            {(rs.footprint || rs.throughOpti || rs.installed) && (
              <div className="op-chips" style={{ marginTop: 6 }}>
                {rs.footprint && <span className="op-chip"><Glyph code="EDA2" size={11} /> {rs.footprint}</span>}
                {rs.throughOpti && <span className="op-chip" style={{ color: "#A78BFA" }}><Glyph code="E71B" size={11} /> OptiScaler</span>}
                {rs.hasIni && (
                  <button type="button" className="op-chip clickable" onClick={() => rsDo("openFile", "ini")}>
                    <Glyph code="E8E5" size={11} /> ReShade.ini
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="op-head-right">
            <ModNotifyPill notify={rs.notify} onToggle={(on) => rsDo("notify", on ? "on" : "off")} />
          </div>
        </div>

        <div className="mod-rs-body">
          {/* Compact OptiScaler-inspired ReShade installer well */}
          <div className="op-build-well mod-rs-well">
            <div className="mod-rs-seg" role="radiogroup" aria-label={t("rsInstallHead")}>
              <button type="button" role="radio" aria-checked={!rs.addon} className={!rs.addon ? "on" : ""} disabled={rs.busy} onClick={() => rsDo("setEdition", "standard")}>
                <Glyph code="E790" size={13} />
                <span>{t("rsStandard")}</span>
              </button>
              <button type="button" role="radio" aria-checked={rs.addon} className={rs.addon ? "on" : ""} disabled={rs.busy} onClick={() => rsDo("setEdition", "addon")}>
                <Glyph code="EA86" size={13} />
                <span>{t("rsAddon")}</span>
              </button>
            </div>

            <div className="op-ver-row">
              <div className="op-ver-pick">
                <span className="op-field-ic" style={{ color: "#FFA04D" }} aria-hidden><Glyph code="E8EC" size={14} /></span>
                <Combo
                  className="op-picker"
                  disabled={rs.busy || rs.versions.length === 0}
                  value={rs.selectedVersion}
                  options={rs.versions.length === 0 ? [{ value: "", label: t("gpLoading") }] : rs.versions.map((v) => ({ value: v.version, label: v.label }))}
                  onChange={(v) => rsDo("setVersion", v)}
                />
              </div>
              <div className="op-ver-tools">
                <button className="btn accent mod-rs-run" disabled={rs.busy || rs.versions.length === 0} onClick={() => rsDo("install")}>
                  <Glyph code="E896" size={14} /> {t("rsRunBtn")}
                </button>
                {rs.installed && (
                  <button className="btn op-uninstall" disabled={rs.busy} onClick={() => rsDo("uninstall")}>
                    <Glyph code="E74D" size={14} /> {t("rsRemoveBtn")}
                  </button>
                )}
              </div>
            </div>

            <div className="op-build-hint muted small">
              <Glyph code="E946" size={12} />
              <span>{rs.editionHint} {t("rsHowNote")}</span>
            </div>
          </div>

          <div className="gp-folds flush">

            <FoldSection title={t("rsSettingsHead")} glyph="E9E9" tint="#5FA8FF" defaultOpen={rs.installed}>
              <div className="col" style={{ gap: 10 }}>
              {!rs.ini ? (
                <div className="muted small">{t("rsNoIni")}</div>
              ) : rs.ini.error ? (
                <div className="muted small">{rs.ini.error}</div>
              ) : (
                <>
                  {rs.ini.running && <ModCheck ok={false} title={t("rsRunningWarn")} detail={t("rsRunningDetail")} />}
                  <div className="mod-ini-grid">
                    {rs.ini.quick?.map((q) => (
                      <div key={q.path} className="mod-ini-row" title={`[${q.section}] ${q.key} = ${q.value}`}>
                        <div className="grow min-0">
                          <div style={{ fontWeight: 600 }}>{q.name}</div>
                          <div className="muted small">{q.info}</div>
                        </div>
                        {q.kind === "bool" || q.kind === "tutorial" ? (
                          <button
                            role="switch"
                            aria-checked={q.on}
                            className="toggle-with-state"
                            onClick={() => rsDo("iniSet", q.path, q.kind === "tutorial" ? (q.on ? "0" : "4") : (q.on ? "0" : "1"))}
                          >
                            <span className={"win-toggle" + (q.on ? " on" : "")}><span className="win-toggle-knob" /></span>
                          </button>
                        ) : q.kind === "key" ? (
                          <button
                            className="btn small"
                            title={t("rsKeyTip")}
                            onBlur={() => setListeningKey(null)}
                            onClick={() => setListeningKey(q.path)}
                            onKeyDown={(e) => {
                              if (listeningKey !== q.path) return;
                              e.preventDefault();
                              const val = formatVk(e);
                              if (!val) return;
                              setListeningKey(null);
                              if (val !== "ESC") rsDo("iniSet", q.path, val);
                            }}
                          >
                            {listeningKey === q.path ? t("rsPressKey") : (q.display ?? q.value)}
                          </button>
                        ) : (
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn ghost icon-btn" title={q.display ?? ""} onClick={() => rsDo("openFile", "custom", q.display ?? "")}><Glyph code="E838" size={13} /></button>
                            <button className="btn small" onClick={() => rsDo("iniFolder", q.path)}>{t("rsChange")}</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="op-expander">
                    <button className="op-expander-head" onClick={() => setFoldAllIni(!foldAllIni)}>
                      <span className="grow" style={{ textAlign: "left", fontWeight: 600 }}>{f("rsEveryIni", rs.ini.count ?? 0)}</span>
                      <Glyph code={foldAllIni ? "E70E" : "E70D"} size={12} />
                    </button>
                    {foldAllIni && (
                      <div className="col" style={{ gap: 8, padding: 10 }}>
                        <input className="text-box" placeholder={t("rsSearchIni")} value={iniQuery} onChange={(e) => setIniQuery(e.target.value)} />
                        {rs.ini.all?.map((sec) => {
                          const q = iniQuery.trim().toLowerCase();
                          const filtered = sec.entries.filter((e) => q.length < 2 || `${sec.name}/${e.key}`.toLowerCase().includes(q) || e.value.toLowerCase().includes(q));
                          if (filtered.length === 0) return null;
                          return (
                            <div key={sec.name} className="col" style={{ gap: 4 }}>
                              <div className="group-header" style={{ marginTop: 4 }}>{sec.name}</div>
                              {filtered.map((e) => {
                                const k = `${e.section}/${e.key}`;
                                const val = draftIni[k] ?? e.value;
                                return (
                                  <div key={k} className="row" style={{ gap: 10 }}>
                                    <span className="mono ellipsis" style={{ width: 210, flex: "none" }}>{e.key}</span>
                                    {e.isBool ? (
                                      <button role="switch" aria-checked={e.on} className="toggle-with-state" onClick={() => rsDo("iniSet", k, e.on ? "0" : "1")}>
                                        <span className={"win-toggle" + (e.on ? " on" : "")}><span className="win-toggle-knob" /></span>
                                      </button>
                                    ) : (
                                      <input
                                        className="text-box mono grow"
                                        value={val}
                                        onChange={(ev) => setDraftIni((d) => ({ ...d, [k]: ev.target.value }))}
                                        onBlur={() => { if (val !== e.value) rsDo("iniSet", k, val); }}
                                        onKeyDown={(ev) => { if (ev.key === "Enter" && val !== e.value) rsDo("iniSet", k, val); }}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <button className="btn" onClick={() => rsDo("openFile", "ini")}><Glyph code="E8E5" size={14} /> {t("rsOpenIni")}</button>
                  </div>
                </>
              )}
              </div>
            </FoldSection>

            <FoldSection title={t("rsOptiHead")} glyph="E71B" tint="#9A7CFF" defaultOpen={!!rs.optiIni}>
              <div className="col" style={{ gap: 8 }}>
                {!rs.optiIni ? (
                  <div className="muted small">{t("rsOptiNo")}</div>
                ) : (
                  <>
                    <ModCheck ok={rs.throughOpti} title={rs.throughOpti ? t("rsOptiLoads") : t("rsOptiNotYet")} detail={rs.throughOpti ? t("rsOptiLoadsDetail") : t("rsOptiNotYetDetail")} />
                    {rs.optiReplaced && <ModCheck ok={false} title={t("rsOptiReplaced")} detail={t("rsOptiReplacedD")} />}
                    {rs.optiDllMissing && <ModCheck ok={false} title={t("rsOptiMissing")} detail={t("rsOptiMissingD")} />}
                    <div className="row" style={{ gap: 8 }}>
                      {!rs.throughOpti ? (
                        <button className="btn accent" onClick={() => rsDo("loadThroughOpti")}><Glyph code="E71B" size={13} /> {t("rsLoadThrough")}</button>
                      ) : (
                        <button className="btn" onClick={() => rsDo("stopThroughOpti")}><Glyph code="E711" size={13} /> {t("rsStopThrough")}</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </FoldSection>

            <FoldSection title={t("rsPresetsHead")} glyph="E790" tint="#E05CB8" badge={rs.presets.length || undefined} defaultOpen={rs.presets.length > 0}>
              <div className="col" style={{ gap: 8 }}>
                {rs.presets.length === 0 ? (
                  <div className="muted small">{t("rsPresetsEmpty")}</div>
                ) : !rs.installed ? (
                  <div className="muted small">{t("rsPresetsNotInstalled")}</div>
                ) : null}
                {rs.presets.map((p) => (
                  <div key={p.path} className="mod-ini-row" title={p.tip}>
                    <button role="switch" aria-checked={p.active} className="toggle-with-state" onClick={() => rsDo("presetToggle", p.path, p.active ? "0" : "1")}>
                      <span className={"win-toggle" + (p.active ? " on" : "")}><span className="win-toggle-knob" /></span>
                    </button>
                    <div className="grow min-0">
                      <div className="row" style={{ gap: 8 }}>
                        <b className="ellipsis">{p.name}</b>
                        {p.active && <span className="pill good">{t("rsActive")}</span>}
                      </div>
                      <div className="muted small">{p.info}{p.missing && <span style={{ color: "var(--partial)" }}>  ·  {p.missing}</span>}</div>
                    </div>
                    <button className="btn ghost icon-btn" onClick={() => rsDo("openFile", "preset", p.path)}><Glyph code="E8E5" size={13} /></button>
                    <button className="btn ghost icon-btn" onClick={() => rsDo("presetDelete", p.path)}><Glyph code="E74D" size={13} /></button>
                  </div>
                ))}
                <div className="row wrap" style={{ gap: 8 }}>
                  <button className="btn" onClick={() => rsDo("presetImport")}><Glyph code="E8E5" size={13} /> {t("rsImportPresets")}</button>
                  {rs.hasPresetsDir && <button className="btn" onClick={() => rsDo("openFolder", "presets")}><Glyph code="E838" size={13} /> {t("rsPresetsFolder")}</button>}
                </div>
              </div>
            </FoldSection>

            <FoldSection title={t("rsFilesHead")} glyph="E838" tint="#F2B82E">
              <div className="row wrap" style={{ gap: 8 }}>
                {rs.hasIni && <button className="btn" onClick={() => rsDo("openFile", "ini")}><Glyph code="E8E5" size={13} /> {t("rsOpenIni")}</button>}
                {rs.hasShaders && <button className="btn" onClick={() => rsDo("openFolder", "shaders")}><Glyph code="E838" size={13} /> {t("rsShadersFolder")}</button>}
                {rs.hasLog && <button className="btn" onClick={() => rsDo("openFile", "log")}><Glyph code="E9F9" size={13} /> ReShade.log</button>}
                {m.dir && <button className="btn" onClick={() => rsDo("openFolder", "game")}><Glyph code="E838" size={13} /> {t("rsGameFolder")}</button>}
              </div>
            </FoldSection>
          </div>
        </div>
      </section>

      <div className="mod-side">
        <Card glyph="E896" tint="#F07F2A" title={t("rsSavedHead")} sub={t("rsSavedSub")}>
          {rs.saved.length === 0 ? <div className="muted small">{t("rsSavedEmpty")}</div> : (
            <div className="col" style={{ gap: 6 }}>
              {rs.saved.map((sv) => (
                <div key={sv.path} className="saved-row compact">
                  <div className="grow min-0">
                    <div style={{ fontWeight: 600 }}>{sv.title}</div>
                    <div className="muted small ellipsis">{sv.detail}</div>
                  </div>
                  <button className="btn ghost icon-btn" title={t("rsRunSaved")} onClick={() => rsDo("runSaved", sv.path)}><Glyph code="E768" size={13} /></button>
                  <button className="btn ghost icon-btn" title={t("rsDeleteSaved")} onClick={() => rsDo("deleteSaved", sv.path)}><Glyph code="E74D" size={13} /></button>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card glyph="E71B" tint="#3D9BFF" title={t("rsLinksHead")}>
          <div className="col" style={{ gap: 2 }}>
            <button className="op-link-row" onClick={() => open("https://reshade.me")}><span className="grow ellipsis">{t("rsLinkSite")}</span></button>
            <button className="op-link-row" onClick={() => open("https://github.com/crosire/reshade")}><span className="grow ellipsis">{t("rsLinkGit")}</span></button>
            <button className="op-link-row" onClick={() => open("https://github.com/crosire/reshade-shaders")}><span className="grow ellipsis">{t("rsLinkShaders")}</span></button>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------- RenoDX ----------

type FeaturesPayload = { empty?: boolean; summary?: string; sourceUrl?: string; sections?: { name: string; items: { label: string; tip: string | null }[] }[] };

export function RenoDxSection({ m, onOpenTab }: { m: ModsState; onOpenTab: (id: string) => void }) {
  const r = m.renodx;
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLDivElement>(null);
  const [features, setFeatures] = useState<Record<string, FeaturesPayload>>({});
  const suggestions = query.trim().length < 2 ? [] : r.catalog.filter((n) => n.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 12);

  const loadFeatures = async (name: string) => {
    if (features[name]) return;
    const res = await call<FeaturesPayload | null>("mods.renodx.features", { name }).catch(() => null);
    if (res) setFeatures((x) => ({ ...x, [name]: res }));
  };

  return (
    <div id="sec-mods-renodx" className="mod-two-col">
      <div className="col" style={{ gap: 12 }}>
        <Card glyph="E706" tint="#F2B82E" title={t("rdxHead")} sub={t("rdxSub")}
          right={
            <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
              <ModNotifyPill notify={r.notify} onToggle={(on) => rdxDo("notify", on ? "on" : "off")} />
              <button className="btn" onClick={() => rdxDo("openWiki")}>{t("rdxListLink")} <Glyph code="E8A7" size={12} /></button>
            </div>
          }>
          <div className="col" style={{ gap: 8 }}>
            {r.checks.map((c, i) => (
              <ModCheck key={i} ok={c.ok} title={c.title} detail={c.detail}
                action={c.action ? { label: c.actionLabel ?? t("open"), onClick: () => onOpenTab("mods/reshade") } : undefined} />
            ))}
          </div>
        </Card>

        <Card glyph="E721" tint="#E05CB8" title={t("rdxModsHead")} sub={t("rdxModsSub")}>
          <div className="col" style={{ gap: 10 }}>
            <div ref={searchRef} style={{ position: "relative" }}>
              <div className="search" style={{ width: "100%" }}>
                <input placeholder={t("rdxSearch")} value={query} onChange={(e) => setQuery(e.target.value)} />
                <Glyph code="E721" size={13} style={{ color: "var(--text3)" }} />
              </div>
              <SuggestList anchor={searchRef} items={suggestions} label={(n) => n} onPick={(name) => { setQuery(""); rdxDo("pickMod", name); }} />
            </div>
            {!r.loaded ? <Loading /> : r.failed ? <div className="muted small">{t("rdxOffline")}</div> : r.cards.length === 0 ? (
              <div className="muted small">
                {(r.engine ? f("rdxNoneEngine", m.id, r.engine) : f("rdxNone", m.id)) + " " + t("rdxSearchHint")}
              </div>
            ) : null}
            {r.cards.map((c) => {
              const feat = features[c.name];
              return (
                <div key={c.name} className="mod-card-inner">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <b style={{ fontSize: fs(15) }}>{c.name}</b>
                    <span className={"pill " + (c.working ? "good" : "partial")}>{c.status}</span>
                    {c.engine && <span className="pill partial" title={c.engineTip ?? undefined}>{t("rdxGeneric")}</span>}
                    <span className="grow" />
                    <button className="btn ghost icon-btn" onClick={() => rdxDo("hideCard", c.name)}><Glyph code="E711" size={11} /></button>
                  </div>
                  <div className="muted small">{c.reason}</div>
                  {c.note && <div className="small">{c.note}</div>}
                  <div className="row wrap" style={{ gap: 8 }}>
                    {c.snapLabel && <button className="btn accent" disabled={r.busy} onClick={() => rdxDo("installSnap", c.name)}><Glyph code="E896" size={13} /> {c.snapLabel}</button>}
                    {c.nexus && <button className="btn" onClick={() => rdxDo("openNexus", c.nexus!)}><Glyph code="E8A7" size={13} /> {t("rdxNexus")}</button>}
                    {c.discord && <button className="btn" onClick={() => rdxDo("openUrl", c.discord!)}>Discord</button>}
                  </div>
                  {c.hasFeatures && (
                    <FoldSection title={t("rdxFeaturesTitle")} glyph="E8AB" tint="#FFC857" onToggle={(isOpen) => { if (isOpen) void loadFeatures(c.name); }}>
                      {!feat ? <Loading /> : feat.empty ? <div className="muted small">{t("rdxFeaturesFailed")}</div> : (
                        <div className="col" style={{ gap: 8 }}>
                          <div className="muted small">{feat.summary}</div>
                          {feat.sections?.map((sec) => (
                            <div key={sec.name} className="col" style={{ gap: 5 }}>
                              <div className="group-header">{sec.name}</div>
                              <div className="row wrap" style={{ gap: 5 }}>
                                {sec.items.map((it) => <span key={it.label} className="rdx-chip" title={it.tip ?? undefined}>{it.label}</span>)}
                              </div>
                            </div>
                          ))}
                          {feat.sourceUrl && (
                            <div style={{ marginTop: 2 }}>
                              <button className="btn" onClick={() => open(feat.sourceUrl)}>{t("rdxSourceGithub")} <Glyph code="E8A7" size={12} /></button>
                            </div>
                          )}
                        </div>
                      )}
                    </FoldSection>
                  )}
                </div>
              );
            })}
            {r.hidden > 0 && <button className="link" onClick={() => rdxDo("unhideAll")}>{t("rdxShowHidden")}</button>}
          </div>
        </Card>
      </div>

      <div className="mod-side">
        <Card glyph="E8F1" tint="#22B8B0" title={t("rdxInFolder")} sub={t("rdxInFolderSub")}>
          {r.installed.length === 0 ? <div className="muted small">{t("rdxNoFiles")}</div> : (
            <div className="col" style={{ gap: 6 }}>
              {r.installed.map((fItem) => (
                <div key={fItem.path} className="saved-row compact">
                  <div className="grow min-0">
                    <div style={{ fontWeight: 600 }} className="ellipsis">{fItem.name}</div>
                    <div className="muted small ellipsis">{fItem.detail}</div>
                  </div>
                  <button className="btn ghost icon-btn" onClick={() => rdxDo("removeFile", fItem.path)}><Glyph code="E74D" size={13} /></button>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 8 }}>
            <button className="btn" disabled={r.busy} onClick={() => rdxDo("installFile")}><Glyph code="E8E5" size={13} /> {t("rdxInstallFile")}</button>
          </div>
        </Card>
        <Card glyph="E946" tint="#8B94A8" title={t("rdxTips")}>
          <div className="col muted small" style={{ gap: 6 }}>
            <div>{t("rdxTip1")}</div>
            <div>{t("rdxTip2")}</div>
            <div>{t("rdxTip3")}</div>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------- Luma ----------

export function LumaSection({ m }: { m: ModsState }) {
  const l = m.luma;
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLDivElement>(null);
  const [pickedUrl, setPickedUrl] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(false);
  const suggestions = query.trim().length < 2 ? [] : l.catalog.filter((n) => n.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 12);

  if (l.compactReason && !expanded) {
    return (
      <section id="sec-mods-luma" className="gp-card mod-compact-bar">
        <span className="gp-tab-badge" style={{ color: "#FF8A3D" }}><Glyph code="E793" size={18} /></span>
        <div className="grow min-0">
          <div style={{ fontWeight: 600 }}>Luma</div>
          <div className="muted small">{l.compactReason}</div>
        </div>
        <div className="row" style={{ gap: 8, flex: "none" }}>
          {l.wikiUrl && <button className="btn" onClick={() => open(l.wikiUrl)}>{t("mModList")} <Glyph code="E8A7" size={12} /></button>}
          <button className="btn" title={t("mShowAnywayTip")} onClick={() => setExpanded(true)}>{t("mShowAnyway")}</button>
        </div>
      </section>
    );
  }

  return (
    <div id="sec-mods-luma" className="mod-two-col">
      <div className="col" style={{ gap: 12 }}>
        <Card glyph="E793" tint="#FF8A3D" title={t("lumHead")} sub={t("lumSub")}
          right={
            <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
              {l.updateAvailable && <span className="op-update"><Glyph code="E896" size={12} /> {f("modUpdateVersion", l.updateAvailable)}</span>}
              <ModNotifyPill notify={l.notify} onToggle={(on) => lumDo("notify", on ? "on" : "off")} />
            </div>
          }>
          <div className="col" style={{ gap: 8 }}>
            {l.checks.map((c, i) => <ModCheck key={i} ok={c.ok} title={c.title} detail={c.detail} />)}
          </div>
        </Card>
        <Card glyph="E721" tint="#E05CB8" title={t("rdxModsHead")}>
          <div className="col" style={{ gap: 10 }}>
            <div ref={searchRef} style={{ position: "relative" }}>
              <input className="text-box" style={{ width: "100%" }} placeholder={t("lumSearch")} value={query} onChange={(e) => setQuery(e.target.value)} />
              <SuggestList anchor={searchRef} items={suggestions} label={(n) => n} onPick={(name) => { setQuery(""); lumDo("pickMod", name); }} />
            </div>
            {!l.loaded ? <Loading /> : l.failed ? <div className="muted small">{t("lumOffline")}</div> : l.cards.length === 0 ? (
              <div className="muted small">{f("lumNone", m.id)}</div>
            ) : null}
            {l.cards.map((c) => {
              const ver = pickedUrl[c.name] ?? c.versions[0]?.url ?? "";
              const verObj = c.versions.find((x) => x.url === ver) ?? c.versions[0];
              return (
                <div key={c.name} className="mod-card-inner">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <b className="grow" style={{ fontSize: fs(15) }}>{c.name}</b>
                    <span className={"pill " + c.tone}>{c.status}</span>
                    {c.moreComing && <span className="chip">{t("lumMoreComing")}</span>}
                    {c.engine && <span className="pill partial">{t("rdxGeneric")}</span>}
                    <button className="btn ghost icon-btn" onClick={() => lumDo("hideCard", c.name)}><Glyph code="E711" size={11} /></button>
                  </div>
                  <div className="muted small">{c.reason}</div>
                  {c.notes && <div className="dash-wiki-note partial">{c.notes}</div>}
                  {c.features.length > 0 && (
                    <div className="col" style={{ gap: 3 }}>
                      <div className="group-header">{t("lumWhatAdds")}</div>
                      {c.features.slice(0, 8).map((ft) => (
                        <div key={ft} className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                          <Glyph code="E73E" size={11} style={{ color: "var(--good)", marginTop: 3 }} />
                          <span className="small">{ft}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {c.testedNote && <div className="muted small">{c.testedNote}</div>}
                  {c.versions.length > 0 ? (
                    <div className="col" style={{ gap: 4 }}>
                      <Combo
                        value={ver}
                        options={c.versions.map((v) => ({ value: v.url, label: v.label }))}
                        onChange={(val) => setPickedUrl((p) => ({ ...p, [c.name]: val }))}
                      />
                      {verObj && <div className="muted small">{verObj.hint}</div>}
                    </div>
                  ) : !c.nexus && !c.otherUrl ? <div className="muted small">{t("lumNoBuild")}</div> : null}
                  <div className="row wrap" style={{ gap: 8 }}>
                    {c.versions.length > 0 && (
                      <button className="btn accent small" disabled={l.busy} onClick={() => lumDo("install", c.name, ver)}>
                        <Glyph code="E896" size={12} /> {c.installLabel}
                      </button>
                    )}
                    {c.mine && (
                      <button className="btn small" disabled={l.busy} onClick={() => lumDo("uninstall")}>
                        <Glyph code="E74D" size={12} /> {t("dxUninstallBtn")}
                      </button>
                    )}
                    {c.nexus && <button className="btn small" onClick={() => open(c.nexus)}>{t("rdxNexus")}</button>}
                    {c.otherUrl && <button className="btn small" onClick={() => open(c.otherUrl)}>{c.otherLabel ?? t("open")}</button>}
                  </div>
                </div>
              );
            })}
            {l.hidden > 0 && <button className="link" onClick={() => lumDo("unhideAll")}>{t("rdxShowHidden")}</button>}
          </div>
        </Card>
      </div>
      <div className="mod-side">
        <Card glyph="E946" tint="#8B94A8" title={t("rdxTips")}>
          <div className="col muted small" style={{ gap: 6 }}>
            <div>{t("lumTip1")}</div>
            <div>{t("lumTip2")}</div>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------- DXVK / VKD3D-Proton ----------

export function DxvkSection({ m, vkd3d }: { m: ModsState; vkd3d: boolean }) {
  const dx = vkd3d ? m.vkd3d : m.dxvk;
  const [cap, setCap] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  if (dx.compactReason && !expanded) {
    return (
      <section id={`sec-mods-${vkd3d ? "vkd3d" : "dxvk"}`} className="gp-card mod-compact-bar">
        <span className="gp-tab-badge" style={{ color: vkd3d ? "#B84AE8" : "#E84A5F" }}><Glyph code="E950" size={18} /></span>
        <div className="grow min-0">
          <div style={{ fontWeight: 600 }}>{vkd3d ? "VKD3D-Proton" : "DXVK"}</div>
          <div className="muted small">{dx.compactReason}</div>
        </div>
        <div className="row" style={{ gap: 8, flex: "none" }}>
          <button className="btn" onClick={() => open(dx.github)}>{t("mModList")} <Glyph code="E8A7" size={12} /></button>
          <button className="btn" title={t("mShowAnywayTip")} onClick={() => setExpanded(true)}>{t("mShowAnyway")}</button>
        </div>
      </section>
    );
  }

  return (
    <div id={`sec-mods-${vkd3d ? "vkd3d" : "dxvk"}`} className="mod-two-col">
      <div className="col" style={{ gap: 12 }}>
        <Card
          glyph="E950"
          tint={vkd3d ? "#B84AE8" : "#E84A5F"}
          title={vkd3d ? "VKD3D-Proton" : "DXVK"}
          sub={vkd3d ? t("vkd3dSub") : t("dxvkSub")}
          right={
            <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
              {dx.updateAvailable && <span className="op-update"><Glyph code="E896" size={12} /> {f("modUpdateVersion", dx.updateAvailable)}</span>}
              <ModNotifyPill notify={dx.notify} onToggle={(on) => dxDo(vkd3d, "notify", { value: on ? "on" : "off" })} />
              <button className="btn" onClick={() => open(dx.github)}>GitHub <Glyph code="E8A7" size={12} /></button>
            </div>
          }
        >
          <div className="col" style={{ gap: 8 }}>
            {dx.checks.map((c, i) => <ModCheck key={i} ok={c.ok} title={c.title} detail={c.detail} />)}
          </div>
        </Card>

        <Card glyph="E896" tint="#E05CB8" title={t("dxInstallHead")} sub={vkd3d ? t("dxPickVkd3d") : t("dxPickDxvk")}>
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap" style={{ gap: 10 }}>
              {!vkd3d && (
                <div className="col" style={{ gap: 4 }}>
                  <span className="muted small">{t("dxLayer")}</span>
                  <Combo
                    value={dx.flavor}
                    options={dx.flavors.map((f) => ({ value: f.id, label: f.name }))}
                    onChange={(v) => dxDo(false, "setFlavor", { value: v })}
                  />
                </div>
              )}
              {!vkd3d && (
                <div className="col" style={{ gap: 4 }}>
                  <span className="muted small">{t("dxApi")}</span>
                  <Combo
                    value={dx.api}
                    options={dx.apis.map((a) => ({ value: a.id, label: a.name }))}
                    onChange={(v) => dxDo(false, "setApi", { value: v })}
                  />
                </div>
              )}
              <div className="col" style={{ gap: 4 }}>
                <span className="muted small">{t("dxRelease")}</span>
                <Combo
                  disabled={dx.releases.length === 0}
                  value={dx.version}
                  options={dx.releases.length === 0 ? [{ value: "", label: t("gpLoading") }] : dx.releases.map((r) => ({ value: r.version, label: r.label }))}
                  onChange={(v) => dxDo(vkd3d, "setVersion", { value: v })}
                />
              </div>
            </div>
            <div className="muted small">{dx.hint}</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn accent" disabled={!dx.canInstall} onClick={() => dxDo(vkd3d, "install")}>
                <Glyph code="E896" size={13} /> {dx.installedSame ? t("dxInstallBtn") : t("dxInstallBtn")}
              </button>
              {dx.canUninstall && (
                <button className="btn" onClick={() => dxDo(vkd3d, "uninstall")}>
                  <Glyph code="E74D" size={13} /> {t("dxUninstallBtn")}
                </button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <div className="mod-side">
        {dx.options && (
          <Card glyph="E9E9" tint="#5FA8FF" title={t("dxSettingsHead")} sub={t("dxSettingsSub")}
            right={<button className="btn" onClick={() => dxDo(vkd3d, "openConf")}>{t("dxOpenConf")}</button>}>
            <div className="col" style={{ gap: 10 }}>
              {dx.options.showAsync && (
                <div className="settings-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">{t("dxAsync")}</div>
                    <div className="settings-row-desc">{t("dxAsyncD")}</div>
                  </div>
                  <button role="switch" aria-checked={dx.options.async} className="toggle-with-state" onClick={() => dxDo(vkd3d, "confSet", { key: "dxvk.enableAsync", value: dx.options!.async ? "False" : "True" })}>
                    <span className={"win-toggle" + (dx.options.async ? " on" : "")}><span className="win-toggle-knob" /></span>
                  </button>
                </div>
              )}
              <div className="settings-row">
                <div className="settings-row-text">
                  <div className="settings-row-title">{t("dxHdr")}</div>
                  <div className="settings-row-desc">{t("dxHdrD")}</div>
                </div>
                <button role="switch" aria-checked={dx.options.hdr} className="toggle-with-state" onClick={() => dxDo(vkd3d, "confSet", { key: "dxgi.enableHDR", value: dx.options!.hdr ? "False" : "True" })}>
                  <span className={"win-toggle" + (dx.options.hdr ? " on" : "")}><span className="win-toggle-knob" /></span>
                </button>
              </div>
              <div className="settings-row">
                <div className="settings-row-text">
                  <div className="settings-row-title">{t("dxCap")}</div>
                  <div className="settings-row-desc">{t("dxCapD")}</div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  className="text-box"
                  style={{ width: 96 }}
                  value={cap ?? String(dx.options.fps)}
                  onChange={(e) => setCap(e.target.value)}
                  onBlur={() => { if (cap !== null) { dxDo(vkd3d, "confSet", { key: "fps", value: cap }); setCap(null); } }}
                  onKeyDown={(e) => { if (e.key === "Enter" && cap !== null) { dxDo(vkd3d, "confSet", { key: "fps", value: cap }); setCap(null); } }}
                />
              </div>
            </div>
          </Card>
        )}
        {dx.tips && dx.tips.length > 0 && (
          <Card glyph="E946" tint="#8B94A8" title={t("dxGoodToKnow")}>
            <div className="col muted small" style={{ gap: 8 }}>
              {dx.tips.map((tip, i) => <div key={i}>{tip}</div>)}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
