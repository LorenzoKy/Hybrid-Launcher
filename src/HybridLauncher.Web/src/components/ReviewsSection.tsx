import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "../bridge";
import { Glyph } from "../icons";
import { open, type Review, type Reviews } from "../pages/game/tabs";
import { f, t } from "../strings";

type RevFilter = "top" | "recent" | "positive" | "negative";
type RevSort = "default" | "helpful" | "hours";

function parseHours(text: string): number {
  const m = text.match(/([\d.,]+)/);
  if (!m) return 0;
  return parseFloat(m[1].replace(",", ".")) || 0;
}

export function ReviewsSection({ gameId, reviews }: { gameId: string; reviews: Reviews }) {
  const [filter, setFilter] = useState<RevFilter>("top");
  const [sort, setSort] = useState<RevSort>("default");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [shownCount, setShownCount] = useState(20);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const [pages, setPages] = useState<Partial<Record<RevFilter, { items: Review[]; page: number; cursor: string; hasMore: boolean; loading?: boolean }>>>({});
  const gameIdRef = useRef(gameId);
  gameIdRef.current = gameId;

  useEffect(() => {
    setFilter("top");
    setSort("default");
    setQuery("");
    setExpanded({});
    setShownCount(20);
    setHoveredMonth(null);
    setPages({});
  }, [gameId]);

  const bucket = useMemo(() => {
    const seeded = filter === "top" ? reviews.top : filter === "recent" ? reviews.recent : undefined;
    const loaded = pages[filter];
    if (loaded) return loaded;
    if (seeded) return { items: seeded, page: 1, cursor: "", hasMore: seeded.length >= 10, loading: false };
    return { items: [], page: 0, cursor: "", hasMore: true, loading: false };
  }, [filter, pages, reviews]);

  const fetchBatch = async (target: RevFilter, nextPage: number, cursor: string, append: boolean) => {
    const reqGameId = gameId;
    setPages((prev) => ({
      ...prev,
      [target]: {
        items: append ? (prev[target]?.items ?? (target === "top" ? reviews.top : target === "recent" ? reviews.recent : [])) : [],
        page: nextPage,
        cursor,
        hasMore: true,
        loading: true,
      },
    }));
    try {
      const res = await call<{ items: Review[]; cursor: string; hasMore: boolean }>("game.reviewsQuery", {
        filter: target,
        page: nextPage,
        cursor,
      });
      if (gameIdRef.current !== reqGameId) return;
      setPages((prev) => {
        const base = append ? (prev[target]?.items ?? []) : [];
        const seen = new Set(base.map((x) => `${x.url}|${x.author}|${x.posted}`));
        const merged = [...base];
        for (const it of res?.items ?? []) {
          const k = `${it.url}|${it.author}|${it.posted}`;
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(it);
          }
        }
        return {
          ...prev,
          [target]: {
            items: merged,
            page: nextPage,
            cursor: res?.cursor ?? "",
            hasMore: !!res?.hasMore,
            loading: false,
          },
        };
      });
    } catch {
      if (gameIdRef.current !== reqGameId) return;
      setPages((prev) => ({
        ...prev,
        [target]: {
          items: prev[target]?.items ?? [],
          page: nextPage,
          cursor,
          hasMore: false,
          loading: false,
        },
      }));
    }
  };

  const pickFilter = (next: RevFilter) => {
    setFilter(next);
    setShownCount(20);
    if ((next === "positive" || next === "negative") && !pages[next]) {
      void fetchBatch(next, 1, "", false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = bucket.items;
    if (q) {
      list = list.filter((r) => r.text.toLowerCase().includes(q) || r.author.toLowerCase().includes(q));
    }
    if (sort === "helpful") {
      list = [...list].sort((a, b) => (b.votesUp ?? 0) - (a.votesUp ?? 0));
    } else if (sort === "hours") {
      list = [...list].sort((a, b) => parseHours(b.hours) - parseHours(a.hours));
    }
    return list;
  }, [bucket.items, query, sort]);

  const visible = filtered.slice(0, shownCount);
  const allPct = Math.round(reviews.share * 100);
  const recentTotal = (reviews.recentUp ?? 0) + (reviews.recentDown ?? 0);
  const recentPct = recentTotal > 0 ? Math.round(((reviews.recentUp ?? 0) * 100) / recentTotal) : null;
  const recentShare = recentTotal > 0 ? (reviews.recentUp ?? 0) / recentTotal : reviews.share;
  const toneCls = (s: number) => (s >= 0.7 ? "pos" : s >= 0.4 ? "mix" : "neg");
  const months = reviews.months ?? [];
  const activeMonth = hoveredMonth !== null ? months[hoveredMonth] : null;
  const recentList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reviews.recent.filter((r) => !q || r.text.toLowerCase().includes(q) || r.author.toLowerCase().includes(q));
  }, [reviews.recent, query]);

  const canRevealMoreLocal = filtered.length > shownCount;
  const canLoadRemote = bucket.hasMore && !bucket.loading && !query.trim();

  const onLoadMore = () => {
    if (canRevealMoreLocal) {
      setShownCount((n) => n + 12);
      return;
    }
    if (canLoadRemote) {
      setShownCount((n) => n + 12);
      void fetchBatch(filter, (bucket.page || 1) + 1, bucket.cursor, true);
    }
  };

  const renderCard = (r: Review, key: string, compact = false) => {
    const isLong = r.text.length > 520 || r.text.split("\n").length > 9;
    const isOpen = !!expanded[key];
    return (
      <article key={key} className={"rev-card" + (compact ? " compact" : "")}>
        {!compact && (
          <div className="rev-card-left">
            <span className="rev-avatar" aria-hidden>
              {r.avatar ? <img src={r.avatar} alt="" decoding="async" loading="lazy" /> : (r.author || "S").slice(0, 1).toUpperCase()}
            </span>
            <span className="rev-left-name ellipsis" title={r.author}>{r.author || "Steam"}</span>
          </div>
        )}
        <div className="rev-card-main">
          <div className={"rev-banner" + (r.up ? "" : " down")}>
            <span className={"rev-thumb " + (r.up ? "up" : "down")} title={r.up ? t("gpRecommends") : t("gpNotRecommended")}>
              <Glyph code={r.up ? "E8E1" : "E8E0"} size={15} />
            </span>
            <div className="min-0 grow">
              <div className="row" style={{ gap: 6 }}>
                <span className="rev-verdict">{r.up ? t("gpRecommends") : t("gpNotRecommended")}</span>
                {r.earlyAccess && <span className="rev-ea-pill">{t("revEarlyAccess")}</span>}
              </div>
              {r.hours && <div className="rev-hours">{r.hours}</div>}
            </div>
            <button type="button" className="rev-ext" title={t("gpOpenReviews")} onClick={() => open(r.url || reviews.url)}>
              <Glyph code="E8A7" size={11} />
            </button>
          </div>

          {compact && <div className="rev-compact-author ellipsis">{r.author || "Steam"}</div>}
          {r.posted && <div className="rev-posted">POSTED: {r.posted}</div>}

          <div
            className={"rev-body selectable" + (!isOpen && isLong ? " clamp" : "")}
            onClick={() => { if (isLong && !window.getSelection()?.toString()) setExpanded((e) => ({ ...e, [key]: !e[key] })); }}
          >
            {r.text}
          </div>

          {(isLong || r.helpful) && (
            <div className="rev-card-foot">
              {isLong && (
                <button type="button" className="rev-more-btn" onClick={() => setExpanded((e) => ({ ...e, [key]: !e[key] }))}>
                  {isOpen ? t("showFewer") : t("gpReadMore")}
                </button>
              )}
              {r.helpful && <span className="rev-helpful">{r.helpful}</span>}
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="rev-wrap">
      <div className="rev-summary-cols">
        <div className="rev-sum-col">
          <div className="rev-sum-cap">OVERALL REVIEWS</div>
          <div className="rev-sum-line">
            <span className={"rev-sum-label " + toneCls(reviews.share)}>{reviews.label}</span>
            <span className="rev-sum-count">{(reviews.up + reviews.down).toLocaleString()} reviews</span>
          </div>
          <div className={"rev-thin-bar " + toneCls(reviews.share)} aria-label={`${allPct}%`}>
            <div style={{ width: `${allPct}%` }} />
          </div>
        </div>

        {reviews.recentLabel && (
          <div className="rev-sum-col">
            <div className="rev-sum-cap">RECENT REVIEWS</div>
            <div className="rev-sum-line">
              <span className={"rev-sum-label " + toneCls(recentShare)}>{reviews.recentLabel}</span>
              <span className="rev-sum-count">
                {recentPct !== null && recentTotal > 0
                  ? `${recentPct}% of ${recentTotal.toLocaleString()} in the last 30 days`
                  : t("gpRecentReviews")}
              </span>
            </div>
            <div className={"rev-thin-bar " + toneCls(recentShare)}>
              <div style={{ width: `${recentPct ?? allPct}%` }} />
            </div>
          </div>
        )}
      </div>

      {months.length > 1 && (
        <div className="rev-trend" onMouseLeave={() => setHoveredMonth(null)}>
          <div className="rev-trend-head">
            <span>{t("revMonthlyTrend")}</span>
            <span className="rev-trend-val">
              {activeMonth
                ? `${activeMonth.label}: ${Math.round(activeMonth.share * 100)}% (+${activeMonth.up.toLocaleString()} / -${activeMonth.down.toLocaleString()})`
                : t("revHoverMonth")}
            </span>
          </div>
          <div className="rev-trend-bars" role="list" aria-label={t("revMonthlyTrend")}>
            {months.map((m, idx) => {
              const h = Math.max(18, Math.round(m.share * 100));
              const tone = m.share >= 0.7 ? "#66C0F4" : m.share >= 0.4 ? "#B9A074" : "#C95B5B";
              return (
                <button
                  key={m.label + idx}
                  type="button"
                  className={"rev-trend-bar" + (hoveredMonth === idx ? " on" : "")}
                  title={`${m.label}: ${Math.round(m.share * 100)}% (+${m.up.toLocaleString()} / -${m.down.toLocaleString()})`}
                  onMouseEnter={() => setHoveredMonth(idx)}
                  onFocus={() => setHoveredMonth(idx)}
                  onClick={() => open(reviews.url)}
                >
                  <span className="rev-trend-fill" style={{ height: `${h}%`, background: tone }} />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="rev-toolbar">
        <div className="rev-filters" role="tablist" aria-label={t("gpReviews")}>
          {([
            ["top", t("gpTopReviews")],
            ["recent", t("revNewest")],
            ["positive", t("revPositive")],
            ["negative", t("revNegative")],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={"rev-filter-btn" + (filter === id ? " on" : "")}
              onClick={() => pickFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="rev-tools">
          <div className="rev-search-box">
            <Glyph code="E721" size={12} />
            <input
              data-search="true"
              type="search"
              className="rev-search"
              placeholder={t("revSearch")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="rev-sort-group" role="group" aria-label={t("revSortLabel")}>
            {([
              ["default", t("revSortRelevance")],
              ["helpful", t("revSortHelpful")],
              ["hours", t("revSortHours")],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={"rev-sort-btn" + (sort === id ? " on" : "")}
                onClick={() => setSort(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {bucket.loading && visible.length === 0 ? (
        <div className="rev-empty">{t("gpLoading")}</div>
      ) : visible.length === 0 ? (
        <div className="rev-empty">{t("revEmptyFilter")}</div>
      ) : filter === "top" && recentList.length > 0 ? (
        <div className="rev-split">
          <div className="rev-col-stack">
            <div className="rev-col-cap">MOST HELPFUL REVIEWS</div>
            <div className="rev-grid">
              {visible.map((r, i) => renderCard(r, `top|${r.url}|${r.author}|${i}`, false))}
            </div>
          </div>
          <div className="rev-col-stack">
            <div className="rev-col-cap">RECENTLY POSTED</div>
            <div className="rev-grid">
              {recentList.slice(0, 6).map((r, i) => renderCard(r, `rec|${r.url}|${r.author}|${i}`, true))}
            </div>
          </div>
        </div>
      ) : (
        <div className="rev-grid">
          {visible.map((r, i) => renderCard(r, `${filter}|${r.url}|${r.author}|${i}`, false))}
        </div>
      )}

      {(canRevealMoreLocal || canLoadRemote || shownCount > 20) && (
        <div className="rev-footer">
          {(canRevealMoreLocal || canLoadRemote) && (
            <button type="button" className="rev-load-btn" disabled={!!bucket.loading} onClick={onLoadMore}>
              <Glyph code={bucket.loading ? "E895" : "E710"} size={12} />
              <span>{bucket.loading ? t("gpLoading") : f("revLoadMore", filtered.length > shownCount ? Math.min(12, filtered.length - shownCount) : 20)}</span>
            </button>
          )}
          {shownCount > 20 && (
            <button type="button" className="rev-collapse-btn" onClick={() => setShownCount(20)}>
              {t("showFewer")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
