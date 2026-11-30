import { unstable_cache } from "next/cache";
import { allUpcoming } from "@/lib/loaders/events";
import { isPublicEvent } from "@/lib/events/classify";
import { venueEventsAsCards } from "@/lib/loaders/venueEvents";
import { loadEventArchiveSnapshot } from "@/lib/loaders/todayEventSnapshot";
import { isInNextSevenDayTownWindow } from "@/lib/guided/town-event-window";
import { isPromotedDataBuild } from "@/lib/data-release-mode";
import type { EventWithMeta } from "@/lib/loaders/events";

/**
 * Per-municipality rolling seven-day event counts for the town cards.
 *
 * Counts from the durable event archive snapshot (the same pre-warmed
 * unified curated + county/municipal iCal + venue-lineup set /events reads),
 * falling back cleanly to curated + venue cards during promoted builds or
 * archive hiccups. Avoiding synchronous live iCal fan-out keeps /towns fast.
 */
export async function buildNextSevenDayPublicEventCounts(): Promise<Record<string, number>> {
  const now = new Date();

  let pool: EventWithMeta[];
  if (isPromotedDataBuild()) {
    pool = [...allUpcoming(now), ...venueEventsAsCards(now)];
  } else {
    const snapshot = await loadEventArchiveSnapshot(now, {
      cache: true,
      horizonDays: 10,
    }).catch(() => null);
    pool = snapshot?.publicEvents.length
      ? snapshot.publicEvents
      : [...allUpcoming(now), ...venueEventsAsCards(now)];
  }

  const bySlug = new Map<string, EventWithMeta>();
  for (const e of pool) {
    if (!bySlug.has(e.slug)) bySlug.set(e.slug, e);
  }

  const counts: Record<string, number> = {};
  for (const e of bySlug.values()) {
    if (!isPublicEvent(e)) continue;
    if (!isInNextSevenDayTownWindow(e, now)) continue;
    const muni = e.municipality;
    if (muni) counts[muni] = (counts[muni] ?? 0) + 1;
  }
  return counts;
}

/**
 * Cached `{ municipalitySlug: thisWeekPublicEventCount }`. The cache key is
 * pinned to the deploy SHA and revalidates hourly; tagged "events" so an
 * events refresh flips it alongside the other event surfaces.
 */
export const getNextSevenDayPublicEventCountsByMunicipality = unstable_cache(
  buildNextSevenDayPublicEventCounts,
  ["town-event-counts-next-seven-days", process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"],
  { revalidate: 3600, tags: ["events"] },
);
