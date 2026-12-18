import type { CSSProperties, ReactNode } from "react";

/** Plain, noninteractive text for counts, sources and status. Facets use Pill. */
const TONE = {
  neutral: "var(--app-ink-2)",
  brand: "var(--app-link)",
  cool: "var(--app-cool-text)",
  positive: "var(--app-forest-text)",
  warning: "var(--app-warning-text)",
  danger: "var(--app-danger-text)",
  accent: "var(--app-accent-text)",
  inherit: "inherit",
} as const;

type ChipProps = {
  tone?: keyof typeof TONE;
  /** A custom category hue is mixed toward ink for readable small text. */
  color?: string;
  tabular?: boolean;
  title?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  size?: "sm" | "md";
  [attribute: `data-${string}`]: string | boolean | undefined;
};

export function Chip({
  tone = "neutral", size = "sm", color, tabular = false, className = "", style, children, ...attributes
}: ChipProps) {
  const foreground = color
    ? `color-mix(in srgb, ${color} 55%, var(--app-ink))`
    : TONE[tone];
  return (
    <span
      {...attributes}
      data-chip
      className={`inline-flex min-w-0 max-w-full items-center gap-1 font-medium leading-snug [overflow-wrap:anywhere] ${size === "sm" ? "text-meta" : "text-meta-lg"} ${tabular ? "tabular-nums" : ""} ${className}`.trim()}
      style={{ color: foreground, ...style }}
    >
      {children}
    </span>
  );
}
