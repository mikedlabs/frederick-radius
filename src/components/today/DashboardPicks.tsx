import { cache } from "react";
import type { loadTodayEventSnapshot } from "@/lib/loaders/todayEventSnapshot";
import { eventVenuePhotoSlug, reviewedEventVenuePhoto } from "@/components/event/eventVisuals";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { isDateOnlyEventAnchor } from "@/lib/eventWhenLabel";
import { scopeTownSlug, type Scope } from "@/lib/scope";
import { selectTodayEvents } from "@/lib/today-events";
import DashboardPicksView from "./DashboardPicksView";
import type { DashboardEvent } from "./DashboardPicksTime";

export type DashboardProps = {
  eventsPromise: ReturnType<typeof loadTodayEventSnapshot>;
  now: Date;
  initialScope: Scope;
};

/** Share the page's bounded archive read. Keep only the fields needed to
 * move the preview on this date. The client never receives the raw feed. */
export const dashboardProgram = cache(async (
  eventsPromise: DashboardProps["eventsPromise"], now: Date, scope: Scope,
) => {
  const snapshot = await eventsPromise;
  const town = scopeTownSlug(scope);
  const pool = snapshot.publicEvents.filter(event => !town || event.municipality === town);
  // An ambiguous identity cannot borrow the timing or photograph of its twin.
  const bySlug = new Map<string, (typeof pool)[number] | null>();
  for (const event of pool) bySlug.set(event.slug, bySlug.has(event.slug) ? null : event);
  const eligible = pool.filter(event => bySlug.get(event.slug) === event &&
    isResolvableEventSlug(event.slug) && !event.is_all_day && !isDateOnlyEventAnchor(event));
  const rows = selectTodayEvents(eligible, now, 16);
  const events: DashboardEvent[] = [];
  for (const [index, row] of rows.entries()) {
    const event = bySlug.get(row.slug);
    if (!event) continue;
    const photo = reviewedEventVenuePhoto(eventVenuePhotoSlug(event));
    events.push({
      slug: row.slug, title: eventDisplayTitle(row), venue: row.venue,
      municipality: row.municipality, time: row.time, starts_at: event.starts_at,
      ends_at: event.ends_at ?? null, visual: photo, inBrief: index < 4,
    });
  }
  return { events, partial: snapshot.sourceHealth.degraded };
});

export default async function DashboardPicks({ eventsPromise, now, initialScope }: DashboardProps) {
  return <DashboardPicksView initialScope={initialScope}
    {...await dashboardProgram(eventsPromise, now, initialScope)} />;
}
