// The Auto tab in the shadcn/ui style: the same state and calls as pages/game/Auto.tsx (the app's "auto" feed, "auto.do"), laid out anew.
// A header with what was read about the game, the plan drawn as a chain of steps (the order the ticked mods go in), a card per mod
// with a switch and its choices, and a floating dock with the actions, so Install is always in reach while the cards scroll.
import { useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { fire, useStore } from "../bridge";
import { Glyph } from "../icons";
import { f, t } from "../strings";
import type { AutoItemState, AutoState, GameState, GameTabInfo } from "../types";
import { OfflineCard } from "../pages/game/tabs";
import { Badge, Button, Card, Switch, Tip, cn } from "./ui";
import { Combo, FlyItem, FlySep, FlyoutHere } from "../components/Flyout";

const auDo = (action: string, extra: Record<string, unknown> = {}) => fire("auto.do", { action, ...extra });

const LOOK: Record<string, { glyph: string; tint: string; openKey: "auOpenOpti" | "auOpenUltra" | "auOpenMods" }> = {
  opti: { glyph: "E740", tint: "#9A7CFF", openKey: "auOpenOpti" },
  dlss5: { glyph: "E945", tint: "#76B900", openKey: "auOpenMods" },
  reshade: { glyph: "E790", tint: "#F07F2A", openKey: "auOpenMods" },
  renodx: { glyph: "E706", tint: "#F2B82E", openKey: "auOpenMods" },
  luma: { glyph: "E793", tint: "#FF8A3D", openKey: "auOpenMods" },
  ultra: { glyph: "E8B9", tint: "#4FD6B0", openKey: "auOpenUltra" },
  dxvk: { glyph: "E7F4", tint: "#E84A5F", openKey: "auOpenMods" },
};
const MY = "#2EC7F0";
const look = (id: string) => LOOK[id] ?? { glyph: "EA86", tint: "#9A7CFF", openKey: "auOpenMods" as const };

const TONE_CLS: Record<string, string> = {
  good: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/30",
  accent: "bg-[var(--accent)]/18 text-[var(--accentText)] ring-[var(--accent)]/35",
  partial: "bg-amber-500/18 text-amber-300 ring-amber-400/35",
  bad: "bg-red-500/18 text-red-300 ring-red-400/35",
  neutral: "bg-white/[.055] text-white/85 ring-white/[.10]",
};
const TONE_DOT: Record<string, string> = {
  good: "bg-emerald-400",
  accent: "bg-[var(--accentText)]",
  partial: "bg-amber-400",
  bad: "bg-red-400",
};
const Fact = ({ tone, children, title }: { tone?: string | null; children: ReactNode; title?: string }) => {
  const dot = TONE_DOT[tone ?? ""];
  return (
    <span title={title} className={cn("inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-f12 font-medium tabular-nums ring-1 ring-inset", TONE_CLS[tone ?? "neutral"] ?? TONE_CLS.neutral)}>
      {dot && <i className={cn("size-1.5 shrink-0 rounded-full", dot)} />}
      {children}
    </span>
  );
};

export function ShadcnAuto({ game, info, onOpenTab }: { game: GameState; info: GameTabInfo; onOpenTab: (id: string) => void }) {
  const a = useStore((s) => s.auto);
  useEffect(() => {
    fire("auto.open", { id: game.id });
    return () => fire("auto.close", {});
  }, [game.id]);

  if (game.notInstalled) return <OfflineCard game={game} info={info} />;
  if (a && a.id === game.id && a.missingDir) {
    return (
      <Card className="flex items-start gap-3 rounded-[10px] border-0 p-5" style={{ background: "var(--cardGrad, var(--card))" }}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px]" style={{ background: `color-mix(in srgb, ${MY} 16%, rgba(255,255,255,0.03))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${MY} 32%, transparent)` }}>
          <Glyph code="E9F5" size={18} style={{ color: MY }} />
        </span>
        <div><div className="text-f16 font-semibold">{t("auTitle")}</div><div className="mt-1 text-f13 text-[var(--partial)]">{t("auPickExe")}</div></div>
      </Card>
    );
  }
  if (!a || a.id !== game.id) return <div className="center-pad"><div className="spinner" /></div>;
  return <Plan a={a} onOpenTab={onOpenTab} />;
}

