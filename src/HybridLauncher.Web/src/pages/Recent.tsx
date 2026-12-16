// The Library's top section (LibraryPage.Recent): the game played last on its own banner, and beside it the achievements
// unlocked last over every game. Hidden while searching (the app sends no recent then).
import { useEffect, useState } from "react";
import { fire } from "../bridge";
import { Glyph, Trophy } from "../icons";
import { LaunchPill } from "../components/LaunchPill";
import { sized } from "../components/Cover";
import { HeroMedia, isWebmUrl } from "../components/HeroMedia";
import { t } from "../strings";
import type { Recent as RecentState, Unlock } from "../types";
import { fs } from "../scale";

const HERO = 264;
const GAME_HEAD = 26;
const ROW = 46;

const tierColor = (tier: string) => (tier === "Gold" ? "#E8B84A" : tier === "Silver" ? "#B8C2D0" : "#C98A5A");

function Hero({ r }: { r: RecentState }) {
  const [art, setArt] = useState(true);
  const [logo, setLogo] = useState(true);
  useEffect(() => { setArt(true); }, [r.hero]);
  useEffect(() => { setLogo(true); }, [r.logo]);
  return (
    <div
      className="hero"
      role="button"
      tabIndex={0}
      onClick={() => fire("library.open", { id: r.id })}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fire("library.open", { id: r.id })}
      title={r.title}
      style={{ height: HERO }}
    >
      {art && <HeroMedia className="hero-art" src={isWebmUrl(r.hero) ? r.hero : sized(r.hero, 1800)} onError={() => setArt(false)} />}
      <div className="hero-veil" />
      <div className="row hero-label">
        <Glyph code="E823" size={12} />
        <span className="group-header" style={{ color: "inherit" }}>{t("lastPlayed")}</span>
      </div>
      <div className="hero-text">
        {logo ? (
          <img className="hero-logo" src={r.logo} alt={r.title} onError={() => setLogo(false)} />
        ) : (
          <div className="hero-title">{r.title}</div>
        )}
        <div style={{ fontSize: fs(13), color: "rgba(255,255,255,0.85)" }}>{r.facts}</div>
        {r.ach && (
          <div className="hero-ach-row">
            <span style={{ fontSize: fs(12), color: "rgba(255,255,255,0.86)", whiteSpace: "nowrap" }}>{r.ach.text}</span>
            <div className="hero-ach-track grow">
              <div className="hero-ach-fill" style={{ width: `${(r.ach.unlocked / r.ach.total) * 100}%` }} />
            </div>
            <span style={{ fontSize: fs(11.5), color: "rgba(255,255,255,0.72)", fontWeight: 600 }}>{Math.round((r.ach.unlocked / r.ach.total) * 100)}%</span>
          </div>
        )}
        <div style={{ marginTop: 4 }} onClick={(e) => e.stopPropagation()}>
          <LaunchPill id={r.id} size={42} />
        </div>
      </div>
    </div>
  );
}

function GameHead({ u }: { u: Unlock }) {
  const [pic, setPic] = useState(true);
  return (
    <div className="row" style={{ height: GAME_HEAD, gap: 8, padding: "4px 6px 2px" }}>
      <span style={{ width: 12, height: 18, borderRadius: 3, background: "var(--control2)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.12)", overflow: "hidden", flex: "none" }}>
        {pic && <img src={sized(u.cover, 24)} alt="" style={{ width: 12, height: 18, objectFit: "cover", display: "block" }} onError={() => setPic(false)} />}
      </span>
      <span className="ellipsis" style={{ fontSize: fs(12), fontWeight: 600, opacity: 0.78, maxWidth: 380 }}>{u.gameTitle}</span>
    </div>
  );
}

function UnlockRow({ u }: { u: Unlock }) {
  const [pic, setPic] = useState(!!u.icon);
  useEffect(() => setPic(!!u.icon), [u.icon]);
  const tint = tierColor(u.tier);
  return (
    <button className="unlock" style={{ height: ROW }} onClick={() => fire("library.achievement", { game: u.game, key: u.key })} title={`${u.name}: ${u.gameTitle}`}>
      <span className="unlock-icon" style={{ boxShadow: `inset 0 0 0 1.5px ${tint}99`, ["--tier-tint" as string]: tint }}>
        {pic ? <img src={u.icon!} alt="" onError={() => setPic(false)} /> : <Trophy size={20} tier={u.tier} />}
      </span>
      <span className="grow" style={{ textAlign: "left" }}>
        <span className="ellipsis" style={{ display: "block", fontWeight: 600, fontSize: fs(13.5) }}>{u.name}</span>
        {u.description && <span className="ellipsis muted" style={{ display: "block", fontSize: fs(12), lineHeight: 1.333 }}>{u.description}</span>}
      </span>
      <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
        <span style={{ fontSize: fs(11.5), opacity: 0.7, whiteSpace: "nowrap" }}>{u.when}</span>
        {u.percent !== null && (
          <span style={{ borderRadius: 7, padding: "0 6px 1px", background: `${tint}2e`, color: tint, fontSize: fs(11), fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{u.percent}%</span>
        )}
      </span>
    </button>
  );
}

function Unlocks({ r }: { r: RecentState }) {
  // As many as the card holds; a game's heading is never left alone at the foot (UnlocksCard.Fit).
  const room = HERO - 14 - 10 - 30 - 6;
  const rows: { head: boolean; u: Unlock }[] = [];
  let last: string | null = null;
  for (const u of r.unlocks) {
    if (u.game !== last) {
      rows.push({ head: true, u });
      last = u.game;
    }
    rows.push({ head: false, u });
  }
  const shown: typeof rows = [];
  let used = 0;
  for (const x of rows) {
    const h = x.head ? GAME_HEAD : ROW;
    if (used + h + (x.head ? ROW : 0) > room + 0.5) break;
    shown.push(x);
    used += h;
  }
  return (
    <div className="card lib-unlocks" style={{ height: HERO }}>
      <div className="lib-unlocks-head">
        <Trophy size={14} />
        <span className="group-header grow">{t("latestAchievements")}</span>
        {r.week && <span className="lib-week-pill">{r.week}</span>}
      </div>
      {r.unlocks.length === 0 ? (
        <div className="muted" style={{ margin: "4px 6px 0" }}>{t("unlocksEmpty")}</div>
      ) : (
        <div>{shown.map((x, i) => (x.head ? <GameHead key={"h" + i} u={x.u} /> : <UnlockRow key={x.u.game + x.u.key} u={x.u} />))}</div>
      )}
    </div>
  );
}

export function Recent({ r, width }: { r: RecentState; width: number }) {
  // Narrow: the banner alone.
  const narrow = width < 860;
  // Two shares for the banner, one for the achievements, which stay between 300 and 520 px wide.
  const side = Math.min(520, Math.max(300, (width - 16) / 3));
  return (
    <div style={{ display: "grid", gridTemplateColumns: narrow ? "1fr" : `minmax(0, 1fr) ${side}px`, gap: narrow ? 0 : 16 }}>
      <Hero r={r} />
      {!narrow && <Unlocks r={r} />}
    </div>
  );
}
