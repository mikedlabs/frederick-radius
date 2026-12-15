import { describe, expect, it, vi } from "vitest";
import { venueEventsToCards, type VenueEvent } from "@/lib/loaders/venueEvents";
import { hydrateTodayEventSnapshot } from "@/lib/loaders/todayEventSnapshot";
import { liveToCardEvent } from "@/lib/loaders/liveEvents";
import { normalizeEventbrite } from "@/lib/integrations/eventbrite";
import { selectTodayEvents } from "@/lib/today-events";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import { prepareEventsForBrowse, collapseLaterSeries } from "./browsePayload";
import { archivedEventFromSnapshot } from "./event-identity";
import { isSoldOut } from "./ticket-status";
import { collapseRecurringEvents } from "./normalize";

// This exercise is specifically the Dec 13 notice, before a newer calendar
// control superseded it. The venue loader suite checks the promoted rows
// separately, including their effect on older archived ticket statuses.
vi.mock("@/data/venue-events.json", () => ({ default: [] }));

const listing: VenueEvent = {
  title: "Irish Christmas in America",
  venue_slug: "new-spire",
  venue_name: "New Spire Arts",
  starts_at: "2026-12-19T14:00-05:00",
  ticket_url: "https://weinbergcenter.org/shows/irish-christmas-in-america-2026/",
  source: {
    url: "https://weinbergcenter.org/performances/?venue=new-spire-arts",
    fetchedAt: "2026-11-30T01:27:51.881Z",
  },
};
const night = { ...listing, starts_at: "2026-12-19T19:30-05:00" };
const [matinee, evening] = venueEventsToCards([listing, night]);
const old = { ...matinee, ticket_status: undefined, ticket_status_observed_at: undefined };
const later = "2026-12-14T16:00:00.000Z";

describe("per-showtime ticket evidence", () => {
  it("corrects the two archived showtimes without changing the event clock or lifecycle", () => {
    const now = new Date("2026-12-13T15:00Z");
    const snapshot = hydrateTodayEventSnapshot({
      candidates: [old, { ...evening, ticket_status: undefined, ticket_status_observed_at: undefined }]
        .map(event => ({ canonical_slug: event.slug, snapshot: { ...event, status: "scheduled", starts_at: new Date(event.starts_at).toISOString() } })),
      archive_status: "ok", archive_finished_at: now.toISOString(), archive_records_failed: 0,
    }, now);
    const shows = snapshot.publicEvents.filter(row => row.title === listing.title);
    expect(shows.map(row => [row.slug, row.ticket_status])).toEqual([
      [matinee.slug, "sold_out"], [evening.slug, "check_tickets"],
    ]);
    expect(shows.map(({ starts_at, ends_at, status }) => [starts_at, ends_at, status])).toEqual([
      ["2026-12-19T19:00:00.000Z", listing.starts_at, "scheduled"],
      ["2026-12-20T00:30:00.000Z", night.starts_at, "scheduled"],
    ]);
    expect(shows[0].ticket_status_observed_at).toBe("2026-12-13T11:16:44.457Z");
    expect(shows[0].last_verified_at).toBe(listing.source.fetchedAt);
    const board = prepareEventsForBrowse(shows, buildHorizonBounds(now));
    expect(board.map(isSoldOut)).toEqual([true, false]);
    expect(archivedEventFromSnapshot(old)?.ticket_status).toBe("sold_out");
    expect(isSoldOut({ ...matinee, status: "cancelled" })).toBe(false);
    expect(isSoldOut({ ...matinee, status: "postponed" })).toBe(false);
  });

  it("does not transfer a notice to another source, date, time, title or ticket page", () => {
    for (const change of [
      { source: "manual" }, { source_id: evening.source_id }, { starts_at: night.starts_at },
      { starts_at: "2026-12-20T14:00-05:00" }, { title: "Different production" },
      { source_url: "https://example.org/" }, { ticket_url: "https://example.org/other" },
    ]) expect(archivedEventFromSnapshot({ ...old, ...change })?.ticket_status).toBeUndefined();
  });

  it("requires newer ticket evidence to supersede a reviewed sold-out notice", () => {
    const refreshed = { ...listing, source: { ...listing.source, fetchedAt: later } };
    expect(venueEventsToCards([refreshed])[0].ticket_status).toBe("sold_out");
    expect(venueEventsToCards([{ ...listing, ticket_status: "check_tickets" }])[0].ticket_status).toBe("sold_out");
    const [updated] = venueEventsToCards([{ ...refreshed, ticket_status: "check_tickets" }]);
    expect(archivedEventFromSnapshot(updated)?.ticket_status).toBe("check_tickets");
  });

  it("keeps each trusted performance on Today and separates sold-out rows in series summaries", () => {
    const now = new Date("2026-12-19T15:00Z");
    const trusted = [matinee, evening].map(event => ({
      ...event, confidence: "verified" as const, source: "manual" as const,
      last_verified_at: now.toISOString(), is_recurring: true,
    }));
    expect(selectTodayEvents(trusted, now).map(row => [row.time, row.ticket_status])).toEqual([
      ["2:00 PM", "sold_out"], ["7:30 PM", "check_tickets"],
    ]);
    expect(collapseLaterSeries(trusted, buildHorizonBounds(now)).map(isSoldOut)).toEqual([true, false]);
    expect(collapseRecurringEvents(trusted).map(isSoldOut)).toEqual([true, false]);
  });

  it("carries a feed flag through the live adapter and archive without a venue notice", () => {
    const [event] = normalizeEventbrite({ events: [{
      id: "sale", name: { text: "Concert" }, url: "https://example.org/concert",
      start: { utc: "2026-12-19T19:00:00Z" }, venue: { latitude: "39.41", longitude: "-77.41" },
      ticket_availability: { is_sold_out: true },
    }] });
    const card = liveToCardEvent(event);
    expect(archivedEventFromSnapshot(card)?.ticket_status).toBe("sold_out");
  });

  it("supports other venues without treating ticket links or descriptive copy as availability", () => {
    const other = { ...listing, title: "Concert", venue_slug: "another-venue", description: "Last year sold out." };
    const cards = venueEventsToCards([other, { ...other, starts_at: night.starts_at, ticket_status: "sold_out" }]);
    expect(cards.map(isSoldOut)).toEqual([false, true]);
  });
});
