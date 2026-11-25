import { useEffect, useRef, useState } from "react";
import { call, fire, useStore } from "../bridge";
import { Combo } from "../components/Flyout";
import { Glyph } from "../icons";
import { t } from "../strings";
import type { HardwareState } from "../types";
import { fs } from "../scale";

export function Hardware({ active }: { active: boolean }) {
  const hw = useStore((s) => s.hardware);
  const [confirmMode, setConfirmMode] = useState<{
    gdi: string;
    name: string;
    before: { w: number; h: number; hz: number };
    wanted: { w: number; h: number; hz: number };
    seconds: number;
  } | null>(null);

  useEffect(() => {
    if (!confirmMode) return;
    if (confirmMode.seconds <= 0) {
      fire("hw.revertMode", { gdi: confirmMode.gdi, ...confirmMode.before });
      setConfirmMode(null);
      return;
    }
    const id = window.setTimeout(() => setConfirmMode((c) => (c ? { ...c, seconds: c.seconds - 1 } : null)), 1000);
    return () => window.clearTimeout(id);
  }, [confirmMode]);

  return (
    <div className={"page" + (active ? "" : " hidden")}>
      <div className="hw-root">
        {/* Header gradient banner */}
        <div className="hw-banner">
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="hw-eyebrow">{t("myPcHead")}</div>
            <h1 className="title ellipsis" style={{ color: "#fff" }}>{hw?.machineName ?? t("myPc")}</h1>
            {hw?.subtitle && <div className="hw-sub">{hw.subtitle}</div>}
          </div>
          <button className="btn banner-btn" title={t("refreshHwTip")} onClick={() => fire("hw.refresh")}>
            <Glyph code="E72C" size={14} /> <span>{t("refresh")}</span>
          </button>
        </div>

        {!hw ? (
          <div className="center-pad"><div className="spinner" /></div>
        ) : (
          <>
            <div className="group-header" style={{ margin: "6px 2px 0" }}>{t("hardwareHead")}</div>
            <div className="hw-cards-grid">
              {hw.gpus.length === 0 ? (
                <HwCard glyph="E7F4" tint="#FF6B8A" title={t("graphicsCard")}>
                  <div className="muted">{t("noGpu")}</div>
                </HwCard>
              ) : (
                hw.gpus.map((g, idx) => (
                  <HwCard key={idx} glyph="E7F4" tint="#FF6B8A" title={t("graphicsCard")}>
                    <div className="hw-big selectable">{g.name}</div>
                    <Facts rows={[
                      [t("vendor"), g.vendor],
                      [t("videoMemory"), g.vram],
                      [t("driver"), g.driver],
                      [t("driverDate"), g.driverDate],
                    ]} />
                  </HwCard>
                ))
              )}

              <HwCard glyph="E950" tint="#5AB8FF" title={t("processor")}>
                <div className="hw-big selectable">{hw.cpu.name}</div>
                <Facts rows={[
                  [t("cores"), hw.cpu.cores],
                  [t("threads"), hw.cpu.threads],
                ]} />
              </HwCard>

              <HwCard glyph="E964" tint="#5EE0A0" title={t("memoryLabel")}>
                <div className="hw-big selectable">{hw.memory.total}</div>
                {hw.memory.used && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <div className="hw-meter"><div style={{ width: `${Math.round(hw.memory.ratio * 100)}%` }} /></div>
                    <div className="muted small">{hw.memory.used} {t("inUse")} ({Math.round(hw.memory.ratio * 100)}%)</div>
                  </div>
                )}
                {hw.memory.modules && (
                  <Facts rows={[
                    [t("modules"), hw.memory.modules],
                    [t("typeLabel"), hw.memory.type],
                    [t("speedLabel"), hw.memory.speed],
                    [t("partLabel"), hw.memory.part],
                  ]} />
                )}
              </HwCard>

              <HwCard glyph="E770" tint="#8F9BB3" title={t("systemLabel")}>
                <Facts rows={[
                  ["Windows", hw.system.windows],
                  [t("motherboard"), hw.system.board],
                  ["BIOS", hw.system.bios],
                ]} />
              </HwCard>

              <HwCard glyph="EDA2" tint="#FF9E4F" title={t("storageLabel")} className="span-rest">
                {hw.drives.length === 0 ? (
                  <div className="muted">{t("noDrives")}</div>
                ) : (
                  hw.drives.map((d, i) => (
                    <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <div style={{ fontWeight: 600 }} className="ellipsis selectable">{d.title}</div>
                      <div className="muted small">{d.detail}</div>
                      <div className="hw-meter"><div style={{ width: `${Math.round(d.ratio * 100)}%` }} /></div>
                    </div>
                  ))
                )}
              </HwCard>
            </div>

            <div className="group-header" style={{ margin: "10px 2px 0" }}>{t("upscalingFgHead")}</div>
            {hw.gpus.length === 0 ? (
              <div className="hw-card muted">{t("noGpu")}</div>
            ) : (
              hw.gpus.map((g, idx) => <TechCard key={idx} gpu={g} />)
            )}

            <div className="group-header" style={{ margin: "10px 2px 0" }}>{t("displaysWinHead")}</div>
            <div className="hw-top-grid">
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {hw.displays.length === 0 ? (
                  <div className="hw-card muted">{t("noActiveDisplay")}</div>
                ) : (
                  hw.displays.map((d, i) => (
                    <DisplayCard
                      key={d.gdi || i}
                      d={d}
                      onModeChanged={(before, wanted) => setConfirmMode({ gdi: d.gdi, name: d.name, before, wanted, seconds: 15 })}
                    />
                  ))
                )}
              </div>
              <SwitchesCard switches={hw.switches} />
            </div>
          </>
        )}
      </div>

      {confirmMode && (
        <div className="modal-scrim">
          <div className="modal-card" style={{ width: 420 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: fs(18) }}>{t("keepDisplayTitle")}</h3>
            <p className="muted" style={{ margin: "0 0 18px" }}>
              {confirmMode.name}: {confirmMode.wanted.w} × {confirmMode.wanted.h}, {confirmMode.wanted.hz} Hz ({confirmMode.seconds} s)
            </p>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button
                className="btn accent"
                onClick={() => {
                  setConfirmMode(null);
                  fire("hw.refresh");
                }}
              >
                {t("keep")}
              </button>
              <button
                className="btn"
                onClick={() => {
                  fire("hw.revertMode", { gdi: confirmMode.gdi, ...confirmMode.before });
                  setConfirmMode(null);
                }}
              >
                {t("goBack")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function HwCard({ glyph, tint, title, className, children }: { glyph: string; tint: string; title: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={"hw-card" + (className ? " " + className : "")}>
      <div className="row" style={{ gap: 10 }}>
        <Glyph code={glyph} size={16} style={{ color: tint }} />
        <span style={{ fontWeight: 600, fontSize: fs(15) }}>{title}</span>
      </div>
      {children}
    </div>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  const valid = rows.filter(([, v]) => !!v);
  if (valid.length === 0) return null;
  return (
    <div className="hw-facts">
      {valid.map(([k, v]) => (
        <div key={k} className="hw-fact-row">
          <span className="muted small">{k}</span>
          <span className="selectable">{v}</span>
        </div>
      ))}
    </div>
  );
}

function TechCard({ gpu }: { gpu: HardwareState["gpus"][number] }) {
  const groups: { kind: string; items: typeof gpu.techs }[] = [];
  for (const item of gpu.techs) {
    let g = groups.find((x) => x.kind === item.kind);
    if (!g) { g = { kind: item.kind, items: [] }; groups.push(g); }
    g.items.push(item);
  }
  return (
    <HwCard glyph="E7F4" tint="#FF6B8A" title={gpu.name}>
      <div className="muted" style={{ marginTop: -4 }}>{t("techNote")}</div>
      <div className="hw-tech-cols" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(220px, 1fr))` }}>
        {groups.map((g) => (
          <div key={g.kind} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="muted" style={{ fontWeight: 600 }}>{g.kind}</div>
            {g.items.map((tech, i) => (
              <div key={i} style={{ opacity: tech.native ? 1 : 0.6 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className="grow" style={{ fontWeight: tech.native ? 600 : 400 }}>{tech.name}</span>
                  <span className={"tech-ver-chip" + (tech.native && tech.version ? " lit" : "")}>
                    {tech.version || "—"}
                  </span>
                </div>
                <div className="muted small">{tech.note ? `${tech.how}  ·  ${tech.note}` : tech.how}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </HwCard>
  );
}

function DisplayCard({
  d,
  onModeChanged,
}: {
  d: HardwareState["displays"][number];
  onModeChanged: (before: { w: number; h: number; hz: number }, wanted: { w: number; h: number; hz: number }) => void;
}) {
  const [bright, setBright] = useState(d.brightness ?? 50);
  const brightTimer = useRef<number>(0);
  useEffect(() => {
    if (d.brightness !== null) setBright(d.brightness);
  }, [d.brightness]);

  const currentMode = d.modes.find((m) => m.w === d.currentW && m.h === d.currentH);
  const rates = currentMode?.rates ?? [];

  const applyMode = async (w: number, h: number, hz: number) => {
    const res = await call<{ ok: boolean; before?: { w: number; h: number; hz: number }; wanted?: { w: number; h: number; hz: number } }>(
      "hw.setMode",
      { gdi: d.gdi, w, h, hz },
    );
    if (res?.ok && res.before && res.wanted) onModeChanged(res.before, res.wanted);
  };

  return (
    <div className="hw-card">
      <div className="row" style={{ gap: 10 }}>
        <span className="hw-icon-tile" style={{ background: "color-mix(in srgb, #2EC4D6 20%, transparent)", color: "#2EC4D6" }}>
          <Glyph code="E7F4" size={16} />
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: fs(15) }}>{d.name}</span>
            {d.primary && <><span className="grow" /><span className="pill accent-soft">{t("mainDisplay")}</span></>}
          </div>
          <div className="muted small">{d.summary}</div>
        </div>
      </div>

      {d.modes.length > 0 && (
        <>
          <SettingRow title={t("resolution")}>
            <Combo
              className="hw-select"
              value={`${d.currentW}x${d.currentH}`}
              options={d.modes.map((m) => ({ value: `${m.w}x${m.h}`, label: `${m.w} × ${m.h}` }))}
              onChange={(val) => {
                const [w, h] = val.split("x").map(Number);
                const m = d.modes.find((x) => x.w === w && x.h === h);
                const hz = m?.rates.includes(d.currentHz) ? d.currentHz : m?.rates[0] ?? d.currentHz;
                applyMode(w, h, hz);
              }}
            />
          </SettingRow>
          <SettingRow title={t("refreshRate")} desc={t("refreshRateDesc")}>
            <Combo
              className="hw-select"
              value={d.currentHz}
              options={rates.map((hz) => ({ value: hz, label: `${hz} Hz` }))}
              onChange={(val) => applyMode(d.currentW, d.currentH, Number(val))}
            />
          </SettingRow>
        </>
      )}

      <SettingRow title="HDR" desc={d.hdrSupported ? t("hdrDesc") : t("hdrNoSupport")}>
        {d.hdrSupported && (
          <ToggleSwitch checked={d.hdrOn} onChange={(on) => fire("hw.setHdr", { gdi: d.gdi, on })} />
        )}
      </SettingRow>

      {d.brightnessReady && (
        <SettingRow
          title={t("brightness")}
          desc={
            d.brightness !== null
              ? (d.internal ? t("brightnessBuiltin") : t("brightnessDdc"))
              : (d.internal ? t("brightnessNoWin") : t("brightnessNoDdc"))
          }
        >
          {d.brightness !== null && (
            <div className="row" style={{ gap: 8 }}>
              <input
                type="range"
                min={0}
                max={100}
                value={bright}
                style={{ width: 160, accentColor: "var(--accent)" }}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBright(v);
                  window.clearTimeout(brightTimer.current);
                  brightTimer.current = window.setTimeout(() => fire("hw.setBrightness", { gdi: d.gdi, value: v }), 240);
                }}
              />
              <span style={{ minWidth: 38, textAlign: "right", fontWeight: 600 }}>{bright}%</span>
            </div>
          )}
        </SettingRow>
      )}

      <SettingRow
        title={t("colourProfile")}
        desc={
          d.colorProfiles.length > 1 || (d.colorProfiles.length === 1 && !d.colorDefault)
            ? (d.hdrOn ? t("colourProfileHdr") : t("colourProfileSdr"))
            : t("colourProfileHint")
        }
      >
        {d.colorProfiles.length > 1 || (d.colorProfiles.length === 1 && !d.colorDefault) ? (
          <Combo
            className="hw-select"
            value={d.colorDefault ?? ""}
            options={d.colorProfiles.map((p) => ({ value: p.path, label: p.name }))}
            onChange={(val) => fire("hw.setColorProfile", { gdi: d.gdi, path: val })}
          />
        ) : (
          <span style={{ fontWeight: 600 }}>{d.colorDefaultName}</span>
        )}
      </SettingRow>

      <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 4 }}>
        <button className="btn flat" onClick={() => fire("hw.openUri", { uri: "ms-settings:display" })}>
          {t("displaySettings")} <Glyph code="E8A7" size={11} />
        </button>
        <button className="btn flat" onClick={() => fire("hw.openUri", { uri: "ms-settings:display-advanced" })}>
          {t("advancedDisplay")} <Glyph code="E8A7" size={11} />
        </button>
        <button className="btn flat" onClick={() => fire("hw.openUri", { uri: "ms-settings:display-advancedcolor" })}>
          {t("colourManagement")} <Glyph code="E8A7" size={11} />
        </button>
      </div>
    </div>
  );
}

function SwitchesCard({ switches }: { switches: HardwareState["switches"] }) {
  return (
    <div className="hw-card">
      <div className="row" style={{ gap: 10 }}>
        <span className="hw-icon-tile" style={{ background: "color-mix(in srgb, #9A7CFF 20%, transparent)", color: "#9A7CFF" }}>
          <Glyph code="E7FC" size={16} />
        </span>
        <div>
          <div style={{ fontWeight: 600, fontSize: fs(15) }}>{t("graphicsSettingsTitle")}</div>
          <div className="muted small">{t("graphicsSettingsSub")}</div>
        </div>
      </div>

      <SettingRow title={t("hagsTitle")} desc={switches.hags === null ? t("hagsNone") : t("hagsDesc")}>
        <ToggleSwitch checked={switches.hags === true} disabled={switches.hags === null} onChange={(on) => fire("hw.setHags", { on })} />
      </SettingRow>

      <SettingRow title={t("nightLight")} desc={switches.nightLight === null ? t("nightLightNone") : t("nightLightDesc")}>
        <ToggleSwitch checked={switches.nightLight === true} disabled={switches.nightLight === null} onChange={(on) => fire("hw.setNightLight", { on })} />
      </SettingRow>

      <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 6 }}>
        <button className="btn flat" onClick={() => fire("hw.openUri", { uri: "ms-settings:display-advancedgraphics" })}>
          {t("graphicsSettings")} <Glyph code="E8A7" size={11} />
        </button>
        <button className="btn flat" onClick={() => fire("hw.openUri", { uri: "ms-settings:display-hdr" })}>
          {t("hdrSettings")} <Glyph code="E8A7" size={11} />
        </button>
        <button className="btn flat" onClick={() => fire("hw.openUri", { uri: "ms-settings:nightlight" })}>
          {t("nightLight")} <Glyph code="E8A7" size={11} />
        </button>
      </div>
    </div>
  );
}

export function SettingRow({ title, desc, children }: { title: string; desc?: string; children?: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="grow" style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{title}</div>
        {desc && <div className="muted small">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

/** HardwarePage's ToggleSwitch: the switch with its On / Off word beside it, as WinUI draws it. */
export function ToggleSwitch({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} className="toggle-with-state" onClick={() => onChange(!checked)}>
      <span className={"win-toggle" + (checked ? " on" : "")}><span className="win-toggle-knob" /></span>
      <span className="settings-state">{checked ? t("xOn") : t("xOff")}</span>
    </button>
  );
}
