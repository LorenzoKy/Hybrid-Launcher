import type { CSSProperties, ReactNode } from "react";

export type PadLayout = "xbox" | "playstation";
export type ControllerVisualKind = "dualsense" | "dualshock" | "xbox";
export type PadButtonId = "A" | "B" | "X" | "Y" | "LB" | "RB" | "LT" | "RT" | "L3" | "R3" | "View" | "Menu";

export function detectControllerKind(name?: string, layout?: PadLayout): ControllerVisualKind {
  if (name) {
    if (/dualsense/i.test(name)) return "dualsense";
    if (/dualshock|ds4|playstation\s*4/i.test(name)) return "dualshock";
    if (/xbox|xinput/i.test(name)) return "xbox";
  }
  return layout === "playstation" ? "dualsense" : "xbox";
}

/** Crisp controller-specific silhouette vector mark (DualSense / DualShock / Xbox). */
export function ControllerIcon({
  kind,
  size = 20,
  className,
}: {
  kind: ControllerVisualKind;
  size?: number;
  className?: string;
}) {
  const height = Math.round(size * 0.72);

  if (kind === "dualsense") {
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 32 23"
        fill="none"
        className={className}
        aria-hidden
      >
        {/* Sculpted DualSense silhouette with tapered grips */}
        <path
          d="M8.4 3.4h15.2c2.2 0 4 1.5 4.6 3.7l1.8 7.5c.6 2.5-.6 4.9-2.5 5.2-1.4.2-2.6-.7-3.8-2.4l-2.3-3.2H10.6l-2.3 3.2c-1.2 1.7-2.4 2.6-3.8 2.4-1.9-.3-3.1-2.7-2.5-5.2l1.8-7.5C4.4 4.9 6.2 3.4 8.4 3.4z"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinejoin="round"
        />
        {/* DualSense trapezoid touchpad + subtle PlayStation ice-blue lightbar */}
        <path
          d="M11.6 3.9h8.8l-.8 4.4h-7.2l-.8-4.4z"
          fill="currentColor"
          fillOpacity="0.24"
          stroke="#7ac8ff"
          strokeWidth="1.05"
          strokeLinejoin="round"
        />
        {/* Symmetric thumbsticks */}
        <circle cx="11.8" cy="11.2" r="2" fill="currentColor" fillOpacity="0.88" />
        <circle cx="20.2" cy="11.2" r="2" fill="currentColor" fillOpacity="0.88" />
        {/* D-pad & action cluster hints */}
        <path d="M6.8 8.3h2.4M8 7.1v2.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="24" cy="7.4" r="0.85" fill="currentColor" />
        <circle cx="25.3" cy="8.7" r="0.85" fill="currentColor" />
        <circle cx="22.7" cy="8.7" r="0.85" fill="currentColor" />
        <circle cx="24" cy="10" r="0.85" fill="currentColor" />
      </svg>
    );
  }

  if (kind === "dualshock") {
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 32 23"
        fill="none"
        className={className}
        aria-hidden
      >
        {/* Classic DS4 rounded silhouette */}
        <path
          d="M9 4h14c2.3 0 4.2 1.6 4.7 3.9l1.6 6.8c.5 2.4-.7 4.7-2.7 5-1.5.2-2.8-.6-3.9-2.2l-1.9-2.7H11.2l-1.9 2.7c-1.1 1.6-2.4 2.4-3.9 2.2-2-.3-3.2-2.6-2.7-5l1.6-6.8C4.8 5.6 6.7 4 9 4z"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinejoin="round"
        />
        {/* Rectangular touchpad & glowing lightbar */}
        <rect x="12" y="4.5" width="8" height="3.8" rx="1" fill="currentColor" fillOpacity="0.22" />
        <path d="M12.4 4.3h7.2" stroke="#64b5ff" strokeWidth="1.4" strokeLinecap="round" />
        {/* Symmetric DualShock sticks */}
        <circle cx="11.8" cy="11.4" r="2.05" fill="currentColor" fillOpacity="0.88" />
        <circle cx="20.2" cy="11.4" r="2.05" fill="currentColor" fillOpacity="0.88" />
        <path d="M6.8 8.6h2.2M7.9 7.5v2.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="24.2" cy="8.6" r="1.4" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 32 23"
      fill="none"
      className={className}
      aria-hidden
    >
      {/* Ergonomic Xbox Series silhouette */}
      <path
        d="M9.5 3.6h13c2.4 0 4.4 1.5 5.1 3.8l2 6.8c.7 2.5-.5 5-2.6 5.4-1.5.3-3-.6-4.2-2.3l-2-2.5H11.2l-2 2.5c-1.2 1.7-2.7 2.6-4.2 2.3-2.1-.4-3.3-2.9-2.6-5.4l2-6.8C5.1 5.1 7.1 3.6 9.5 3.6z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      {/* Glowing green Xbox Nexus guide button */}
      <circle cx="16" cy="6.6" r="1.65" fill="#52e39a" fillOpacity="0.92" />
      {/* Asymmetric Xbox thumbsticks (high-left, low-right) & cross D-pad */}
      <circle cx="8.6" cy="8.4" r="2" fill="currentColor" fillOpacity="0.88" />
      <path d="M11 11.4h2.4M12.2 10.2v2.4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <circle cx="19.6" cy="11.6" r="2" fill="currentColor" fillOpacity="0.88" />
      {/* ABXY cluster */}
      <circle cx="23.8" cy="7.2" r="0.85" fill="currentColor" />
      <circle cx="25.1" cy="8.5" r="0.85" fill="currentColor" />
      <circle cx="22.5" cy="8.5" r="0.85" fill="currentColor" />
      <circle cx="23.8" cy="9.8" r="0.85" fill="currentColor" />
    </svg>
  );
}

