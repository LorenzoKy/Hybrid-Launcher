import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { boxOf, fire, openFilterPopover, openMenu, setFriendsOpen, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { FlyItem, FlySep, Flyout } from "./Flyout";
import { t } from "../strings";
import type { SidebarGame, SidebarGroup, SidebarOwned } from "../types";
import { fs, pageWidth, toPage } from "../scale";

export function Sidebar({
  width,
  open,
  compact,
  onWidthChange,
  onToggleOpen,
  onResizingChange,
}: {
  width: number;
  open: boolean;
  compact: boolean;
  onWidthChange: (w: number, save: boolean) => void;
  onToggleOpen: () => void;
  onResizingChange?: (resizing: boolean) => void;
}) {
  const sidebar = useStore((s) => s.shell?.sidebar);
  const route = useStore((s) => s.route);
  const gameId = useStore((s) => s.shell?.title.gameId ?? "");
  const [searchText, setSearchText] = useState(sidebar?.search ?? "");
  const [addOpen, setAddOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sidebar && sidebar.search !== searchText) setSearchText(sidebar.search);
  }, [sidebar?.search]);

  // Focus sidebar search when Ctrl+F has no active page-local search input (dispatched by main.tsx).
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { resizeCleanupRef.current?.(); }, []);

  useEffect(() => {
    const onFocusSearch = () => {
      if (!open) onToggleOpen();
      window.setTimeout(() => {
        searchRef.current?.focus();
        searchRef.current?.select();
      }, 20);
    };
    window.addEventListener("hl-focus-sidebar-search", onFocusSearch);
    return () => window.removeEventListener("hl-focus-sidebar-search", onFocusSearch);
  }, [open, onToggleOpen]);


  // Group drag-and-drop reorder state.
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ key: string; after: boolean } | null>(null);

  if (!sidebar) return null;

  const actualWidth = open ? width : 52;
  const { profile } = sidebar;

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!open || compact) return;
    e.preventDefault();
    resizeCleanupRef.current?.();
    setResizing(true);
    onResizingChange?.(true);
    const startX = e.clientX;
    const startW = width;
    const maxW = Math.min(520, Math.max(220, pageWidth() * 0.45));
    const onMove = (ev: PointerEvent) => {
      const next = Math.round(Math.min(maxW, Math.max(220, startW + toPage(ev.clientX - startX))));
      onWidthChange(next, false);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      resizeCleanupRef.current = null;
      setResizing(false);
      onResizingChange?.(false);
    };
    const onUp = (ev: PointerEvent) => {
      cleanup();
      const next = Math.round(Math.min(maxW, Math.max(220, startW + toPage(ev.clientX - startX))));
      onWidthChange(next, true);
    };
    const onCancel = () => cleanup();
    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  return (
    <aside
      className={"sidebar" + (open ? " open" : " folded") + (compact ? " compact" : "") + (resizing ? " resizing" : "")}
      style={{ width: actualWidth }}
    >
      {/* Profile chip + search/filter/collapse row */}
      <div className="pane-top">
        <button
          className={"profile-chip" + (open ? " open" : " folded") + (route === "profile" ? " active" : "")}
          title={profile.tip}
          onClick={() => fire("shell.profile")}
          style={
            open
              ? {
                  background: `linear-gradient(135deg, color-mix(in srgb, ${profile.accent} 22%, transparent), color-mix(in srgb, ${profile.accent} 4%, transparent))`,
                }
              : undefined
          }
        >
          <span
            className="avatar-ring"
            style={{
              width: open ? 56 : 34,
              height: open ? 56 : 34,
              background: `linear-gradient(135deg, ${profile.accent}, color-mix(in srgb, ${profile.accent} 38%, transparent) 55%, #ffffff)`,
            }}
          >
            <span className="avatar-face">
              {profile.avatar ? (
                <img src={profile.avatar} alt="" />
              ) : (
                <span
                  className="avatar-initials"
                  style={{
                    fontSize: fs(Math.round((open ? 56 : 34) * 0.38)),
                    background: `linear-gradient(135deg, color-mix(in srgb, ${profile.accent} 75%, #000), color-mix(in srgb, ${profile.accent} 35%, #000))`,
                  }}
                >
                  {profile.initials}
                </span>
              )}
            </span>
          </span>
          {open && <span className={"profile-name ellipsis" + (profile.hasProfile ? "" : " create")}>{profile.name}</span>}
        </button>

        <div className="row" style={{ gap: 6, marginTop: 10 }}>
          {open && (
            <>
              <div className="pane-search grow" data-tour="search">
                <input
                  ref={searchRef}
                  type="text"
                  value={searchText}
                  placeholder={t("searchGamesPane")}
                  onChange={(e) => {
                    setSearchText(e.target.value);
                    fire("shell.search", { text: e.target.value });
                  }}
                />
                {searchText ? (
                  <button
                    className="pane-search-btn"
                    title={t("clear")}
                    onClick={() => {
                      setSearchText("");
                      fire("shell.search", { text: "" });
                    }}
                  >
                    <Glyph code="E711" size={11} />
                  </button>
                ) : (
                  <span className="pane-search-icon">
                    <Glyph code="E721" size={12} />
                  </span>
                )}
              </div>
              <button
                className="pane-icon-btn"
                title={t("sortAndFilters")}
                onClick={(e) =>
                  openFilterPopover({
                    which: "list",
                    list: true,
                    full: true,
                    box: boxOf(e.currentTarget),
                  })
                }
              >
                <Glyph code="E71C" size={14} />
                {sidebar.filterActiveCount > 0 && <span className="pane-filter-dot" />}
              </button>
            </>
          )}
          <button
            className="pane-icon-btn pane-toggle-btn"
            style={open ? undefined : { margin: "0 auto" }}
            title={open ? t("hideGameList") : t("showGameList")}
            aria-label={open ? t("hideGameList") : t("showGameList")}
            onClick={onToggleOpen}
          >
            <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden>
              <rect
                x="1.75"
                y="2.75"
                width="14.5"
                height="12.5"
                rx="2.75"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              />
              <rect
                x="2.45"
                y="3.45"
                width="3.7"
                height="11.1"
                rx="1.5"
                fill="currentColor"
                style={{ opacity: open ? 0.24 : 0.08, transition: "opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)" }}
              />
              <line x1="6.75" y1="2.75" x2="6.75" y2="15.25" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M12.6 6.45L10.05 9l2.55 2.55"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  transformOrigin: "11.4px 9px",
                  transform: open ? "rotate(0deg)" : "rotate(180deg)",
                  transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Scrollable navigation items */}
      <div className="pane-scroll">
        <NavItem
          icon={<GradientGlyph code="E7F4" from="#5AB8FF" to="#7C6CFF" />}
          tour="mypc"
          label={t("myPc")}
          tip={t("myPcTip")}
          open={open}
          active={route === "hardware"}
          onClick={() => fire("shell.navigate", { route: "hardware" })}
        />
        <NavItem
          icon={<GradientGlyph code="E8F1" from="#FF6B8A" to="#E0142B" />}
          tour="library"
          label={t("library")}
          tip={t("libraryTip")}
          open={open}
          active={route === "library"}
          onClick={() => fire("shell.navigate", { route: "library" })}
        />
        <NavItem
          icon={<GradientGlyph code="EA86" from="#FFB347" to="#F07F2A" />}
          tour="mods"
          label={t("modsNav")}
          tip={t("modsNavTip")}
          open={open}
          active={route === "mods"}
          onClick={() => fire("shell.navigate", { route: "mods" })}
        />
        <NavItem
          icon={<GradientGlyph code="E896" from="#5EE0A0" to="#1FA3A3" />}
          tour="downloads"
          label={t("downloads")}
          tip={t("downloadsTip")}
          open={open}
          active={route === "downloads"}
          badge={
            sidebar.downloadsActive > 0 ? (
              <span className="nav-badge count">{sidebar.downloadsActive}</span>
            ) : sidebar.downloadsUpdate ? (
              <span className="nav-badge dot" style={{ background: "#2f8cf0" }} />
            ) : null
          }
          onClick={() => fire("shell.navigate", { route: "downloads" })}
        />

        {open && sidebar.empty && <div className="pane-empty">{sidebar.empty}</div>}

        {sidebar.pinned.length > 0 && (
          <>
            <div className="pane-sep" />
            {open && (
              <div className="pane-group-head static">
                <Glyph code="EB52" size={13} />
                <span className="pane-group-title">{t("favorites")}</span>
                <span className="pane-group-count">{sidebar.pinned.length}</span>
              </div>
            )}
            {sidebar.pinned.map((g) => (
              <GameRow key={g.id} game={g} open={open} active={route === "game" && gameId === g.id} />
            ))}
          </>
        )}

        {sidebar.grouped
          ? sidebar.groups.map((grp) => (
              <GroupBlock
                key={grp.key}
                group={grp}
                open={open}
                searchActive={!!sidebar.search}
                activeGameId={route === "game" ? gameId : ""}
                dragging={dragKey === grp.key}
                dropAfter={dropTarget?.key === grp.key ? dropTarget.after : null}
                onDragStart={() => setDragKey(grp.key)}
                onDragHover={(after) => {
                  if (dragKey && dragKey !== grp.key && grp.movable) setDropTarget({ key: grp.key, after });
                }}
                onDragEnd={() => {
                  if (dragKey && dropTarget && dragKey !== dropTarget.key) {
                    const keys = sidebar.groups.filter((x) => x.movable).map((x) => x.key).filter((k) => k !== dragKey);
                    const idx = keys.indexOf(dropTarget.key) + (dropTarget.after ? 1 : 0);
                    keys.splice(Math.max(0, idx), 0, dragKey);
                    fire("shell.reorderGroups", { keys });
                  }
                  setDragKey(null);
                  setDropTarget(null);
                }}
              />
            ))
          : sidebar.flatGames.length > 0 && (
              <>
                <div className="pane-sep" />
                {sidebar.flatGames.map((g) => (
                  <GameRow key={g.id} game={g} open={open} active={route === "game" && gameId === g.id} />
                ))}
              </>
            )}

        {!sidebar.grouped &&
          sidebar.groups.map((grp) => (
            <GroupBlock
              key={grp.key}
              group={grp}
              open={open}
              searchActive={!!sidebar.search}
              activeGameId={route === "game" ? gameId : ""}
              dragging={false}
              dropAfter={null}
              onDragStart={() => {}}
              onDragHover={() => {}}
              onDragEnd={() => {}}
            />
          ))}
      </div>

      {/* Footer items */}
      <div className="pane-footer">
        <div className="pane-sep" style={{ margin: "4px 12px 6px" }} />
        {sidebar.friendsVisible && (
          <NavItem
            icon={<Glyph code="E716" size={16} />}
            label={t("friends")}
            open={open}
            active={false}
            badge={
              sidebar.friendsOnline > 0 ? (
                <span className="nav-badge count" style={{ background: "#57CBDE", color: "#000" }}>
                  {sidebar.friendsOnline}
                </span>
              ) : null
            }
            onClick={() => setFriendsOpen(true)}
          />
        )}
        <div ref={addRef} style={{ position: "relative" }}>
          <NavItem
            icon={<Glyph code="E710" size={16} />}
            tour="add"
            label={t("addGameTitle")}
            open={open}
            active={addOpen}
            onClick={() => setAddOpen((a) => !a)}
          />
          {addOpen && (
            <Flyout anchor={addRef} onClose={() => setAddOpen(false)} placement="top-start">
              <FlyItem glyph="E7FC" onSelect={() => fire("shell.addGame", { kind: "exe" })}>{t("addGameExe")}</FlyItem>
              <FlyItem glyph="E8B7" onSelect={() => fire("shell.addGame", { kind: "folder" })}>{t("addLibraryFolder")}</FlyItem>
              <FlySep />
              <FlyItem glyph="E72C" onSelect={() => fire("shell.addGame", { kind: "rescan" })}>{t("rescanInstalled")}</FlyItem>
            </Flyout>
          )}
        </div>
        <NavItem
          icon={<Glyph code="E713" size={16} />}
          tour="settings"
          label={t("settings")}
          open={open}
          active={route === "settings"}
          onClick={() => fire("shell.navigate", { route: "settings" })}
        />
      </div>

      {open && !compact && <div className="pane-grip" onPointerDown={startResize} />}
    </aside>
  );
}

