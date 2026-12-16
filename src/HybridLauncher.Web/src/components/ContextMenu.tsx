import { useEffect, useState } from "react";
import { call, fire, openMenu, useStore } from "../bridge";
import { Glyph, Oct, StoreMark } from "../icons";
import { t } from "../strings";
import type { GameMenuData } from "../types";
import { FlyItem, FlySep, Flyout } from "./Flyout";

export function ContextMenu() {
  const target = useStore((s) => s.menu);
  const [data, setData] = useState<GameMenuData | null>(null);

  useEffect(() => {
    setData(null);
    if (!target) return;
    let alive = true;
    call<GameMenuData>("shell.menu", { id: target.id, owned: target.owned }).then((res) => {
      if (alive) setData(res);
    }).catch(() => {});
    return () => { alive = false; };
  }, [target]);

  if (!target || !data) return null;

  const run = (action: string, arg?: string) => fire("shell.menuAction", { id: data.id, owned: data.owned, action, arg });

  return (
    <Flyout at={{ x: target.x, y: target.y }} onClose={() => openMenu(null)} className="ctx-menu">
      {data.owned ? (
        <FlyItem glyph="E896" onSelect={() => run("install")}>{t("install")}</FlyItem>
      ) : data.running ? (
        <FlyItem glyph="E71A" onSelect={() => run("stop")}>{t("stop")}</FlyItem>
      ) : (
        <FlyItem glyph="F5B0" disabled={data.installing} onSelect={() => run("play")}>{t("play")}</FlyItem>
      )}

      <FlyItem
        glyph="E8B7"
        sub={
          <>
            <FlyItem icon={<Glyph code={data.fav ? "EB52" : "EB51"} size={16} style={data.fav ? { color: "#FF5A6E" } : undefined} />} onSelect={() => run("fav")}>
              {data.fav ? t("removeFromFavorites") : t("addToFavorites")}
            </FlyItem>
            {data.collections.length > 0 && <FlySep />}
            {data.collections.map((c) => (
              <FlyItem key={c.id} icon={<Oct name="folder" size={14} color={c.color} />} trailing={c.checked ? <Glyph code="E73E" size={12} /> : undefined} onSelect={() => run("collection", c.id)}>
                {c.name}
              </FlyItem>
            ))}
            <FlySep />
            <FlyItem glyph="E710" onSelect={() => run("newCollection")}>{t("newCollection")}</FlyItem>
          </>
        }
      >
        {t("collectionMenu")}
      </FlyItem>

      {!data.owned && !data.notInstalled && !data.installing && (
        <FlyItem
          glyph="E71B"
          sub={
            <>
              <FlyItem glyph="E71B" onSelect={() => run("shortcutDesktop")}>{t("desktopShortcut")}</FlyItem>
              <FlyItem icon={<StoreMark store="Steam" size={14} />} onSelect={() => run("shortcutSteam")}>{t("steamShortcut")}</FlyItem>
            </>
          }
        >
          {t("createShortcut")}
        </FlyItem>
      )}

      {data.owned ? (
        <>
          <FlySep />
          <FlyItem glyph="ED1A" onSelect={() => run("hide")}>{t("hideFromList")}</FlyItem>
        </>
      ) : (
        <>
          <FlyItem
            glyph="E713"
            sub={
              <>
                <FlyItem glyph="EB9F" onSelect={() => run("artwork")}>{t("editArtwork")}</FlyItem>
                <FlyItem glyph="E8AC" onSelect={() => run("rename")}>{t("renameDots")}</FlyItem>
                <FlyItem glyph="E838" onSelect={() => run("openFolder")}>{t("openGameFolder")}</FlyItem>
                {!data.notInstalled && !data.installing && <FlyItem glyph="E9D5" onSelect={() => run("verify")}>{t("verifyGameFiles")}</FlyItem>}
                <FlySep />
                <FlyItem glyph="ED1A" onSelect={() => run("hide")}>{t("hideFromList")}</FlyItem>
                {data.isCustom && <FlyItem glyph="E711" onSelect={() => run("removeCustom")}>{t("removeFromApp")}</FlyItem>}
                {!data.installing && <FlyItem glyph="E74D" danger onSelect={() => run("uninstall")}>{t("uninstallDots")}</FlyItem>}
              </>
            }
          >
            {t("options")}
          </FlyItem>
          <FlySep />
          <FlyItem glyph="E70F" onSelect={() => run("properties")}>{t("properties")}</FlyItem>
        </>
      )}
    </Flyout>
  );
}
