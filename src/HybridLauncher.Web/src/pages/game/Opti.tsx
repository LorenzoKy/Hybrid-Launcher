import { useEffect, useRef, useState, type ReactNode } from "react";
import { fire, useStore } from "../../bridge";
import { GI } from "../../components/LIcon";
import { Combo, FlyHead, FlyItem, FlyoutHere } from "../../components/Flyout";
import { isExperimentEnabled } from "../../experiments";
import { t } from "../../strings";
import type { GameState, GameTabInfo, OptiState } from "../../types";
import { Card, OfflineCard } from "./tabs";
import { AsiCard, CustomDllCard, KeysBlock } from "./OptiExtras";
import { OptiIniSections } from "./OptiIni";
import { OptiNotesSection, OptiWikiPreviewCard, OptiWikiSection, SavedVersionsCard } from "./OptiSide";

// The OptiScaler tab as GamePage's OptiCard draws it: the state of the folder at the top, then one block with the build (its
// source and version), the setup answers folded under it, Install and what to do once installed, the job's progress and log.
// Beside it the links. Everything comes from Web/OptiFeed.cs ("opti"), clicks go back as "opti.do".

const act = (action: string, arg = "") => fire("opti.do", { action, arg });

const TONES: Record<OptiState["state"], string> = { installed: "#2EA043", missing: "#D29922", found: "#388BFD", none: "#8B949E" };
const STATE_GLYPH: Record<OptiState["state"], string> = { installed: "E73E", missing: "E7BA", found: "E946", none: "E896" };

const CHANNELS: { id: OptiState["channel"]; glyph: string; label: () => string; tip: () => string }[] = [
  { id: "Stable", glyph: "E930", label: () => t("oStable"), tip: () => t("oStableTip") },
  { id: "Nightly", glyph: "E708", label: () => t("oNightly"), tip: () => t("oNightlyTip") },
  { id: "Fork", glyph: "E943", label: () => t("oFork"), tip: () => t("oForkTip") },
  { id: "Custom", glyph: "E90F", label: () => t("oCustom"), tip: () => t("oCustomTip") },
];

export function OptiTab({ game, info }: { game: GameState; info: GameTabInfo }) {
  const o = useStore((s) => s.opti);
  useEffect(() => {
    fire("opti.open", { id: game.id });
    return () => fire("opti.close", {});
  }, [game.id]);

  if (game.notInstalled)
    return (
      <OfflineCard game={game} info={info} />
    );
  if (!o || o.id !== game.id) return <div className="gp-card" style={{ minHeight: 240 }} />;
  return (
    <div className="op-stack">
    <div id="sec-opti-install" className="op-grid">
      <section className="gp-card op-card">
        <Status o={o} />
        <div className="op-body">
          <Build o={o} />
          <Setup o={o} />
          <Install o={o} />
          <KeysBlock o={o} />
        </div>
      </section>
      <div id="sec-opti-plugins" className="op-plugins">
        <AsiCard o={o} />
        <CustomDllCard o={o} />
      </div>
      <div className="op-side">
        <OptiWikiPreviewCard gameId={o.id} onOpen={() => document.getElementById("sec-opti-wiki")?.scrollIntoView({ behavior: "smooth" })} />
        <SavedVersionsCard o={o} />
        <Card title={t("oLinks")}>
          <div className="op-links">
            <button className="link op-link-row" title={t("oGithubTip")} onClick={() => act("github")}>
              <GI code="E943" size={15} /> {t("oGithub")}
            </button>
            <button className="link op-link-row" title={t("oDiscordTip")} onClick={() => act("discord")}>
              <GI code="E8BD" size={15} /> {t("oDiscord")}
            </button>
          </div>
        </Card>
      </div>
    </div>
    <div className="sec-rule" style={{ "--tint": "#F2B82E" } as React.CSSProperties} />
    <OptiIniSections o={o} />
    <div className="sec-rule" style={{ "--tint": "#22B8B0" } as React.CSSProperties} />
    <OptiWikiSection gameId={o.id} />
    <div className="sec-rule" style={{ "--tint": "#3FC2A0" } as React.CSSProperties} />
    <OptiNotesSection o={o} />
    </div>
  );
}

