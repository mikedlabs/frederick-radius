import {
  Sun,
  Map as MapIcon,
  Bookmark,
  type LucideIcon,
} from "lucide-react";
import { radiusJourneyForPath, type RadiusJourney } from "@/data/radius-tools";

/**
 * Shared 3-pillar primary navigation for BottomNav (mobile) + SideRail (desktop):
 *   - Now       /today      (temporal intelligence + events + live county pulse)
 *   - Map       /map        (100dvh spatial instrument across all 12 municipalities)
 *   - Saved     /my-radius  (saved venues, events, and shareable Radius Loops)
 *
 * /events continues to resolve 200 OK for bookmarks and SEO and highlights Now.
 */

export type Tab = {
  href: string;
  label: string;
  icon: LucideIcon;
  prefetch: "auto" | false;
  fillOnActive: boolean;
};

export const TABS: readonly Tab[] = [
  { href: "/today",     label: "Now",    icon: Sun,      prefetch: "auto", fillOnActive: false },
  { href: "/map",       label: "Map",    icon: MapIcon,  prefetch: false,  fillOnActive: false },
  { href: "/my-radius", label: "Saved",  icon: Bookmark, prefetch: "auto", fillOnActive: true  },
] as const;

const SECTION_PREFIXES: ReadonlyArray<readonly [string, number]> = [
  ["/places", 1],
  ["/category", 1],
  ["/m/", 1],
  ["/events", 0],
  ["/nearby", 0],
  ["/open-now", 0],
  ["/trails", 1],
  ["/parking", 1],
  ["/transit", 1],
];

/** Resolve a pathname to its tab index (or -1 if it isn't under a tab). */
export function tabIndexForPath(pathname: string): number {
  const direct = TABS.findIndex(
    (t) => pathname === t.href || pathname.startsWith(t.href + "/"),
  );
  if (direct !== -1) return direct;
  const registeredJourney = radiusJourneyForPath(pathname);
  if (registeredJourney) {
    const journeyHref: Record<RadiusJourney, string> = {
      today: "/today",
      map: "/map",
      events: "/today",
      saved: "/my-radius",
    };
    return TABS.findIndex((tab) => tab.href === journeyHref[registeredJourney]);
  }
  const section = SECTION_PREFIXES.find(
    ([p]) => pathname === p || pathname.startsWith(p),
  );
  return section ? section[1] : -1;
}

/**
 * Whether the primary tabs may prefetch from this route. Native detail Back
 * can depart during hydration, so canonical event and place detail pages wait
 * for a real tab activation before loading another tab.
 */
export function shouldPrefetchGlobalNavigation(pathname: string): boolean {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  const canonicalDetail =
    /^\/(?:events|places)\/[^/]+$/.test(normalized) &&
    normalized !== "/events/calendar";
  return !canonicalDetail;
}
