import { useEffect, useState } from "react";
import { Glyph, Trophy } from "../icons";
import type { PostGameSummaryData } from "../types";
import { f, t } from "../strings";
import { playBpSound } from "../bigpicture/bpAudio";

const DISMISS_KEY = "hl.postGame.dismissed";
const DISMISS_EVENT = "hl-postgame-dismiss";

function readDismissed(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function usePostGameDismissed(gameId: string, summaryKey: string | undefined) {
  const [dismissedKey, setDismissedKey] = useState<string | null>(() => {
    if (!gameId) return null;
    return readDismissed()[gameId] ?? null;
  });

  useEffect(() => {
    setDismissedKey(readDismissed()[gameId] ?? null);
    const sync = () => setDismissedKey(readDismissed()[gameId] ?? null);
    window.addEventListener(DISMISS_EVENT, sync);
    return () => window.removeEventListener(DISMISS_EVENT, sync);
  }, [gameId]);

  const dismiss = () => {
    if (!summaryKey) return;
    try {
      const map = readDismissed();
      map[gameId] = summaryKey;
      window.localStorage.setItem(DISMISS_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage failures
    }
    setDismissedKey(summaryKey);
    window.dispatchEvent(new Event(DISMISS_EVENT));
  };

  return {
    hidden: !summaryKey || dismissedKey === summaryKey,
    dismiss,
  };
}

function tierColor(tier: string): string {
  switch (tier) {
    case "Platinum":
      return "#b9c7ff";
    case "Gold":
      return "#e9b949";
    case "Silver":
      return "#b8c3d3";
    default:
      return "#c98a5e";
  }
}

const ICONS = 6;

/**
 * The last session, first card of the Overview side column: when, how long, the share of the total play time, and the
 * achievements won in it as small pictures (their names and the overall progress are the Achievements card, not repeated
 * here). Hidden once dismissed, until the next session.
 */
export function PostGameSummary({ gameId, data, total, onOpenAch }: { gameId: string; data?: PostGameSummaryData | null; total?: string; onOpenAch: () => void }) {
  const { hidden, dismiss } = usePostGameDismissed(gameId, data?.key);
  if (!data || hidden) return null;
  const icons = data.unlocks.slice(0, ICONS);
  const more = data.unlocks.length - icons.length;
  const tiers: Record<string, number> = {};
  for (const a of data.unlocks) tiers[a.tier] = (tiers[a.tier] ?? 0) + 1;
  return (
    <section className="dash-card pg" aria-label={t("pgTitle")}>
      <div className="pg-head">
        <span className="pg-mark"><Glyph code="E823" size={15} /></span>
        <span className="pg-title">{t("pgTitle")}</span>
        <button type="button" className="btn ghost icon-btn pg-close" title={t("pgHide")} aria-label={t("pgHide")} onClick={dismiss}>
          <Glyph code="E711" size={10} />
        </button>
      </div>
      <div className="pg-stats">
        <div className="pg-stat">
          <span className="pg-k">{data.when}</span>
          <span className="pg-v">{data.duration || "—"}</span>
        </div>
        {total && (
          <div className="pg-stat">
            <span className="pg-k">{t("gpPlayTime")}</span>
            <span className="pg-v dim">{total}</span>
          </div>
        )}
      </div>
      {data.unlocks.length > 0 ? (
        <button type="button" className="pg-won" onClick={onOpenAch} title={t("pgAll")}>
          <span className="pg-won-top">
            <Trophy size={14} tier="Gold" />
            <b>{f("pgNew", data.unlocks.length)}</b>
            <span className="pg-tiers">
              {["Platinum", "Gold", "Silver", "Bronze"].filter((k) => tiers[k]).map((k) => (
                <span key={k} style={{ color: tierColor(k) }}>{tiers[k]} {k === "Platinum" ? "P" : k[0]}</span>
              ))}
            </span>
          </span>
          <span className="pg-icons">
            {icons.map((a) => (
              <span key={a.key} className="pg-ic" style={{ boxShadow: `0 0 0 1.5px ${tierColor(a.tier)}` }} title={a.name + (a.percent != null ? " · " + f("pgRarity", a.percent) : "")}>
                {a.icon ? <img src={a.icon} alt="" loading="lazy" draggable={false} /> : <Trophy size={18} tier={a.tier as "Bronze" | "Silver" | "Gold"} />}
              </span>
            ))}
            {more > 0 && <span className="pg-ic more">+{more}</span>}
          </span>
        </button>
      ) : (
        <div className="pg-none muted">{t("pgNone")}</div>
      )}
    </section>
  );
}

export function BpPostGameCard({
  gameId,
  data,
  onOpenAch,
}: {
  gameId: string;
  data?: PostGameSummaryData | null;
  onOpenAch: () => void;
}) {
  const { hidden, dismiss } = usePostGameDismissed(gameId, data?.key);
  if (!data || hidden) return null;

  return (
    <section className="bp-postgame" data-bp-zone="post-game" data-bp-flow="grid" aria-label={t("pgTitle")}>
      <div className="bp-postgame-head">
        <div className="bp-info-head">
          <Glyph code="E7FC" size={18} style={{ color: "var(--accentText, #be96ff)" }} />
          <span>{t("pgTitle")}</span>
          <span className="bp-meta-pill">{data.when}</span>
          {data.duration && <span className="bp-meta-pill score">{data.duration}</span>}
          {data.totalCount > 0 && (
            <span className="bp-viz-badge">{f("pgAch", data.unlockedCount, data.totalCount)}</span>
          )}
        </div>
        <button
          type="button"
          className="bp-icon-btn bp-postgame-close"
          title={t("pgHide")}
          aria-label={t("pgHide")}
          onClick={() => {
            playBpSound("back");
            dismiss();
          }}
        >
          <Glyph code="E711" size={12} />
        </button>
      </div>

      {data.unlocks.length > 0 ? (
        <div className="bp-postgame-grid">
          {data.unlocks.map((a) => (
            <button
              key={a.key}
              type="button"
              className="bp-postgame-ach"
              onClick={() => {
                playBpSound("select");
                onOpenAch();
              }}
            >
              <div className="bp-postgame-ic" style={{ borderColor: tierColor(a.tier) }}>
                {a.icon ? (
                  <img src={a.icon} alt="" loading="lazy" />
                ) : (
                  <Trophy size={24} tier={a.tier as "Bronze" | "Silver" | "Gold"} />
                )}
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="bp-postgame-title ellipsis">{a.name}</div>
                {a.description && <div className="bp-postgame-desc">{a.description}</div>}
                <div className="bp-postgame-meta">
                  <span style={{ color: tierColor(a.tier) }}>{a.tier}</span>
                  {a.percent != null && <span> · {f("pgRarity", a.percent)}</span>}
                  {a.when && <span> · {a.when}</span>}
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          className="bp-postgame-ach"
          onClick={() => {
            playBpSound("select");
            onOpenAch();
          }}
        >
          <Glyph code="E823" size={22} style={{ color: "#68b5ff" }} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="bp-postgame-title">{data.duration ? `${data.when}  ·  ${f("pgPlayed", data.duration)}` : data.when}</div>
            <div className="bp-postgame-desc">
              {data.totalCount > 0 ? `${t("pgNone")} ${f("pgAch", data.unlockedCount, data.totalCount)}` : t("pgNone")}
            </div>
          </div>
        </button>
      )}
    </section>
  );
}

/**
 * Last session recap: dynamic and unobtrusive. Ultra-compact bar (duration + when) when no achievements were unlocked,
 * slim inline strip for 1-2 unlocks, and a clean multi-chip recap for 3+ unlocks. Never repeats total playtime or
 * empty achievement boilerplate.
 */
export function LastSessionPanel({
  gameId,
  data,
  onOpenAch,
  bp,
  sidebar,
  floating,
  docked,
}: {
  gameId: string;
  data?: PostGameSummaryData | null;
  onOpenAch: () => void;
  bp?: boolean;
  sidebar?: boolean;
  floating?: boolean;
  docked?: boolean;
}) {
  const { hidden, dismiss } = usePostGameDismissed(gameId, data?.key);
  if (!data || hidden) return null;

  const unlocks = data.unlocks;
  const count = unlocks.length;
  const detailed = !floating && (count >= 3 || (!!sidebar && count >= 1));
  const shown = unlocks.slice(0, floating ? (count > 6 ? 5 : 6) : detailed ? 4 : 2);
  const more = count - shown.length;
  const rare = unlocks.find((a) => a.percent != null && a.percent <= 10);

  if (floating) {
    return (
      <section
        className={"ls-panel floating" + (docked ? " docked" : "") + (count === 0 ? " compact" : "")}
        aria-label={t("pgTitle")}
      >
        <div className="ls-top">
          <div className="ls-left">
            <span className="ls-badge" aria-hidden>
              <Glyph code="E823" size={16} />
            </span>
            <div className="ls-meta">
              <div className="ls-eyebrow">
                <span>{t("pgTitle")}</span>
                <span className="ls-dot" aria-hidden />
                <span className="ls-when ellipsis">{data.when}</span>
              </div>
              <div className="ls-stat-row">
                {data.duration && <strong className="ls-dur">{data.duration}</strong>}
                {count > 0 && (
                  <span className="ls-float-count">
                    <Trophy size={12} tier="Gold" />
                    <span>{f("pgNew", count)}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="ls-x"
            title={t("pgHide")}
            aria-label={t("pgHide")}
            onClick={dismiss}
          >
            <Glyph code="E711" size={10} />
          </button>
        </div>

        {count > 0 && (
          <button type="button" className="ls-float-ach" title={t("pgAll")} onClick={onOpenAch}>
            <span className="ls-float-icons">
              {shown.map((a) => (
                <span
                  key={a.key}
                  className="ls-float-ic"
                  style={{ borderColor: tierColor(a.tier) }}
                  title={a.name + (a.percent != null ? ` · ${f("pgRarity", a.percent)}` : "")}
                >
                  {a.icon ? (
                    <img src={a.icon} alt="" loading="lazy" draggable={false} />
                  ) : (
                    <Trophy size={16} tier={a.tier as "Bronze" | "Silver" | "Gold"} />
                  )}
                </span>
              ))}
              {more > 0 && <span className="ls-float-more">+{more}</span>}
            </span>
            <Glyph code="E76C" size={11} className="ls-float-chev" />
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      className={
        "ls-panel"
        + (bp ? " bp" : "")
        + (sidebar ? " sidebar" : "")
        + (floating ? " floating" : "")
        + (count === 0 ? " compact" : detailed ? " detailed" : " inline-ach")
      }
      aria-label={t("pgTitle")}
      {...(bp ? { "data-bp-zone": "last-session", "data-bp-flow": "row" } : {})}
    >
      <div className="ls-top">
        <div className="ls-left">
          <span className="ls-badge" aria-hidden>
            <Glyph code="E823" size={bp ? 18 : 15} />
          </span>
          <div className="ls-meta">
            <div className="ls-eyebrow">
              <span>{t("pgTitle")}</span>
              <span className="ls-dot" aria-hidden />
              <span className="ls-when">{data.when}</span>
            </div>
            {data.duration && <strong className="ls-dur">{data.duration}</strong>}
          </div>
        </div>

        {count > 0 && !detailed && (
          <button
            type="button"
            className="ls-mid"
            title={t("pgAll")}
            onClick={() => {
              if (bp) playBpSound("select");
              onOpenAch();
            }}
          >
            <div className="ls-unlocks">
              {shown.map((a) => (
                <span key={a.key} className="ls-unlock">
                  <span className="ls-ic" style={{ borderColor: tierColor(a.tier) }}>
                    {a.icon ? (
                      <img src={a.icon} alt="" loading="lazy" draggable={false} />
                    ) : (
                      <Trophy size={bp ? 17 : 14} tier={a.tier as "Bronze" | "Silver" | "Gold"} />
                    )}
                  </span>
                  <span className="ls-u-text">
                    <span className="ls-u-name ellipsis">{a.name}</span>
                    <span className="ls-u-sub">
                      <span style={{ color: tierColor(a.tier) }}>{a.tier}</span>
                      {a.percent != null ? ` · ${f("pgRarity", a.percent)}` : ""}
                    </span>
                  </span>
                </span>
              ))}
            </div>
            <span className="ls-count-pill">
              <Trophy size={bp ? 14 : 12} tier="Gold" />
              <span>{f("pgNew", count)}</span>
              <Glyph code="E76C" size={bp ? 11 : 10} />
            </span>
          </button>
        )}

        {detailed && (
          <button
            type="button"
            className="ls-summary-btn"
            title={t("pgAll")}
            onClick={() => {
              if (bp) playBpSound("select");
              onOpenAch();
            }}
          >
            {rare && (
              <span className="ls-rare-pill">
                <span style={{ color: tierColor(rare.tier) }}>{rare.tier}</span>
                <span>{f("pgRarity", rare.percent!)}</span>
              </span>
            )}
            <span className="ls-count-pill">
              <Trophy size={bp ? 14 : 12} tier="Gold" />
              <span>{f("pgNew", count)}</span>
              <Glyph code="E76C" size={bp ? 11 : 10} />
            </span>
          </button>
        )}

        <button
          type="button"
          className="ls-x"
          title={t("pgHide")}
          aria-label={t("pgHide")}
          onClick={() => {
            if (bp) playBpSound("back");
            dismiss();
          }}
        >
          <Glyph code="E711" size={bp ? 12 : 10} />
        </button>
      </div>

      {detailed && (
        <button
          type="button"
          className="ls-grid-btn"
          title={t("pgAll")}
          onClick={() => {
            if (bp) playBpSound("select");
            onOpenAch();
          }}
        >
          {shown.map((a) => (
            <span key={a.key} className="ls-unlock detailed">
              <span className="ls-ic" style={{ borderColor: tierColor(a.tier) }}>
                {a.icon ? (
                  <img src={a.icon} alt="" loading="lazy" draggable={false} />
                ) : (
                  <Trophy size={bp ? 18 : 15} tier={a.tier as "Bronze" | "Silver" | "Gold"} />
                )}
              </span>
              <span className="ls-u-text">
                <span className="ls-u-name ellipsis">{a.name}</span>
                <span className="ls-u-sub">
                  <span style={{ color: tierColor(a.tier) }}>{a.tier}</span>
                  {a.percent != null ? ` · ${f("pgRarity", a.percent)}` : ""}
                </span>
              </span>
            </span>
          ))}
          {more > 0 && <span className="ls-more">+{more}</span>}
        </button>
      )}
    </section>
  );
}
