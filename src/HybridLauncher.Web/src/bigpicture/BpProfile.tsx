import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { call, fire, useStore } from "../bridge";
import { Glyph, StoreTile, Trophy } from "../icons";
import { f, t, tx, useTx } from "../strings";
import { playBpSound } from "./bpAudio";
import { padActions } from "./bpPad";
import { HeroMedia } from "../components/HeroMedia";
import "./bp-profile.css";

export function BpProfile({ onOpenGame }: { onOpenGame: (id: string, tab?: "overview" | "achievements") => void }) {
  useTx();
  const data = useStore((s) => s.profile);
  const accent = useStore((s) => s.shell?.sidebar.profile.accent ?? "var(--accent)");
  const [editMode, setEditMode] = useState<"create" | "edit" | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [section, setSection] = useState<"overview" | "games" | "trophies" | "accounts">("overview");

  if (!data) {
    return (
      <div className="bp-section-page">
        <div className="bp-empty"><div className="spinner" /></div>
      </div>
    );
  }

  const p = data.profile;
  const statsList = [
    { glyph: "E7FC", val: data.stats.gamesValue, lbl: data.stats.gamesLabel, note: data.stats.gamesNote },
    { glyph: "E916", val: data.stats.hoursValue, lbl: data.stats.hoursLabel, note: data.stats.hoursNote },
    { trophy: "Gold" as const, val: data.stats.achValue, lbl: data.stats.achLabel, note: data.stats.achNote },
    { glyph: "E9F9", val: data.stats.avgValue, lbl: data.stats.avgLabel, note: data.stats.avgNote },
    { trophy: "Platinum" as const, val: data.stats.perfectValue, lbl: data.stats.perfectLabel, note: data.stats.perfectNote },
  ];

  return (
    <div
      className="bp-section-page bp-prof-page bp-prof-v2"
      ref={padActions({ y: { label: p ? t("editProfile") : t("createYourProfile"), run: () => { setConfirmRemove(false); setEditMode(p ? "edit" : "create"); } } })}
    >
      {/* Cinematic 10-Foot Console Hero Stage */}
      <div className="bp-prof-stage">
        {data.hero && <HeroMedia src={data.hero} className="bp-prof-stage-art" />}
        <div className="bp-prof-stage-scrim" />

        <div className="bp-prof-stage-body">
          <div className="bp-prof-stage-id">
            <div className="bp-prof-avatar-v2" style={{ borderColor: accent, boxShadow: `0 0 28px color-mix(in srgb, ${accent} 36%, transparent)` }}>
              {p?.avatar ? <img src={p.avatar} alt="" /> : <span>{p?.initials ?? "+"}</span>}
            </div>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="bp-prof-eyebrow">{t("profileHead")}</div>
              <h2 className="bp-prof-name-v2 ellipsis" style={{ color: data.titleColor || "#ffffff" }}>{p?.name ?? t("yourProfile")}</h2>
              {data.facts && <div className="bp-prof-facts">{data.facts}</div>}
            </div>
          </div>

          <div className="bp-prof-stage-actions" data-bp-zone="prof-actions" data-bp-flow="row">
            <button
              type="button"
              className="bp-play-btn"
              onClick={() => {
                playBpSound("select");
                setConfirmRemove(false);
                setEditMode(p ? "edit" : "create");
              }}
            >
              <Glyph code="E70F" size={16} />
              <span>{p ? t("editProfile") : t("createYourProfile")}</span>
            </button>
            {p && (
              <button
                type="button"
                className="bp-action-btn"
                onClick={() => {
                  playBpSound("select");
                  setConfirmRemove(false);
                  setEditMode("create");
                }}
              >
                <Glyph code="E710" size={15} />
                <span>{t("create")}</span>
              </button>
            )}
            {p && data.profiles.length > 1 && (
              <button
                type="button"
                className="bp-action-btn"
                onClick={() => {
                  playBpSound("tab");
                  setConfirmRemove((v) => !v);
                }}
              >
                <Glyph code="E74D" size={15} />
                <span>{t("aRemove")}</span>
              </button>
            )}
          </div>
        </div>

        {data.profiles.length > 1 && (
          <div className="bp-prof-switch-row" data-bp-zone="prof-switch" data-bp-flow="row">
            <span className="bp-prof-switch-lbl">{tx("Switch profile")}</span>
            {data.profiles.map((other) => (
              <button
                key={other.id}
                type="button"
                className={"bp-chip-btn" + (other.active ? " primary" : "")}
                onClick={() => {
                  if (other.active) return;
                  playBpSound("select");
                  fire("profile.switch", { id: other.id });
                }}
              >
                <span className="bp-prof-mini-av">
                  {other.avatar ? <img src={other.avatar} alt="" /> : <span>{other.initials}</span>}
                </span>
                <span>{other.name}</span>
              </button>
            ))}
          </div>
        )}

        {confirmRemove && p && (
          <div className="bp-qam-alert" style={{ marginTop: 14, position: "relative", zIndex: 2 }}>
            <div>{f("removeNamed", p.name)}?</div>
            <div className="row" style={{ gap: 10, marginTop: 10 }}>
              <button
                type="button"
                className="bp-chip-btn primary"
                onClick={() => {
                  playBpSound("select");
                  fire("profile.remove", { id: p.id });
                  setConfirmRemove(false);
                }}
              >
                {tx("Remove")}
              </button>
              <button type="button" className="bp-chip-btn" onClick={() => setConfirmRemove(false)}>
                {t("cancel")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inline Controller-Friendly Profile Customizer */}
      {editMode && (
        <BpEditProfilePanel
          mode={editMode}
          onClose={() => setEditMode(null)}
        />
      )}

      {/* Controller Sub-Navigation Strip */}
      <div className="bp-prof-tabs" data-bp-zone="prof-tabs" data-bp-flow="row" role="tablist">
        {([
          ["overview", tx("Overview"), "E80F"],
          ["games", tx("Games & Activity"), "E7FC"],
          ["trophies", tx("Trophies"), "E734"],
          ["accounts", tx("Connected accounts"), "E77B"],
        ] as const).map(([id, label, glyph]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            className={"bp-prof-tab" + (section === id ? " on" : "")}
            onClick={() => {
              playBpSound("tab");
              setSection(id);
            }}
          >
            <Glyph code={glyph} size={15} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* OVERVIEW: Console KPIs + Horizontal Cover Carousel + Horizontal Trophy Shelf */}
      {section === "overview" && (
        <>
          <div className="bp-prof-kpi-row">
            {statsList.map((st, idx) => (
              <div key={idx} className="bp-prof-kpi">
                <div className="bp-prof-kpi-top">
                  {st.trophy ? <Trophy size={18} tier={st.trophy} /> : <Glyph code={st.glyph!} size={17} style={{ color: "var(--accentText)" }} />}
                  <span>{st.lbl ? st.lbl.charAt(0).toUpperCase() + st.lbl.slice(1) : ""}</span>
                </div>
                <div className="bp-prof-kpi-val">{st.val}</div>
                {st.note && <div className="bp-prof-kpi-note ellipsis">{st.note}</div>}
              </div>
            ))}
          </div>

          <section className="bp-prof-shelf">
            <div className="bp-prof-shelf-head">
              <h3>{tx("Most played")}</h3>
            </div>
            {data.mostPlayed.length > 0 ? (
              <div className="bp-prof-carousel" data-bp-zone="prof-most" data-bp-flow="row">
                {data.mostPlayed.slice(0, 10).map((g, i) => (
                  <button
                    key={g.id}
                    type="button"
                    className="bp-prof-poster"
                    onClick={() => {
                      playBpSound("select");
                      onOpenGame(g.id);
                    }}
                  >
                    <div className="bp-prof-poster-art">
                      <img src={g.cover} alt={g.title} loading="lazy" />
                      <span className={`bp-prof-poster-rank r${i + 1}`}>#{i + 1}</span>
                      <span className="bp-prof-poster-time">{g.time}</span>
                    </div>
                    <div className="bp-prof-poster-title ellipsis">{g.title}</div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="bp-empty">{tx("Play games to track hours here.")}</div>
            )}
          </section>

          <section className="bp-prof-shelf">
            <div className="bp-prof-shelf-head">
              <h3>{tx("Latest achievements")}</h3>
              {data.unlocksWeek && <span className="bp-meta-pill">{data.unlocksWeek}</span>}
            </div>
            {data.unlocks.length > 0 ? (
              <div className="bp-prof-carousel" data-bp-zone="prof-unlocks" data-bp-flow="row">
                {data.unlocks.slice(0, 10).map((u, idx) => (
                  <button
                    key={`${u.gameId}-${u.name}-${idx}`}
                    type="button"
                    className="bp-prof-trophy-tile"
                    onClick={() => {
                      playBpSound("select");
                      onOpenGame(u.gameId, "achievements");
                    }}
                  >
                    <div className="bp-prof-trophy-ic">
                      {u.icon ? <img src={u.icon} alt="" /> : <Trophy size={24} tier="Gold" />}
                    </div>
                    <div className="bp-prof-trophy-meta">
                      <strong className="ellipsis">{u.name}</strong>
                      <span className="ellipsis">{u.game}</span>
                      <small>{u.when}</small>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="bp-empty">{tx("Recent unlocked achievements will appear here.")}</div>
            )}
          </section>
        </>
      )}

      {/* GAMES & ACTIVITY */}
      {section === "games" && (
        <div className="bp-prof-split">
          <div className="bp-prof-card">
            <div className="row between" style={{ marginBottom: 16 }}>
              <h3 className="bp-prof-card-title">{tx("The last two weeks")}</h3>
              {data.activity.total && <span className="bp-meta-pill">{data.activity.total}</span>}
            </div>
            <div className="bp-prof-bars">
              {data.activity.days.map((d, i) => (
                <div key={i} className="bp-prof-bar-col" title={d.tip}>
                  <div className="bp-prof-bar-track">
                    {d.share > 0 && (
                      <div
                        className="bp-prof-bar-fill"
                        style={{
                          height: `${Math.max(8, Math.round(d.share * 100))}%`,
                          background: d.today ? "#ffffff" : accent,
                        }}
                      />
                    )}
                  </div>
                  <span className={"small" + (d.today ? "" : " muted")}>{d.label}</span>
                </div>
              ))}
            </div>
          </div>

          <section className="bp-prof-shelf">
            <div className="bp-prof-shelf-head"><h3>{tx("Most played")}</h3></div>
            <div className="bp-prof-poster-grid" data-bp-zone="prof-games-grid">
              {data.mostPlayed.map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  className="bp-prof-poster"
                  onClick={() => {
                    playBpSound("select");
                    onOpenGame(g.id);
                  }}
                >
                  <div className="bp-prof-poster-art">
                    <img src={g.cover} alt={g.title} loading="lazy" />
                    <span className={`bp-prof-poster-rank r${i + 1}`}>#{i + 1}</span>
                    <span className="bp-prof-poster-time">{g.time}</span>
                  </div>
                  <div className="bp-prof-poster-title ellipsis">{g.title}</div>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TROPHIES */}
      {section === "trophies" && (
        <section className="bp-prof-shelf">
          <div className="bp-prof-shelf-head">
            <h3>{tx("Latest achievements")}</h3>
            {data.unlocksWeek && <span className="bp-meta-pill">{data.unlocksWeek}</span>}
          </div>
          {data.unlocks.length > 0 ? (
            <div className="bp-prof-trophy-grid" data-bp-zone="prof-trophies-grid">
              {data.unlocks.map((u, idx) => (
                <button
                  key={`${u.gameId}-${u.name}-${idx}`}
                  type="button"
                  className="bp-prof-trophy-tile"
                  onClick={() => {
                    playBpSound("select");
                    onOpenGame(u.gameId, "achievements");
                  }}
                >
                  <div className="bp-prof-trophy-ic">
                    {u.icon ? <img src={u.icon} alt="" /> : <Trophy size={24} tier="Gold" />}
                  </div>
                  <div className="bp-prof-trophy-meta">
                    <strong className="ellipsis">{u.name}</strong>
                    <span className="ellipsis">{u.game}</span>
                    <small>{u.when}</small>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="bp-empty">{tx("Recent unlocked achievements will appear here.")}</div>
          )}
        </section>
      )}

      {/* CONNECTED ACCOUNTS */}
      {section === "accounts" && (
        <section className="bp-prof-shelf">
          <div className="bp-prof-shelf-head"><h3>{tx("Connected accounts")}</h3></div>
          <div className="bp-prof-accounts-grid" data-bp-zone="prof-accounts">
            {data.launchers.map((l) => (
              <div key={l.store} className="bp-prof-account-tile">
                <StoreTile store={l.store} size={36} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 10 }}>
                    <strong style={{ fontSize: 18 }}>{l.label}</strong>
                    <span className="bp-mod-ver">{l.count}</span>
                  </div>
                  <div className="muted small ellipsis" style={{ marginTop: 4 }}>{l.note}</div>
                </div>
                {l.canSignIn && !l.signedIn && (
                  <button
                    type="button"
                    className="bp-chip-btn primary"
                    onClick={() => {
                      playBpSound("select");
                      fire("profile.signIn", { store: l.store });
                    }}
                  >
                    {tx("Sign in")}
                  </button>
                )}
                {l.signedIn && <span className="bp-mod-ver good">{tx("Linked")}</span>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function BpEditProfilePanel({ mode, onClose }: { mode: "create" | "edit"; onClose: () => void }) {
  const active = useStore((s) => s.profile?.profile);
  const currentTitleColor = useStore((s) => s.profile?.titleColor ?? "#ffffff");
  const editing = mode === "create" ? null : active;

  const [name, setName] = useState(editing?.name ?? "");
  const [titleColor, setTitleColor] = useState(currentTitleColor || "#ffffff");
  const [picSrc, setPicSrc] = useState<string | null>(editing?.avatar ?? null);
  const [changedPic, setChangedPic] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const draw = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);
    const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight) * zoom;
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (size - w) / 2 + offset.x, (size - h) / 2 + offset.y, w, h);
  };

  useEffect(() => {
    if (!picSrc) {
      imgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      draw();
    };
    img.src = picSrc;
  }, [picSrc]);

  useEffect(draw, [zoom, offset]);

  const onDragStart = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const base = { ...offset };
    const onMove = (ev: PointerEvent) => {
      setChangedPic(true);
      setOffset({ x: base.x + (ev.clientX - sx), y: base.y + (ev.clientY - sy) });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pickPicture = async () => {
    const res = await call<{ dataUrl?: string } | null>("profile.pickPicture");
    if (res?.dataUrl) {
      setPicSrc(res.dataUrl);
      setChangedPic(true);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    }
  };

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      let croppedDataUrl: string | null = null;
      if (picSrc && changedPic && canvasRef.current) {
        croppedDataUrl = canvasRef.current.toDataURL("image/png");
      }
      await call("profile.save", { id: editing?.id ?? "", name: trimmed, croppedDataUrl, titleColor });
      playBpSound("select");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const initials = name.trim()
    ? name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("")
    : "+";

  return (
    <div className="bp-panel bp-prof-editor">
      <div className="row between" style={{ marginBottom: 14 }}>
        <div className="bp-panel-title" style={{ margin: 0 }}>
          {editing ? t("editProfile") : t("createYourProfile")}
        </div>
        <button type="button" className="bp-chip-btn" onClick={onClose}>
          {t("cancel")}
        </button>
      </div>

      <div className="bp-prof-edit-grid">
        <div className="bp-prof-crop-col">
          {picSrc ? (
            <div className="bp-prof-crop-wrap">
              <canvas
                ref={canvasRef}
                width={176}
                height={176}
                className="bp-prof-crop-canvas"
                onPointerDown={onDragStart}
              />
            </div>
          ) : (
            <div className="bp-prof-avatar lg">
              <span>{initials}</span>
            </div>
          )}

          <div className="row wrap" style={{ gap: 8, justifyContent: "center" }}>
            <button type="button" className="bp-chip-btn" onClick={() => void pickPicture()}>
              <Glyph code="EB9F" size={13} />
              <span>{t("choosePicture")}</span>
            </button>
            {picSrc && (
              <button
                type="button"
                className="bp-chip-btn"
                onClick={() => {
                  setPicSrc(null);
                  setChangedPic(true);
                }}
              >
                {t("aRemove")}
              </button>
            )}
          </div>
        </div>

        <div className="bp-prof-form-col">
          <label className="bp-setting-copy" style={{ gap: 6 }}>
            <span className="muted small">{t("nameLabel")}</span>
            <input
              type="text"
              className="bp-prof-input"
              maxLength={40}
              placeholder={t("namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <div className="bp-setting-copy" style={{ gap: 8 }}>
            <span className="muted small">{tx("Name color")}</span>
            <div className="bp-prof-swatch-row">
              {["#ffffff", "#ff7d97", "#6fb7ff", "#66e2a0", "#ffd166", "#c69eff", "#f7a278"].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  className={"bp-prof-swatch" + (titleColor.toLowerCase() === c ? " on" : "")}
                  style={{ background: c }}
                  onClick={() => setTitleColor(c)}
                />
              ))}
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(titleColor) ? titleColor : "#ffffff"}
                onChange={(e) => setTitleColor(e.target.value)}
                aria-label={tx("Custom color")}
                style={{ width: 32, height: 28, padding: 0, border: 0, background: "transparent", cursor: "pointer" }}
              />
            </div>
          </div>

          {picSrc && (
            <>
              <div className="bp-setting-row">
                <span className="muted small">{tx("Zoom")}</span>
                <input
                  type="range"
                  className="bp-slider"
                  min={1}
                  max={3}
                  step={0.1}
                  value={zoom}
                  aria-label={tx("Zoom")}
                  onChange={(e) => {
                    setChangedPic(true);
                    setZoom(Number(e.target.value));
                  }}
                />
              </div>

              <div className="row wrap" style={{ gap: 8 }}>
                <span className="muted small">Adjust Crop:</span>
                <button type="button" className="bp-chip-btn" onClick={() => { setChangedPic(true); setOffset((o) => ({ ...o, x: o.x - 10 })); }}>←</button>
                <button type="button" className="bp-chip-btn" onClick={() => { setChangedPic(true); setOffset((o) => ({ ...o, x: o.x + 10 })); }}>→</button>
                <button type="button" className="bp-chip-btn" onClick={() => { setChangedPic(true); setOffset((o) => ({ ...o, y: o.y - 10 })); }}>↑</button>
                <button type="button" className="bp-chip-btn" onClick={() => { setChangedPic(true); setOffset((o) => ({ ...o, y: o.y + 10 })); }}>↓</button>
              </div>
            </>
          )}

          <div className="row" style={{ gap: 10, marginTop: "auto", paddingTop: 10 }}>
            <button type="button" className="bp-play-btn" disabled={!name.trim() || saving} onClick={() => void save()}>
              <Glyph code="E74E" size={15} />
              <span>{saving ? "Saving…" : t("save")}</span>
            </button>
            <button type="button" className="bp-action-btn" onClick={onClose}>
              {t("cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
