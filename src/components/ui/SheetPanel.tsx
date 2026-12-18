"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementType,
  type MouseEvent,
  type ReactNode,
} from "react";
import { haptic } from "@/lib/haptics";

export type SheetAppearance = {
  surface?: "solid" | "translucent";
  width?: "standard" | "wide";
};

type PanelProps = ComponentPropsWithoutRef<"div"> & SheetAppearance & {
  docked?: boolean;
  /** Only a controller that owns navigation may intercept ordinary local links. */
  leaveTo?: (href: string) => void;
};

function localDestination(event: MouseEvent<HTMLDivElement>): string | null {
  if (
    event.defaultPrevented || event.button !== 0 || event.metaKey ||
    event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)
  ) return null;
  const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return null;

  // Resolve through the browser. Passing a path starting with two slashes
  // to the navigation controller would reinterpret a local path as a host.
  if (
    anchor.origin !== window.location.origin ||
    !["http:", "https:"].includes(anchor.protocol) ||
    anchor.pathname.startsWith("//")
  ) return null;
  const href = `${anchor.pathname}${anchor.search}${anchor.hash}`;
  const { pathname, search, hash } = window.location;
  return href === `${pathname}${search}${hash}` ? null : href;
}

/**
 * The actual element both drivers measure, focus and move. Motion wraps this
 * component and Vaul slots its dialog onto it. Forward every driver attribute,
 * pointer callback and ref without adding a second transform or scroll layer.
 */
export const SheetPanel = forwardRef<HTMLDivElement, PanelProps>(function SheetPanel({
  docked = false,
  surface = "solid",
  width = "standard",
  leaveTo,
  onClickCapture,
  className,
  style,
  ...props
}, ref) {
  return (
    <div
      {...props}
      ref={ref}
      data-bottom-sheet-panel=""
      onClickCapture={(event) => {
        onClickCapture?.(event);
        if (!leaveTo) return;
        const href = localDestination(event);
        if (!href) return;
        // Replace the temporary entry atomically, leaving one clean Back step.
        event.preventDefault();
        event.stopPropagation();
        haptic("light");
        leaveTo(href);
      }}
      className={[
        "inset-x-0 bottom-0 flex flex-col rounded-t-[var(--app-radius-lg)] border-t",
        width === "standard" && "sm:mx-auto sm:max-w-[760px] sm:border-x",
        // Vaul's exit translates exactly one panel height. Keep that edge flush.
        docked
          ? "fixed z-[var(--z-overlay)] mt-24 max-h-[90dvh] outline-none"
          : "absolute overflow-clip pb-[env(safe-area-inset-bottom,0px)] sm:bottom-4 sm:w-[calc(100vw-2rem)] sm:rounded-[var(--app-radius-lg)] sm:border-b",
        className,
      ].filter(Boolean).join(" ")}
      style={{
        background: surface === "translucent" ? "var(--app-bg-elevated)" : "var(--app-bg-elevated-solid)",
        borderColor: "var(--app-border)",
        boxShadow: "var(--app-shadow-3)",
        ...style,
      }}
    />
  );
});

export function SheetGrip() {
  return <span aria-hidden className="block h-1 w-10 rounded-full" style={{ background: "var(--app-border)" }} />;
}

const gutter = {
  paddingLeft: "max(1.25rem, env(safe-area-inset-left, 0px))",
  paddingRight: "max(1.25rem, env(safe-area-inset-right, 0px))",
};

type ContentProps = {
  title?: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
  /** Full-bleed drawers have an overlaid Close button and own their side padding. */
  flush?: boolean;
  bareHeader?: boolean;
  /** The dialog driver supplies named elements when it wires their IDs. */
  Title?: ElementType;
  Description?: ElementType;
};

/** Shared typography, safe-area layout and single scroll region. */
export function SheetContent({
  title, subtitle, footer, children, flush, bareHeader, Title = "h2", Description = "p",
}: ContentProps) {
  return (
    <>
      {title || subtitle ? (
        // A portal sits outside <main>. Only the page owns banner and
        // contentinfo landmarks, while the title still names the dialog.
        <header
          role="presentation"
          className={bareHeader ? "sr-only" : "border-b pb-3 pt-2 [overflow-wrap:anywhere]"}
          style={bareHeader ? undefined : {
            borderColor: "var(--app-border)",
            ...(flush ? {
              paddingLeft: "max(1rem, env(safe-area-inset-left, 0px))",
              paddingRight: "calc(env(safe-area-inset-right, 0px) + 3.75rem)",
            } : gutter),
          }}
        >
          {title ? (
            <Title className="font-sans text-title font-bold leading-tight tracking-tight" style={{ color: "var(--app-ink)" }}>
              {title}
            </Title>
          ) : null}
          {subtitle ? (
            <Description className="mt-0.5 text-meta-lg leading-snug" style={{ color: "var(--app-ink-3)" }}>
              {subtitle}
            </Description>
          ) : null}
        </header>
      ) : null}
      <div
        data-sheet-body=""
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${flush ? "pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]" : "pb-5 pt-3"}`}
        style={flush ? undefined : gutter}
      >
        {children}
      </div>
      {footer ? (
        <footer role="presentation" className="shrink-0 border-t py-3" style={{ ...gutter, borderColor: "var(--app-border)" }}>
          {footer}
        </footer>
      ) : null}
    </>
  );
}
