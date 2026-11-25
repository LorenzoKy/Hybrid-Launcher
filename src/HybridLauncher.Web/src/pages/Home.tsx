// The empty start page (HomePage.xaml): shown while the games are scanned.
import { t } from "../strings";

export function Home({ active }: { active: boolean }) {
  return (
    <div className={"page" + (active ? "" : " hidden")}>
      <div className="home-empty">
        <img src="https://hl.files/appicon" alt="" width={120} height={120} draggable={false} />
        <div className="home-title">{t("homeTitle")}</div>
        <div className="muted">{t("homeText")}</div>
      </div>
    </div>
  );
}
