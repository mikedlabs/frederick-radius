import type { Event } from "@/data/events";
import { statusLabel } from "@/lib/event-status";
import { EVENT_TZ, formatEventTime } from "@/lib/format/eventTime";
import { eventAttendanceLabel } from "./attendance";
import { eventDisplayTitle } from "./display-title";
import { SHORT_OVERNIGHT_MAX_MS } from "./format";
import { publishedEventTime } from "./published-time";
import { isSoldOut, type TicketStatus } from "./ticket-status";

export type EventShareInput = Pick<Event,
  "title" | "presenter" | "starts_at" | "ends_at" | "is_all_day" | "published_time" | "status" | "attendance_mode"
> & {
  source?: string;
  venue_name?: string;
  ticket_status?: TicketStatus;
};

const day = new Intl.DateTimeFormat("en-US", {
  timeZone: EVENT_TZ, weekday: "short", month: "short", day: "numeric", year: "numeric",
});

function shareWhen(event: EventShareInput): string {
  // A bare civil date must not shift to the previous evening in Frederick.
  const bareDate = /^\d{4}-\d\d-\d\d$/.test(event.starts_at);
  if (!bareDate && !/T.*(?:Z|[+-]\d\d:?\d\d)$/i.test(event.starts_at)) return "";
  const start = Date.parse(bareDate ? `${event.starts_at}T12:00:00Z` : event.starts_at);
  if (!Number.isFinite(start)) return "";
  const date = day.format(start);
  if (bareDate) return date;
  const precision = publishedEventTime(event);
  const end = Date.parse(event.ends_at);
  if (event.is_all_day || end - start > SHORT_OVERNIGHT_MAX_MS) {
    // All-day calendar ends are exclusive. A long listing has no daily curtain time.
    const last = event.is_all_day ? end - 1 : end;
    if (last > start && (event.is_all_day || precision === "range") && day.format(last) !== date) {
      return `${date} – ${day.format(last)}`;
    }
    return event.is_all_day ? `${date} · All day` : date;
  }
  return precision === "date" ? date : `${date} · ${formatEventTime(event.starts_at)} ET`;
}

/** Public facts for the selected performance only. Never serialize the saved plan or browsing context. */
export function eventShareText(event: EventShareInput): string {
  const lifecycle = statusLabel(event.status ?? "scheduled");
  const ticket = isSoldOut(event) ? "Sold out" : event.ticket_status === "check_tickets" ? "Check tickets" : null;
  return [lifecycle, eventDisplayTitle(event), shareWhen(event), eventAttendanceLabel(event), !lifecycle && ticket]
    .filter(Boolean).join(" · ");
}
