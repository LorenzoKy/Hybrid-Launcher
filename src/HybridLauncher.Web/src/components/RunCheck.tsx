// "Will it run?" (3.0.0-rc.9): this PC against a game's minimum (or recommended) requirements, one shared drawing for the
// game page's Home, Big Picture's About this game and a game not installed yet. The numbers and words come from the app
// (RunInfo.cs / RunCheck.cs): the verdict, then one row per part with what the game needs, what this PC has and the gap.
import "./runcheck.css";

export interface RunCheckRow {
  kind: "gpu" | "cpu" | "ram" | "disk";
  label: string;
  have: string;
  delta: string;
  tone: "ok" | "warn" | "bad" | "muted";
}

export interface RunCheckData {
  verdict: "great" | "well" | "close" | "below" | "";
  title: string;
  sub: string;
  aside?: string;
  rows: RunCheckRow[];
}

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

function PartIcon({ kind }: { kind: RunCheckRow["kind"] }) {
  switch (kind) {
    case "gpu":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...stroke}>
          <rect x="3" y="4.5" width="18" height="12" rx="2" />
          <path d="M9 20h6M12 16.5V20" />
        </svg>
      );
    case "cpu":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...stroke}>
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="0.8" />
          <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
        </svg>
      );
    case "ram":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...stroke}>
          <rect x="2.5" y="7" width="19" height="9" rx="1.5" />
          <path d="M6 10.5v2M9.5 10.5v2M13 10.5v2M16.5 10.5v2M5 16v2.5M19 16v2.5" />
        </svg>
      );
    default:
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...stroke}>
          <path d="M4 14.5 6.5 6.5a2 2 0 0 1 1.9-1.4h7.2a2 2 0 0 1 1.9 1.4L20 14.5" />
          <rect x="3.5" y="14" width="17" height="5.5" rx="1.6" />
          <path d="M16.5 16.75h.01" />
        </svg>
      );
  }
}

function VerdictMark({ verdict }: { verdict: RunCheckData["verdict"] }) {
  if (verdict === "great" || verdict === "well")
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke} strokeWidth={2.4}>
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      </svg>
    );
  if (verdict === "close" || verdict === "below")
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke} strokeWidth={2.4}>
        <path d="M12 7v6.5M12 17.2h.01" />
      </svg>
    );
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke} strokeWidth={2.2}>
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.35-1.1.9-1.1 1.6v.4M12 17.2h.01" />
    </svg>
  );
}

/** The card's body (the verdict and the rows); `title`/`aside` draw the card's own header when it has none around it. */
export function RunCheckBody({ data, header, title }: { data: RunCheckData; header?: boolean; title?: string }) {
  const v = data.verdict || "unknown";
  return (
    <div className={"rc rc-" + v}>
      {header && (
        <div className="rc-head">
          <b>{title}</b>
          {data.aside && <span>{data.aside}</span>}
        </div>
      )}
      <div className="rc-verdict">
        <span className="rc-mark">
          <VerdictMark verdict={data.verdict} />
        </span>
        <span className="rc-verdict-copy">
          <b>{data.title}</b>
          <span>{data.sub}</span>
        </span>
      </div>
      <div className="rc-rows">
        {data.rows.map((r) => (
          <div key={r.kind} className="rc-row">
            <span className="rc-icon">
              <PartIcon kind={r.kind} />
            </span>
            <span className="rc-copy">
              <span className="rc-label">{r.label}</span>
              <span className="rc-have">{r.have}</span>
            </span>
            {r.delta && <span className={"rc-delta " + r.tone}>{r.delta}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A short tag for lists and filters: "Runs well", "Below minimum". */
export function runVerdictTag(v: string | null | undefined, words: Record<string, string>): { text: string; tone: string } | null {
  if (!v) return null;
  const tone = v === "great" || v === "well" ? "ok" : v === "close" ? "warn" : "bad";
  return { text: words[v] ?? v, tone };
}
