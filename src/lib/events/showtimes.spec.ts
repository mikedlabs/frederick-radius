import { describe, expect, it } from "vitest";
import type { Event } from "@/data/events";
import { groupShowtimes, hasShowtimes, type Showtime } from "./showtimes";

type Row = Event & Pick<Showtime, "ticket_status">;
const matinee: Row = {
  title: "Irish Christmas in America", slug: "irish-matinee",
  starts_at: "2026-12-19T14:00-05:00", ends_at: "2026-12-19T14:00-05:00",
  timezone: "America/New_York", venue_name: "New Spire Arts", venue_place_slug: "new-spire-arts",
  address: "15 W Patrick St", municipality: "frederick", geom: { lat: 39.414, lng: -77.411 },
  category: "theater", description: "", source: "venue-extract", is_verified: false,
  source_url: "https://weinbergcenter.org/performances/?venue=new-spire-arts",
  ticket_url: "https://weinbergcenter.org/shows/irish-christmas-in-america-2026/",
  audience: [], is_free: false, ticket_status: "sold_out",
};
const evening: Row = {
  ...matinee, slug: "irish-evening", starts_at: "2026-12-20T00:30:00.000Z",
  ends_at: "2026-12-20T00:30:00.000Z", ticket_status: "check_tickets",
};

describe("one card per production and Eastern day", () => {
  it("uses the first ranked slot, chronological New Spire times and each original route and ticket state", () => {
    const other = { ...matinee, slug: "another", title: "Another show" };
    const input = Object.freeze([Object.freeze(evening), other, Object.freeze(matinee)]);
    const cards = groupShowtimes(input);
    expect(cards).toHaveLength(2);
    expect(cards[0].slug).toBe(matinee.slug);
    expect(cards[0].showtimes).toEqual([
      { slug: matinee.slug, starts_at: matinee.starts_at, time: "2:00 PM", ticket_status: "sold_out" },
      { slug: evening.slug, starts_at: evening.starts_at, time: "7:30 PM", ticket_status: "check_tickets" },
    ]);
    expect(cards[1]).toBe(other);
    expect(hasShowtimes(cards[0])).toBe(true);
    expect(hasShowtimes(cards[1])).toBe(false);
    expect(hasShowtimes({ showtimes: [cards[0]] })).toBe(false);
    expect(groupShowtimes([evening])[0]).toBe(evening);
    expect(groupShowtimes(cards)).toEqual(cards);
  });

  it("never borrows the first performance's check for a group", () => {
    const first = { ...matinee, last_verified_at: "2026-12-19T15:00:00.000Z" };
    const second = { ...evening, last_verified_at: "2026-12-19T11:00:00.000Z" };
    const nowMs = Date.parse(first.last_verified_at);
    const grouped = groupShowtimes([first, second], nowMs)[0];
    expect(grouped.showtimeCheck).toBe(second.last_verified_at);
    expect(grouped.last_verified_at).toBe(first.last_verified_at);
    expect(groupShowtimes([first, evening], nowMs)[0].showtimeCheck).toBeNull();
    expect(groupShowtimes([first, second], nowMs - 1)[0].showtimeCheck).toBeNull();
    expect(groupShowtimes([first, { ...second, last_verified_at: "2026-11-31T14:00:00Z" }], nowMs)[0].showtimeCheck).toBeNull();
  });

  it("keeps each price and published end with its own occurrence, including a third start", () => {
    const rows = groupShowtimes([
      { ...evening, ticket_status: undefined, price_text: " $25 ", ends_at: "2026-12-20T02:30Z" },
      { ...matinee, is_free: true },
      { ...evening, slug: "late", starts_at: "2026-12-20T03:30Z", ends_at: "2026-12-20T05:30Z" },
    ]);
    expect(rows[0].showtimes?.map(s => [s.time, s.endTime, s.price, s.ticket_status])).toEqual([
      ["2:00 PM", undefined, "Free", "sold_out"],
      ["7:30 PM", "9:30 PM", "$25", undefined],
      ["10:30 PM", undefined, undefined, "check_tickets"],
    ]);
  });

  it("uses a shared event detail page when there is no ticket URL", () => {
    const rows = [matinee, evening].map(row => ({
      ...row, source: "manual" as const, source_url: "https://example.test/events/holiday-concert", ticket_url: undefined,
    }));
    expect(groupShowtimes(rows)).toHaveLength(1);
  });

  it("leaves calendar, box office, feed, missing and generic venue identities ungrouped", () => {
    for (const page of [undefined, "https://example.test/", "https://example.test/tickets/",
      "https://example.test/events/?filter=all", "https://example.test/calendar.aspx",
      "https://example.test/calendar.ics", "not a URL"]) {
      expect(groupShowtimes([matinee, evening].map(row => ({ ...row, ticket_url: page })))).toHaveLength(2);
    }
    expect(groupShowtimes([matinee, evening].map(row => ({ ...row, venue_name: "Frederick County" })))).toHaveLength(2);
  });

  it("never combines conflicting identities, notices, access conditions, ambiguous routes or uncertain clocks", () => {
    const variations: Partial<Row>[] = [
      { source: "manual" }, { ticket_url: "https://weinbergcenter.org/shows/different/" },
      { presenter: "Another company" }, { title: "Irish Christmas in America SCHOOL SHOW" },
      { category: "music" }, { venue_name: "Another venue" }, { venue_place_slug: "different" },
      { address: "Different room" }, { municipality: "urbana" }, { attendance_mode: "mixed" },
      { audience: ["kids-6-12"] }, { description: "ASL interpreted" },
      { status: "cancelled" }, { status: "postponed" }, { slug: matinee.slug }, { slug: "../unsafe" },
      { starts_at: "2026-12-20T19:30-05:00" }, { starts_at: "2026-12-19T19:30" },
      { starts_at: "2026-12-19" }, { starts_at: "invalid" }, { starts_at: "2026-12-19T19:00:00Z" },
      { is_all_day: true }, { published_time: "date" }, { ends_at: "2026-12-22T00:30Z" },
      { starts_at: "2026-12-19T12:00-05:00", ends_at: "2026-12-19T23:59-05:00" },
    ];
    for (const variation of variations) {
      const rows = [matinee, { ...evening, ...variation }];
      expect(groupShowtimes(rows), JSON.stringify(variation)).toEqual(rows);
    }
  });

  it("does not present the repeated fall-back clock as two indistinguishable choices", () => {
    const rows = [matinee, evening].map((row, i) => {
      const time = i ? "2026-11-01T06:30Z" : "2026-11-01T05:30Z";
      return { ...row, starts_at: time, ends_at: time };
    });
    expect(groupShowtimes(rows)).toEqual(rows);
  });
});
