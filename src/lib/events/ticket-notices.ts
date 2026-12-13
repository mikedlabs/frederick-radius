import notices from "@/data/event-ticket-notices.json";
import venueRows from "@/data/venue-events.json";
import type { EventWithMeta } from "@/lib/loaders/events";
import type { VenueEvent } from "@/lib/loaders/venueEvents";
import type { TicketStatus } from "./ticket-status";
import { etYear, normalizeTitle } from "./normalize";

// Reviewed ticket-only corrections can arrive before the next full venue
// release. Match the exact occurrence, even when an archive uses a legacy
// route. Never join on a title, calendar day or shared ticket link alone.
type Observation = {
  title: string;
  source_url: string;
  ticket_url?: string;
  observed_at: string;
  ticket_status: TicketStatus;
};
const byOccurrence = new Map<string, Observation[]>();
function index(venue: string, start: string, observation: Observation) {
  if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(observation.observed_at))) return;
  const key = `venue:${venue}:${new Date(start).toISOString()}`;
  const rows = byOccurrence.get(key) ?? [];
  rows.push({ ...observation, title: normalizeTitle(observation.title, { year: etYear(start) }).title });
  byOccurrence.set(key, rows);
}

for (const notice of notices) {
  for (const { starts_at, ticket_status } of notice.performances) {
    if (ticket_status === "sold_out" || ticket_status === "check_tickets") {
      index(notice.venue_slug, starts_at, { ...notice, ticket_status });
    }
  }
}
// A newly reviewed control supersedes the older observation even while
// the durable archive is catching up. A routine refresh without a control
// supplies no new ticket evidence.
for (const row of venueRows as unknown as VenueEvent[]) {
  if (!row.ticket_status) continue;
  index(row.venue_slug, row.starts_at, {
    title: row.title,
    source_url: row.source.url,
    ticket_url: row.ticket_url,
    observed_at: row.source.fetchedAt,
    ticket_status: row.ticket_status,
  });
}

export function withTicketNotice(event: EventWithMeta): EventWithMeta {
  if (event.source !== "venue-extract") return event;
  const candidates = byOccurrence.get(event.source_id);
  if (!candidates || !Number.isFinite(Date.parse(event.starts_at)) ||
      !event.source_id.endsWith(`:${new Date(event.starts_at).toISOString()}`)) return event;
  let result = event;
  for (const row of candidates) {
    if (row.title !== event.title || row.source_url !== event.source_url || row.ticket_url !== event.ticket_url) continue;
    const current = result.ticket_status_observed_at ?? result.last_verified_at;
    if (result.ticket_status && current && Date.parse(current) >= Date.parse(row.observed_at)) continue;
    result = { ...event, ticket_status: row.ticket_status, ticket_status_observed_at: row.observed_at };
  }
  return result;
}
