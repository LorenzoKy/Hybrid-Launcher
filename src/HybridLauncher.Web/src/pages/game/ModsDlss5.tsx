// The DLSS 5 section of the Mods tab (GamePage.Dlss5): Overview, Model file, DLSSNR-AMD, F5 Multipass, and Logs.
import { useState } from "react";
import { fire } from "../../bridge";
import { Glyph } from "../../icons";
import { Combo } from "../../components/Flyout";
import { f, t } from "../../strings";
import type { Dlss5SetupState, ModsState } from "../../types";
import { Card } from "./tabs";

const d5 = (action: string, extra: Record<string, unknown> = {}) => fire("mods.dlss5.do", { action, ...extra });

function SetupCard({ s, locked, onAction }: { s: Dlss5SetupState; locked: boolean; onAction: (act: string) => void }) {
  return (
    <div className="mod-card-inner">
      <div className="row" style={{ gap: 12 }}>
        <div className={"d5-circle" + (s.ready ? " ready" : "")}>
          {s.ready ? <Glyph code="E73E" size={16} /> : <b>{s.done}/{s.total}</b>}
        </div>
        <div className="grow min-0">
          <div style={{ fontWeight: 600 }}>{s.title}</div>
          <div className="muted small selectable">{s.sub}</div>
        </div>
        {s.actionLabel && (
          <button
            className="btn accent"
            disabled={locked}
            onClick={() => onAction(s.actionDirect ?? "")}
          >
            {s.actionLabel}
          </button>
        )}
      </div>
      <div className="d5-parts">
        {s.parts.map((p) => (
          <div key={p.title} className="d5-part">
            <span className={"d5-dot" + (p.done ? " done" : p.next ? " next" : "")}>
              {p.done ? <Glyph code="E73E" size={10} /> : <i />}
            </span>
            <div className="min-0">
              <div style={{ fontWeight: 600 }}>{p.title}</div>
              <div className="muted small">{p.detail}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Dlss5Section({ m }: { m: ModsState }) {
  const d = m.dlss5;
  const [sub, setSub] = useState<"overview" | "model" | "amd" | "f5" | "logs">("overview");
  const tab = sub === "amd" && !d.hasAmdTab ? "overview" : sub;

  return (
    <section id="sec-mods-dlss5" className="col" style={{ gap: 12 }}>
      <Card
        glyph="E945"
        tint="#76B900"
        title={t("d5ExpTitle")}
        sub={t("d5Sub")}
      >
        <div className="d5-tabs">
          <button className={"d5-tab" + (tab === "overview" ? " on" : "")} onClick={() => setSub("overview")}>{t("d5TabOverview")}</button>
          <button className={"d5-tab" + (tab === "model" ? " on" : "")} onClick={() => setSub("model")}>{t("d5TabModel")}</button>
          {d.hasAmdTab && <button className={"d5-tab" + (tab === "amd" ? " on" : "")} onClick={() => setSub("amd")}>DLSSNR-AMD</button>}
          <button className={"d5-tab" + (tab === "f5" ? " on" : "")} onClick={() => setSub("f5")}>F5 Multipass</button>
          <button className={"d5-tab" + (tab === "logs" ? " on" : "")} onClick={() => setSub("logs")}>{t("d5TabLogs")}</button>
        </div>
        {d.busy && <div className="dash-wiki-note">{d.busy}</div>}
      </Card>

      {tab === "overview" && (
        <div className="col" style={{ gap: 10 }}>
          <div className="gp-card" style={{ padding: "12px 16px" }}>
            <div className="row" style={{ gap: 12 }}>
              <div className="grow min-0">
                <div style={{ fontWeight: 600 }}>{t("d5ThisGame")}</div>
                <div className="muted small">{d.summary}</div>
              </div>
              <span className={"pill " + (d.activeOn ? "accent" : "")}>{d.activePill}</span>
            </div>
          </div>

          <SetupCard
            s={d.setupOverview}
            locked={d.locked}
            onAction={(act) => act ? d5(act) : d5("setup", { arg: d.setupOverview.method })}
          />

          <div className="mod-two-eq">
            <div className="gp-card" style={{ padding: "12px 16px" }}>
              <div className="row" style={{ gap: 12 }}>
                <div className="grow min-0">
                  <div style={{ fontWeight: 600 }}>{t("d5Card")}</div>
                  <div className="muted small">{d.gpuName}</div>
                </div>
                <span className={"pill " + d.gpuTone}>{d.gpuTier}</span>
              </div>
            </div>
            {d.driver && (
              <div className="gp-card" style={{ padding: "12px 16px" }}>
                <div className="row" style={{ gap: 12 }}>
                  <div className="grow min-0">
                    <div style={{ fontWeight: 600 }}>{t("d5Driver")}</div>
                    <div className="muted small">{d.driver.text}</div>
                  </div>
                  <span className={"pill " + d.driver.tone}>{d.driver.label}</span>
                </div>
              </div>
            )}
          </div>

          <div className="d5-heading">{t("d5Ways")}</div>
          <div className="col" style={{ gap: 8 }}>
            {d.methods.map((md) => (
              <div key={md.id} className="gp-card" style={{ padding: "12px 16px" }}>
                <div className="row" style={{ gap: 12 }}>
                  <div className="grow min-0">
                    <div style={{ fontWeight: 600 }}>{md.name}</div>
                    <div className="muted small">{md.desc}</div>
                  </div>
                  <div className="row" style={{ gap: 8, flex: "none" }}>
                    {md.recommended && <span className="pill good">{t("d5Rec")}</span>}
                    <button className="btn" onClick={() => { d5("useMethod", { arg: md.id }); setSub(md.tab as "amd" | "f5"); }}>
                      {md.chosen ? t("open") : t("d5UseThis")}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {d.noAmdNote && <div className="muted small">{t("d5NoAmd")}</div>}
          <div className="col muted small" style={{ gap: 6, marginTop: 4 }}>
            <div>{t("d5Note1")}</div>
            <div>{t("d5Note2")}</div>
          </div>
          <div className="d5-heading">{t("d5About")}</div>
          <div className="muted small" style={{ maxWidth: 680 }}>{t("d5AboutText")}</div>
        </div>
      )}

      {tab === "model" && (
        <section className="gp-card">
          <div className="col" style={{ gap: 10 }}>
            <div className="muted small">{f("d5ModelNote", "nvngx_dlssnr.dll")}</div>
            <div className="mod-ini-row">
              <div className="grow min-0">
                <div style={{ fontWeight: 600 }}>nvngx_dlssnr.dll</div>
                <div className="muted small">{d.model.detail}</div>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn small" onClick={() => d5("pickModel")}>{d.model.stored ? t("d5Change") : t("d5Pick")}</button>
                {d.model.stored && <button className="btn small" onClick={() => d5("removeModel")}>{t("d5Remove")}</button>}
              </div>
            </div>
            <div className="group-header">{t("d5FitsTitle").toUpperCase()}</div>
            {d.model.fits.map((ft) => (
              <div key={ft.name} className="mod-ini-row">
                <div className="grow min-0">
                  <div style={{ fontWeight: 600 }}>{ft.name}</div>
                  <div className="muted small">{ft.detail}</div>
                </div>
                <span className={"pill " + (ft.ok ? "good" : "bad")}>{ft.ok ? t("d5FitsOk") : t("d5FitsNo")}</span>
              </div>
            ))}
            <div className="muted small">{d.model.rtxNote ? t("d5ModelRtxHint") : t("d5ModelOtherHint")}</div>
            <div className="mod-ini-row">
              <div className="grow min-0">
                <div style={{ fontWeight: 600 }}>{t("d5GlobalModel")}</div>
                <div className="muted small">{t("d5GlobalModelD")}</div>
              </div>
              <button role="switch" aria-checked={d.model.globalOn} className="toggle-with-state" onClick={() => d5("setGlobal", { on: !d.model.globalOn })}>
                <span className={"win-toggle" + (d.model.globalOn ? " on" : "")}><span className="win-toggle-knob" /></span>
              </button>
            </div>
            <div className="mod-ini-row">
              <div className="grow min-0">
                <div style={{ fontWeight: 600 }}>{t("d5GameModel")}</div>
                <div className="muted small">{t("d5GameModelD")}</div>
              </div>
              <button role="switch" aria-checked={d.model.gameOn} className="toggle-with-state" onClick={() => d5("setGame", { on: !d.model.gameOn })}>
                <span className={"win-toggle" + (d.model.gameOn ? " on" : "")}><span className="win-toggle-knob" /></span>
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === "amd" && (
        <section className="gp-card">
          <div className="col" style={{ gap: 10 }}>
            <SetupCard s={d.setupAmd} locked={d.locked} onAction={(act) => act ? d5(act) : d5("setup", { arg: "amd" })} />
            <div className="mod-ini-row">
              <div className="grow min-0">
                <div style={{ fontWeight: 600 }}>{t("d5AmdPackage")}</div>
                <div className="muted small">{d.amd.stageTag ? f("d5AmdPrepared", d.amd.stageTag, d.amd.stageNetworks ?? "") : t("d5AmdNotPrepared")}</div>
              </div>
              <button className="btn small" disabled={d.locked} onClick={() => d5("prepareAmd")}>
                {d.amd.stageTag ? t("d5PrepareAgain") : t("d5Prepare")}
              </button>
            </div>
            <div className="mod-ini-row">
              <div className="grow min-0">
                <div style={{ fontWeight: 600 }}>{t("d5AmdWayTitle")}</div>
              </div>
              <div className="ini-seg" style={{ gridTemplateColumns: "1fr 1fr", minWidth: 260 }}>
                <button className={d.amd.way === "opti" ? "on" : ""} onClick={() => d5("setAmdWay", { arg: "opti" })}>{t("d5AmdWayOpti")}</button>
                <button className={d.amd.way === "reshade" ? "on" : ""} onClick={() => d5("setAmdWay", { arg: "reshade" })}>{t("d5AmdWayReShade")}</button>
              </div>
            </div>
            {d.amd.way === "reshade" ? (
              <div className="col" style={{ gap: 8 }}>
                {!d.amd.installedReShade && (
                  <div className="mod-ini-row">
                    <div className="grow min-0">
                      <div style={{ fontWeight: 600 }}>{t("d5AmdRoute")}</div>
                      <div className="muted small">{t("d5AmdRouteD")}</div>
                    </div>
                    <Combo
                      value={d.amd.route}
                      options={d.amd.routes.map((rt) => ({ value: rt.id, label: rt.name }))}
                      onChange={(v) => d5("setAmdRoute", { arg: v })}
                    />
                  </div>
                )}
                <div className="mod-ini-row">
                  <div className="grow min-0">
                    <div style={{ fontWeight: 600 }}>{d.amd.rsTitle ?? t("d5PutInGame")}</div>
                    {d.amd.rsDetail && <div className="muted small">{d.amd.rsDetail}</div>}
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    {d.amd.canPutReShade && <button className="btn accent small" disabled={d.locked} onClick={() => d5("putAmdReShade")}>{d.amd.installedReShade ? t("d5Update") : t("d5PutInGame")}</button>}
                    {d.amd.installedReShade && <button className="btn small" disabled={d.locked} onClick={() => d5("takeOutAmdReShade")}>{t("d5TakeOut")}</button>}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mod-ini-row">
                <div className="grow min-0">
                  <div style={{ fontWeight: 600 }}>{d.amd.optiTitle ?? t("d5PutInGame")}</div>
                  <div className="muted small">{d.amd.optiBlocked ?? d.amd.optiDetail ?? ""}</div>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  {d.amd.canPutOpti && <button className="btn accent small" disabled={d.locked} onClick={() => d5("putAmd")}>{t("d5PutInGame")}</button>}
                  {d.amd.installedOpti && <button className="btn small" disabled={d.locked} onClick={() => d5("takeOutAmd")}>{t("d5TakeOut")}</button>}
                </div>
              </div>
            )}

            {d.amd.settings && (
              <div className="col" style={{ gap: 8, marginTop: 4 }}>
                <div className="group-header">{t("d5Settings").toUpperCase()}</div>
                <div className="muted small">{t("d5AmdIniHint")}</div>
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5Network")}</div><div className="muted small">{t("d5NetworkD")}</div></div>
                  <Combo
                    value={d.amd.settings.network}
                    options={d.amd.settings.networks.map((n) => ({ value: n, label: n }))}
                    onChange={(v) => d5("amdSet", { section: "Network", key: "Model", value: v })}
                  />
                </div>
                {d.amd.settings.optimizedLayers !== null && (
                  <div className="mod-ini-row">
                    <div className="grow min-0"><div className="settings-row-title">{t("d5OptLayers")}</div><div className="muted small">{t("d5OptLayersD")}</div></div>
                    <Combo
                      value={d.amd.settings.optimizedLayers}
                      options={["Quality", "Balanced", "Performance", "Ultra Performance"].map((lbl, idx) => ({ value: idx, label: lbl }))}
                      onChange={(v) => d5("amdSet", { section: "Network", key: "OptimizedLayers", value: v })}
                    />
                  </div>
                )}
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5ProcStyle")}</div><div className="muted small">{t("d5ProcStyleD")}</div></div>
                  <Combo
                    value={d.amd.settings.style}
                    options={[{ value: 0, label: "RenoDX" }, { value: 1, label: "wilsjo2" }]}
                    onChange={(v) => d5("amdSet", { section: "RenoDX", key: "Enabled", value: v === "0" ? "1" : "0" })}
                  />
                </div>
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5MemGuard")}</div><div className="muted small">{t("d5MemGuardD")}</div></div>
                  <button role="switch" aria-checked={d.amd.settings.memoryGuard} className="toggle-with-state" onClick={() => d5("amdSet", { section: "Network", key: "Memory Guard", value: d.amd.settings!.memoryGuard ? "0" : "1" })}>
                    <span className={"win-toggle" + (d.amd.settings.memoryGuard ? " on" : "")}><span className="win-toggle-knob" /></span>
                  </button>
                </div>
                {d.amd.settings.hudMode !== null && (
                  <div className="mod-ini-row">
                    <div className="grow min-0"><div className="settings-row-title">{t("d5HudFix")}</div><div className="muted small">{t("d5HudFixD")}</div></div>
                    <Combo
                      value={d.amd.settings.hudMode}
                      options={["off", "auto", "game", "captured", "estimated"].map((hm) => ({ value: hm, label: hm }))}
                      onChange={(v) => d5("amdSet", { section: "HudFix", key: "Mode", value: v })}
                    />
                  </div>
                )}
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5Preprocess")}</div><div className="muted small">{t("d5PreprocessD")}</div></div>
                  <button role="switch" aria-checked={d.amd.settings.preprocess} className="toggle-with-state" onClick={() => {
                    const next = !d.amd.settings!.preprocess;
                    d5("amdSet", { section: "Preprocess", key: "Enabled", value: next ? "1" : "0" });
                    d5("amdSet", { section: "Preprocess", key: "Exposure", value: next ? "auto" : "off" });
                  }}>
                    <span className={"win-toggle" + (d.amd.settings.preprocess ? " on" : "")}><span className="win-toggle-knob" /></span>
                  </button>
                </div>
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5ResetIni")}</div><div className="muted small">{t("d5ResetIniD")}</div></div>
                  <button className="btn small" onClick={() => d5(d.amd.way === "reshade" ? "putAmdReShade" : "putAmd", { reset: true })}>{t("d5Reset")}</button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {tab === "f5" && (
        <section className="gp-card">
          <div className="col" style={{ gap: 10 }}>
            <SetupCard s={d.setupF5} locked={d.locked} onAction={(act) => act ? d5(act) : d5("setup", { arg: "f5" })} />
            <div className="group-header">{t("d5F5Backend").toUpperCase()}</div>
            <div className="mod-ini-row">
              <div className="grow min-0"><div className="settings-row-title">{t("d5RunsModel")}</div><div className="muted small">{d.f5.backendNow}</div></div>
              <Combo
                value={d.f5.backend}
                options={[
                  { value: "auto", label: t("d5Auto") },
                  { value: "ngx", label: t("d5Ngx") },
                  { value: "port", label: t("d5Port") },
                ]}
                onChange={(v) => d5("setBackend", { arg: v })}
              />
            </div>
            {d.f5.rtx && (
              <div className="mod-ini-row">
                <div className="grow min-0"><div className="settings-row-title">{t("d5F5Low")}</div><div className="muted small">{t("d5F5LowD")}</div></div>
                <button role="switch" aria-checked={d.f5.f5Low} className="toggle-with-state" onClick={() => d5("setF5Low", { on: !d.f5.f5Low })}>
                  <span className={"win-toggle" + (d.f5.f5Low ? " on" : "")}><span className="win-toggle-knob" /></span>
                </button>
              </div>
            )}
            {d.f5.ini && (
              <>
                <div className="group-header">{t("d5Settings").toUpperCase()}</div>
                <div className="muted small">{t("d5F5IniHint")}</div>
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5F5Nr")}</div><div className="muted small">[DlssNr] Enabled</div></div>
                  <button role="switch" aria-checked={d.f5.ini.enabled} className="toggle-with-state" onClick={() => d5("f5IniSet", { key: "Enabled", value: d.f5.ini!.enabled ? "false" : "true" })}>
                    <span className={"win-toggle" + (d.f5.ini.enabled ? " on" : "")}><span className="win-toggle-knob" /></span>
                  </button>
                </div>
                {d.f5.ini.passes !== null && (
                  <div className="mod-ini-row">
                    <div className="grow min-0"><div className="settings-row-title">{t("d5F5Passes")}</div><div className="muted small">{t("d5F5PassesD")}</div></div>
                    <Combo
                      value={d.f5.ini.passes}
                      options={["1", "2", "3"].map((v) => ({ value: v, label: v }))}
                      onChange={(v) => d5("f5IniSet", { key: "Passes", value: v })}
                    />
                  </div>
                )}
                {d.f5.ini.workingScale !== null && (
                  <div className="mod-ini-row">
                    <div className="grow min-0"><div className="settings-row-title">{t("d5F5Scale")}</div><div className="muted small">{t("d5F5ScaleD")}</div></div>
                    <Combo
                      value={d.f5.ini.workingScale}
                      options={["0.5", "0.75", "1.0"].map((v) => ({ value: v, label: v }))}
                      onChange={(v) => d5("f5IniSet", { key: "WorkingScale", value: v })}
                    />
                  </div>
                )}
                {d.f5.ini.finishedPicture !== null && (
                  <div className="mod-ini-row">
                    <div className="grow min-0"><div className="settings-row-title">{t("d5F5Finished")}</div><div className="muted small">{t("d5F5FinishedD")}</div></div>
                    <button role="switch" aria-checked={d.f5.ini.finishedPicture} className="toggle-with-state" onClick={() => d5("f5IniSet", { key: "FinishedPicture", value: d.f5.ini!.finishedPicture ? "false" : "true" })}>
                      <span className={"win-toggle" + (d.f5.ini.finishedPicture ? " on" : "")}><span className="win-toggle-knob" /></span>
                    </button>
                  </div>
                )}
              </>
            )}
            <div className="group-header">{t("d5AboutF5").toUpperCase()}</div>
            <div><button className="link" onClick={() => d5("openF5Repo")}>github.com/janblade/OptiScaler</button></div>
          </div>
        </section>
      )}

      {tab === "logs" && (
        <section className="gp-card">
          <div className="col" style={{ gap: 8 }}>
            {!d.targetDir ? <div className="muted small">{t("d5NoOptiYet")}</div> : (
              <>
                <div className="muted small">{t("d5LogsNote")}</div>
                {d.logs.map((lg) => (
                  <div key={lg.file} className="mod-ini-row">
                    <div className="grow min-0"><div className="settings-row-title">{lg.file}</div><div className="muted small">{lg.detail}</div></div>
                    <button className="btn small" disabled={!lg.exists} onClick={() => d5("openLog", { arg: lg.file })}>{t("open")}</button>
                  </div>
                ))}
                <div className="mod-ini-row">
                  <div className="grow min-0"><div className="settings-row-title">{t("d5OpenGameFolder")}</div><div className="muted small ellipsis">{d.targetDir}</div></div>
                  <button className="btn small" onClick={() => d5("openLog", { arg: "" })}>{t("open")}</button>
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </section>
  );
}
