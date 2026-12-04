// The shadcn/ui components the game page uses (button, badge, card, tabs, progress, tooltip, switch), as shadcn writes them:
// Radix for the behaviour, class-variance-authority and Tailwind classes for the look.
import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import * as ProgressPrimitive from "@radix-ui/react-progress";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import clsx from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The text-fNN sizes (tailwind.config.js) are font sizes, not colours: without this, text-f24 and text-white count as the same group.
const sizes: string[] = [];
for (let px = 9; px <= 64; px += 0.5) sizes.push("f" + String(px).replace(".", "_"));
const twMerge = extendTailwindMerge({ extend: { classGroups: { "font-size": [{ text: sizes }] } } });

export const cn = (...a: Parameters<typeof clsx>) => twMerge(clsx(a));

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-f14 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[var(--accent)] text-[var(--onAccent)] hover:brightness-110",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-white/[.12] hover:text-[var(--text)]",
        glass: "bg-background/50 backdrop-blur-md text-foreground hover:bg-background/70",
      },
      size: { default: "h-9 px-4", sm: "h-8 px-3 text-f12", lg: "h-11 px-8 text-f16", icon: "h-9 w-9" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { asChild?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, ...p }, ref) => {
  const Comp = asChild ? Slot : "button";
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...p} />;
});
Button.displayName = "Button";

const badgeVariants = cva("inline-flex items-center rounded-full px-2.5 py-0.5 text-f12 font-semibold", {
  variants: { variant: { default: "bg-[var(--accent)]/20 text-[var(--accentText)]", secondary: "bg-secondary text-secondary-foreground", success: "bg-emerald-500/15 text-emerald-400" } },
  defaultVariants: { variant: "default" },
});
export const Badge = ({ className, variant, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) => <span className={cn(badgeVariants({ variant }), className)} {...p} />;

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("rounded-xl bg-card text-card-foreground", className)} {...p} />;
export const CardHeader = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("flex items-center gap-2 p-5 pb-2", className)} {...p} />;
export const CardTitle = ({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) => <h3 className={cn("text-f16 font-semibold leading-none tracking-tight", className)} {...p} />;
export const CardContent = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("p-5 pt-2", className)} {...p} />;

export const Tabs = TabsPrimitive.Root;
export const TabsList = ({ className, ...p }: React.ComponentProps<typeof TabsPrimitive.List>) => <TabsPrimitive.List className={cn("inline-flex flex-wrap items-center gap-1", className)} {...p} />;
export const TabsTrigger = ({ className, children, ...p }: React.ComponentProps<typeof TabsPrimitive.Trigger>) => (
  <TabsPrimitive.Trigger className={cn("group relative inline-flex items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-t-[8px] py-[8px] px-[14px] text-f15 font-medium text-[color-mix(in_srgb,var(--text)_80%,transparent)] transition-colors duration-[150ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[var(--subtle2)] hover:text-[var(--text)] data-[state=active]:bg-[color-mix(in_srgb,var(--accent)_9%,transparent)] data-[state=active]:font-semibold data-[state=active]:text-[var(--text)]", className)} {...p}>
    {children}
    <i className="pointer-events-none absolute bottom-0 left-[8px] right-[8px] h-[3px] rounded-t-[2px] bg-[var(--accent)] opacity-0 transition-opacity duration-[150ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[state=active]:opacity-100" />
  </TabsPrimitive.Trigger>
);

export const Progress = ({ className, value, ...p }: React.ComponentProps<typeof ProgressPrimitive.Root>) => (
  <ProgressPrimitive.Root className={cn("relative h-2 w-full overflow-hidden rounded-full bg-secondary", className)} value={value} {...p}>
    <ProgressPrimitive.Indicator className="h-full bg-[var(--accent)] transition-all" style={{ width: `${value ?? 0}%` }} />
  </ProgressPrimitive.Root>
);

export const TooltipProvider = (p: React.ComponentProps<typeof TooltipPrimitive.Provider>) => <TooltipPrimitive.Provider delayDuration={3000} skipDelayDuration={0} {...p} />;
export const Tip = ({ text, children }: { text: string; children: React.ReactElement }) => (
  <TooltipPrimitive.Root delayDuration={3000}>
    <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
    <TooltipPrimitive.Portal><TooltipPrimitive.Content sideOffset={6} className="hl-tip on sh-root animate-[menu-in_140ms_ease-out] !relative !pointer-events-auto z-[3000]" style={{ transform: "none" }}>{text}</TooltipPrimitive.Content></TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
);

// Menus, drop-downs and pickers live in components/Flyout.tsx so every menu shares one implementation.

// Switch, as shadcn writes it.
export const Switch = React.forwardRef<React.ElementRef<typeof SwitchPrimitive.Root>, React.ComponentProps<typeof SwitchPrimitive.Root>>(({ className, ...p }, ref) => (
  <SwitchPrimitive.Root ref={ref} className={cn("group peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-0 bg-white/15 transition-colors duration-[200ms] hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-default disabled:opacity-40 data-[state=checked]:bg-[var(--accent)] data-[state=checked]:hover:brightness-110", className)} {...p}>
    <SwitchPrimitive.Thumb className="pointer-events-none block size-4 translate-x-0.5 rounded-full bg-white shadow transition-[transform,background-color] duration-[300ms] ease-[cubic-bezier(0.34,1.35,0.64,1)] group-data-[state=checked]:bg-[var(--onAccent)] data-[state=checked]:translate-x-[18px]" />
  </SwitchPrimitive.Root>
));
Switch.displayName = "Switch";