function NavItem({
  icon,
  label,
  tip,
  open,
  active,
  badge,
  tour,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  tip?: string;
  open: boolean;
  active: boolean;
  badge?: React.ReactNode;
  tour?: string;
  onClick: () => void;
}) {
  return (
    <button className={"nav-item" + (active ? " active" : "") + (open ? "" : " folded")} title={tip ?? label} data-tour={tour} onClick={onClick}>
      {active && <span className="nav-pill" />}
      <span className="nav-icon">{icon}</span>
      {open && <span className="nav-label ellipsis">{label}</span>}
      {open && badge}
    </button>
  );
}

/** The pane's own items' icons (MainWindow.PaneIcon): a Segoe Fluent glyph at 19 px, filled with a gradient corner to corner. */
function GradientGlyph({ code, from, to }: { code: string; from: string; to: string; id?: string }) {
  return (
    <span
      className="glyph gradient-glyph"
      style={{ fontSize: fs(19), backgroundImage: `linear-gradient(to bottom right, ${from}, ${to})` }}
      aria-hidden
    >
      {String.fromCharCode(parseInt(code, 16))}
    </span>
  );
}

function GameRow({ game, open, active }: { game: SidebarGame; open: boolean; active: boolean }) {
  const [imgErr, setImgErr] = useState(false);
  const dotColor = game.state === "running" ? "#5BD16E" : game.state !== "stopped" ? "#F5C518" : null;
  return (
    <button
      className={"nav-item game-row" + (active ? " active" : "") + (open ? "" : " folded")}
      title={`${game.title}\n${game.storeLabel} · ${game.installDir}`}
      onClick={() => fire("shell.navigate", { route: "game", id: game.id })}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ id: game.id, owned: false, x: e.clientX, y: e.clientY });
      }}
    >
      {active && <span className="nav-pill" />}
      <span className="game-icon-box">
        {!imgErr ? (
          <img src={game.icon} alt="" onError={() => setImgErr(true)} />
        ) : (
          <Glyph code="E7FC" size={16} />
        )}
      </span>
      {open && <span className="nav-label ellipsis">{game.title}</span>}
      {open && dotColor && (
        <span
          className="nav-badge dot"
          style={{ background: dotColor }}
          title={game.state === "running" ? t("running") : game.state === "starting" ? t("startingState") : t("closingState")}
        />
      )}
    </button>
  );
}

