"use client";

import Link, { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { haptic } from "@/lib/haptics";

/**
 * Pill: the canonical compact selector.
 *
 * One primitive for the "tap to narrow / pivot" control that was
 * hand-rolled ~40 times across the app with five slightly different
 * stylings (the events QUICK chips, type/town facets, TimeToggle,
 * FilterChip, RightNowStrip…). Same press feel, same tonal vocabulary,
 * one place to tune.
 *
 * Renders a <button> by default; pass `href` to render a Next <Link>
 * (with an automatic pending spinner during navigation, the
 * MapModeToggle behavior, so a slow route never feels "stuck"). The
 * Full capsules are reserved for this job: selected facets, compact filters,
 * and toggles. Navigation and ordinary actions use the flatter button/row
 * vocabulary instead.
 *
 * Selected state (plain tool): every selected chip is an ink fill with
 * page-ground text, so coral stays reserved for the page's one solid block
 * and its one filled action. The `tone` prop is kept so existing callers
 * still compile, but "brand" and "cool" now render the same ink fill as
 * "ink"; a town or category lane no longer earns its own colored chip.
 */

type Tone = "brand" | "cool" | "ink";

const ACTIVE_BG: Record<Tone, string> = {
  brand: "var(--app-ink)",
  cool: "var(--app-ink)",
  ink: "var(--app-ink)",
};
const ACTIVE_FG: Record<Tone, string> = {
  brand: "var(--app-bg)",
  cool: "var(--app-bg)",
  ink: "var(--app-bg)",
};

type PillProps = {
  children: ReactNode;
  active?: boolean;
  tone?: Tone;
  /** A PRE-RENDERED icon element, e.g. `icon={<Zap className="h-3.5 w-3.5" />}`.
   *  It's a ReactNode (not a component function) on purpose: Pill is a
   *  client component, and a server-component caller (TimeToggle,
   *  MapTimeChips) cannot pass a function across the RSC boundary,
   *  but it CAN pass an already-rendered element. */
  icon?: ReactNode;
  /** Trailing count badge (tabular, tone-aware). */
  count?: number;
  size?: "sm" | "md";
  /** For chip rows that live INSIDE a shared elevated/glass container
   *  (e.g. the map time strip): inactive chips are transparent with no
   *  per-chip elevation, so they read as one connected control. */
  bare?: boolean;
  /** A map/event dock supplies its own selection skin and gesture feedback. */
  dock?: boolean;
  [attribute: `data-${string}`]: string | boolean | undefined;
  href?: string;
  onClick?: () => void;
  "aria-label"?: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
};

function CountBadge({ count, active, tone }: { count: number; active: boolean; tone: Tone }) {
  const onInk = active && ACTIVE_BG[tone] === "var(--app-ink)";
  return (
    <span
      className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-caption font-bold tabular-nums"
      style={{
        background: active
          ? `color-mix(in srgb, ${onInk ? "var(--app-bg)" : "var(--app-on-brand)"} 22%, transparent)`
          : "color-mix(in srgb, var(--app-ink) 8%, transparent)",
        color: active ? ACTIVE_FG[tone] : "var(--app-ink-3)",
      }}
    >
      {count}
    </span>
  );
}

/** Shared inner content. Pending links preserve their existing icon footprint. */
function Body({
  icon,
  children,
  count,
  active,
  tone,
}: {
  icon?: ReactNode;
  children: ReactNode;
  count?: number;
  active: boolean;
  tone: Tone;
}) {
  return (
    <>
      {icon}
      {children}
      {typeof count === "number" && count > 0 && (
        <CountBadge count={count} active={active} tone={tone} />
      )}
    </>
  );
}

/** Link-only body: reads useLinkStatus() (valid only inside a <Link>)
 *  so the pill shows a spinner the instant its navigation starts. */
function LinkBody(props: {
  icon?: ReactNode;
  children: ReactNode;
  count?: number;
  active: boolean;
  tone: Tone;
}) {
  const { pending } = useLinkStatus();
  const icon = props.icon ? <span className="relative inline-flex shrink-0">
    <span className="inline-flex" style={{ visibility: pending ? "hidden" : undefined }}>{props.icon}</span>
    {pending && <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin motion-reduce:animate-none" strokeWidth={2.25} aria-hidden />}
  </span> : undefined;
  return <span data-press-face data-link-pending={pending ? "true" : "false"} className="inline-flex min-w-0 items-center [gap:inherit]">
    <Body {...props} icon={icon} />
  </span>;
}

export default function Pill({
  children,
  active = false,
  tone = "ink",
  icon,
  count,
  size = "md",
  bare = false,
  dock = false,
  href,
  onClick,
  className = "",
  style,
  ...rest
}: PillProps) {
  const pad = size === "sm" ? "px-3 py-1.5 text-meta" : "px-3.5 py-2 text-meta-lg";
  // A real 44px box survives clipped scrolling rails. An invisible extender
  // can be cut off by their overflow boundary even when its CSS claims 44px.
  // Keep compact label sizes and movement on the owned inner face.
  const base =
    `inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold tracking-tight transition-colors ${pad}`;
  // Plain tool: an unselected chip is a hairline outline on the page ground;
  // the capsule shape alone marks it as a compact filter.
  const inactiveCls = active || bare ? "border border-transparent" : "border border-[var(--app-control-border)]";
  const cls = dock
    ? `inline-flex min-h-11 min-w-11 items-center ${className}`.trim()
    : `${base} ${inactiveCls} ${className}`.trim();
  const fillStyle: CSSProperties = active
    ? {
        background: ACTIVE_BG[tone],
        color: ACTIVE_FG[tone],
        transitionTimingFunction: "var(--app-ease-spring)",
      }
    : {
        background: bare ? "transparent" : "var(--app-bg)",
        color: "var(--app-ink)",
        transitionTimingFunction: "var(--app-ease-spring)",
      };
  const merged = {
    ...(dock ? { minHeight: 44 } : fillStyle),
    "--press-ack-color": active ? ACTIVE_FG[tone] : "var(--app-focus)",
    "--press-focus-color": active ? ACTIVE_FG[tone] : "var(--app-focus)",
    "--press-focus-offset": "-3px",
    ...style,
  } as CSSProperties;

  if (href) {
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        data-press-target="control"
        className={cls}
        style={merged}
        onClick={() => {
          if (!dock) haptic("light");
          onClick?.();
        }}
        {...rest}
      >
        <LinkBody icon={icon} count={count} active={active} tone={tone}>
          {children}
        </LinkBody>
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (!dock) haptic("light");
        onClick?.();
      }}
      aria-pressed={active}
      data-press-target="control"
      className={cls}
      style={merged}
      {...rest}
    >
      <span data-press-face className="inline-flex min-w-0 items-center [gap:inherit]">
        <Body icon={icon} count={count} active={active} tone={tone}>
          {children}
        </Body>
      </span>
    </button>
  );
}
