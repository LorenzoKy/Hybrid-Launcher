// Version History dialog matching WinUI DashboardView.VersionHistory: header with Major only toggle,
// installed build bar, yearly summary cards with 12-month bar charts (orange for major months, teal for regular),
// scrollable Date | Day | Time | Title | Build table, and SteamDB footer link.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Glyph } from "../icons";
import { f, t } from "../strings";
import { open } from "../pages/game/tabs";
import { readPost, type PostRef } from "./PostReader";
import { cn } from "./ui";

export interface HistoryUpdateItem {
  gid: string;
  title: string;
  url: string;
  summary: string;
  major: boolean;
  year: number;
  month: number;
  monthName: string;
  histDate: string;
  histDay: string;
  histTime: string;
  build: string | null;
  buildUrl: string | null;
  mine: boolean;
}

export interface InstalledBuildInfo {
  buildId: string;
  text: string;
  url: string;
}

const FALLBACK_MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

export function VersionHistoryModal({
  open: isOpen,
  onClose,
  updates,
  installed,
  steamDbUrl,
  feed,
}: {
  open: boolean;
  onClose: () => void;
  updates: HistoryUpdateItem[];
  installed: InstalledBuildInfo | null | undefined;
  steamDbUrl: string | null | undefined;
  feed: PostRef[];
}) {
  const [majorOnly, setMajorOnly] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMajorOnly(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const { years, busiest, majors, since } = useMemo(() => {
    const byYear = new Map<number, HistoryUpdateItem[]>();
    let majCount = 0;
    for (const u of updates) {
      if (u.major) majCount++;
      const arr = byYear.get(u.year) ?? [];
      arr.push(u);
      byYear.set(u.year, arr);
    }
    const sorted = [...byYear.entries()].sort((a, b) => b[0] - a[0]);
    let maxMonth = 1;
    for (const [, list] of sorted) {
      const mCounts = new Map<number, number>();
      for (const u of list) mCounts.set(u.month, (mCounts.get(u.month) ?? 0) + 1);
      for (const c of mCounts.values()) if (c > maxMonth) maxMonth = c;
    }
    const oldest = updates[updates.length - 1];
    const sinceStr = oldest ? `${oldest.monthName} ${oldest.year}` : "";
    return { years: sorted, busiest: maxMonth, majors: majCount, since: sinceStr };
  }, [updates]);

  if (!isOpen || updates.length === 0) return null;

  const filtered = majorOnly ? updates.filter((u) => u.major) : updates;
  const subTitle = majors > 0
    ? f("vhUpdatesMajorSince", updates.length, majors, since)
    : f("vhUpdatesSince", updates.length, since);

  return createPortal(
    <div
      className="sh-root fixed inset-0 z-[1050] flex items-center justify-center bg-black/58 p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label={t("gpVersionHistory")}
        className="flex max-h-[calc(100vh-44px)] w-[clamp(520px,calc(100vw-112px),980px)] flex-col gap-3.5 overflow-hidden rounded-[12px] border border-[var(--flyoutHairline)] bg-[var(--flyoutSurface)] p-5 text-[var(--text)] shadow-[0_24px_64px_rgba(0,0,0,0.68)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="m-0 text-f22 font-semibold leading-tight">{t("gpVersionHistory")}</h2>
            <div className="mt-0.5 text-f13 text-[var(--text2)]">{subTitle}</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={majorOnly}
              onClick={() => setMajorOnly((v) => !v)}
              className={cn(
                "rounded-[7px] border px-3 py-1.5 text-f13 font-semibold transition-colors",
                majorOnly
                  ? "border-transparent bg-[var(--accent)] text-[var(--onAccent)]"
                  : "border-[var(--controlStrokeSoft)] bg-[var(--control)] text-[var(--text)] hover:bg-[var(--control2)]",
              )}
            >
              {t("vhMajorOnly")}
            </button>
            <button
              type="button"
              title={t("close")}
              aria-label={t("close")}
              onClick={onClose}
              className="inline-flex size-8 items-center justify-center rounded-[7px] text-[var(--text2)] transition-colors hover:bg-[var(--control2)] hover:text-[var(--text)]"
            >
              <Glyph code="E711" size={12} />
            </button>
          </div>
        </div>

        {/* Installed build bar */}
        {installed && (
          <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--rowStrokeSoft)] bg-[var(--rowFill)] px-3 py-2 text-f13">
            <Glyph code="E7B8" size={13} style={{ opacity: 0.78 }} />
            <span className="select-text text-[var(--text)]">{installed.text}</span>
            <button
              type="button"
              className="text-f13 font-medium text-[var(--accentText)] hover:underline"
              onClick={() => {
                onClose();
                open(installed.url);
              }}
            >
              SteamDB
            </button>
          </div>
        )}

        {/* Yearly overview cards with 12 monthly activity bars */}
        {years.length > 0 && (
          <div
            className="grid gap-2.5"
            style={{ gridTemplateColumns: `repeat(${Math.min(years.length, 4)}, minmax(175px, 1fr))` }}
          >
            {years.map(([year, list]) => {
              const yearMajors = list.filter((u) => u.major).length;
              return (
                <div
                  key={year}
                  className="flex flex-col gap-2 rounded-[8px] border border-[var(--rowStrokeSoft)] bg-[var(--rowFill)] px-3.5 pb-2.5 pt-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-f15 font-semibold text-[var(--text)]/90">{year}</span>
                    {yearMajors > 0 && (
                      <span className="rounded-[4px] bg-[#F07F2A] px-1.5 py-0.5 text-f11 font-semibold text-[#121216]">
                        {yearMajors === 1 ? f("vhMajorOne", yearMajors) : f("vhMajorMany", yearMajors)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[28px] font-bold leading-none">{list.length}</span>
                    <span className="text-f14 text-[var(--text2)]">
                      {list.length === 1 ? t("vhUpdateOne") : t("vhUpdatesMany")}
                    </span>
                  </div>

                  {/* 12 months bar chart */}
                  <div className="mt-1 grid h-[56px] grid-cols-12 items-end gap-[3px]">
                    {Array.from({ length: 12 }, (_, idx) => {
                      const monthNum = idx + 1;
                      const inMonth = list.filter((u) => u.month === monthNum);
                      const hasMajor = inMonth.some((u) => u.major);
                      const monthLabel = inMonth[0]?.monthName
                        ?? new Date(year, idx, 1).toLocaleString(undefined, { month: "long" });
                      const initial = (monthLabel[0] ?? FALLBACK_MONTH_INITIALS[idx]).toUpperCase();
                      const h = inMonth.length === 0 ? 3 : 8 + Math.round((30 * inMonth.length) / Math.max(1, busiest));
                      const barColor = inMonth.length === 0
                        ? "rgba(128,128,128,0.28)"
                        : hasMajor
                          ? "rgba(240,127,42,0.9)"
                          : "rgba(34,184,176,0.88)";
                      const tip = inMonth.length === 0
                        ? f("vhNoUpdatesMonth", monthLabel)
                        : `${monthLabel}\n${inMonth.map((u) => u.title).join("\n")}`;

                      return (
                        <div key={monthNum} className="flex h-full flex-col items-center justify-end" title={tip}>
                          <div className="w-full rounded-[3px]" style={{ height: h, background: barColor }} />
                          <span className="mt-1 text-[10.5px] leading-none text-[var(--text3)]">{initial}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Builds / Updates Table */}
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          <div className="grid grid-cols-[142px_42px_48px_minmax(0,1fr)_88px] items-center gap-3.5 border-b border-[var(--divider)] px-2.5 pb-2 pt-1 text-f13 font-semibold text-[var(--text2)]">
            <span>{t("vhColDate")}</span>
            <span>{t("vhColDay")}</span>
            <span>{t("vhColTime")}</span>
            <span>{t("vhColTitle")}</span>
            <span className="text-right">{t("vhColBuild")}</span>
          </div>

          <div className="flex flex-col">
            {filtered.map((u) => (
              <button
                key={u.gid || `${u.histDate}-${u.title}`}
                type="button"
                title={u.summary ? `${u.title}\n${u.summary}` : u.title}
                onClick={() => {
                  onClose();
                  if (u.gid) readPost(feed.length > 0 ? feed : [{ gid: u.gid, title: u.title }], u.gid);
                  else open(u.url);
                }}
                className="grid grid-cols-[142px_42px_48px_minmax(0,1fr)_88px] items-center gap-3.5 border-b border-[var(--divider)] px-2.5 py-2.5 text-left text-f14 transition-colors hover:bg-[var(--subtle2)]"
              >
                <span className="truncate">{u.histDate}</span>
                <span className="text-[var(--text2)]">{u.histDay}</span>
                <span className="text-[var(--text2)]">{u.histTime}</span>
                <span className="flex min-w-0 items-center gap-2">
                  {u.major && (
                    <span className="shrink-0 rounded-[4px] bg-[#E84A55] px-1.5 py-0.5 text-f10 font-bold uppercase tracking-[0.04em] text-white">
                      {t("vhMajorTag")}
                    </span>
                  )}
                  <span className="truncate font-semibold text-[var(--accentText)]">{u.title}</span>
                </span>
                <span
                  className={cn(
                    "text-right font-mono text-f13",
                    u.mine ? "font-semibold text-[#3FC26A]" : u.build ? "text-[var(--text)]" : "text-[var(--text3)]",
                  )}
                  title={u.mine ? t("vhInstalledTip") : undefined}
                >
                  {u.build ?? "—"}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--divider)] pt-2.5 text-f13">
          <span className="text-[var(--text3)]">{t("vhFooter")}</span>
          {steamDbUrl && (
            <button
              type="button"
              className="text-f13 font-medium text-[var(--accentText)] hover:underline"
              onClick={() => {
                onClose();
                open(steamDbUrl);
              }}
            >
              {t("vhEveryBuild")}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
