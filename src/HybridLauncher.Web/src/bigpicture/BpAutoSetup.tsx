// Big Picture's Auto setup tab (rebuilt in 3.0.0-rc.10 in the flat PS5 look of Settings): the mods for this game on the
// left as a list (A ticks one, Right opens its options), the chosen mod's rows on the right (an Install switch, its
// build and version as choices, its actions), and a last entry, "This game", with what concerns every mod at once. The
// button that runs the plan sits on top with what it will do.
import { useEffect, useState } from "react";
import { fire, useStore } from "../bridge";
import { Glyph } from "../icons";
import { t, tx, useTx } from "../strings";
import type { AutoItemState, AutoState } from "../types";
import { playBpSound } from "./bpAudio";
import { Head, Note, RowAction, RowChoice, RowInfo, RowToggle } from "./BpRows";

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

/** The id of the last entry of the list (what concerns every mod of the game). */
const GAME = "__game";

export function BpAutoSetup({ gameId }: { gameId: string }) {
  useTx();
  const a = useStore((s) => s.auto);

  useEffect(() => {
    fire("auto.open", { id: gameId });
    return () => fire("auto.close", {});
  }, [gameId]);

  if (!a || a.id !== gameId) {
    return (
      <div className="bp-ps-settings bp-auto-ps bp-auto-wait">
        <div className="spinner" />
      </div>
    );
  }

  if (a.missingDir) {
    return (
      <div className="bp-ps-settings bp-auto-ps">
        <h2 className="bp-ps-cat-title">{t("auTitle")}</h2>
        <Note>{t("auPickExe")}</Note>
      </div>
    );
  }

  return <BpAutoPlan a={a} />;
}

/** What the state of a mod reads as, in a few words. */
function stateText(it: AutoItemState): string {
  const removing = it.inGame && !it.replaceable && it.checked;
  if (removing) return tx("Will be uninstalled");
  if (it.inGame && it.checked) return tx("Will be replaced");
  if (!it.inGame && it.checked) return it.canTick ? tx("Will be installed") : it.pill ?? tx("Will be installed");
  if (it.inGame) return tx("Installed");
  return it.pill ?? tx("Not installed");
}

