import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { call, fire, setFriendsOpen, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { f, t } from "../strings";
import type { FriendsData } from "../types";
import { fs } from "../scale";

export function FriendsModal() {
  const open = useStore((s) => s.friendsOpen);
  const [data, setData] = useState<FriendsData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setData(await call<FriendsData>("friends.load"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFriendsOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="modal-scrim" onClick={(e) => { if (e.target === e.currentTarget) setFriendsOpen(false); }}>
      <div className="modal-card friends-card" role="dialog" aria-modal="true" aria-label={t("friends")}>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <StoreMark store="Steam" size={16} />
          <span className="grow" style={{ fontSize: fs(16), fontWeight: 600 }}>{t("friends")}</span>
          <button className="btn flat icon" title={t("refresh")} onClick={load}>
            <Glyph code="E72C" size={13} />
          </button>
          <button className="btn flat icon" title={t("close")} onClick={() => setFriendsOpen(false)}>
            <Glyph code="E711" size={12} />
          </button>
        </div>

        <div className="muted small" style={{ marginBottom: 10 }}>
          {loading && !data ? t("askingSteam") : data?.summary}
        </div>
        {loading && <div style={{ margin: "6px 0 10px" }}><div className="spinner small" /></div>}

        <div className="friends-scroll">
          {data?.groups.map((g) => (
            <div key={g.label} style={{ marginBottom: 10 }}>
              <div className="group-header" style={{ margin: "4px 4px 6px" }}>{g.label}</div>
              {g.items.map((friend) => {
                const tint = friend.inGame && friend.online ? "#90BA3C" : friend.online ? "#57CBDE" : "#898989";
                return (
                  <button
                    key={friend.steamId}
                    className="friend-row"
                    style={{ opacity: friend.online ? 1 : 0.7 }}
                    title={t("chatInSteam")}
                    onClick={() => fire("friends.open", { url: `steam://friends/message/${friend.steamId}` })}
                  >
                    <span className="friend-avatar" style={{ borderColor: tint }}>
                      {friend.avatar && <img src={friend.avatar} alt="" />}
                    </span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="ellipsis" style={{ fontWeight: 600, color: friend.online ? tint : "#B0B0B0" }}>{friend.name}</div>
                      <div className="ellipsis muted small" style={friend.inGame && friend.online ? { color: tint, opacity: 1 } : undefined}>
                        {friend.detail}
                      </div>
                    </div>
                    <span
                      className="friend-link-btn"
                      title={t("steamProfile")}
                      onClick={(e) => {
                        e.stopPropagation();
                        fire("friends.open", { url: friend.profileUrl });
                      }}
                    >
                      <Glyph code="E77B" size={13} />
                    </span>
                    {friend.playingAppId > 0 && (
                      <span
                        className="friend-link-btn"
                        title={f("inStore", friend.playingName ?? "")}
                        onClick={(e) => {
                          e.stopPropagation();
                          fire("friends.open", { url: `https://store.steampowered.com/app/${friend.playingAppId}` });
                        }}
                      >
                        <Glyph code="E719" size={13} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