function OwnedRow({ game, open }: { game: SidebarOwned; open: boolean }) {
  const [imgErr, setImgErr] = useState(false);
  return (
    <button
      className={"nav-item game-row owned" + (open ? "" : " folded")}
      title={`${game.name}\n${game.storeLabel} · ${t("notInstalledLower")}`}
      onClick={() => fire("shell.navigate", { route: "game", id: game.id })}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ id: game.id, owned: true, x: e.clientX, y: e.clientY });
      }}
    >
      <span className="game-icon-box">
        {!imgErr ? (
          <img src={game.icon} alt="" onError={() => setImgErr(true)} />
        ) : (
          <Glyph code="E896" size={15} />
        )}
      </span>
      {open && <span className="nav-label ellipsis">{game.name}</span>}
    </button>
  );
}

function GroupBlock({
  group,
  open,
  searchActive,
  activeGameId,
  dragging,
  dropAfter,
  onDragStart,
  onDragHover,
  onDragEnd,
}: {
  group: SidebarGroup;
  open: boolean;
  searchActive: boolean;
  activeGameId: string;
  dragging: boolean;
  dropAfter: boolean | null;
  onDragStart: () => void;
  onDragHover: (after: boolean) => void;
  onDragEnd: () => void;
}) {
  return (
    <>
      <div className="pane-sep" />
      {open && (
        <div
          className={
            "pane-group-head" +
            (dragging ? " dragging" : "") +
            (dropAfter === false ? " drop-before" : dropAfter === true ? " drop-after" : "")
          }
          draggable={group.movable}
          onDragStart={(e) => {
            if (!group.movable) return;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", group.key);
            onDragStart();
          }}
          onDragOver={(e) => {
            if (!group.movable) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            onDragHover(e.clientY > r.top + r.height / 2);
          }}
          onDragEnd={onDragEnd}
          onDrop={(e) => {
            e.preventDefault();
            onDragEnd();
          }}
          onClick={() => {
            if (searchActive) return;
            fire("shell.fold", { key: group.key, folded: !group.folded });
          }}
          title={t("foldTip")}
        >
          <Glyph
            code="E76C"
            size={10}
            style={{
              opacity: 0.75,
              transform: group.folded ? "rotate(0deg)" : "rotate(90deg)",
              transition: "transform 160ms ease",
            }}
          />
          {group.store ? (
            <StoreMark store={group.store} size={14} folder={group.folder} />
          ) : (
            <Glyph code="E896" size={14} />
          )}
          <span className="pane-group-title ellipsis">{group.label.toUpperCase()}</span>
          <span className="pane-group-count">{group.count}</span>
        </div>
      )}
      {!group.folded && (
        <>
          {group.games.map((g) => (
            <GameRow key={g.id} game={g} open={open} active={activeGameId === g.id} />
          ))}
          {group.owned.map((o) => (
            <OwnedRow key={o.id} game={o} open={open} />
          ))}
          {open && group.moreOwned > 0 && (
            <button
              className="nav-item"
              style={{ opacity: 0.75 }}
              title={t("moreInLibrary")}
              onClick={() => fire("shell.navigate", { route: "library" })}
            >
              <span className="nav-icon"><Glyph code="E8F1" size={15} /></span>
              <span className="nav-label ellipsis">{group.moreOwned.toLocaleString()} {t("library").toLowerCase()}…</span>
            </button>
          )}
        </>
      )}
    </>
  );
}
