// A news picture that never shows grainy (3.0.0-rc.9): Steam posts often carry a small picture (a 460 px header, an
// inline image) that a wide card stretches to three times its size. Once the picture loads, if it is much smaller than
// the box it fills, the game's own wide art (its hero, 1920 px) takes its place; without one, the small picture is drawn
// at its own size over a blurred copy of itself instead of being stretched.
import { useState, type SyntheticEvent } from "react";

export function CrispImg({ src, fallback, className, alt = "" }: { src: string; fallback?: string | null; className?: string; alt?: string }) {
  const [state, setState] = useState<{ src: string; small: boolean; swapped: boolean }>({ src, small: false, swapped: false });
  if (state.src !== src && !state.swapped) setState({ src, small: false, swapped: false });
  const onLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const need = img.clientWidth * (window.devicePixelRatio || 1);
    if (need > 0 && img.naturalWidth > 0 && img.naturalWidth < need * 0.62) {
      if (fallback && !state.swapped) setState({ src: fallback, small: false, swapped: true });
      else if (!state.small) setState((s) => ({ ...s, small: true }));
    }
  };
  if (state.small)
    return (
      <span className={(className ?? "") + " crisp-small"} style={{ backgroundImage: `url("${state.src}")` }}>
        <img src={state.src} alt={alt} draggable={false} />
      </span>
    );
  return <img className={className} src={state.src} alt={alt} loading="lazy" decoding="async" draggable={false} onLoad={onLoad} />;
}