function Plan({ a, onOpenTab }: { a: AutoState; onOpenTab: (id: string) => void }) {
  const items = a.items ?? [];
  const ticked = items.filter((i) => i.checked).length;
  const toInstall = items.filter((i) => i.state === "Update" || (!i.inGame && i.checked));
  const toRemove = items.filter((i) => i.inGame && !i.replaceable && i.checked);
  const installStepMap = new Map(toInstall.map((m, idx) => [m.id, idx + 1]));
  const running = !!a.running;
  const [tips, setTips] = useState(false);
  const cmdBtn = "h-[34px] gap-1.5 rounded-[7px] border-0 bg-[var(--control)] px-3.5 text-f13 font-normal text-[var(--text)] transition-[background-color,color] duration-[150ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[var(--control2)] hover:text-[var(--text)]";
  return (
    <div className="mx-auto flex w-full max-w-[1880px] flex-col gap-3.5">
      {/* Zone 1: Environment Header Card */}
      <Card className="flex flex-col gap-3.5 rounded-[10px] border-0 p-5" style={{ background: "var(--cardGrad, var(--card))" }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-[260px] flex-1 items-center gap-3.5">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-[10px]"
              style={{
                color: `color-mix(in srgb, ${MY} 85%, white)`,
                background: `color-mix(in srgb, ${MY} 16%, rgba(255,255,255,0.03))`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${MY} 32%, transparent)`,
              }}
            >
              <Glyph code="E9F5" size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="m-0 text-f18 font-semibold leading-snug text-[var(--text)]">{t("auTitle")}</h2>
              <p className="m-0 mt-1 text-f13 leading-relaxed text-[var(--text2)]">{t("auSub")}</p>
            </div>
          </div>

          <Button
            variant="ghost"
            className={cmdBtn}
            disabled={!!a.reading || running}
            onClick={() => auDo("refresh")}
          >
            <Glyph code="E72C" size={12} className={a.reading ? "spin-icon" : undefined} />
            <span>{t("auReadAgain")}</span>
          </Button>
        </div>

        {((a.facts && a.facts.length > 0) || a.reading) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--dividerSoft)] pt-3.5">
            {a.facts?.map((x) => <Fact key={x.text} tone={x.tone} title={x.tip ?? undefined}>{x.text}</Fact>)}
            {a.reading && (
              <span className="t-shimmer ml-1 text-f12 font-medium" data-text={t("auReading")}>{t("auReading")}</span>
            )}
          </div>
        )}
      </Card>

      {/* Zone 2: Plan & Action Command Bar */}
      <Card className="flex flex-col overflow-hidden rounded-[10px] border-0" style={{ background: "var(--cardGrad, var(--card))" }}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-[260px] flex-1 flex-col gap-1">
            <div className="flex min-h-[28px] items-center gap-2 overflow-hidden">
              <span className="shrink-0 text-f14 font-semibold tracking-[0.01em] text-[var(--text)]">{t("auPlan")}</span>
              {ticked > 0 && (
                <span className="shrink-0 rounded-full bg-white/[.08] px-2 py-px text-f11 font-semibold tabular-nums text-[var(--text2)]">
                  {ticked}
                </span>
              )}
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto" title={t("auInstallOrder")}>
                {toInstall.map((m, idx) => (
                  <span key={m.id} className="inline-flex shrink-0 items-center gap-1.5">
                    {idx > 0 && <span className="text-f11 text-[var(--text3)]">&rarr;</span>}
                    <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-[var(--layer)] px-2 py-0.5 text-f12 font-normal text-[var(--text)]">
                      <span
                        className="inline-flex size-4 items-center justify-center rounded-[4px] text-f10 font-semibold tabular-nums"
                        style={{ background: `color-mix(in srgb, ${look(m.id).tint} 22%, transparent)`, color: look(m.id).tint }}
                      >
                        {idx + 1}
                      </span>
                      <Glyph code={look(m.id).glyph} size={11} style={{ color: look(m.id).tint }} />
                      <span>{m.name}</span>
                    </span>
                  </span>
                ))}
                {toRemove.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-red-400/35 bg-red-500/15 px-2 py-0.5 text-f12 font-medium text-red-200"
                  >
                    <Glyph code="E74D" size={10} />
                    <span>{m.name}</span>
                  </span>
                ))}
              </div>
            </div>

            {(running || a.reading) && a.status ? (
              <span className="t-shimmer min-h-[18px] truncate text-f12 leading-[18px]" data-text={a.status} title={a.status}>
                {a.status}
              </span>
            ) : (
              <span className="min-h-[18px] truncate text-f12 leading-[18px] text-[var(--text3)]" title={a.status || undefined}>
                {a.status || "\u00A0"}
              </span>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <Button variant="ghost" className={cmdBtn} disabled={ticked === 0 || a.busy} onClick={() => auDo("clear")}>
              <Glyph code="E711" size={10} />{t("auClearAll")}
            </Button>
            <Button
              variant="ghost"
              className={cn(cmdBtn, a.details && "bg-[var(--accent)]/18 text-[var(--text)]")}
              onClick={() => auDo("details")}
            >
              <Glyph code={a.details ? "E70E" : "E70D"} size={11} />{a.details ? t("auHideDetails") : t("auShowDetails")}
            </Button>

            <span className="mx-0.5 hidden h-5 w-px bg-white/[.10] sm:block" aria-hidden />

            {a.canUninstall && (
              <Button
                variant="ghost"
                className={cn(cmdBtn, "bg-red-500/15 text-red-200 hover:bg-red-500/24 hover:text-[var(--text)]")}
                onClick={() => auDo("uninstallTicked")}
              >
                <Glyph code="E74D" size={12} />{a.uninstallLabel}
              </Button>
            )}
            <Tip text={t("mUninstallAllTip")}>
              <Button
                variant="ghost"
                className={cn(cmdBtn, "hover:bg-red-500/15 hover:text-red-200")}
                disabled={a.busy}
                onClick={() => auDo("uninstallAll")}
              >
                <Glyph code="E74D" size={12} />{t("mUninstallAll")}
              </Button>
            </Tip>

            <Button
              disabled={!a.canGo}
              onClick={() => auDo("run")}
              className="h-[34px] gap-1.5 rounded-[8px] bg-[var(--accent)] px-4 text-f13 font-semibold text-[var(--onAccent)] transition-[filter,transform,opacity] duration-[150ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[var(--accent)] hover:brightness-110 active:scale-[0.985] disabled:border-0 disabled:bg-[var(--control)] disabled:text-white/40"
            >
              <Glyph code="E896" size={12} />{a.goLabel}
            </Button>
          </div>
        </div>

        {running && (
          <div className="h-[3px] w-full overflow-hidden bg-white/[.08]">
            <div
              className={cn("h-full bg-[var(--accent)] transition-[width] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)]", (a.progress ?? -1) < 0 && "w-1/3 animate-pulse")}
              style={(a.progress ?? -1) >= 0 ? { width: `${Math.round((a.progress ?? 0) * 100)}%` } : undefined}
            />
          </div>
        )}
      </Card>

      {/* Zone 3: Mod Cards Grid directly on page canvas */}
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(max(min(100%,390px),calc((100%_-_24px)_/_3)),1fr))]">
        {items.map((it) => (
          <ModCard
            key={it.id}
            it={it}
            running={running}
            stepIndex={installStepMap.get(it.id) ?? null}
            onOpenTab={onOpenTab}
          />
        ))}
      </div>

      {a.notHere && a.notHere.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] bg-[var(--layer)] px-3.5 py-2.5">
          <span className="mr-1 text-f12 font-medium text-[var(--text3)]">{t("auNotHere")}</span>
          {a.notHere.map((n) => <Fact key={n.name} title={n.why}>{n.name}</Fact>)}
        </div>
      )}
      <span className="sr-only">{f("auTicked", ticked)}</span>

      {((a.results?.length ?? 0) > 0 || (a.resolved?.length ?? 0) > 0) && (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(max(min(100%,400px),calc((100%_-_24px)_/_3)),1fr))]">
          {a.results && a.results.length > 0 && (
            <Card className="flex flex-col gap-2.5 rounded-[10px] border-0 p-[18px]" style={{ background: "var(--cardGrad, var(--card))" }}>
              <h3 className="m-0 flex items-center gap-2 text-f16 font-semibold"><Glyph code="E9D5" size={16} style={{ color: "#3FC26A" }} />{t("auResults")}</h3>
              {a.results.map((r, i) => (
                <Line key={i} ok={r.ok} title={r.name} detail={r.text} action={!r.ok ? { label: t("open"), run: () => onOpenTab(r.target) } : undefined} />
              ))}
            </Card>
          )}
          {a.resolved && a.resolved.length > 0 && (
            <Card className="flex flex-col gap-2.5 rounded-[10px] border-0 p-[18px]" style={{ background: "var(--cardGrad, var(--card))" }}>
              <h3 className="m-0 flex items-center gap-2 text-f16 font-semibold"><Glyph code="E7BA" size={16} style={{ color: "#F07F2A" }} />{t("auResolved")}</h3>
              {a.resolved.map((r, i) => <Line key={i} ok title={r} />)}
            </Card>
          )}
        </div>
      )}

      {/* Good to know Accordion (transitions-dev 21-accordion) */}
      <Card className="t-acc overflow-hidden rounded-[10px] border-0" data-open={String(tips)} style={{ background: "var(--cardGrad, var(--card))" }}>
        <button
          type="button"
          className="t-acc-head flex w-full items-center gap-2.5 px-[18px] py-3.5 text-left transition-colors duration-[150ms] hover:bg-white/[.05]"
          onClick={() => setTips(!tips)}
          aria-expanded={tips}
        >
          <Glyph code="E82F" size={16} style={{ color: "var(--text2)" }} />
          <span className="grow text-f15 font-semibold">{t("auGoodToKnow")}</span>
          <span className="t-acc-chevron text-[var(--text3)]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6.5L8 10.5L12 6.5" />
            </svg>
          </span>
        </button>
        <div className="t-acc-panel">
          <div className="t-acc-panel-inner">
            <div className="grid grid-cols-1 gap-x-8 gap-y-2.5 border-t border-[var(--dividerSoft)] px-[18px] pb-[18px] pt-3.5 [@container(min-width:860px)]:grid-cols-2">
              {(["auTip1", "auTip2", "auTip3", "auTip4", "auTip5", "auTip6", "auTip7", "auTip8"] as const).map((k) => (
                <div key={k} className="flex items-start gap-2.5 text-f13 leading-relaxed text-[var(--text2)]">
                  <i className="mt-[8px] size-1.5 shrink-0 rounded-full bg-[var(--accentText)] opacity-75" />
                  <p className="m-0">{t(k).replace(/^•\s*/, "")}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Line({ ok, title, detail, action }: { ok: boolean; title: string; detail?: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex items-start gap-2.5 rounded-[7px] bg-[var(--layer)] px-3 py-2">
      <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full", ok ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300")}><Glyph code={ok ? "E73E" : "E711"} size={10} /></span>
      <div className="min-w-0 grow"><div className="text-f13 font-medium">{title}</div>{detail && <div className="text-f12 text-[var(--text3)]">{detail}</div>}</div>
      {action && <Button variant="ghost" size="sm" onClick={action.run}>{action.label}</Button>}
    </div>
  );
}

function Pick({ label, value, options, onChange, disabled, className, triggerClassName, invalid }: { label: string; value: string | undefined | null; options: { value: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean; className?: string; triggerClassName?: string; invalid?: boolean }) {
  const v = value && options.some((o) => o.value === value) ? value : undefined;
  return (
    <div data-no-toggle className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className={cn("text-f11 font-medium", invalid ? "text-red-400" : "text-[var(--text3)]")}>{label}</span>
      <Combo className={cn("w-full", triggerClassName)} style={{ maxWidth: "none" }} value={v ?? ""} placeholder={options[0]?.label ?? ""} options={options} onChange={onChange} disabled={disabled} />
    </div>
  );
}

function hasOptionsControls(it: AutoItemState): boolean {
  const op = it.options;
  if (!op) return false;
  if (op.sources || it.id === "reshade") return true;
  if (it.id === "opti" && (op.versions || op.dlls)) return true;
  if (op.ways || op.modelText !== undefined) return true;
  if (op.mods && op.mods.length > 0) return true;
  if (op.versions && (it.id === "luma" || it.id === "ultra") && op.versions.length > 0) return true;
  if (op.releases) return true;
  return false;
}

function ModCard({
  it,
  running,
  stepIndex,
  onOpenTab,
}: {
  it: AutoItemState;
  running: boolean;
  stepIndex: number | null;
  onOpenTab: (id: string) => void;
}) {
  const l = look(it.id);
  const op = it.options;
  const [addOpen, setAddOpen] = useState(false);
  const pillCls = it.pillTone === "good" ? "bg-emerald-500/18 text-emerald-300" : it.pillTone === "bad" ? "bg-red-500/20 text-red-300" : it.pillTone === "partial" ? "bg-amber-500/20 text-amber-300" : "bg-[var(--accent)]/20 text-[var(--accentText)]";
  const isReplace = it.state === "Update" || (it.inGame && !!it.replaceable && it.checked);
  const isRemove = it.inGame && !it.replaceable && it.checked;
  const isSelected = (!it.inGame && it.checked) || isReplace;
  const showOptions = hasOptionsControls(it);

  const handleCardClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!it.canTick) return;
    const target = e.target as HTMLElement | null;
    if (!target || !e.currentTarget.contains(target)) return;
    if (target.closest('button, a, input, select, [role="switch"], [role="combobox"], [role="menuitem"], [data-no-toggle]')) return;
    auDo("tick", { id: it.id, on: !it.checked });
  };

  return (
    <div
      onClick={handleCardClick}
      style={{ "--mod-tint": l.tint } as CSSProperties}
      className={cn(
        "au-mod-card group relative flex h-full flex-col gap-3.5 overflow-hidden rounded-[10px] border-0 p-[18px] select-none",
        it.canTick && "is-clickable cursor-pointer",
        isRemove
          ? "is-remove"
          : isSelected
            ? "is-selected"
            : it.inGame
              ? "is-installed"
              : ""
      )}
    >
      {/* Top 2px semantic state strip */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-[2px] transition-opacity duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
          isRemove ? "bg-red-500 opacity-100" : isSelected ? "opacity-100" : it.inGame ? "bg-emerald-400/55 opacity-100" : "opacity-0"
        )}
        style={isSelected && !isRemove ? { backgroundColor: l.tint } : undefined}
      />

      {/* Card Header */}
      <div className="flex items-start gap-3">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-[9px]"
          style={{
            color: l.tint,
            background: `color-mix(in srgb, ${l.tint} 15%, rgba(255,255,255,0.03))`,
            boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${l.tint} 28%, transparent)`,
          }}
        >
          <Glyph code={l.glyph} size={17} />
        </span>

        <div className="flex min-w-0 grow flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="text-f15 font-semibold leading-tight text-[var(--text)]">{it.name}</b>
            {it.pill && (
              <Badge className={cn("rounded-[5px] px-2 py-px text-f11 font-normal", isRemove ? "bg-red-500/20 text-red-200" : isReplace ? "bg-amber-500/20 text-amber-300" : pillCls)}>
                {isRemove ? t("oUninstall") : it.pill}
              </Badge>
            )}
            {it.generic && <Badge className="rounded-[5px] bg-amber-500/20 px-2 py-px text-f11 font-normal text-amber-300">{t("rdxGeneric")} ({it.generic})</Badge>}
          </div>
          <div className="text-f12_5 leading-[1.45] text-[var(--text2)]">{it.why}</div>
        </div>

        <Switch
          checked={it.checked}
          disabled={!it.canTick}
          aria-label={it.name}
          onCheckedChange={(on) => auDo("tick", { id: it.id, on })}
          className={cn(
            "mt-0.5",
            isRemove && "data-[state=checked]:bg-red-500"
          )}
        />
      </div>

      {/* Recessed Options Well */}
      {showOptions && op && (
        <div data-no-toggle className="flex flex-col gap-3 rounded-[8px] p-3.5" style={{ background: "var(--layerGrad, var(--layer))" }}>
          {(op.sources || it.id === "reshade") && (
            <div className="flex items-end gap-2">
              {op.sources && (
                <Pick
                  className="grow"
                  label={t("auBuild")}
                  disabled={running || op.sources.length <= 1}
                  value={op.source}
                  options={op.sources.map((s) => ({ value: s.key, label: s.name }))}
                  onChange={(v) => auDo("optiSource", { value: v })}
                />
              )}
              {it.id === "opti" && (
                <span className="relative shrink-0">
                  <Button variant="ghost" className="h-[34px] shrink-0 gap-1.5 rounded-[8px] border-0 bg-[var(--control)] px-3 text-f12_5 font-medium hover:bg-[var(--control2)]" disabled={running} onClick={() => setAddOpen((o) => !o)}>
                    <Glyph code="E710" size={12} />{t("auAddBuild")}
                  </Button>
                  {addOpen && (
                    <FlyoutHere placement="bottom-end" onClose={() => setAddOpen(false)}>
                      <FlyItem glyph="E8B7" onSelect={() => auDo("importFolder")}>{t("auAddFolder")}</FlyItem>
                      <FlyItem glyph="F012" onSelect={() => auDo("importArchive")}>{t("auAddArchive")}</FlyItem>
                      <FlySep />
                      <FlyItem glyph="E71B" onSelect={() => auDo("addFork")}>{t("auAddFork")}</FlyItem>
                    </FlyoutHere>
                  )}
                </span>
              )}
              {it.id === "reshade" && (
                <Pick
                  className="grow"
                  label={t("auBuild")}
                  disabled={running || !!op.addonLocked}
                  value={op.addon ? "1" : "0"}
                  options={[{ value: "0", label: t("rsStandard") }, { value: "1", label: t("rsAddon") }]}
                  onChange={(v) => auDo("rsAddon", { on: v === "1" })}
                />
              )}
            </div>
          )}

          {it.id === "opti" && (op.versions || op.dlls) && (
            <div className="flex items-end gap-2">
              {op.versions && (
                <Pick
                  className="grow"
                  label={t("auVersion")}
                  disabled={running || op.versions.length === 0}
                  value={op.version}
                  options={op.versions.length === 0 ? [{ value: "", label: op.error ?? t("gpLoading") }] : op.versions.map((v) => ({ value: v.tag ?? "", label: v.label }))}
                  onChange={(v) => auDo("optiVersion", { value: v })}
                />
              )}
              {op.dlls && (
                <Pick
                  className="min-w-[140px]"
                  label={t("auFileName")}
                  disabled={running}
                  value={op.dll}
                  options={op.dlls.map((d) => ({ value: d.value, label: d.label }))}
                  onChange={(v) => auDo("optiDll", { value: v })}
                />
              )}
            </div>
          )}

          {op.ways && (
            <Pick
              label={t("auMethod")}
              disabled={running}
              value={op.way ?? ""}
              invalid={!op.way}
              triggerClassName={!op.way ? "border-red-400/60 text-red-400 hover:border-red-400/85" : undefined}
              options={[...(!op.way ? [{ value: "", label: t("auSelectOne") }] : []), ...op.ways.map((w) => ({ value: w.id, label: w.name }))]}
              onChange={(v) => auDo("dlss5Way", { value: v })}
            />
          )}

          {op.modelText !== undefined && (
            <div className="flex flex-col gap-1">
              <span className="text-f11 font-medium text-[var(--text3)]">nvngx_dlssnr.dll</span>
              <div className="flex items-center gap-2">
                <span className={cn("grow truncate text-f12", !op.hasModel ? "font-medium text-red-400" : "text-[var(--text2)]")}>{op.modelText}</span>
                <Button variant="ghost" size="sm" className="h-7 rounded-[7px] border-0 bg-[var(--control)] px-2.5 text-f12 font-medium text-[var(--text)] hover:bg-[var(--control2)]" disabled={running} onClick={() => auDo("pickModel")}>{op.hasModel ? t("d5Change") : t("auChooseFile")}</Button>
              </div>
            </div>
          )}

          {it.id === "reshade" && op.versions && op.versions.length > 0 && (
            <Pick label={t("auVersion")} disabled={running} value={op.version} options={op.versions.map((v) => ({ value: String(v), label: String(v) }))} onChange={(v) => auDo("rsVersion", { value: v })} />
          )}

          {op.mods && op.mods.length > 0 && (
            <Pick label={t("auMod")} disabled={running} value={op.mod} options={op.mods.map((m) => ({ value: m.name, label: m.label }))} onChange={(v) => auDo(it.id === "renodx" ? "renoMod" : "lumaMod", { value: v })} />
          )}

          {op.versions && (it.id === "luma" || it.id === "ultra") && op.versions.length > 0 && (
            <Pick label={t("auVersion")} disabled={running} value={op.version} options={op.versions.map((v) => ({ value: v.url ?? v.file ?? "", label: v.label }))} onChange={(v) => auDo(it.id === "luma" ? "lumaVersion" : "ultraVersion", { value: v })} />
          )}

          {op.releases && (
            <Pick label={t("auVersion")} disabled={running || op.releases.length === 0} value={op.release} options={op.releases.map((r) => ({ value: r.key, label: r.label }))} onChange={(v) => auDo("dxvkRelease", { value: v })} />
          )}
        </div>
      )}

      {op?.fixedWhy && (
        <div className="flex items-start gap-2 rounded-[7px] bg-[var(--layer)] px-2.5 py-2 text-f12 leading-snug text-[var(--text2)]">
          <Glyph code="E946" size={12} className="mt-0.5 shrink-0 opacity-70" />
          <span>{op.fixedWhy}</span>
        </div>
      )}
      {it.matchNote && (
        <div className="flex items-start gap-2 rounded-[7px] bg-[var(--layer)] px-2.5 py-2 text-f12 leading-snug text-[var(--text2)]">
          <Glyph code="E946" size={12} className="mt-0.5 shrink-0 opacity-70" />
          <span>{it.matchNote}</span>
        </div>
      )}
      {it.settings.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 rounded-[8px] bg-[var(--layer)] px-3 py-2 p-0 text-f12 text-[var(--text2)]">
          {it.settings.map((s, i) => <li key={i}>&middot; {s}</li>)}
        </ul>
      )}

      {/* Pinned Card Footer */}
      <div data-no-toggle className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--dividerSoft)] pt-2.5">
        <div>
          {stepIndex != null ? (
            <span
              className="inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-f11 font-semibold tabular-nums"
              style={{ background: `color-mix(in srgb, ${l.tint} 18%, transparent)`, color: l.tint }}
            >
              {isReplace ? `${it.pill || "Replace"} · #${stepIndex}` : `#${stepIndex}`}
            </span>
          ) : isRemove ? (
            <span className="inline-flex items-center gap-1 rounded-[5px] bg-red-500/18 px-2 py-0.5 text-f11 font-semibold text-red-200">
              {t("auRemoveQueued")}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 rounded-[7px] border-0 bg-[var(--control)] px-2.5 text-f12 font-medium text-[var(--text)] hover:bg-[var(--control2)]"
            onClick={() => onOpenTab(it.target)}
          >
            <Glyph code="E8A7" size={11} />
            <span>{t(l.openKey)}</span>
          </Button>
          {it.inGame && (
            <Tip text={t("dxUninstallBtn")}>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 rounded-[7px] border-0 bg-[var(--control)] text-[var(--text2)] hover:bg-red-500/20 hover:text-red-200"
                disabled={running}
                onClick={() => auDo("uninstallOne", { id: it.id, name: it.name })}
              >
                <Glyph code="E74D" size={13} />
              </Button>
            </Tip>
          )}
        </div>
      </div>
    </div>
  );
}
