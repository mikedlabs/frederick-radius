import { cache } from "react";
import { personalArrivalVenueKey } from "@/lib/plan/before-show";
import { savedTrip } from "@/lib/today/saved-trip";
import type { loadTodayEventSnapshot } from "@/lib/loaders/todayEventSnapshot";
import { eventVenuePhotoSlug, reviewedEventVenuePhoto } from "@/components/event/eventVisuals";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { isDateOnlyEventAnchor, isEventLiveNow } from "@/lib/eventWhenLabel";
import { eventAttendanceLabel } from "@/lib/events/attendance";
import { eventDecisionVerification } from "@/lib/events/decision-verification";
import { nextEasternMidnight } from "@/lib/today/tomorrow";
import { scopeTownSlug, type Scope } from "@/lib/scope";
import { isStrongTodayEvent, selectTodayEvents } from "@/lib/today-events";
import type { DashboardEvent, SavedTime } from "./DashboardPicksTime";

const MAX_SAVED_TIMES = 24;
const MAX_SAVED_TIME_BYTES = 4096;

export type DashboardProps = {
  eventsPromise: ReturnType<typeof loadTodayEventSnapshot>;
  now: Date;
  initialScope: Scope;
};

/** Share the page's bounded archive read. Keep only the fields needed to
 * match the saved stops for this date. The client never receives the raw feed. */
export const dashboardProgram = cache(async (
  eventsPromise: DashboardProps["eventsPromise"], now: Date, scope: Scope,
) => {
  const snapshot = await eventsPromise;
  const town = scopeTownSlug(scope);
  const pool = snapshot.publicEvents;
  // An ambiguous identity cannot borrow the timing or photograph of its twin.
  const bySlug = new Map<string, (typeof pool)[number] | null>();
  for (const event of pool) bySlug.set(event.slug, bySlug.has(event.slug) ? null : event);
  const midnight = nextEasternMidnight(now).getTime();
  const timed = pool.filter(event => bySlug.get(event.slug) === event && isResolvableEventSlug(event.slug)
    && !event.is_all_day && Date.parse(event.starts_at) < midnight && !isDateOnlyEventAnchor(event));
  const scoped = town ? timed.filter(event => event.municipality === town) : timed;
  const rows = selectTodayEvents(scoped, now, 16);
  const events: DashboardEvent[] = [];
  for (const row of rows) {
    const event = bySlug.get(row.slug);
    if (!event) continue;
    const { verificationExpiresAt } = eventDecisionVerification(event, now);
    if (!verificationExpiresAt) continue;
    const photo = reviewedEventVenuePhoto(eventVenuePhotoSlug(event));
    const verifiedUntil = Date.parse(verificationExpiresAt);
    events.push({
      ...savedTrip(event, now, verifiedUntil),
      slug: row.slug, title: eventDisplayTitle(row), venue: row.venue,
      municipality: row.municipality, time: row.time, starts_at: event.starts_at,
      ends_at: event.ends_at ?? null, visual: photo, ticket_status: row.ticket_status,
      verifiedUntil, arrivalVenueKey: personalArrivalVenueKey(event, now),
    });
  }
  // A town or editorial cutoff must not decide which saved time belongs to
  // someone. Keep the next eligible county starts separate from the 16 picks.
  // No device IDs, images, extra feed reads or speculative hydration.
  const picked = new Set(events.map(event => event.slug));
  const remaining = timed.filter(event => !picked.has(event.slug))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const savedTimes: SavedTime[] = [];
  let bytes = 2; // array brackets
  const encoder = new TextEncoder();
  for (const event of remaining) {
    if (!isStrongTodayEvent(event, now)) continue;
    if (Date.parse(event.starts_at) < now.getTime() && !isEventLiveNow(event, now)) continue;
    const { verificationExpiresAt } = eventDecisionVerification(event, now);
    if (!verificationExpiresAt) continue;
    const slot: SavedTime = [
      event.slug, eventDisplayTitle(event), eventAttendanceLabel(event), event.municipality,
      event.starts_at, event.ends_at ?? null, Date.parse(verificationExpiresAt), event.ticket_status ?? null, personalArrivalVenueKey(event, now),
    ];
    const size = encoder.encode(JSON.stringify(slot)).byteLength + (savedTimes.length ? 1 : 0);
    if (bytes + size > MAX_SAVED_TIME_BYTES) continue;
    bytes += size;
    savedTimes.push(slot);
    if (savedTimes.length === MAX_SAVED_TIMES) break;
  }
  return { events, savedTimes, partial: snapshot.sourceHealth.degraded };
});
