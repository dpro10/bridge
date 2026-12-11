import clsx from "clsx";

type Variant = "accent" | "ink" | "outline" | "ghost" | "danger" | "night" | "nightOutline";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-50";

const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-4 text-[15px]",
  lg: "h-14 px-6 text-base",
};

const variants: Record<Variant, string> = {
  accent: "bg-accent text-ink hover:bg-[#ff6a36] shadow-[inset_0_-2px_0_rgba(0,0,0,0.12)]",
  ink: "bg-ink text-paper hover:bg-ink-2",
  outline: "border border-line-2 bg-card text-ink hover:border-ink",
  ghost: "text-ink hover:bg-paper-2",
  danger: "bg-bad text-white hover:bg-[#981d13]",
  night: "bg-snow text-night hover:bg-white",
  nightOutline: "border border-night-line text-snow hover:border-fog",
};

export function button(variant: Variant = "ink", size: Size = "md", extra?: string) {
  return clsx(base, sizes[size], variants[variant], extra);
}

export const card = "rounded-2xl border border-line bg-card";

export const input =
  "h-11 w-full rounded-xl border border-line-2 bg-card px-3.5 text-[15px] text-ink placeholder:text-[#8d887e] transition-colors hover:border-[#b3ac9e] focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink";

export const fieldLabel = "mb-1.5 block text-sm font-semibold text-ink";