function Status({ o }: { o: OptiState }) {
  const tone = TONES[o.state];
  const [swapOpen, setSwapOpen] = useState(false);
  return (
    <div className="op-head" style={{ background: `linear-gradient(100deg, ${tone}22, ${tone}00 56%)` }}>
      <span className="op-state" style={{ color: tone, background: `${tone}1F`, boxShadow: `inset 0 0 0 1px ${tone}3D` }}>
        <GI code={STATE_GLYPH[o.state]} size={21} />
      </span>
      <div className="op-head-text">
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className="op-headline" title={o.headlineTip ?? undefined}>{o.headline}</span>
          {o.tag && <span className="op-badge" title={t("oTagTip")}>{o.tag}</span>}
        </div>
        {o.build && <div className="op-build">{o.build}</div>}
        {o.detail && <div className="muted small">{o.detail}</div>}
        {(o.dll || o.built || o.date || o.files || o.nr) && (
          <div className="op-chips">
            {o.dll && (
              <span style={{ position: "relative" }}>
                <button className="op-chip clickable" title={t("oDllTip")} onClick={() => !o.busy && setSwapOpen(!swapOpen)}>
                  <GI code="E8A5" size={12} /> {o.dll} <GI code="E70D" size={10} style={{ opacity: 0.7 }} />
                </button>
                {swapOpen && (
                  <Menu onClose={() => setSwapOpen(false)}>
                    <FlyHead>{t("oLoadAs")}</FlyHead>
                    {o.swap.map((x) => (
                      <FlyItem key={x.name} role="menuitemradio" checked={x.current} disabled={!x.enabled} desc={x.text || undefined} onSelect={() => act("swap", x.name)}>{x.name}</FlyItem>
                    ))}
                  </Menu>
                )}
              </span>
            )}
            {o.built && <span className="op-chip" title={t("oBuiltTip")}><GI code="E90F" size={12} /> {o.built}</span>}
            {o.date && <span className="op-chip" title={t("oDateTip")}><GI code="E787" size={12} /> {o.date}</span>}
            {o.files && <span className="op-chip"><GI code="EDA2" size={12} /> {o.files}</span>}
            {o.nr && <span className="op-chip" title={t("oNrTip")}><i style={{ width: 6, height: 6, borderRadius: 3, background: "#76B900" }} /> DLSS NR</span>}
          </div>
        )}
      </div>
      <div className="op-head-right">
        {o.update && (
          <button className="op-update" title={o.update} disabled={o.busy} onClick={() => act("update")}>
            <GI code="E896" size={12} /> {t("oUpdateAvailable")}
          </button>
        )}
        <span className="op-pill" style={{ background: `${tone}38`, boxShadow: `inset 0 0 0 1px ${tone}55` }}>{o.pill}</span>
      </div>
    </div>
  );
}

