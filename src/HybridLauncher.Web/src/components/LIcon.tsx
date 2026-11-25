import type { CSSProperties } from "react";
import { Glyph } from "../icons";

// The OptiScaler tab's icons. The feed and the pages name an icon by its Segoe Fluent Icons code, as the XAML did, and it is drawn
// with that same glyph: an earlier pass mapped the codes to Lucide line icons (E943, the "code" braces, became a git fork), which
// broke the rule that the web pages keep the XAML's own glyphs.
export function GI({ code, size = 14, style, className }: { code: string; size?: number; style?: CSSProperties; className?: string }) {
  return <Glyph code={code} size={size} style={style} className={className} />;
}
