import { useEffect, useState } from "react";
import { FlyHead, FlyItem, FlySep, Flyout } from "./Flyout";
import { call, openFilterPopover, useStore } from "../bridge";
import { Oct, StoreTile } from "../icons";
import { t } from "../strings";
import type { FiltersData } from "../types";

export function FiltersPopover() {
  const target = useStore((s) => s.filterPopover);
  const [data, setData] = useState<FiltersData | null>(null);
  const [colCtx, setColCtx] = useState<{ id: string; x: number; y: number } | null>(null);

  const load = async (list: boolean) => {
    try {
      setData(await call<FiltersData>("shell.filters", { list }));
    } catch {}
  };

  useEffect(() => {
    setData(null);
    if (!target) return;
    load(target.list);
  }, [target]);

  if (!target || !data) return null;

  const set = async (op: string, value?: string, on?: boolean, closeAfter = false) => {
    try {
      await call("shell.setFilter", { list: data.list, op, value: value ?? "", on: !!on });
      if (closeAfter) openFilterPopover(null);
      else await load(data.list);
    } catch {
      /* ignore transient bridge errors */
    }
  };

  const showSection = (kind: "collection" | "launchers" | "sort" | "filters") =>
    target.which === kind || (target.full && (kind === "collection" || kind === "launchers" || kind === "sort" || kind === "filters"));

  const check = <Oct name="check" size={14} />;
  const sortIcon = (k: string) => (k === "recent" ? "clock" : k === "name" ? "typography" : k === "added" ? "calendar" : k === "playtime" ? "stopwatch" : k === "achievements" ? "trophy" : "cpu");
  return (
    <Flyout
      rect={target.box}
      placement={target.which === "filters" ? "bottom-end" : target.which === "list" ? "right-start" : "bottom-start"}
      onClose={() => openFilterPopover(null)}
      minWidth={target.which === "filters" || target.full ? 336 : 272}
      maxWidth={target.which === "filters" || target.full ? 336 : 300}
      maxHeight={720}
      className="filter-pop"
    >
      {showSection("sort") && (
        <>
          <FlyHead>{target.full ? t("orderHead") : t("sortByHead")}</FlyHead>
          {data.sorts.map((s) => (
            <FlyItem key={s.key} selected={data.sort === s.key} role="menuitemradio" icon={<Oct name={sortIcon(s.key)} size={15} />} trailing={data.sort === s.key ? check : undefined} keepOpen={target.full} onSelect={() => set("sort", s.key, undefined, !target.full)}>
              {s.label}
            </FlyItem>
          ))}
          <FlySep />
          <FlyItem icon={<Oct name="sortdesc" size={15} />} trailing={data.descending ? check : undefined} keepOpen={target.full} onSelect={() => set("descending", undefined, undefined, !target.full)}>
            {t("reverseOrder")}
          </FlyItem>
        </>
      )}

      {showSection("launchers") && (
        <>
          <FlyHead>{t("launchersHead")}</FlyHead>
          <FlyItem selected={!data.launchers.some((l) => l.checked)} role="menuitemradio" icon={<Oct name="stack" size={15} />} keepOpen onSelect={() => set("clearLaunchers")}>
            {t("allLaunchers")}
          </FlyItem>
          {data.launchers.map((l) => (
            <FlyItem key={l.key} selected={l.checked} role="menuitemcheckbox" icon={<StoreTile store={l.store} size={18} folder={l.folder} />} trailing={l.count} keepOpen onSelect={() => set("launcher", l.key)}>
              {l.label}
            </FlyItem>
          ))}
        </>
      )}

      {showSection("collection") && (
        <>
          <FlyHead>{t("collectionHead")}</FlyHead>
          <FlyItem selected={data.collection === null} role="menuitemradio" icon={<Oct name="stack" size={15} />} onSelect={() => set("collection", "", undefined, true)}>
            {t("allGames")}
          </FlyItem>
          <FlyItem selected={data.collection === "favorites"} role="menuitemradio" icon={<Oct name="heart" size={15} color="#FF5A6E" />} trailing={String(data.favCount)} onSelect={() => set("collection", "favorites", undefined, true)}>
            {t("favoritesLabel")}
          </FlyItem>
          {data.collections.map((c) => (
            <div key={c.id} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setColCtx({ id: c.id, x: e.clientX, y: e.clientY }); }}>
              <FlyItem selected={data.collection === c.id} role="menuitemradio" icon={<Oct name="folder" size={15} color={c.color} />} trailing={String(c.count)} onSelect={() => set("collection", c.id, undefined, true)}>
                {c.name}
              </FlyItem>
            </div>
          ))}
          {colCtx && (
            <Flyout at={{ x: colCtx.x, y: colCtx.y }} onClose={() => setColCtx(null)}>
              <FlyItem glyph="E8AC" onSelect={() => { const id = colCtx.id; openFilterPopover(null); void set("renameCollection", id); }}>{t("qaRename")}</FlyItem>
              <FlyItem glyph="E74D" danger onSelect={() => { const id = colCtx.id; openFilterPopover(null); void set("deleteCollection", id); }}>{t("iniProfileDelete")}</FlyItem>
            </Flyout>
          )}
          <FlySep />
          <FlyItem glyph="E710" onSelect={() => set("newCollection")}>{t("newCollection")}</FlyItem>
        </>
      )}

      {showSection("filters") && (
        <div className="filter-sec">
          <FlyHead>{t("showHead")}</FlyHead>
          <label className="filter-check">
            <input type="checkbox" checked={data.showNotInstalled} onChange={(e) => set("showNotInstalled", undefined, e.target.checked)} />
            <span>{t("alsoNotInstalled")}</span>
          </label>
          <label className="filter-check">
            <input type="checkbox" checked={data.optiOnly} onChange={(e) => set("optiOnly", undefined, e.target.checked)} />
            <span>{t("optiOnly")}</span>
          </label>
          <div className="muted small" style={{ margin: "6px 0 4px" }}>{t("onlySupports")}</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {([["DLSS", "DLSS"], ["FSR", "FSR"], ["XeSS", "XeSS"], ["FG", t("frameGeneration")]] as const).map(([key, label]) => {
              const on = data.tech.includes(key);
              return (
                <button key={key} className={"tech-toggle" + (on ? " on" : "")} onClick={() => set("tech", key)}>
                  {label}
                </button>
              );
            })}
          </div>

          <FlyHead>{t("lookHead")}</FlyHead>
          <label className="filter-check">
            <input type="checkbox" checked={data.groupByLauncher} onChange={(e) => set("groupByLauncher", undefined, e.target.checked)} />
            <span>{t("groupByLauncher")}</span>
          </label>
          {!data.list && (
            <>
              <label className="filter-check">
                <input type="checkbox" checked={data.showCoverOverlays} onChange={(e) => set("showCoverOverlays", undefined, e.target.checked)} />
                <span>{t("tagsOnCovers")}</span>
              </label>
              <div className="cover-tags-wrap">
                {data.coverTags.map((tag) => (
                  <label key={tag.key} className={"filter-check small" + (data.showCoverOverlays ? "" : " disabled")}>
                    <input
                      type="checkbox"
                      disabled={!data.showCoverOverlays}
                      checked={tag.on}
                      onChange={(e) => set("coverTag", tag.key, e.target.checked)}
                    />
                    <span>{tag.label}</span>
                  </label>
                ))}
              </div>
            </>
          )}

          <button className="btn" style={{ width: "100%", justifyContent: "center", marginTop: 10 }} title={t("resetTip")} onClick={() => set("reset", undefined, undefined, true)}>
            {t("resetOrderFilters")}
          </button>
        </div>
      )}
    </Flyout>
  );
}
