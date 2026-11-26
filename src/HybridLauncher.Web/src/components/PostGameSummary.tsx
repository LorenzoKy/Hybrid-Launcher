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
 * The last session as one quiet line under the game's hero (3.0.0-rc.9; the side card moved Achievements down): when, how
 * long, and the achievements won as a count with tiny pictures. Hidden once dismissed, until the next session.
 */
export function LastSessionLine({ gameId, data, onOpenAch, bp }: { gameId: string; data?: PostGameSummaryData | null; onOpenAch: () => void; bp?: boolean }) {
  const { hidden, dismiss } = usePostGameDismissed(gameId, data?.key);
  if (!data || hidden) return null;
  const icons = data.unlocks.slice(0, 4);
  return (
    <div className={"ls-line" + (bp ? " bp" : "")} aria-label={t("pgTitle")}>
      <span className="ls-dot" aria-hidden />
      <span className="ls-k">{t("pgTitle")}</span>
      <span className="ls-v">{data.when}</span>
      {data.duration && (
        <>
          <span className="ls-sep">·</span>
          <span className="ls-v">{data.duration}</span>
        </>
      )}
      {data.unlocks.length > 0 && (
        <>
          <span className="ls-sep">·</span>
          <button type="button" className="ls-ach" onClick={onOpenAch} title={t("pgAll")}>
            <span className="ls-icons">
              {icons.map((a) => (
                <span key={a.key} className="ls-ic" style={{ boxShadow: `0 0 0 1px ${tierColor(a.tier)}` }}>
                  {a.icon ? <img src={a.icon} alt="" loading="lazy" draggable={false} /> : <Trophy size={11} tier={a.tier as "Bronze" | "Silver" | "Gold"} />}
                </span>
              ))}
            </span>
            {f("pgNew", data.unlocks.length)}
          </button>
        </>
      )}
      <button type="button" className="ls-x" title={t("pgHide")} aria-label={t("pgHide")} onClick={dismiss}>
        <Glyph code="E711" size={9} />
      </button>
    </div>
  );
}
