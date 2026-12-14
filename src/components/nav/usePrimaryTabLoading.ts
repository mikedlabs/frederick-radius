"use client";

import { useRouter } from "next/navigation";
import { useState, type MouseEvent, type PointerEvent } from "react";
import { haptic } from "@/lib/haptics";
import { cancelPrimaryTabResume, preparePrimaryTabResume, rememberPrimaryTab } from "@/lib/primary-tab-session";
import { isPlainPrimaryNavigation, startNavigationTransition } from "./AppTransitionLink";
import { warmEventsBrowse } from "@/lib/events/fetchBrowse";
import { shouldPrefetchGlobalNavigation, type Tab } from "./tabs";

/**
 * The calendar and linked map already load a schedule and its photographs.
 * Do not compete with those reads by streaming a second tab just because its
 * link is visible. Hover, focus or a touch starts the usual Next prefetch.
 */
export function usePrimaryTabLoading(pathname: string) {
  const router = useRouter();
  const [pending, setPending] = useState<{ from: string; href: string; pressed: boolean } | null>(null);
  const allowed = shouldPrefetchGlobalNavigation(pathname);
  const browsingEvents = /^\/events(?:\/calendar)?\/?$/.test(pathname);
  const [intent, setIntent] = useState<{ from: string; href: string } | null>(null);
  // The navigation shell persists across pages. Do not carry intent back
  // into the calendar after a trip through another tab.
  if (intent && intent.from !== pathname) setIntent(null);
  if (pending && pending.from !== pathname) setPending(null);

  function linkPrefetch(href: string, policy: Tab["prefetch"]) {
    if (!allowed || href === pathname || !policy) return false;
    if (browsingEvents && intent?.href !== href) return false;
    return policy;
  }

  function warm(href: string) {
    if (!allowed || href === pathname || (!browsingEvents && pathname.startsWith(href + "/"))) return;
    if (browsingEvents && href !== "/map" && intent?.href !== href) {
      setIntent({ from: pathname, href });
    }
    // Prefetch the route only for Saved. Its mounted list owns personal
    // lookups so a hover or an abandoned touch never sends device history.
    if (href === "/events") warmEventsBrowse();
  }

  // A press can end in a swipe, long press or drag with no click. Only a
  // click owns the pending mark until the destination pathname commits.
  function endPress() {
    setPending(current => current?.pressed ? null : current);
  }

  function tabProps(href: string, policy: Tab["prefetch"]) {
    return {
      prefetch: linkPrefetch(href, policy),
      onPointerEnter: () => warm(href),
      onFocus: () => warm(href),
      onPointerDown(event: PointerEvent<HTMLAnchorElement>) {
        if (pathname === href || !isPlainPrimaryNavigation(event)) return;
        warm(href);
        setPending({ from: pathname, href, pressed: true });
      },
      onPointerCancel: endPress,
      onPointerLeave: endPress,
      onPointerUp: endPress,
      onClick(event: MouseEvent<HTMLAnchorElement>) {
        if (event.defaultPrevented || !isPlainPrimaryNavigation(event)) {
          endPress();
          return;
        }
        const { pathname: path, search, hash } = window.location;
        rememberPrimaryTab(`${path}${search}${hash}`, window.scrollY);
        // Reselecting the current root keeps its filters and scroll position.
        if (pathname === href) {
          event.preventDefault();
          cancelPrimaryTabResume();
          setPending(null);
          return;
        }
        const resume = preparePrimaryTabResume(href);
        const navigate = () => resume ? router.push(resume.href, { scroll: false }) : router.push(href);
        setPending({ from: pathname, href, pressed: false });
        haptic("light");
        if (startNavigationTransition(navigate)) {
          event.preventDefault();
        } else if (resume) {
          event.preventDefault();
          navigate();
        }
      },
    };
  }

  return { router, tabProps, pendingHref: pending?.href ?? null };
}
