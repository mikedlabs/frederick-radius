import type { Event } from "@/data/events";
import type { IcsInput } from "@/lib/ics";
import { publishedEventTime } from "./published-time";

export type CalendarEvent = Pick<Event, "slug" | "title" | "starts_at" | "ends_at" | "published_time" | "is_all_day"> & {
  description?: string;
  venue_name?: string;
  address?: string;
  source?: string;
};

/** Sheets, event pages and subscriptions must agree even when a feed
 * uses an estimate or a placeholder for its own visibility window. */
export function eventCalendarInput(event: CalendarEvent, origin: string): IcsInput {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(event.starts_at);
  const precision = dateOnly ? "date" : publishedEventTime(event);
  const reminder = precision === "date" && !event.is_all_day;
  return {
    uid: event.slug,
    title: reminder ? `${event.title} (Time not listed)` : event.title,
    starts_at: event.starts_at,
    ends_at: event.is_all_day || precision === "range" ? event.ends_at : undefined,
    all_day: precision === "date",
    transparent: reminder,
    description: event.description,
    venue_name: event.venue_name,
    address: event.address,
    url: `${origin}/events/${event.slug}`,
  };
}
