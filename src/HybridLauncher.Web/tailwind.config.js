// Tailwind for the shadcn-style game page only: no preflight (the app has its own base styles), and only the files of that page are scanned.
// Every shadcn token is --sh-*: inside .sh-root a bare --card covered the app theme's --card and every .gp-card went transparent.
const c = (n) => `hsl(var(--sh-${n}) / <alpha-value>)`;
// Font sizes that follow Windows' text size as the XAML pages' text does: text-f13 is 13 px growing with --tsx (scale.ts: fs, textGrowth).
const textGrowth = (px) => Math.min(1, Math.pow(16.7 / px, 1.7));
const fontSize = {};
for (let px = 9; px <= 64; px += 0.5) fontSize["f" + String(px).replace(".", "_")] = `calc(${px}px * (1 + var(--tsx, 0) * ${textGrowth(px).toFixed(3)}))`;
// The page's root font size follows Windows' text size (styles.css), so Tailwind's rem scales would grow with it and with the 14 px
// base: spacing and radii are in px here, as the XAML numbers are.
const spacing = { px: "1px" };
for (const n of [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96]) spacing[String(n)] = n * 4 + "px";
const borderRadius = { none: "0", sm: "6px", DEFAULT: "4px", md: "8px", lg: "12px", xl: "12px", "2xl": "16px", "3xl": "24px", full: "9999px" };
export default {
  content: ["./src/pages/GameShadcn.tsx", "./src/shadcn/**/*.tsx"],
  corePlugins: { preflight: false },
  theme: {
    spacing,
    borderRadius,
    extend: {
      fontSize,
      colors: {
        background: c("background"), foreground: c("foreground"), card: c("card"), "card-foreground": c("card-foreground"),
        popover: c("popover"), "popover-foreground": c("popover-foreground"), primary: c("primary"), "primary-foreground": c("primary-foreground"),
        secondary: c("secondary"), "secondary-foreground": c("secondary-foreground"), muted: c("muted"), "muted-foreground": c("muted-foreground"),
        accent: c("accent"), "accent-foreground": c("accent-foreground"), border: c("border"), ring: c("ring"),
      },
    },
  },
};
