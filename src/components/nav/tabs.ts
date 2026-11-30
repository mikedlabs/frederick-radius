import {
  Sun,
  Map as MapIcon,
  CalendarDays,
  Bookmark,
  type LucideIcon,
} from "lucide-react";
import { radiusJourneyForPath, type RadiusJourney } from "@/data/radius-tools";

/**
 * Shared 4-chapter primary navigation across all device classes:
 *   - Today     /today      (daily briefing, weather, live county pulse, outings)
 *   - Map       /map        (100dvh spatial instrument across all 13 communities)
 *   - Events    /events     (structured upcoming calendar across Frederick County)
 *   - Saved     /my-radius  (named outings, saved places, saved events, transit)
 *
 * Rendered as a flat 4-column BottomNav on phones (<768px), a 72px left rail on
 * tablets/foldables (768px-1199px), and a collapsible labeled field-guide
 * sidebar on desktop (>=1200px).
 */

export type Tab = {
  href: string;
  label: string;
  icon: LucideIcon;
  prefetch: "auto" | false;
  fillOnActive: boolean;
};

export const TABS: readonly Tab[] = [
  { href: "/today",     label: "Today",  icon: Sun,          prefetch: "auto", fillOnActive: false },
  { href: "/map",       label: "Map",    icon: MapIcon,      prefetch: false,  fillOnActive: false },
  { href: "/events",    label: "Events", icon: CalendarDays, prefetch: "auto", fillOnActive: false },
  { href: "/my-radius", label: "Saved",  icon: Bookmark,     prefetch: "auto", fillOnActive: true  },
] as const;

const SECTION_PREFIXES: ReadonlyArray<readonly [string, number]> = [
  ["/places", 1],
  ["/category", 1],
  ["/m/", 1],
  ["/events", 2],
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
      events: "/events",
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
