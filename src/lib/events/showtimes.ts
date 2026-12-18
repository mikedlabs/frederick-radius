import type { Event } from "@/data/events";
import { formatEventTime } from "@/lib/format/eventTime";
import { sourceTimeMs } from "@/lib/source-time";
import { easternDayKey } from "@/lib/tz";
import { eventAttendanceMode, isLikelyEventActionUrl } from "./attendance";
import { communicationAccessLabels } from "./communication-access";
import { SHORT_OVERNIGHT_MAX_MS } from "./format";
import { publishedEventTime } from "./published-time";
import { isResolvableEventSlug } from "./resolvable-event-slug";
import type { TicketStatus } from "./ticket-status";
import { isGenericEventVenueName } from "./venue-name";

export type Showtime = {
  slug: string;
  starts_at: string;
  time: string;
  ticket_status?: TicketStatus;
  price?: string;
  endTime?: string;
};

export function hasShowtimes(event: object): event is { showtimes: Showtime[] } {
  return "showtimes" in event && Array.isArray(event.showtimes) && event.showtimes.length > 1;
}

type Performance = Event & { ticket_status?: TicketStatus };

// A shared calendar, venue home page or box office is not a production ID.
// Compare the entire URL, including its query, once it identifies an item.
function productionPage(value?: string | null): string | null {
  if (!isLikelyEventActionUrl(value)) return null;
  const url = new URL(value);
  if (url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/, "").replace(/\.(?:html?|php|aspx?)$/i, "");
  const collection = /(?:^|\/)(?:shows?|events?|tickets?|calendar|performances?|schedule|box[-_]?office|buy|index|listings?|all)$/i;
  if (!path || collection.test(path)) {
    if (![...url.searchParams].some(([key, id]) => /^(?:event|show)(?:_?id)?$/i.test(key) && id.trim())) return null;
  }
  return value;
}

function productionKey(event: Performance): string | null {
  if (hasShowtimes(event) || (event.status && event.status !== "scheduled") || event.is_all_day ||
      !isResolvableEventSlug(event.slug) || typeof event.title !== "string" || !event.title.trim() ||
      !event.source || !event.municipality || !event.category || !Array.isArray(event.audience) ||
      isGenericEventVenueName(event.venue_name)) return null;
  const page = productionPage(event.ticket_url) ?? productionPage(event.source_url);
  if (!page) return null;
  // Require an unambiguous instant. Bare dates and offsetless strings can
  // otherwise group differently on the server and a visitor's phone.
  const start = new Date(event.starts_at);
  if (!Number.isFinite(start.getTime()) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(event.starts_at) ||
      publishedEventTime(event) === "date" ||
      Date.parse(event.ends_at) - start.getTime() > SHORT_OVERNIGHT_MAX_MS) return null;
  return JSON.stringify([
    event.source, event.source === "venue-extract" ? event.organizer : null,
    page, event.title, event.presenter, event.category,
    event.venue_place_slug, event.venue_name, event.address, event.municipality,
    eventAttendanceMode(event), event.audience.slice().sort(), communicationAccessLabels(event),
    easternDayKey(start),
  ]);
}

function showtime(event: Performance): Showtime {
  const end = publishedEventTime(event) === "range" ? new Date(event.ends_at) : null;
  const price = event.is_free ? "Free" : event.price_text?.trim();
  return {
    slug: event.slug,
    starts_at: event.starts_at,
    time: formatEventTime(event.starts_at),
    ...(event.ticket_status ? { ticket_status: event.ticket_status } : {}),
    ...(price ? { price } : {}),
    ...(end && easternDayKey(end) === easternDayKey(new Date(event.starts_at))
      ? { endTime: formatEventTime(event.ends_at) } : {}),
  };
}

/** Group the eligible occurrences for one display, before applying card limits.
 * The original occurrence pool remains authoritative for detail, Save and Map.
 * Preserve the first ranked slot, but display its times in chronological order. */
export function groupShowtimes<T extends Performance>(
  events: readonly T[],
  nowMs?: number,
): Array<T & { showtimes?: Showtime[]; showtimeCheck?: string | null }> {
  const buckets = new Map<string, number[]>();
  const slugs = new Set<string>();
  const ambiguous = new Set<string>();
  // Most titles are unique. Avoid parsing their URLs, Eastern dates and
  // accessibility notices every time a filter or the preview changes.
  const titles = new Set<string>();
  const repeated = new Set<string>();
  for (const event of events) {
    if (slugs.has(event.slug)) ambiguous.add(event.slug);
    slugs.add(event.slug);
    if (titles.has(event.title)) repeated.add(event.title);
    titles.add(event.title);
  }
  if (!repeated.size) return events.slice();
  events.forEach((event, index) => {
    if (!repeated.has(event.title)) return;
    const key = productionKey(event);
    if (!key) return;
    const indices = buckets.get(key);
    if (indices) indices.push(index);
    else buckets.set(key, [index]);
  });

  const cards: Array<T & { showtimes?: Showtime[]; showtimeCheck?: string | null }> = events.slice();
  const folded = new Set<number>();
  for (const indices of buckets.values()) {
    if (indices.length < 2 || indices.some(i => ambiguous.has(events[i].slug))) continue;
    const rows = indices.map(i => events[i]).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    const showtimes = rows.map(showtime);
    // Repeated fall-back clocks and duplicate starts would be indistinguishable.
    if (new Set(showtimes.map(row => row.time)).size !== rows.length) continue;
    // A single credit covers all showtimes. Use the oldest check and
    // never lend the lead occurrence's date to an undated performance.
    const checks = rows.map(row => sourceTimeMs(row.last_verified_at));
    const complete = nowMs !== undefined && Number.isFinite(nowMs) &&
      checks.every(check => check <= nowMs);
    const showtimeCheck = complete ? new Date(Math.min(...checks)).toISOString() : null;
    cards[indices[0]] = { ...rows[0], showtimes, showtimeCheck };
    for (const index of indices.slice(1)) folded.add(index);
  }
  return folded.size ? cards.filter((_, i) => !folded.has(i)) : cards;
}
