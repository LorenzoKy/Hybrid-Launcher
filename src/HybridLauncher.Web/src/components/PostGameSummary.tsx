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

const SHOWN = 4;

/**
 * The last session, above the game's tabs: when and how long, the achievements' progress, the ones unlocked in it. Hidden
 * once dismissed, until the next session.
 */
export function PostGameSummary({ gameId, data, onOpenAch }: { gameId: string; data?: PostGameSummaryData | null; onOpenAch: () => void }) {
  const { hidden, dismiss } = usePostGameDismissed(gameId, data?.key);
  if (!data || hidden) return null;
  const pct = data.totalCount > 0 ? Math.round((data.unlockedCount / data.totalCount) * 100) : 0;
  const shown = data.unlocks.slice(0, SHOWN);
  const more = data.unlocks.length - shown.length;
  return (
    <section className="pg" aria-label={t("pgTitle")}>
      <div className="pg-head">
        <span className="pg-mark"><Glyph code="E823" size={16} /></span>
        <div className="pg-titles">
          <div className="pg-title">{t("pgTitle")}</div>
          <div className="pg-sub">{data.duration ? `${data.when}  ·  ${f("pgPlayed", data.duration)}` : data.when}</div>
        </div>
        {data.totalCount > 0 && (
          <button type="button" className="pg-progress" onClick={onOpenAch} title={t("pgAll")}>
            <span className="pg-progress-text">
              <Trophy size={13} tier="Gold" />
              {f("pgAch", data.unlockedCount, data.totalCount)}
              {data.unlocks.length > 0 && <b className="pg-new">{f("pgNew", data.unlocks.length)}</b>}
            </span>
            <span className="pg-bar"><i style={{ width: `${pct}%` }} /></span>
          </button>
        )}
        <button type="button" className="btn ghost icon-btn pg-close" title={t("pgHide")} aria-label={t("pgHide")} onClick={dismiss}>
          <Glyph code="E711" size={11} />
        </button>
      </div>
      {shown.length > 0 && (
        <div className="pg-list">
          {shown.map((a) => (
            <button key={a.key} type="button" className="pg-row" onClick={onOpenAch}>
              <span className="pg-ic" style={{ boxShadow: `0 0 0 1.5px ${tierColor(a.tier)}` }}>
                {a.icon ? <img src={a.icon} alt="" loading="lazy" draggable={false} /> : <Trophy size={20} tier={a.tier as "Bronze" | "Silver" | "Gold"} />}
              </span>
              <span className="pg-copy">
                <span className="pg-name ellipsis">{a.name}</span>
                {a.description && <span className="pg-desc ellipsis">{a.description}</span>}
              </span>
              {a.percent != null && <span className="pg-rare">{f("pgRarity", a.percent)}</span>}
            </button>
          ))}
          {more > 0 && <button type="button" className="link pg-more" onClick={onOpenAch}>{f("pgMore", more)}</button>}
        </div>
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
