import { groupShowtimes } from "@/lib/events/showtimes";
import { isRangeListing } from "@/lib/eventHorizon";
import { isUtilityEvent } from "@/lib/event-kind";
import type { EventWithMeta } from "@/lib/loaders/events";

export const SCHEDULE_PREVIEW_SIZE = 12;

// A running exhibition has a closing date, not an appointment on the day
// it first opened. Use one sort key for the static preview and full board.
export function chronoKey(event: EventWithMeta, now: number): number {
  const start = Date.parse(event.starts_at);
  return isRangeListing(event) && start <= now ? Date.parse(event.ends_at) : start;
}

// A recommendation window can skip earlier starts or fold a repeat.
// Count visible cards here. The browse projection expands every selected
// representative back to its separate, independently addressable starts.
export function firstScheduleRows(events: readonly EventWithMeta[], now: number): EventWithMeta[] {
  const sorted = events.filter(event => !isUtilityEvent(event))
    .sort((a, b) => chronoKey(a, now) - chronoKey(b, now));
  return groupShowtimes(sorted, now).slice(0, SCHEDULE_PREVIEW_SIZE);
}
