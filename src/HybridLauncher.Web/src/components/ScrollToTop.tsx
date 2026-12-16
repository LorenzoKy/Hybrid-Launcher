import { useEffect, useRef, useState, type RefObject } from "react";
import { t } from "../strings";

const THRESHOLD = 220;

function activeScroller(stage: HTMLElement | null, route: string): HTMLElement | null {
  if (!stage) return null;
  const page = stage.querySelector<HTMLElement>(".page:not(.hidden)");
  if (!page) return null;
  if (route === "settings") return page.querySelector<HTMLElement>(".settings-body") ?? page;
  return page;
}

/** Floating bottom-right hover Back-to-Top arrow shown whenever the active page scrolls past its header/hero. */
export function ScrollToTop({ stageRef, route, routeId }: { stageRef: RefObject<HTMLElement | null>; route: string; routeId: string }) {
  const [shown, setShown] = useState(false);
  const raf = useRef(0);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const update = () => {
      raf.current = 0;
      const scroller = activeScroller(stage, route);
      const hasLegacyTop = !!scroller?.querySelector(".gp-stuck-top");
      setShown(!!scroller && !hasLegacyTop && scroller.scrollTop > THRESHOLD);
    };

    const schedule = () => {
      if (!raf.current) raf.current = window.requestAnimationFrame(update);
    };

    const onScroll = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains("page") && !target.classList.contains("settings-body")) return;
      if (target.closest(".hidden")) return;
      schedule();
    };

    update();
    stage.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      stage.removeEventListener("scroll", onScroll, { capture: true });
      if (raf.current) window.cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [stageRef, route, routeId]);

  const toTop = () => {
    const scroller = activeScroller(stageRef.current, route);
    if (!scroller) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <button
      type="button"
      className={"scroll-top-btn" + (shown ? " on" : "")}
      title={t("backToTop")}
      aria-label={t("backToTop")}
      aria-hidden={!shown}
      tabIndex={shown ? 0 : -1}
      onClick={toTop}
    >
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M12 18.5V5.5M6.25 11.25L12 5.5l5.75 5.75"
          stroke="currentColor"
          strokeWidth={2.15}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