function BpAutoPlan({ a }: { a: AutoState }) {
  const items = a.items ?? [];
  // Nothing picked yet = the first mod (the list may still be empty while the game's folder is read).
  const [picked, setSel] = useState<string | null>(null);
  const sel = picked === GAME || items.some((i) => i.id === picked) ? picked! : items[0]?.id ?? GAME;
  const active = items.find((i) => i.id === sel) ?? null;
  const running = !!a.running;
  const toInstall = items.filter((i) => i.state === "Update" || (!i.inGame && i.checked));
  const order = new Map(toInstall.map((m, idx) => [m.id, idx + 1]));
  const facts = (a.facts ?? []).map((f) => f.text);
  if (a.reading) facts.push(t("auReading"));

  return (
    <div className="bp-ps-settings bp-auto-ps">
      <header className="bp-auto-top">
        <div className="bp-auto-top-copy">
          <h2 className="bp-ps-cat-title">{t("auTitle")}</h2>
          {facts.length > 0 && <div className="bp-auto-facts">{facts.join("  ·  ")}</div>}
        </div>
        <div className="bp-auto-go" data-bp-zone="hub-actions" data-bp-flow="row">
          <button
            type="button"
            className="bp-auto-go-btn primary"
            disabled={!a.canGo}
            onClick={() => {
              playBpSound("launch");
              auDo("run");
            }}
          >
            <Glyph code="E896" size={20} />
            <span>{a.goLabel}</span>
          </button>
          {a.canUninstall && (
            <button
              type="button"
              className="bp-auto-go-btn danger"
              onClick={() => {
                playBpSound("select");
                auDo("uninstallTicked");
              }}
            >
              <Glyph code="E74D" size={18} />
              <span>{a.uninstallLabel}</span>
            </button>
          )}
        </div>
      </header>

      {(toInstall.length > 0 || a.status || running) && (
        <div className="bp-auto-plan">
          {toInstall.length > 0 && (
            <span className="bp-auto-plan-steps">
              <span className="bp-auto-plan-lbl">{t("auPlan")}</span>
              {toInstall.map((m, i) => (
                <span key={m.id}>
                  {i > 0 && <span className="bp-auto-plan-arrow">›</span>}
                  {m.name}
                </span>
              ))}
            </span>
          )}
          {a.status && <span className="bp-auto-plan-status">{a.status}</span>}
          {running && (
            <span className="bp-ps-bar bp-auto-plan-bar" aria-hidden>
              <span className={(a.progress ?? -1) < 0 ? "busy" : undefined} style={{ width: (a.progress ?? -1) >= 0 ? `${Math.round((a.progress ?? 0) * 100)}%` : "38%" }} />
            </span>
          )}
        </div>
      )}

      <div className="bp-ps-page bp-auto-page">
        <nav className="bp-ps-rail bp-auto-nav" data-bp-zone="auto-nav" aria-label={t("auTitle")}>
          {items.map((it) => {
            const l = look(it.id);
            const on = it.id === sel;
            return (
              <button
                key={it.id}
                type="button"
                className={"bp-ps-cat bp-auto-mod-row" + (on ? " on focused" : "") + (it.checked ? " ticked" : "")}
                onFocus={() => setSel(it.id)}
                onMouseEnter={() => setSel(it.id)}
                onClick={() => {
                  setSel(it.id);
                  if (!it.canTick) return;
                  playBpSound("toggle");
                  auDo("tick", { id: it.id, on: !it.checked });
                }}
              >
                <span className="bp-ps-icon" style={{ color: l.tint }}>
                  <Glyph code={l.glyph} size={22} />
                </span>
                <span className="bp-ps-copy">
                  <span className="bp-ps-label">{it.name}</span>
                  <span className="bp-ps-desc">{stateText(it)}</span>
                </span>
                <span className={"bp-auto-tick" + (it.checked ? " on" : "")} aria-hidden>
                  {it.checked && <Glyph code="E73E" size={14} />}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            className={"bp-ps-cat bp-auto-mod-row" + (sel === GAME ? " on focused" : "")}
            onFocus={() => setSel(GAME)}
            onMouseEnter={() => setSel(GAME)}
            onClick={() => setSel(GAME)}
          >
            <span className="bp-ps-icon">
              <Glyph code="E7FC" size={22} />
            </span>
            <span className="bp-ps-copy">
              <span className="bp-ps-label">{tx("All mods")}</span>
              <span className="bp-ps-desc">{tx("Read again, uninstall, results")}</span>
            </span>
          </button>
        </nav>

        <section className="bp-ps-body bp-auto-body" data-bp-zone="auto-body" key={sel} aria-label={active?.name ?? tx("All mods")}>
          {active ? <ModRows it={active} running={running} step={order.get(active.id) ?? null} details={!!a.details} /> : <GameRows a={a} running={running} />}
        </section>
      </div>
    </div>
  );
}

function ModRows({ it, running, step, details }: { it: AutoItemState; running: boolean; step: number | null; details: boolean }) {
  const op = it.options;
  const removing = it.inGame && !it.replaceable;
  const tick = (on: boolean) => {
    playBpSound("toggle");
    auDo("tick", { id: it.id, on });
  };
  const toggleLabel = removing ? tx("Uninstall") : it.inGame ? tx("Replace with a new copy") : tx("Install");
  const toggleDesc = !it.canTick
    ? it.pill ?? tx("Set up together with the mods it needs")
    : removing
      ? tx("Taken out of the game when you press Uninstall above")
      : step != null
        ? `${tx("Step")} ${step} · ${tx("installed in this order with the others")}`
        : undefined;

  return (
    <>
      <h2 className="bp-ps-cat-title">{it.name}</h2>
      {it.why && <Note>{it.why}</Note>}
      <div className="bp-ps-group">
        <RowToggle label={toggleLabel} desc={toggleDesc} on={it.checked} disabled={!it.canTick} onChange={tick} />
        {it.generic && <RowInfo label={t("rdxGeneric")} value={it.generic} />}
      </div>

      {op && (op.sources || op.versions || op.dlls || op.ways || op.mods || op.releases || op.modelText !== undefined || it.id === "reshade") && (
        <div className="bp-ps-group">
          <Head>{tx("Options")}</Head>
          {op.sources && (
            <RowChoice
              label={t("auBuild")}
              value={op.source}
              disabled={running || op.sources.length <= 1}
              options={op.sources.map((s) => ({ value: s.key, label: s.name }))}
              onChange={(v) => auDo("optiSource", { value: v })}
            />
          )}
          {it.id === "opti" && op.versions && (
            <RowChoice
              label={t("auVersion")}
              value={op.version}
              disabled={running || op.versions.length === 0}
              options={op.versions.length === 0 ? [{ value: "", label: op.error ?? t("gpLoading") }] : op.versions.map((v) => ({ value: v.tag ?? "", label: v.label }))}
              onChange={(v) => auDo("optiVersion", { value: v })}
            />
          )}
          {it.id === "opti" && op.dlls && (
            <RowChoice
              label={t("auFileName")}
              value={op.dll}
              disabled={running}
              options={op.dlls.map((d) => ({ value: d.value, label: d.label }))}
              onChange={(v) => auDo("optiDll", { value: v })}
            />
          )}
          {it.id === "reshade" && (
            <RowChoice
              label={t("auBuild")}
              value={op.addon ? "1" : "0"}
              disabled={running || !!op.addonLocked}
              options={[{ value: "0", label: t("rsStandard") }, { value: "1", label: t("rsAddon") }]}
              onChange={(v) => auDo("rsAddon", { on: v === "1" })}
            />
          )}
          {it.id === "reshade" && op.versions && op.versions.length > 0 && (
            <RowChoice
              label={t("auVersion")}
              value={op.version}
              disabled={running}
              options={op.versions.map((v) => ({ value: String(v), label: String(v) }))}
              onChange={(v) => auDo("rsVersion", { value: v })}
            />
          )}
          {op.ways && (
            <RowChoice
              label={t("auMethod")}
              value={op.way ?? ""}
              disabled={running}
              options={[...(!op.way ? [{ value: "", label: t("auSelectOne") }] : []), ...op.ways.map((w) => ({ value: w.id, label: w.name }))]}
              onChange={(v) => auDo("dlss5Way", { value: v })}
            />
          )}
          {op.modelText !== undefined && (
            <RowAction
              label="nvngx_dlssnr.dll"
              desc={op.modelText}
              value={op.hasModel ? t("d5Change") : t("auChooseFile")}
              disabled={running}
              onClick={() => {
                playBpSound("select");
                auDo("pickModel");
              }}
            />
          )}
          {op.mods && op.mods.length > 0 && (
            <RowChoice
              label={t("auMod")}
              value={op.mod}
              disabled={running}
              options={op.mods.map((m) => ({ value: m.name, label: m.label }))}
              onChange={(v) => auDo(it.id === "renodx" ? "renoMod" : "lumaMod", { value: v })}
            />
          )}
          {op.versions && (it.id === "luma" || it.id === "ultra") && op.versions.length > 0 && (
            <RowChoice
              label={t("auVersion")}
              value={op.version}
              disabled={running}
              options={op.versions.map((v) => ({ value: v.url ?? v.file ?? "", label: v.label }))}
              onChange={(v) => auDo(it.id === "luma" ? "lumaVersion" : "ultraVersion", { value: v })}
            />
          )}
          {op.releases && (
            <RowChoice
              label={t("auVersion")}
              value={op.release}
              disabled={running || op.releases.length === 0}
              options={op.releases.map((r) => ({ value: r.key, label: r.label }))}
              onChange={(v) => auDo("dxvkRelease", { value: v })}
            />
          )}
          {op.fixedWhy && <Note>{op.fixedWhy}</Note>}
        </div>
      )}

      {it.matchNote && <Note>{it.matchNote}</Note>}

      {details && it.settings.length > 0 && (
        <div className="bp-ps-group">
          <Head>{tx("What it sets")}</Head>
          {it.settings.map((s, i) => (
            <RowInfo key={i} label={s} value="" />
          ))}
        </div>
      )}

      {(it.id === "opti" || it.inGame) && (
        <div className="bp-ps-group">
          <Head>{tx("More")}</Head>
          {it.id === "opti" && (
            <>
              <RowAction glyph="E8B7" label={t("auAddFolder")} disabled={running} onClick={() => { playBpSound("select"); auDo("importFolder"); }} />
              <RowAction glyph="E7B8" label={t("auAddArchive")} disabled={running} onClick={() => { playBpSound("select"); auDo("importArchive"); }} />
              <RowAction glyph="E710" label={t("auAddFork")} disabled={running} onClick={() => { playBpSound("select"); auDo("addFork"); }} />
            </>
          )}
          {it.inGame && (
            <RowAction
              glyph="E74D"
              danger
              label={tx("Uninstall now")}
              desc={tx("Takes this mod out of the game and puts back what it replaced")}
              disabled={running}
              onClick={() => {
                playBpSound("select");
                auDo("uninstallOne", { id: it.id, name: it.name });
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

function GameRows({ a, running }: { a: AutoState; running: boolean }) {
  const ticked = (a.items ?? []).filter((i) => i.checked).length;
  return (
    <>
      <h2 className="bp-ps-cat-title">{tx("All mods")}</h2>
      <Note>{t("auSub")}</Note>
      <div className="bp-ps-group">
        <RowToggle
          label={tx("Show what each mod sets")}
          desc={tx("The settings each mod changes, under its options")}
          on={!!a.details}
          onChange={() => {
            playBpSound("toggle");
            auDo("details");
          }}
        />
        <RowAction glyph="E72C" label={t("auReadAgain")} desc={tx("Looks at the game's folder again")} disabled={!!a.reading || running} onClick={() => { playBpSound("select"); auDo("refresh"); }} />
        <RowAction glyph="E711" label={t("auClearAll")} disabled={ticked === 0 || !!a.busy} onClick={() => { playBpSound("select"); auDo("clear"); }} />
        <RowAction glyph="E74D" danger label={t("mUninstallAll")} disabled={!!a.busy} onClick={() => { playBpSound("select"); auDo("uninstallAll"); }} />
      </div>

      {a.results && a.results.length > 0 && (
        <div className="bp-ps-group">
          <Head>{t("auResults")}</Head>
          {a.results.map((r, i) => (
            <RowInfo key={i} label={r.name} value={<span className={r.ok ? "bp-auto-ok" : "bp-auto-fail"}>{r.text}</span>} />
          ))}
        </div>
      )}

      {a.resolved && a.resolved.length > 0 && (
        <div className="bp-ps-group">
          <Head>{t("auResolved")}</Head>
          {a.resolved.map((r, i) => (
            <Note key={i}>{r}</Note>
          ))}
        </div>
      )}

      {a.notHere && a.notHere.length > 0 && (
        <div className="bp-ps-group">
          <Head>{t("auNotHere")}</Head>
          {a.notHere.map((nh) => (
            <RowInfo key={nh.name} label={nh.name} value={nh.why} />
          ))}
        </div>
      )}
    </>
  );
}
