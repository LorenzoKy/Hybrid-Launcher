import { Divider } from "../components/bits";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FlyItem, FlySep, Flyout } from "../components/Flyout";
import { call, fire, setEditProfileOpen, useStore } from "../bridge";
import { Glyph, StoreTile, Trophy } from "../icons";
import { f, t } from "../strings";
import type { ProfileListData } from "../types";
import { EditProfileModal } from "../components/EditProfileModal";
import { HeroMedia } from "../components/HeroMedia";
import { fs } from "../scale";

export function Profile({ active }: { active: boolean }) {
  const data = useStore((s) => s.profile);
  const accent = useStore((s) => s.shell?.sidebar.profile.accent ?? "var(--accent)");
  const [editMode, setEditMode] = useState<"create" | "edit" | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [removeId, setRemoveId] = useState<{ id: string; name: string } | null>(null);
  const [listModal, setListModal] = useState<ProfileListData | null>(null);
  const [hideMenu, setHideMenu] = useState<{ id: string; hidden: boolean; fromList: boolean; x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!removeId && !listModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (removeId) setRemoveId(null);
      else if (listModal) setListModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [removeId, listModal]);

  const openList = async (which: "played" | "weeks" | "progress") => {
    const res = await call<ProfileListData>("profile.list", { which }).catch(() => null);
    if (res) setListModal(res);
  };

  const p = data?.profile ?? null;

  return (
    <div className={"page" + (active ? "" : " hidden")}>
      <div className="prof-root">
        {!data ? (
          <div className="center-pad"><div className="spinner" /></div>
        ) : (
          <>
            {/* Hero header card */}
            <div className="prof-hero">
              {data.hero && <HeroMedia src={data.hero} className="prof-hero-art" />}
              <div className="prof-hero-veil" />
              <div
                className="prof-hero-wash"
                style={{
                  background: `radial-gradient(ellipse 45% 120% at 12% 50%, color-mix(in srgb, ${accent} 40%, transparent), transparent)`,
                }}
              />
              <div className="prof-hero-row">
                <div style={{ position: "relative" }}>
                  <div
                    className="prof-halo"
                    style={{
                      background: `radial-gradient(circle, color-mix(in srgb, ${accent} 55%, transparent), transparent 70%)`,
                    }}
                  />
                  <span
                    className="avatar-ring"
                    style={{
                      width: 124,
                      height: 124,
                      position: "relative",
                      background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 38%, transparent) 55%, #ffffff)`,
                    }}
                  >
                    <span className="avatar-face">
                      {p?.avatar ? (
                        <img src={p.avatar} alt="" />
                      ) : (
                        <span
                          className="avatar-initials"
                          style={{
                            fontSize: fs(47),
                            background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 75%, #000), color-mix(in srgb, ${accent} 35%, #000))`,
                          }}
                        >
                          {p?.initials ?? "+"}
                        </span>
                      )}
                    </span>
                  </span>
                </div>

                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="group-header" style={{ color: "rgba(255,255,255,0.75)", marginBottom: 6 }}>{t("profileHead")}</div>
                  <div className="prof-title ellipsis" style={{ color: data.titleColor || "#FFFFFF" }}>{p?.name ?? t("yourProfile")}</div>
                  <div style={{ fontSize: fs(14), color: "rgba(255,255,255,0.82)", marginTop: 6 }}>{data.facts}</div>
                </div>

                <div className="row" style={{ gap: 8, alignSelf: "flex-end", marginBottom: 14 }}>
                  <button
                    className={"btn" + (p ? "" : " accent")}
                    onClick={() => {
                      setEditMode(p ? "edit" : "create");
                      setEditProfileOpen(true);
                    }}
                  >
                    {p ? t("editProfile") : t("createYourProfile")}
                  </button>
                  {p && (
                    <div ref={moreRef} style={{ position: "relative" }}>
                      <button className="btn icon" title={t("more")} onClick={() => setMoreOpen((m) => !m)}>
                        <Glyph code="E712" size={14} />
                      </button>
                      {moreOpen && (
                        <Flyout anchor={moreRef} onClose={() => setMoreOpen(false)} placement="top-end">
                          {data.profiles.filter((x) => !x.active).map((other) => (
                            <FlyItem key={other.id} glyph="E748" onSelect={() => fire("profile.switch", { id: other.id })}>{f("switchTo", other.name)}</FlyItem>
                          ))}
                          {data.profiles.length > 1 && <FlySep />}
                          <FlyItem glyph="E74D" danger onSelect={() => setRemoveId({ id: p.id, name: p.name })}>{f("removeNamed", p.name)}</FlyItem>
                        </Flyout>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 5 Stat tiles */}
            <div className="prof-stats-grid">
              <StatTile glyph="E7FC" tint="#5AB8FF" value={data.stats.gamesValue} label={data.stats.gamesLabel} note={data.stats.gamesNote} />
              <StatTile glyph="E916" tint="#5EE0A0" value={data.stats.hoursValue} label={data.stats.hoursLabel} note={data.stats.hoursNote} />
              <StatTile icon={<Trophy size={22} tier="Gold" />} tint="#E8B84A" value={data.stats.achValue} label={data.stats.achLabel} note={data.stats.achNote} />
              <StatTile glyph="E9F9" tint="#A77BFF" value={data.stats.avgValue} label={data.stats.avgLabel} note={data.stats.avgNote} />
              <StatTile icon={<Trophy size={22} tier="Platinum" />} tint="#B8E4F5" value={data.stats.perfectValue} label={data.stats.perfectLabel} note={data.stats.perfectNote} />
            </div>

            {/* Last two weeks */}
            <SectionHead title={t("theLastTwoWeeks")} right={data.activity.total} onSeeAll={() => openList("weeks")} />
            <div className="hw-card">
              <div className="prof-bars">
                {data.activity.days.map((d, i) => (
                  <div key={i} className="prof-bar-col" title={d.tip}>
                    <div className="prof-bar-track">
                      {d.share > 0 && (
                        <div
                          className="prof-bar-fill"
                          style={{
                            height: `${Math.round(d.share * 100)}%`,
                            background: `linear-gradient(to bottom, ${accent}, color-mix(in srgb, ${accent} 38%, transparent))`,
                          }}
                        />
                      )}
                    </div>
                    <div className={"muted small" + (d.today ? " bold" : "")} style={{ textAlign: "center", opacity: d.today ? 1 : 0.7 }}>
                      {d.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Most played */}
            {data.mostPlayed.length > 0 && (
              <>
                <SectionHead title={t("mostPlayed")} onSeeAll={data.mostPlayedHasMore ? () => openList("played") : undefined} />
                <div className="prof-most-grid">
                  {data.mostPlayed.map((g, i) => (
                    <button
                      key={g.id}
                      className="prof-most-tile"
                      onClick={() => fire("profile.openGame", { id: g.id })}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setHideMenu({ id: g.id, hidden: false, fromList: false, x: e.clientX, y: e.clientY });
                      }}
                    >
                      <div className="prof-most-art">
                        <img src={g.cover} alt="" loading="lazy" />
                        <span className="prof-rank">#{i + 1}</span>
                      </div>
                      <div className="ellipsis" style={{ fontWeight: 600, marginTop: 6 }}>{g.title}</div>
                      <div className="row" style={{ gap: 8, marginTop: 2 }}>
                        <div className="prof-mini-bar grow">
                          <div style={{ width: `${Math.round(g.share * 100)}%`, background: accent }} />
                        </div>
                        <span className="muted small">{g.time}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Achievement progress */}
            {data.achProgress.length > 0 && (
              <>
                <SectionHead title={t("achievementProgress")} right={data.perfectNote} onSeeAll={data.achProgressHasMore ? () => openList("progress") : undefined} />
                <div className="hw-card" style={{ padding: 12, gap: 4 }}>
                  {data.achProgress.map((r) => (
                    <button key={r.id} className="prof-ach-row" onClick={() => fire("profile.openGame", { id: r.id })}>
                      <div className="row" style={{ width: 220, gap: 8, flex: "none" }}>
                        {r.platinum && <Trophy size={16} tier="Platinum" />}
                        <span className="ellipsis" style={{ fontWeight: 600 }}>{r.title}</span>
                      </div>
                      <div className="prof-mini-bar grow">
                        <div style={{ width: `${Math.round(r.share * 100)}%`, background: r.platinum ? "#B8E4F5" : "#E8B84A" }} />
                      </div>
                      <span className="muted small" style={{ minWidth: 120, textAlign: "right", flex: "none", whiteSpace: "nowrap" }}>{r.text}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Latest achievements */}
            {data.unlocks.length > 0 && (
              <>
                <SectionHead title={t("latestAchievements")} right={data.unlocksWeek} />
                <div className="prof-unlocks-grid">
                  {data.unlocks.map((u, i) => (
                    <button
                      key={i}
                      className="prof-unlock-tile"
                      title={u.description ? `${u.name}\n${u.description}` : u.name}
                      onClick={() => fire("profile.openGame", { id: u.gameId })}
                    >
                      <span className="prof-unlock-pic">
                        {u.icon ? <img src={u.icon} alt="" /> : <Trophy size={26} tier="Gold" />}
                      </span>
                      <div className="grow" style={{ minWidth: 0, textAlign: "left" }}>
                        <div className="ellipsis" style={{ fontWeight: 600 }}>{u.name}</div>
                        <div className="muted small ellipsis">{u.game}  ·  {u.when}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Launchers */}
            {data.launchers.length > 0 && (
              <>
                <SectionHead title={t("launchersSection")} />
                <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
                  {data.launchers.map((l, i) => (
                    <div
                      key={i}
                      className={"prof-launcher-tile" + (l.canSignIn ? " clickable" : "")}
                      style={l.canSignIn ? { borderColor: `color-mix(in srgb, ${accent} 32%, transparent)` } : undefined}
                      title={l.canSignIn ? f("signInTo", l.label) : undefined}
                      onClick={() => { if (l.canSignIn) fire("profile.signIn", { store: l.store }); }}
                    >
                      <div style={{ opacity: l.canSignIn ? 0.55 : 1 }}><StoreTile store={l.store} size={34} folder={l.folder} /></div>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="ellipsis" style={{ fontWeight: 600 }}>{l.label}</div>
                        <div className="muted small ellipsis">{l.count}</div>
                        {l.note && (
                          <div className="row" style={{ gap: 5, marginTop: 2 }}>
                            {l.signedIn && <Glyph code="E73E" size={10} style={{ color: "var(--good)" }} />}
                            <span
                              className="ellipsis"
                              style={{
                                fontSize: fs(12),
                                color: l.signedIn ? "var(--good)" : l.canSignIn ? "var(--accentText)" : "var(--text3)",
                              }}
                            >
                              {l.note}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      <EditProfileModal mode={editMode} />

      {removeId && createPortal(
        <div className="modal-scrim" onClick={(e) => { if (e.target === e.currentTarget) setRemoveId(null); }}>
          <div className="modal-card" role="dialog" aria-modal="true" style={{ width: 400 }}>
            <h3 style={{ margin: "0 0 8px" }}>{f("removeProfileTitle", removeId.name)}</h3>
            <p className="muted" style={{ margin: "0 0 18px" }}>{t("removeProfileBody")}</p>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button className="btn accent" onClick={() => { fire("profile.remove", { id: removeId.id }); setRemoveId(null); }}>{t("remove")}</button>
              <button className="btn" onClick={() => setRemoveId(null)}>{t("cancel")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {listModal && createPortal(
        <div className="modal-scrim" onClick={(e) => { if (e.target === e.currentTarget) setListModal(null); }}>
          <div className="modal-card prof-list-modal" role="dialog" aria-modal="true" aria-label={listModal.title}>
            <div className="row" style={{ marginBottom: 12 }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div style={{ fontSize: fs(20), fontWeight: 600 }}>{listModal.title}</div>
                <div className="muted small">{listModal.subtitle}</div>
              </div>
              <button className="btn flat icon" onClick={() => setListModal(null)}>
                <Glyph code="E711" size={13} />
              </button>
            </div>
            <div className="prof-list-scroll">
              {listModal.items.map((item) => (
                <div
                  key={item.id}
                  className="prof-list-row"
                  style={{ opacity: item.hidden ? 0.55 : 1 }}
                  onContextMenu={
                    listModal.which === "played"
                      ? (e) => {
                          e.preventDefault();
                          setHideMenu({ id: item.id, hidden: !!item.hidden, fromList: true, x: e.clientX, y: e.clientY });
                        }
                      : undefined
                  }
                >
                  <button className="row grow" style={{ gap: 12, textAlign: "left", minWidth: 0 }} onClick={() => { setListModal(null); fire("profile.openGame", { id: item.id }); }}>
                    <span style={{ width: 34, textAlign: "right", fontWeight: 700, opacity: 0.7 }}>{item.rank}</span>
                    <img src={item.cover} alt="" width={40} height={60} style={{ borderRadius: 6, objectFit: "cover", flex: "none" }} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 6 }}>
                        {item.platinum && <Trophy size={14} tier="Platinum" />}
                        <span className="ellipsis" style={{ fontWeight: 600 }}>{item.title}</span>
                      </div>
                      {item.note && <div className="muted small ellipsis">{item.note}</div>}
                    </div>
                    <div className="prof-mini-bar" style={{ width: 150, flex: "none" }}>
                      <div style={{ width: `${Math.round(item.share * 100)}%`, background: item.platinum ? "#B8E4F5" : accent }} />
                    </div>
                    <span className="muted small" style={{ width: 95, textAlign: "right", flex: "none" }}>{item.value}</span>
                  </button>
                  {listModal.which === "played" && (
                    <button
                      className="btn flat icon"
                      title={item.hidden ? t("showInMostPlayed") : t("hideFromMostPlayed")}
                      onClick={async () => {
                        await call("profile.toggleHidden", { id: item.id }).catch(() => {});
                        await openList("played");
                      }}
                    >
                      <Glyph code={item.hidden ? "E890" : "ED1A"} size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}

      {hideMenu && (
        <Flyout at={{ x: hideMenu.x, y: hideMenu.y }} onClose={() => setHideMenu(null)}>
          <FlyItem
            glyph={hideMenu.hidden ? "E890" : "ED1A"}
            onSelect={async () => {
              const target = hideMenu;
              await call("profile.toggleHidden", { id: target.id }).catch(() => {});
              if (target.fromList) await openList("played");
            }}
          >
            {hideMenu.hidden ? t("showInMostPlayed") : t("hideFromMostPlayed")}
          </FlyItem>
        </Flyout>
      )}
    </div>
  );
}

function StatTile({ glyph, icon, tint, value, label, note }: { glyph?: string; icon?: React.ReactNode; tint: string; value: string; label: string; note?: string }) {
  return (
    <div
      className="prof-stat-tile"
      style={{
        background: `linear-gradient(135deg, color-mix(in srgb, ${tint} 18%, transparent), color-mix(in srgb, ${tint} 3%, transparent))`,
      }}
    >
      <div style={{ marginBottom: 8 }}>
        {icon ?? <Glyph code={glyph!} size={20} style={{ color: tint }} />}
      </div>
      <div className="prof-stat-val">{value}</div>
      <div style={{ fontWeight: 600, marginTop: 6 }}>{label}</div>
      {note && <div className="muted small ellipsis">{note}</div>}
    </div>
  );
}

function SectionHead({ title, right, onSeeAll }: { title: string; right?: string; onSeeAll?: () => void }) {
  return (
    <div className="row" style={{ gap: 10, marginTop: 4 }}>
      <span className="group-header">{title}</span>
      <Divider />
      {right && <span className="muted small">{right}</span>}
      {onSeeAll && (
        <button className="btn flat" style={{ fontSize: fs(13), color: "var(--accentText)" }} onClick={onSeeAll}>
          {t("seeAll")} <Glyph code="E76C" size={10} />
        </button>
      )}
    </div>
  );
}