const XBOX_COLORS: Record<string, string> = {
  A: "#3cd070",
  B: "#ff5a5f",
  X: "#4ba3ff",
  Y: "#f6c945",
};

const PS_COLORS: Record<string, string> = {
  A: "#7cb2ff", // Cross
  B: "#ff6b6b", // Circle
  X: "#e382d4", // Square
  Y: "#4ee0a0", // Triangle
};

export function PadGlyph({
  button,
  layout = "xbox",
  size = 18,
}: {
  button: PadButtonId;
  layout?: PadLayout;
  size?: number;
}) {
  const isPs = layout === "playstation";
  const baseStyle: CSSProperties = {
    width: size,
    height: size,
    minWidth: size,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
  };

  if (button === "LB" || button === "RB" || button === "LT" || button === "RT" || button === "L3" || button === "R3") {
    const text = isPs
      ? button === "LB" ? "L1" : button === "RB" ? "R1" : button === "LT" ? "L2" : button === "RT" ? "R2" : button
      : button === "L3" ? "LS" : button === "R3" ? "RS" : button;
    return (
      <span className="bp-glyph-pill" style={{ height: size, fontSize: Math.max(9, Math.round(size * 0.56)) }}>
        {text}
      </span>
    );
  }

  if (button === "View" || button === "Menu") {
    if (isPs) {
      return (
        <span className="bp-glyph-pill narrow" style={{ height: size, fontSize: Math.max(9, Math.round(size * 0.52)) }}>
          {button === "View" ? "CREATE" : "OPT"}
        </span>
      );
    }
    return (
      <span className="bp-glyph-circle neutral" style={{ ...baseStyle, borderRadius: "50%" }}>
        <svg width={size * 0.65} height={size * 0.65} viewBox="0 0 16 16" fill="none">
          {button === "Menu" ? (
            <path d="M3 4.5h10M3 8h10M3 11.5h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          ) : (
            <>
              <rect x="2.5" y="3" width="7.5" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" />
              <rect x="6" y="7" width="7.5" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" fill="#171920" />
            </>
          )}
        </svg>
      </span>
    );
  }

  if (isPs) {
    const color = PS_COLORS[button] ?? "#e2e6f0";
    return (
      <span className="bp-glyph-circle ps" style={{ ...baseStyle, color, borderColor: `color-mix(in srgb, ${color} 45%, transparent)` }}>
        <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 16 16" fill="none">
          {button === "A" && <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
          {button === "B" && <circle cx="8" cy="8" r="4.8" stroke="currentColor" strokeWidth="2" />}
          {button === "X" && <rect x="3.5" y="3.5" width="9" height="9" rx="1" stroke="currentColor" strokeWidth="2" />}
          {button === "Y" && <path d="M8 3.2L13 12.2H3L8 3.2Z" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />}
        </svg>
      </span>
    );
  }

  const color = XBOX_COLORS[button] ?? "#e2e6f0";
  return (
    <span
      className="bp-glyph-circle xbox"
      style={{
        ...baseStyle,
        color,
        borderColor: `color-mix(in srgb, ${color} 52%, transparent)`,
        fontSize: Math.max(10, Math.round(size * 0.58)),
      }}
    >
      {button}
    </span>
  );
}

export function PadPrompt({
  button,
  label,
  layout = "xbox",
  onClick,
  size = 20,
}: {
  button: PadButtonId;
  label: string;
  layout?: PadLayout;
  onClick?: () => void;
  size?: number;
}) {
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      className={"bp-prompt" + (onClick ? " clickable" : "")}
      onClick={onClick}
    >
      <PadGlyph button={button} layout={layout} size={size} />
      <span>{label}</span>
    </Tag>
  );
}

/**
 * The connected controller as its maker shows it: the DUALSENSE / DUALSHOCK wordmark (drawn as text, no picture shipped)
 * for PlayStation pads, the Xbox mark and its name for Xbox pads, a plain silhouette and the name for anything else.
 */
export function PadLogo({ name, layout, size = 18, markOf }: { name?: string; layout?: PadLayout; size?: number; markOf?: (store: string, size: number) => ReactNode }) {
  const kind = detectControllerKind(name, layout);
  if (kind === "dualsense" || kind === "dualshock") {
    const word = kind === "dualshock" ? "DUALSHOCK" : /edge/i.test(name ?? "") ? "DUALSENSE EDGE" : "DUALSENSE";
    return (
      <span className="bp-pad-logo ps" style={{ fontSize: size * 0.78 }}>
        <span className="wm">{word}</span>
        {kind === "dualshock" && <span className="wm-num">4</span>}
      </span>
    );
  }
  if (kind === "xbox") {
    const word = /360/.test(name ?? "") ? "Xbox 360" : /one/i.test(name ?? "") ? "Xbox One" : "Xbox";
    return (
      <span className="bp-pad-logo xbox" style={{ fontSize: size * 0.82 }}>
        {markOf ? markOf("Xbox", size) : null}
        <span className="wm">{word}</span>
      </span>
    );
  }
  return (
    <span className="bp-pad-logo" style={{ fontSize: size * 0.78 }}>
      <ControllerIcon kind={kind} size={size + 4} />
      <span className="wm">{name ?? "Controller"}</span>
    </span>
  );
}
