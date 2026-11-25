import { useState } from "react";
import { call } from "../bridge";
import { Glyph } from "../icons";
import { ftx, tx } from "../strings";
import type { CloudMenuItem } from "../types";
import { playBpSound } from "./bpAudio";

export interface BpCloudState {
  id: string;
  status: {
    busy: boolean;
    glyph: string;
    color: string;
    text: string;
    lit?: boolean;
    synced?: boolean;
    tip?: string;
  };
  menu: CloudMenuItem[];
  cloudOn: boolean;
  storeName: string;
  cloudOff: boolean;
  saveDir: string;
}


export function BpGameCloudTab({
  gameId,
  cloud,
  onOpenCloudSettings,
  onRefresh,
}: {
  gameId: string;
  cloud: BpCloudState | undefined;
  onOpenCloudSettings: () => void;
  onRefresh: () => void;
}) {
  const [busyAct, setBusyAct] = useState(false);

  const runItem = async (item: CloudMenuItem) => {
    if (!item.act) return;
    if (item.act === "settings") {
      playBpSound("select");
      onOpenCloudSettings();
      return;
    }
    playBpSound("select");
    setBusyAct(true);
    try {
      await call("game.cloudDo", { id: gameId, act: item.act, arg: item.arg ?? "" });
      onRefresh();
    } finally {
      setBusyAct(false);
    }
  };

  if (!cloud) {
    return (
      <div className="bp-panel bp-empty">
        <div className="spinner" />
      </div>
    );
  }

  const notes = cloud.menu.filter((m) => m.note && m.text);
  const actions = cloud.menu.filter((m) => !m.note && !m.sep && m.act && m.act !== "open" && m.act !== "settings" && !m.sub);
  const folders = cloud.menu.filter((m) => m.act === "open");
  const historyItem = cloud.menu.find((m) => m.sub && m.sub.length > 0);

  return (
    <div className="bp-mod-hub">
      <div className="bp-mod-hub-head">
        <div>
          <div className="row" style={{ gap: 10, marginBottom: 6 }}>
            <span
              className="bp-cloud-dot"
              style={{ background: cloud.status.color || "rgba(255,255,255,0.65)" }}
              aria-hidden
            />
            <div className="bp-panel-title" style={{ margin: 0 }}>
              {ftx("Cloud saves · {0}", cloud.status.text || (cloud.cloudOn ? tx("Ready") : tx("Not set up")))}
            </div>
          </div>
          <div className="muted">
            {cloud.cloudOn
              ? `Storage: ${cloud.storeName || "Configured"}${cloud.saveDir ? ` · ${cloud.saveDir}` : ""}`
              : tx("Cloud saves are off. Turn on OneDrive, MEGA or a folder of yours below.")}
          </div>
          {notes.length > 0 && (
            <div className="bp-hero-meta" style={{ marginTop: 10 }}>
              {notes.map((n, i) => (
                <span key={i} className="bp-meta-pill">{n.text}</span>
              ))}
            </div>
          )}
        </div>

        <div className="row wrap" style={{ gap: 10 }} data-bp-zone="hub-actions" data-bp-flow="row">
          {actions.map((item, i) => {
            const primary = item.act === "sync";
            return (
              <button
                key={`${item.act}-${i}`}
                type="button"
                className={primary ? "bp-play-btn" : "bp-action-btn"}
                disabled={item.enabled === false || busyAct || cloud.status.busy}
                onClick={() => void runItem(item)}
              >
                {item.glyph && <Glyph code={item.glyph} size={15} />}
                <span>{item.text}</span>
              </button>
            );
          })}
          <button type="button" className="bp-action-btn" onClick={onOpenCloudSettings}>
            <Glyph code="E713" size={15} />
            <span>{tx("Cloud Settings")}</span>
          </button>
        </div>
      </div>

      <div className="bp-detail-grid" data-bp-zone="hub-grid" data-bp-flow="grid">
        <div className="bp-panel">
          <div className="bp-panel-title">{tx("Save & Backup Locations")}</div>
          {folders.length > 0 ? (
            <div className="bp-mods-list">
              {folders.map((item, i) => (
                <button
                  key={`${item.text}-${i}`}
                  type="button"
                  className="bp-mod-card"
                  disabled={item.enabled === false || busyAct}
                  onClick={() => void runItem(item)}
                >
                  <Glyph code={item.glyph || "E8B7"} size={17} style={{ color: "var(--accentText)" }} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <strong>{item.text}</strong>
                    {item.arg && <div className="muted small ellipsis">{item.arg}</div>}
                  </div>
                  <span className="bp-chip-btn">{tx("Open")}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="bp-empty">
              {cloud.cloudOn
                ? tx("Pick this game's saves folder above.")
                : tx("Turn on cloud saves in Settings.")}
            </div>
          )}
        </div>

        <div className="bp-panel">
          <div className="bp-panel-title">{tx("Older Cloud Copies")}</div>
          {historyItem?.sub && historyItem.sub.length > 0 ? (
            <div className="bp-mods-list">
              {historyItem.sub.map((copy, i) => (
                <button
                  key={`${copy.arg}-${i}`}
                  type="button"
                  className="bp-mod-card"
                  disabled={busyAct || cloud.status.busy || historyItem.enabled === false}
                  onClick={() => void runItem(copy)}
                >
                  <Glyph code="E81C" size={16} style={{ color: "#68b5ff" }} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <strong className="ellipsis">{copy.text}</strong>
                    <div className="muted small">{tx("Current PC saves are backed up first")}</div>
                  </div>
                  <span className="bp-chip-btn primary">{tx("Restore")}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="bp-empty">{tx("No older snapshots archived in the cloud for this game yet.")}</div>
          )}
        </div>
      </div>
    </div>
  );
}
