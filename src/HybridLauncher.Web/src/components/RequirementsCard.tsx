import { Glyph } from "../icons";
import { t } from "../strings";
import type { Reqs } from "../pages/game/tabs";
import type { RunCheckData } from "./RunCheck";

function VerdictGlyph({ verdict }: { verdict: RunCheckData["verdict"] }) {
  if (verdict === "great" || verdict === "well") return <Glyph code="E73E" size={16} />;
  if (verdict === "close") return <Glyph code="E7BA" size={15} />;
  if (verdict === "below") return <Glyph code="E711" size={14} />;
  return <Glyph code="E946" size={15} />;
}

function PartGlyph({ kind }: { kind: string }) {
  if (kind === "gpu") return <Glyph code="E7F4" size={16} />;
  if (kind === "cpu") return <Glyph code="E950" size={16} />;
  if (kind === "ram") return <Glyph code="E964" size={16} />;
  return <Glyph code="EDA2" size={16} />;
}

/**
 * Unified System Requirements + "Will it run?" PC check card:
 * Top: compatibility verdict banner + horizontal GPU/CPU/RAM comparison strip against this PC.
 * Bottom: structured Minimum & Recommended spec cards with clean neutral borders and readable alignment.
 */
export function RequirementsCard({
  reqs,
  runCheck,
}: {
  reqs?: Reqs | null;
  runCheck?: RunCheckData | null;
}) {
  const min = reqs?.min ?? [];
  const rec = reqs?.rec ?? [];
  const verdict = runCheck?.verdict || "unknown";

  const splitRows = (list: { name: string; value: string }[]) => {
    const notes: string[] = [];
    const specs: { name: string; value: string }[] = [];
    for (const r of list) {
      const k = r.name.replace(/\s*\*\s*$/, "").trim();
      const v = r.value.trim();
      if (!v) continue;
      if (!k) notes.push(v);
      else specs.push({ name: k, value: v });
    }
    return { specs, notes };
  };

  return (
    <div className="sreq-wrap">
      {runCheck && (
        <div className={"sreq-run sreq-v-" + verdict}>
          <div className="sreq-run-head">
            <span className="sreq-run-mark">
              <VerdictGlyph verdict={runCheck.verdict} />
            </span>
            <div className="sreq-run-copy">
              <div className="sreq-run-title">{runCheck.title}</div>
              {runCheck.sub && <div className="sreq-run-sub">{runCheck.sub}</div>}
            </div>
            {runCheck.aside && <span className="sreq-run-aside">{runCheck.aside}</span>}
          </div>

          {runCheck.rows.length > 0 && (
            <div className="sreq-parts">
              {runCheck.rows.map((r) => (
                <div key={r.kind} className="sreq-part">
                  <span className="sreq-part-ic">
                    <PartGlyph kind={r.kind} />
                  </span>
                  <div className="sreq-part-copy">
                    <div className="sreq-part-lbl ellipsis" title={r.label}>{r.label}</div>
                    <div className="sreq-part-have ellipsis" title={r.have}>{r.have}</div>
                  </div>
                  {r.delta && <span className={"sreq-delta " + r.tone}>{r.delta}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(min.length > 0 || rec.length > 0) && (
        <div className={"sreq-cols" + (min.length > 0 && rec.length > 0 ? " two" : "")}>
          {([
            [t("gpMinimum"), min, false],
            [t("gpRecommended"), rec, true],
          ] as const).map(([label, list, isRec]) => {
            if (list.length === 0) return null;
            const { specs, notes } = splitRows(list);
            return (
              <div key={label} className={"sreq-col" + (isRec ? " rec" : "")}>
                <div className="sreq-col-head">
                  <span className="sreq-col-title">{label.toUpperCase()}</span>
                  {notes.length > 0 && <span className="sreq-col-note ellipsis" title={notes.join(" · ")}>{notes[0]}</span>}
                </div>
                <div className="sreq-rows">
                  {specs.map((r, idx) => (
                    <div key={`${r.name}-${idx}`} className="sreq-row">
                      <span className="sreq-k">{r.name}</span>
                      <span className="sreq-v selectable">{r.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
