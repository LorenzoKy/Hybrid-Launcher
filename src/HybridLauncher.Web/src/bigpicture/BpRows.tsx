// The flat rows of Big Picture's PS5-style pages (Settings, a game's Mods tab): the name on the left, the value in grey on
// the right, a switch for on/off, thin lines between rows. They need a `.bp-ps-settings` container (bp-settings.css)
// for their sizes and the controller focus.
import type { ReactNode } from "react";
import { Combo } from "../components/Flyout";
import { Glyph } from "../icons";

export function Copy({ label, desc }: { label: ReactNode; desc?: ReactNode }) {
  return (
    <span className="bp-ps-copy">
      <span className="bp-ps-label">{label}</span>
      {desc && <span className="bp-ps-desc">{desc}</span>}
    </span>
  );
}

export function RowToggle(p: { label: ReactNode; desc?: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={p.on}
      aria-pressed={p.on}
      disabled={p.disabled}
      className={"bp-ps-row" + (p.on ? " on" : "")}
      onClick={() => p.onChange(!p.on)}
    >
      <Copy label={p.label} desc={p.desc} />
      <span className="bp-switch" aria-hidden />
    </button>
  );
}

export function RowChoice(p: {
  label: ReactNode;
  desc?: ReactNode;
  value: string | number | null | undefined;
  options: { value: string; label: string }[];
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className={"bp-ps-row bp-ps-choice" + (p.disabled ? " is-disabled" : "")}>
      <Copy label={p.label} desc={p.desc} />
      <Combo
        size="large"
        variant="row"
        className="bp-ps-combo"
        title={typeof p.label === "string" ? p.label : undefined}
        value={p.value}
        disabled={p.disabled}
        options={p.options}
        onChange={p.onChange}
      />
    </div>
  );
}

export function RowAction(p: { label: ReactNode; desc?: ReactNode; value?: ReactNode; glyph?: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; quiet?: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={p.disabled} data-bp-quiet={p.quiet ? "1" : undefined} className={"bp-ps-row bp-ps-action" + (p.danger ? " danger" : "")} onClick={p.onClick}>
      {(p.icon || p.glyph) && <span className="bp-ps-icon">{p.icon ?? <Glyph code={p.glyph!} size={24} />}</span>}
      <Copy label={p.label} desc={p.desc} />
      {p.value !== undefined && <span className="bp-ps-value">{p.value}</span>}
    </button>
  );
}

export function RowInfo({ label, value, bar }: { label: ReactNode; value: ReactNode; bar?: number }) {
  return (
    <div className="bp-ps-row bp-ps-info">
      <Copy label={label} />
      <span className="bp-ps-value">
        {value}
        {bar !== undefined && (
          <span className="bp-ps-bar" aria-hidden>
            <span style={{ width: `${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%` }} />
          </span>
        )}
      </span>
    </div>
  );
}

export function Head({ children }: { children: ReactNode }) {
  return <div className="bp-ps-head">{children}</div>;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="bp-ps-note">{children}</p>;
}
