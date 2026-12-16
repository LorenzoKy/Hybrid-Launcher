import { createPortal } from "react-dom";
import { dismissToast, fire, pushToast, useStore } from "../bridge";
import { Glyph } from "../icons";
import { t } from "../strings";
import type { ToastItem } from "../types";

const iconFor = {
  info: { code: "E946", color: "var(--accentText)", wash: "color-mix(in srgb, var(--accent) 18%, transparent)" },
  success: { code: "E73E", color: "var(--good)", wash: "color-mix(in srgb, var(--good) 18%, transparent)" },
  warning: { code: "E7BA", color: "var(--partial)", wash: "color-mix(in srgb, var(--partial) 18%, transparent)" },
  error: { code: "EA39", color: "var(--bad)", wash: "color-mix(in srgb, var(--bad) 18%, transparent)" },
} as const;

function pushLocal(severity: ToastItem["severity"], title: string, desc?: string) {
  pushToast({
    severity,
    title: desc ? title : "",
    message: desc ?? title,
    duration: 4200,
  });
}

export const notify = {
  info: (title: string, desc?: string) => pushLocal("info", title, desc),
  success: (title: string, desc?: string) => pushLocal("success", title, desc),
  warning: (title: string, desc?: string) => pushLocal("warning", title, desc),
  error: (title: string, desc?: string) => pushLocal("error", title, desc),
};

function ToastCard({ item }: { item: ToastItem }) {
  const ic = iconFor[item.severity] ?? iconFor.info;
  return (
    <div className={"hl-toast " + item.severity} role="status">
      <span className="hl-toast-badge" style={{ background: ic.wash, color: ic.color }} aria-hidden>
        <Glyph code={ic.code} size={14} />
      </span>
      <div className="hl-toast-body">
        {item.title && <div className="hl-toast-title">{item.title}</div>}
        <div className="hl-toast-msg">{item.message}</div>
        {(item.help || item.action) && (
          <div className="row" style={{ gap: 10, marginTop: 8 }}>
            {item.action && (
              <button className="btn accent small" onClick={() => { dismissToast(item.id); fire(item.action!.cmd); }}>
                {item.action.label}
              </button>
            )}
            {item.help && (
              <a href={item.help} target="_blank" rel="noreferrer" className="toast-link" style={{ marginTop: 0 }}>
                {item.helpLabel ?? t("troubleshooting")}
              </a>
            )}
          </div>
        )}
      </div>
      <button type="button" className="hl-toast-close" aria-label={t("close")} onClick={() => dismissToast(item.id)}>
        <Glyph code="E711" size={10} />
      </button>
    </div>
  );
}

export function ToastStack() {
  const toasts = useStore((s) => s.toasts);
  if (toasts.length === 0) return null;
  return createPortal(
    <div className="hl-toast-viewport" aria-live="polite" aria-relevant="additions">
      {toasts.map((item) => <ToastCard key={item.id} item={item} />)}
    </div>,
    document.body,
  );
}
