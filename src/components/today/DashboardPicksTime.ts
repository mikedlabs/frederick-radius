import type { EventCardVisual } from "@/components/event/eventVisuals";
import { isEventLiveNow } from "@/lib/eventWhenLabel";
import type { PlaceCardPhotoPlan } from "@/lib/place-card-photo";
import type { TodayEvent } from "@/lib/today-events";
import { easternDayKey } from "@/lib/tz";

export type DashboardEvent = Pick<TodayEvent, "ticket_status"> & {
  slug: string; title: string; venue: string; municipality: string; time: string;
  starts_at: string; ends_at: string | null; visual: EventCardVisual | null;
  verifiedUntil?: number;
  arrivalVenueKey?: string | null;
  walk?: NonNullable<ReturnType<typeof import("@/lib/events/parking-walk").eventWalkTarget>>;
  parkingSlug?: string;
};

// Only public occurrence facts cross the boundary. Compact tuples avoid
// repeating property names for the extra, strictly bounded matches.
export type SavedTime = readonly [
  slug: string, title: string, venue: string, municipality: string,
  startsAt: string, endsAt: string | null, verifiedUntil: number, status: DashboardEvent["ticket_status"] | null, arrivalVenueKey?: string | null,
];

export type DashboardPick =
  | { type: "event"; slug: string; title: string; subtitle: string; event: DashboardEvent }
  | { type: "place"; slug: string; title: string; subtitle: string; photoPlan: PlaceCardPhotoPlan };

export function availableEvents(events: DashboardEvent[], now: Date, selected: Date) {
  // Scrubbing back must never revive an expired event. Unknown end times
  // cannot imply something will still be happening at the preview clock.
  const at = now > selected ? now : selected;
  const day = easternDayKey(now);
  return events.filter(event => {
    const start = new Date(event.starts_at);
    return (event.verifiedUntil === undefined || now.getTime() <= event.verifiedUntil)
      && Number.isFinite(start.getTime()) && easternDayKey(start) === day
      && (start >= at || isEventLiveNow(event, at));
  });
}
