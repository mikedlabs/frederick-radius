"use client";

import { useState } from "react";
import { warmEventsBrowse } from "@/lib/events/fetchBrowse";
import { warmSavedHydration } from "@/lib/saved/hydration-cache";
import { shouldPrefetchGlobalNavigation, type Tab } from "./tabs";

/**
 * The calendar and linked map already load a schedule and its photographs.
 * Do not compete with those reads by streaming a second tab just because its
 * link is visible. Hover, focus or a touch starts the usual Next prefetch.
 */
export function usePrimaryTabLoading(pathname: string) {
  const allowed = shouldPrefetchGlobalNavigation(pathname);
  const browsingEvents = /^\/events(?:\/calendar)?\/?$/.test(pathname);
  const [intent, setIntent] = useState<{ from: string; href: string } | null>(null);
  // The navigation shell persists across pages. Do not carry intent back
  // into the calendar after a trip through another tab.
  if (intent && intent.from !== pathname) setIntent(null);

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
    if (href === "/events") warmEventsBrowse();
    else if (href === "/my-radius") warmSavedHydration();
  }

  return { linkPrefetch, warm };
}
