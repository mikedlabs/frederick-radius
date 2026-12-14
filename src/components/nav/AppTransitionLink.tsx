"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, MouseEvent } from "react";

type Props = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

type NavigationGesture = Pick<
  MouseEvent,
  "altKey" | "button" | "ctrlKey" | "metaKey" | "shiftKey"
>;

export function isPlainPrimaryNavigation(event: NavigationGesture): boolean {
  return event.button === 0
    && !event.altKey
    && !event.ctrlKey
    && !event.metaKey
    && !event.shiftKey;
}

/** Return false for a normal Next handoff, including reduced motion. */
export function startNavigationTransition(navigate: () => void): boolean {
  if (typeof document.startViewTransition !== "function" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  document.startViewTransition(navigate);
  return true;
}

/** A normal Next link with the shared, main-content-only route handoff. */
export default function AppTransitionLink({
  href,
  onClick,
  ...props
}: Props) {
  const router = useRouter();

  return (
    <Link
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !isPlainPrimaryNavigation(event) ||
            event.currentTarget.target === "_blank" || event.currentTarget.hasAttribute("download")) return;
        if (startNavigationTransition(() => router.push(href))) event.preventDefault();
      }}
      {...props}
    />
  );
}
