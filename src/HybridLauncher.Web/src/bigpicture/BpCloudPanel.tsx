import { useState } from "react";
import { call } from "../bridge";
import { tx } from "../strings";
import type { CloudMenuItem } from "../types";
import { playBpSound } from "./bpAudio";
import { Head, Note, RowAction, RowInfo } from "./BpRows";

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
      <div className="bp-ps-settings bp-mods-ps bp-auto-wait">
        <div className="spinner" />
      </div>
    );
  }

  const notes = cloud.menu.filter((m) => m.note && m.text);
  const actions = cloud.menu.filter((m) => !m.note && !m.sep && m.act && m.act !== "open" && m.act !== "settings" && !m.sub);
  const folders = cloud.menu.filter((m) => m.act === "open");
  const historyItem = cloud.menu.find((m) => m.sub && m.sub.length > 0);
  const busy = busyAct || cloud.status.busy;

  // Flat rows as Settings (3.0.0-rc.10): what it is, what you can do, where the saves are, older copies.
  return (
    <div className="bp-ps-settings bp-mods-ps">
      <div className="bp-ps-body" data-bp-zone="hub-grid">
        <h2 className="bp-ps-cat-title">{tx("Cloud saves")}</h2>
        <div className="bp-ps-group">
          <RowInfo
            label={tx("State")}
            value={
              <span className="bp-cloud-state">
                <span className="bp-cloud-dot" style={{ background: cloud.status.color || "rgba(255,255,255,0.65)" }} aria-hidden />
                {cloud.status.text || (cloud.cloudOn ? tx("Ready") : tx("Not set up"))}
              </span>
            }
          />
          {cloud.cloudOn ? (
            <>
              <RowInfo label={tx("Kept in")} value={cloud.storeName || tx("Set up")} />
              {cloud.saveDir && <RowInfo label={tx("Saves folder")} value={cloud.saveDir} />}
            </>
          ) : (
            <Note>{tx("Cloud saves are off. Turn on OneDrive, MEGA or a folder of yours in Settings.")}</Note>
          )}
          {notes.map((n, i) => (
            <Note key={i}>{n.text}</Note>
          ))}
        </div>

        <div className="bp-ps-group">
          <Head>{tx("Actions")}</Head>
          {actions.map((item, i) => (
            <RowAction key={`${item.act}-${i}`} glyph={item.glyph || "E895"} label={item.text ?? ""} disabled={item.enabled === false || busy} onClick={() => void runItem(item)} />
          ))}
          <RowAction glyph="E713" label={tx("Cloud save settings")} onClick={() => { playBpSound("select"); onOpenCloudSettings(); }} />
        </div>

        <div className="bp-ps-group">
          <Head>{tx("Where the saves are")}</Head>
          {folders.length > 0 ? (
            folders.map((item, i) => (
              <RowAction key={`${item.text}-${i}`} glyph={item.glyph || "E8B7"} label={item.text ?? ""} desc={item.arg} value={tx("Open")} disabled={item.enabled === false || busyAct} onClick={() => void runItem(item)} />
            ))
          ) : (
            <Note>{cloud.cloudOn ? tx("Pick this game's saves folder above.") : tx("Turn on cloud saves in Settings.")}</Note>
          )}
        </div>

        <div className="bp-ps-group">
          <Head>{tx("Older copies in the cloud")}</Head>
          {historyItem?.sub && historyItem.sub.length > 0 ? (
            historyItem.sub.map((copy, i) => (
              <RowAction
                key={`${copy.arg}-${i}`}
                glyph="E81C"
                label={copy.text ?? ""}
                desc={tx("The saves on this PC are backed up first")}
                value={tx("Restore")}
                disabled={busy || historyItem.enabled === false}
                onClick={() => void runItem(copy)}
              />
            ))
          ) : (
            <Note>{tx("No older copies of this game's saves in the cloud yet.")}</Note>
          )}
        </div>
      </div>
    </div>
  );
}