function Build({ o }: { o: OptiState }) {
  const [importOpen, setImportOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const compactNotify = isExperimentEnabled("optiCompactNotify");
  const custom = o.channel === "Custom";
  const fork = o.forks.find((f) => f.repo === o.fork);
  return (
    <div className="op-build-well">
      <div className="op-channels" role="radiogroup">
        {CHANNELS.map((c) => {
          const on = o.channel === c.id;
          return (
            <button
              key={c.id}
              role="radio"
              aria-checked={on}
              className={"op-channel" + (on ? " on" : "")}
              title={c.tip()}
              disabled={o.busy}
              onClick={() => act("channel", c.id)}
            >
              <GI code={c.glyph} size={14} />
              <span className="ellipsis">{c.label()}</span>
            </button>
          );
        })}
      </div>

      {o.channel === "Fork" && (
        <div className="op-ver-row">
          <div className="op-ver-pick">
            <span className="op-field-ic" aria-hidden><GI code="E943" size={14} /></span>
            <Combo
              className="op-picker"
              disabled={o.busy}
              value={o.fork ?? ""}
              options={[
                ...(!o.fork ? [{ value: "", label: t("oChooseFork") }] : []),
                ...o.forks.map((f) => ({ value: f.repo, label: f.name })),
              ]}
              onChange={(v) => act("fork", v)}
            />
          </div>
          <div className="op-ver-tools">
            <button className="btn" disabled={o.busy} title={t("oAddForkTip")} onClick={() => act("addFork")}>
              <GI code="E710" size={13} /> {t("oAddFork")}
            </button>
            <button className="btn ghost icon-btn op-uninstall" disabled={o.busy || !fork?.user} title={t("oRemoveForkTip")} onClick={() => fork && act("removeFork", fork.repo)}>
              <GI code="E74D" size={13} />
            </button>
          </div>
        </div>
      )}

      <div className="op-ver-row">
        <div className="op-ver-pick">
          <span className="op-field-ic" aria-hidden><GI code="E8EC" size={14} /></span>
          <Combo
            className="op-picker"
            disabled={o.busy || o.versions.length === 0}
            title={o.customTip ?? undefined}
            value={o.version < 0 ? "" : o.version}
            options={o.versions.length === 0 ? [{ value: "", label: o.placeholder }] : o.versions.map((v, i) => {
              // "v0.9.4 · 2026-06-18": the version, its date on the right of the row.
              const cut = v.lastIndexOf(" · ");
              return cut > 0 ? { value: i, label: v.slice(0, cut), trailing: v.slice(cut + 3), title: v } : { value: i, label: v };
            })}
            onChange={(v) => act("version", v)}
          />
        </div>
        <div className="op-ver-tools">
          {compactNotify && o.notify && (
            <button
              type="button"
              role="switch"
              aria-checked={o.notify.on}
              aria-label={o.notify.text}
              title={o.notify.text}
              className={"btn op-notify-pill" + (o.notify.on ? " on" : "")}
              onClick={() => act("notify", o.notify!.on ? "off" : "on")}
            >
              <GI code="EA8F" size={14} />
              <span>{t("tabNotifications")}</span>
              <span className="op-notify-dot" aria-hidden />
              <span className="op-notify-state">{o.notify.on ? t("xOn") : t("xOff")}</span>
            </button>
          )}
          {!custom && (
            <button className="btn flat op-notes-btn" onClick={() => act("releases")}>
              <GI code="E8A5" size={13} /> {t("oReleaseNotes")}
            </button>
          )}
          {custom && (
            <>
              <span style={{ position: "relative" }}>
                <button className="btn" disabled={o.busy} title={t("oImportTip")} onClick={() => setImportOpen(!importOpen)}>
                  <GI code="E8B5" size={13} /> {t("oImport")}
                </button>
                {importOpen && (
                  <Menu onClose={() => setImportOpen(false)}>
                    <FlyItem glyph="E8B7" onSelect={() => { setImportOpen(false); act("importFolder"); }}>{t("oFromFolder")}</FlyItem>
                    <FlyItem glyph="F012" onSelect={() => { setImportOpen(false); act("importArchive"); }}>{t("oFromArchive")}</FlyItem>
                  </Menu>
                )}
              </span>
              <span style={{ position: "relative" }}>
                <button className="btn icon-btn" disabled={o.busy} title={t("oMore")} onClick={() => setMoreOpen(!moreOpen)}>
                  <GI code="E712" size={13} />
                </button>
                {moreOpen && (
                  <Menu onClose={() => setMoreOpen(false)}>
                    <FlyItem glyph="E838" onSelect={() => { setMoreOpen(false); act("customFolder"); }}>{t("oOpenCustom")}</FlyItem>
                    <FlyItem glyph="E72C" onSelect={() => { setMoreOpen(false); act("customRefresh"); }}>{t("oRefresh")}</FlyItem>
                    <FlyItem glyph="E74D" disabled={o.version < 0} onSelect={() => { setMoreOpen(false); act("removeBuild"); }}>{t("oDeleteBuild")}</FlyItem>
                  </Menu>
                )}
              </span>
            </>
          )}
        </div>
      </div>

      {(o.channel === "Fork" && o.fork) || o.hint ? (
        <div className="op-build-hint muted small">
          <GI code="E946" size={12} />
          {o.channel === "Fork" && o.fork ? (
            <button className="link" style={{ padding: 0 }} onClick={() => fire("game.open", { url: `https://github.com/${o.fork}` })}>github.com/{o.fork}</button>
          ) : (
            <span>{o.hint}</span>
          )}
        </div>
      ) : null}

      {!compactNotify && o.notify && (
        <div className="op-row">
          <GI code="EA8F" size={16} />
          <div className="grow">
            <div>{t("oNotify")}</div>
            <div className="muted small">{o.notify.text}</div>
          </div>
          <Switch on={o.notify.on} onChange={(on) => act("notify", on ? "on" : "off")} words />
        </div>
      )}
    </div>
  );
}

function Setup({ o }: { o: OptiState }) {
  const [open, setOpen] = useState(false);
  const s = o.setup;
  const set = (key: string, v: string | number | boolean) => act("setup", `${key}=${typeof v === "boolean" ? (v ? 1 : 0) : v}`);
  return (
    <div className={"op-expander" + (open ? " open" : "")} style={o.busy ? { opacity: 0.5, pointerEvents: "none" } : undefined}>
      <button className="op-expander-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="op-setup-badge" aria-hidden><GI code="E9E9" size={16} /></span>
        <div className="grow" style={{ textAlign: "left", minWidth: 0 }}>
          <div className="op-setup-title">{t("oSetup")}</div>
          <div className="op-summary-chips" title={s.starTip ?? undefined}>
            {s.summary.map((p, i) => (
              <span key={i} className={"op-sum-chip" + (p.startsWith("★") ? " star" : i === 0 ? " dll" : "")}>{p}</span>
            ))}
          </div>
        </div>
        <GI code="E70D" size={12} className={"ini-chev" + (open ? " open" : "")} />
      </button>
      {open && (
        <div className="op-expander-body">
          <div className="muted small">{t("oSetupD")}</div>
          <div className="op-answers">
            <Answer title={t("oDllName")}>
              <Combo
                style={{ minWidth: 170 }}
                value={s.dll}
                options={s.dlls.map((d) => ({ value: d, label: d }))}
                onChange={(v) => set("dll", v)}
              />
            </Answer>
            <Answer title={t("oGpu")} desc={s.gpuHint}>
              <Combo
                style={{ minWidth: 170 }}
                value={s.gpu}
                options={[
                  { value: 0, label: t("oAutoDetect") },
                  { value: 1, label: "AMD / Intel" },
                  { value: 2, label: "Nvidia" },
                ]}
                onChange={(v) => set("gpu", v)}
              />
            </Answer>
            <Answer title={t("oSpoofing")} desc={t("oSpoofingD")} off={s.nvidia}>
              <Switch on={s.spoofing} onChange={(on) => set("spoofing", on)} words />
            </Answer>
            <Answer title="OptiPatcher" desc={s.patcherHint} off={s.nvidia}>
              <Switch on={s.patcher} onChange={(on) => set("patcher", on)} words />
            </Answer>
            <Answer title={t("oOldFiles")} desc={t("oOldFilesD")}>
              <Switch on={s.oldFiles} onChange={(on) => set("oldFiles", on)} words />
            </Answer>
          </div>
        </div>
      )}
    </div>
  );
}

function Install({ o }: { o: OptiState }) {
  const [logOpen, setLogOpen] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);
  const running = o.job?.mine;
  useEffect(() => {
    if (running) setLogOpen(true);
  }, [running]);
  useEffect(() => {
    if (o.logFailed) setLogOpen(true);
  }, [o.logFailed]);
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [o.log, logOpen]);
  return (
    <div className="op-block">
      <div className="op-actions-well">
        <div className="op-actions">
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button className="btn accent op-install" disabled={!o.canInstall} title={o.installHint || t("oInstallTip")} onClick={() => act("install")}>
              <GI code="E896" size={15} /> {o.installLabel}
            </button>
            <button className="btn op-act" disabled={!o.canInstall} title={t("oBatTip")} onClick={() => act("bat")}>
              <GI code="E756" size={14} /> {t("oBat")}
            </button>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {o.ini && (
              <button className="btn op-act" title={t("oIniTip")} onClick={() => act("openIni")}>
                <GI code="E8A5" size={14} /> {t("oOpenIni")}
              </button>
            )}
            {o.canUninstall && (
              <button className="btn op-act op-uninstall" disabled={o.busy} onClick={() => act("uninstall")}>
                <GI code="E74D" size={14} /> {t("oUninstall")}
              </button>
            )}
          </div>
        </div>
      </div>
      {o.job && (
        <div className="op-progress">
          <div className="row" style={{ gap: 8 }}>
            <span className="grow small">{o.job.mine ? o.job.stage : o.job.what}</span>
            {o.job.mine && <button className="btn" onClick={() => act("cancel")}>{t("aCancel")}</button>}
          </div>
          <div className={"op-bar" + (o.job.fraction > 0 ? "" : " busy")}>
            <i style={{ width: o.job.fraction > 0 ? `${Math.round(o.job.fraction * 100)}%` : undefined }} />
          </div>
        </div>
      )}
      {o.log && (
        <div className={"op-expander" + (logOpen ? " open" : "") + (o.logFailed ? " op-log-failed" : "")}>
          <button className="op-expander-head" aria-expanded={logOpen} onClick={() => setLogOpen(!logOpen)}>
            <GI code={o.logFailed ? "E7BA" : "E756"} size={14} />
            <span className="grow" style={{ textAlign: "left" }}>{t("oLog")}</span>
            <GI code="E70D" size={12} className={"ini-chev" + (logOpen ? " open" : "")} />
          </button>
          {logOpen && <pre ref={logRef} className="op-log selectable">{o.log}</pre>}
        </div>
      )}
    </div>
  );
}

export function Answer({ title, desc, off, children }: { title: string; desc?: string; off?: boolean; children: ReactNode }) {
  return (
    <div className="settings-row" style={off ? { opacity: 0.5, pointerEvents: "none" } : undefined}>
      <div className="settings-row-text">
        <div className="settings-row-title">{title}</div>
        {desc && <div className="settings-row-desc">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

export function Switch({ on, onChange, words }: { on: boolean; onChange: (on: boolean) => void; words?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="toggle-with-state" onClick={() => onChange(!on)}>
      <span className={"win-toggle" + (on ? " on" : "")}><span className="win-toggle-knob" /></span>
      {words && <span className="settings-state">{on ? t("xOn") : t("xOff")}</span>}
    </button>
  );
}

/** A menu under the element it sits in (its button's wrapper), drawn by the app's one Flyout. */
export const Menu = FlyoutHere;
