import type { SavedRef } from "@/hooks/useSaved";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { formatEventTime } from "@/lib/format/eventTime";
import { readCachedSavedEvents } from "@/lib/saved/hydration-cache";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { savedOutingDetails, savedOutingHref, type SavedOuting } from "@/lib/saved-outings";
import { localDiscoveryPlace } from "@/lib/today/discovery-places";
import { arrivalTiming, departureLabel, matchesArrival, type ArrivalPlan } from "@/lib/plan/arrival";
import { easternDayKey } from "@/lib/tz";
import { availableEvents, type DashboardEvent, type DashboardPick, type SavedTime } from "./DashboardPicksTime";

type PlanRow = {
  key: string; title: string; detail: string; href: string;
  pick?: DashboardPick; time?: string; startsAt?: string; departure?: string;
};
const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/** The device's draft is an ordered set of references, not confirmed
 * appointments for each place. Only the draft start and the actual published
 * event start may carry a clock. Private names stay off the URL. */
export function dashboardPlanRows({
  outings, saved, places, events, arrival = null, savedTimes = [], now, selected, returnTo,
}: {
  arrival?: ArrivalPlan | null;
  outings: readonly SavedOuting[]; saved: SavedRef[]; places: Set<string>;
  events: DashboardEvent[]; savedTimes?: readonly SavedTime[]; now: Date; selected: Date; returnTo: string;
}) {
  const scheduled: PlanRow[] = [];
  const drafts: PlanRow[] = [];
  const untimed: PlanRow[] = [];
  const day = easternDayKey(now);
  for (const outing of outings) {
    const details = savedOutingDetails(outing.token);
    const href = savedOutingHref(outing.token);
    if (!details || !href) continue;
    const startsAt = details.spec.i.start_at;
    const date = startsAt ? new Date(startsAt) : null;
    const row = {
      key: outing.token, title: outing.title, href: withBrowseReturnTo(href, returnTo),
      detail: `Draft · ${details.stopCount} ${details.stopCount === 1 ? "stop" : "stops"} · ${details.town}`,
    };
    if (date && easternDayKey(date) === day) {
      scheduled.push({ ...row, startsAt, time: clock.format(date) });
    } else if (!date || date > now) {
      drafts.push({ ...row, detail: `${row.detail} · ${details.dateLabel}` });
    }
  }

  // Reuse the Saved wallet's confirmed alias bindings. Its cold hydration
  // can request live feeds, so Today never starts that work speculatively.
  const ids = saved.filter(item => item.type === "event").map(item => item.id);
  const bindings = readCachedSavedEvents(ids, now.getTime()).events;
  const savedEvents = new Set(ids.map(id => bindings.get(id)?.slug ?? id));
  // A warm alias can identify a save, but only this snapshot supplies the
  // occurrence, ticket status and clock. A deleted event stays missing.
  // A midnight show might require leaving the evening before. Offer a listing
  // check that evening without pretending tomorrow's show is in today's feed.
  const plannedToday = arrival && arrival.start > now.getTime() &&
    [arrival.start, arrivalTiming(arrival.start, arrival).leave].some(at => easternDayKey(new Date(at)) === day)
    ? arrival : null;
  function include(slug: string, iso: string, until?: number, venueKey?: string | null) {
    if (plannedToday?.slug !== slug) return savedEvents.has(slug);
    // Never let a bookmarked reschedule stand in for the selected showtime.
    return until !== undefined && until > now.getTime() && matchesArrival(plannedToday, slug, Date.parse(iso), venueKey);
  }
  const matches = events.filter(event => include(event.slug, event.starts_at, event.verifiedUntil, event.arrivalVenueKey));
  for (const [slug, title, venue, municipality, start, end, verifiedUntil, status, venueKey] of savedTimes) {
    if (!include(slug, start, verifiedUntil, venueKey)) continue;
    matches.push({
      slug, title, venue, municipality, starts_at: start, ends_at: end, verifiedUntil,
      time: formatEventTime(start), visual: null, ticket_status: status ?? undefined,
    });
  }
  // An open tab can outlive its source check. Give the exact cutoff only
  // for one expired save with a future start, never for an unresolved ID.
  const expired = matches.filter(event => event.verifiedUntil !== undefined && event.verifiedUntil < now.getTime()
    && Date.parse(event.starts_at) >= now.getTime() && easternDayKey(new Date(event.starts_at)) === day);
  const lapse = expired.length === 1 ? expired[0] : undefined;
  for (const event of availableEvents(matches, now, now)) {
    const town = event.venue === "Online" ? undefined : MUNICIPALITY_BY_SLUG[event.municipality]?.name;
    const detail = town && town !== event.venue ? `${event.venue} · ${town}` : event.venue;
    const departure = plannedToday?.slug === event.slug
      ? departureLabel(plannedToday.start, plannedToday, now.getTime()) ?? undefined : undefined;
    scheduled.push({
      key: `event:${event.slug}`, href: withBrowseReturnTo(`/events/${event.slug}`, returnTo) + (departure ? "#arrival" : ""),
      departure,
      title: event.title, detail, startsAt: event.starts_at, time: event.time,
      pick: { type: "event", slug: event.slug, title: event.title, subtitle: event.venue, event },
    });
  }
  for (const slug of places) {
    const place = localDiscoveryPlace(slug);
    if (!place) continue;
    untimed.push({
      key: `place:${slug}`, href: withBrowseReturnTo(`/places/${slug}`, returnTo),
      title: place.shortName ?? place.name, detail: `Saved · ${place.town}`,
      pick: { type: "place", slug, title: place.name, subtitle: place.town, photoPlan: place.photoPlan },
    });
    if (untimed.length === 3) break;
  }
  const at = Math.max(now.getTime(), selected.getTime());
  scheduled.sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!));
  const chosen = scheduled.findIndex(row => row.departure);
  const recheck = plannedToday && chosen < 0
    ? withBrowseReturnTo(`/events/${plannedToday.slug}`, returnTo) : null;
  const upNext = chosen >= 0 ? chosen : scheduled.findIndex(row => Date.parse(row.startsAt!) >= at);
  const start = upNext < 0 ? Math.max(0, scheduled.length - 3) : Math.max(0, upNext - 1);
  const rows = [...scheduled.slice(start), ...drafts, ...untimed].slice(0, 3);
  const hasOtherEvents = [...savedEvents].some(slug => !rows.some(row => row.key === `event:${slug}`));
  return { rows, nextKey: scheduled[upNext]?.key, hasOtherEvents, lapse, recheck };
}
