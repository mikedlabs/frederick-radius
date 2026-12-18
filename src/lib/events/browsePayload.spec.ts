import { describe, expect, it } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import { buildHorizonBounds, groupByHorizon } from "@/lib/eventHorizon";
import { firstScheduleRows, SCHEDULE_PREVIEW_SIZE } from "@/components/event/scheduleOrder";
import { groupShowtimes } from "./showtimes";
import { hasRecommendationAttendance } from "./attendance";
import {
  collapseLaterSeries,
  initialEventsForBrowse,
  prepareEventsForBrowse,
  slimEventForBrowse,
  summarizeEventsForBrowse,
} from "./browsePayload";

const NOW = new Date("2026-07-14T12:00:00.000Z");
const BOUNDS = buildHorizonBounds(NOW);

function event(
  slug: string,
  startsAt: string,
  overrides: Partial<EventWithMeta> = {},
): EventWithMeta {
  return {
    slug,
    title: `Event ${slug}`,
    description: "A".repeat(400),
    starts_at: startsAt,
    ends_at: new Date(Date.parse(startsAt) + 2 * 3_600_000).toISOString(),
    timezone: "America/New_York",
    venue_name: "Test Venue",
    address: "1 Test St",
    geom: { lng: -77.41, lat: 39.41 },
    municipality: "frederick",
    category: "music",
    audience: [],
    is_free: false,
    ticket_url: "https://example.com/ticket",
    source: "seed",
    is_verified: true,
    source_id: slug,
    source_url: "https://example.com/source",
    license: "test",
    confidence: "curated",
    first_seen_at: NOW.toISOString(),
    last_verified_at: NOW.toISOString(),
    geo_confidence: "venue_match",
    category_name: "Music",
    municipality_name: "Frederick",
    ...overrides,
  };
}

describe("showtime previews", () => {
  function performance(slug: string, start: string, overrides: Partial<EventWithMeta> = {}) {
    return event(slug, start, {
      source: "venue-extract",
      title: "Concert fixture",
      venue_name: "New Spire Arts",
      venue_place_slug: "new-spire-arts",
      category: "theater",
      source_url: "https://weinbergcenter.org/performances/?venue=new-spire-arts",
      ticket_url: "https://weinbergcenter.org/shows/concert-fixture/",
      ...overrides,
    });
  }

  const matinee = performance("matinee", "2026-07-14T18:00:00Z", { ticket_status: "sold_out" });
  const evening = performance("evening", "2026-07-14T23:30:00Z", { ticket_status: "check_tickets" });

  it("includes a final card's later performance beyond the schedule cutoff in raw source order", () => {
    const earlier = Array.from({ length: SCHEDULE_PREVIEW_SIZE - 1 }, (_, i) =>
      event("early-" + i, new Date(BOUNDS.now + (i + 1) * 60_000).toISOString()));
    const rows = prepareEventsForBrowse([
      evening, ...earlier, matinee, event("between", "2026-07-14T19:00:00Z"),
    ], BOUNDS);
    const schedule = firstScheduleRows(rows, BOUNDS.now);
    expect(schedule).toHaveLength(SCHEDULE_PREVIEW_SIZE);
    expect(schedule.at(-1)?.slug).toBe("matinee");
    const preview = initialEventsForBrowse(rows, BOUNDS, 0, undefined, schedule);
    expect(preview).toEqual(rows.slice(0, -1));
    expect(preview.every(row => !("showtimes" in row))).toBe(true);
    expect(preview[0].ticket_status).toBe("check_tickets");
    expect(preview.at(-1)?.ticket_status).toBe("sold_out");
  });

  it("fills twelve cards even if two early starts are one show", () => {
    const later = Array.from({ length: SCHEDULE_PREVIEW_SIZE }, (_, i) =>
      event("late-" + i, new Date(Date.parse(evening.starts_at) + (i + 1) * 60_000).toISOString()));
    const rows = prepareEventsForBrowse([matinee, evening, ...later], BOUNDS);
    const schedule = firstScheduleRows(rows, BOUNDS.now);
    expect(schedule.map(row => row.slug)).toEqual(["matinee", ...later.slice(0, -1).map(row => row.slug)]);
    const summary = summarizeEventsForBrowse(rows, BOUNDS);
    expect(summary.totalCount).toBe(rows.length);
    expect(summary.dayCounts["2026-07-14"]).toBe(rows.length);
    expect(summary.horizonCounts.today).toBe(rows.length - 1);
  });

  it("expands both a featured evening and a highlighted evening to the exact sibling set", () => {
    const rows = prepareEventsForBrowse([matinee, event("other", "2026-07-14T16:00:00Z"), evening], BOUNDS);
    const pair = [rows[0], rows[2]];
    expect(initialEventsForBrowse(rows, BOUNDS, 1, new Set(["evening"]))).toEqual(pair);
    expect(initialEventsForBrowse(rows, BOUNDS, 0, undefined, [rows[2], rows[2]])).toEqual(pair);
  });

  it("keeps different multi-show days independent in the long-tail series fold", () => {
    const rows = prepareEventsForBrowse([
      performance("first-a", "2026-08-08T18:00:00Z"), performance("first-b", "2026-08-08T23:00:00Z"),
      performance("next-a", "2026-08-09T18:00:00Z"), performance("next-b", "2026-08-09T23:00:00Z"),
    ], BOUNDS);
    const cards = collapseLaterSeries(groupShowtimes(rows), BOUNDS);
    expect(cards.map(card => card.slug)).toEqual(["first-a", "next-a"]);
    expect(initialEventsForBrowse(rows, BOUNDS, 2)).toEqual(rows);
    expect(initialEventsForBrowse(rows, BOUNDS, 1)).toEqual(rows.slice(0, 2));
  });
});

describe("events browse payload", () => {
  it("keeps browse provenance while removing detail-only fields and clamping descriptions", () => {
    const heroImageAttribution = {
      kind: "venue" as const,
      venue_name: "Test Venue",
      provider: "google_maps" as const,
      source_uri: "https://www.google.com/maps/place/example-photo",
      authors: [],
    };
    const slim = slimEventForBrowse(
      event("slim", "2026-07-14T14:00:00.000Z", {
        hero_image: "/api/place-photo?name=credited",
        hero_image_attribution: heroImageAttribution,
      }),
    );

    expect(slim.description).toHaveLength(160);
    expect(slim.ticket_url).toBe("https://example.com/ticket");

    const prose = slimEventForBrowse(
      event("prose", "2026-07-14T14:00:00.000Z", {
        description:
          "Join Frederick County musicians and visual artists along Carroll Creek Linear Park for an evening of live performances, family art tables, and seasonal local food trucks near Market Street.",
      }),
    );
    expect(prose.description.endsWith("…")).toBe(true);
    expect(prose.description.length).toBeLessThanOrEqual(160);
    expect(prose.description).not.toMatch(/\b[a-z]{1,2}…$/);
    expect(slim.address).toBe("1 Test St");
    expect(slim.source_url).toBe("https://example.com/source");
    expect(slim.source).toBe("seed");
    expect(slim.geo_confidence).toBe("venue_match");
    expect(slim).toMatchObject({
      confidence: "curated",
      last_verified_at: NOW.toISOString(),
      is_verified: true,
    });
    expect(slim.municipality_name).toBe("Frederick");
    expect(slim.hero_image_attribution).toEqual(heroImageAttribution);

    const mixedDates = slimEventForBrowse(
      event("mixed-dates", "2026-12-03 21:00:00+00", {
        ends_at: "2026-12-03T18:30:00-05:00",
      }),
    );
    expect(mixedDates.starts_at).toBe("2026-12-03T21:00:00.000Z");
    expect(mixedDates.ends_at).toBe("2026-12-03T23:30:00.000Z");

    const offsetlessUtc = slimEventForBrowse(
      event("offsetless-utc", "2026-12-03 21:00:00"),
    );
    expect(offsetlessUtc.starts_at).toBe("2026-12-03T21:00:00.000Z");
  });

  it("preserves a supplied presenter without rewriting the canonical event title", () => {
    const source = event("theatre", "2026-07-14T14:00:00.000Z", {
      title: "Live Theatre Production", presenter: "Other Voices Theatre",
    });
    const payload = JSON.parse(JSON.stringify(slimEventForBrowse(source))) as EventWithMeta;

    expect(payload.title).toBe("Live Theatre Production");
    expect(payload.presenter).toBe("Other Voices Theatre");
    expect(source.title).toBe("Live Theatre Production");
    expect(source.presenter).toBe("Other Voices Theatre");
  });

  it.each([undefined, "", "   ", 42])("omits an unusable optional presenter (%s)", (presenter) => {
    const source = event("legacy", "2026-07-14T14:00:00.000Z", { presenter } as Partial<EventWithMeta>);
    expect(slimEventForBrowse(source)).not.toHaveProperty("presenter");
    expect(slimEventForBrowse(source).title).toBe(source.title);
  });

  it("keeps every current occurrence in the browse corpus and collapses only display rows", () => {
    const prepared = prepareEventsForBrowse([
      event("ended", "2026-07-14T08:00:00.000Z", {
        ends_at: "2026-07-14T10:00:00.000Z",
      }),
      event("near-1", "2026-07-14T14:00:00.000Z", { title: "Storytime" }),
      event("near-2", "2026-07-14T17:00:00.000Z", { title: "Storytime" }),
      event("later-1", "2026-08-01T14:00:00.000Z", { title: "Weekly Jam" }),
      event("later-2", "2026-08-08T14:00:00.000Z", { title: "Weekly Jam" }),
      event("later-3", "2026-08-15T14:00:00.000Z", { title: "Weekly Jam" }),
    ], BOUNDS);
    const displayed = collapseLaterSeries(prepared, BOUNDS);

    expect(prepared.map((item) => item.slug)).toEqual([
      "near-1",
      "near-2",
      "later-1",
      "later-2",
      "later-3",
    ]);
    expect(displayed.map((item) => item.slug)).toEqual(["near-1", "near-2", "later-1"]);
    expect(displayed[2].recurrence_text).toBe("3 upcoming dates");
  });

  it("retains recurring dates for filters while the default initial list shows one representative", () => {
    const recurrence = "Every Thursday, May 7 – September 24, 2026";
    const prepared = prepareEventsForBrowse([
      event("alive-at-five-2026-07-14", "2026-07-14T21:00:00.000Z", {
        title: "Alive @ Five · Ballistic Berry",
        venue_name: "Carroll Creek Amphitheater",
        is_recurring: true,
        recurrence_text: recurrence,
      }),
      event("alive-at-five-2026-07-23", "2026-07-23T21:00:00.000Z", {
        title: "Alive @ Five · My Chemical Bromance",
        venue_name: "Carroll Creek Amphitheater",
        is_recurring: true,
        recurrence_text: recurrence,
      }),
      event("alive-at-five-2026-07-30", "2026-07-30T21:00:00.000Z", {
        title: "Alive @ Five: Season Finale · Kate Cosentino",
        venue_name: "Carroll Creek Amphitheater",
        is_recurring: true,
        recurrence_text: recurrence,
      }),
    ], BOUNDS);
    const initial = initialEventsForBrowse(prepared, BOUNDS);
    const summary = summarizeEventsForBrowse(prepared, BOUNDS);

    expect(prepared).toHaveLength(3);
    expect(initial).toHaveLength(1);
    expect(initial[0].slug).toBe("alive-at-five-2026-07-14");
    expect(initial[0].title).toBe("Alive @ Five · Ballistic Berry");
    expect(initial[0].recurrence_text).toBe(`${recurrence} · 3 upcoming dates`);
    expect(summary.totalCount).toBe(3);
    expect(summary.dayCounts).toMatchObject({
      "2026-07-14": 1,
      "2026-07-23": 1,
      "2026-07-30": 1,
    });
  });

  it("includes a highlighted occurrence after its series was folded and keeps the existing representative once", () => {
    const recurring = { title: "Summer Concert", is_recurring: true, recurrence_text: "Weekly" };
    const prepared = prepareEventsForBrowse([
      event("first-concert", "2026-07-14T23:00:00Z", recurring),
      event("weekend-concert", "2026-07-18T23:00:00Z", recurring),
    ], BOUNDS);
    expect(initialEventsForBrowse(prepared, BOUNDS).map(row => row.slug)).toEqual(["first-concert"]);
    const highlights = [prepared[0], prepared[1], prepared[1]];
    const preview = initialEventsForBrowse(prepared, BOUNDS, 1, undefined, highlights);
    expect(preview.map(row => row.slug)).toEqual(["first-concert", "weekend-concert"]);
    expect(preview[0].recurrence_text).toBe("Weekly · 2 upcoming dates");
    expect(preview[1]).toBe(prepared[1]);
    expect(prepared[0].recurrence_text).toBe("Weekly");
  });

  it("keeps a pick beyond its horizon quota without duplicating a pick already in the preview", () => {
    const rows = prepareEventsForBrowse([
      event("first", "2026-07-14T15:00:00Z"),
      event("second", "2026-07-14T18:00:00Z"),
      event("tonight", "2026-07-14T23:00:00Z"),
    ], BOUNDS);
    const featured = new Set(["first"]);
    expect(initialEventsForBrowse(rows, BOUNDS, 1, featured).map(row => row.slug)).toEqual(["first"]);
    const preview = initialEventsForBrowse(rows, BOUNDS, 1, featured, [rows[2], rows[0], rows[2]]);
    expect(preview.map(row => row.slug)).toEqual(["first", "tonight"]);
    expect(summarizeEventsForBrowse(rows, BOUNDS).totalCount).toBe(3);
  });

  it("keeps interleaved picks in source order even when the highlighted rows arrive in reverse order", () => {
    const rows = prepareEventsForBrowse([
      event("tonight-late", "2026-07-14T23:00:00Z"),
      event("weekend-late", "2026-07-18T22:00:00Z"),
      event("tonight-lead", "2026-07-14T21:00:00Z"),
      event("weekend-lead", "2026-07-18T18:00:00Z"),
    ], BOUNDS);
    const preview = initialEventsForBrowse(rows, BOUNDS, 1, undefined, [
      rows[1], rows[0], rows[1], event("outside-snapshot", "2026-07-14T22:00:00Z"),
    ]);
    expect(preview).toEqual(rows);
  });

  it("ships six cards per horizon while retaining complete summary counts", () => {
    const today = Array.from({ length: 9 }, (_, index) =>
      event(`today-${index}`, `2026-07-14T${String(13 + index).padStart(2, "0")}:00:00.000Z`, {
        venue_name: `Today Venue ${index}`,
      }),
    );
    const later = Array.from({ length: 10 }, (_, index) =>
      event(`later-${index}`, `2026-08-${String(1 + index).padStart(2, "0")}T14:00:00.000Z`, {
        venue_name: `Later Venue ${index}`,
      }),
    );
    const prepared = prepareEventsForBrowse([...today, ...later], BOUNDS);
    const initial = initialEventsForBrowse(prepared, BOUNDS);
    const summary = summarizeEventsForBrowse(prepared, BOUNDS);
    const initialGroups = groupByHorizon(initial, BOUNDS);

    expect(initialGroups.every((group) => group.events.length <= 6)).toBe(true);
    expect(initial).toHaveLength(12);
    expect(summary.totalCount).toBe(19);
    expect(summary.horizonCounts.today).toBe(9);
    expect(summary.horizonCounts.later).toBe(10);
  });

  it("includes a distinctive recommended lead in the bounded first paint", () => {
    const routines = Array.from({ length: 8 }, (_, index) =>
      event(`routine-${index}`, `2026-07-14T${String(13 + index).padStart(2, "0")}:00:00.000Z`, {
        title: `Beginner Yoga ${index}`,
        category: "wellness",
      }),
    );
    const concert = event("concert", "2026-07-14T23:00:00.000Z", {
      title: "Summer Concert",
      category: "music",
      ticket_url: "https://example.com/concert",
    });

    const prepared = prepareEventsForBrowse([...routines, concert], BOUNDS);
    const initial = initialEventsForBrowse(prepared, BOUNDS);

    expect(initial.map((item) => item.slug)).toContain("concert");
    expect(initial).toHaveLength(6);
  });
});

describe("recommended attendance survives the bounded browse projection", () => {
  it("includes a usable seventh candidate while retaining the complete archive and summary", () => {
    const weak = Array.from({ length: 8 }, (_, index) =>
      event("off-campus-" + index, "2026-07-14T18:00:00.000Z", { venue_name: "Off Campus", hero_image: "fixture.jpg" }));
    const real = event("usable-concert", "2026-07-14T23:00:00.000Z", {
      title: "Concert", venue_name: "Community Hall", hero_image: undefined, geo_confidence: "area",
    });
    const source = [...weak, real], before = JSON.stringify(source);
    const prepared = prepareEventsForBrowse(source, BOUNDS);
    const initial = initialEventsForBrowse(prepared, BOUNDS, 6, new Set(weak.map((row) => row.slug)));
    expect(initial).toHaveLength(6);
    expect(initial.map((row) => row.slug)).toContain(real.slug);
    expect(prepared).toHaveLength(9);
    expect(summarizeEventsForBrowse(prepared, BOUNDS).totalCount).toBe(9);
    expect(summarizeEventsForBrowse(prepared, BOUNDS).horizonCounts.today).toBe(9);
    expect(prepared.map((row) => [row.slug, row.starts_at, row.ends_at])).toEqual(source.map((row) => [row.slug, row.starts_at, row.ends_at]));
    expect(JSON.stringify(source)).toBe(before);
  });

  it("preserves direct RSVP/ticket evidence and address-based attendance inference", () => {
    const online = event("online", "2026-07-14T18:00:00.000Z", {
      attendance_mode: "online", venue_name: "Off Campus", online_url: undefined,
      source_url: "https://example.test/calendar.ics", rsvp_url: "https://example.test/events/register",
      ticket_url: "https://example.test/events/tickets",
    });
    const viaAddress = event("address-online", "2026-07-14T18:00:00.000Z", {
      title: "Artist talk", venue_name: "Frederick", address: "Zoom",
      source_url: "https://example.test/events/artist-talk",
    });
    for (const row of [online, viaAddress]) {
      const slim = JSON.parse(JSON.stringify(slimEventForBrowse(row))) as EventWithMeta;
      expect(hasRecommendationAttendance(row)).toBe(true);
      expect(hasRecommendationAttendance(slim)).toBe(true);
      expect(slim.starts_at).toBe(row.starts_at);
      expect(slim.ends_at).toBe(row.ends_at);
    }
    expect(slimEventForBrowse(online).rsvp_url).toBe(online.rsvp_url);
    expect(slimEventForBrowse(online).ticket_url).toBe(online.ticket_url);
  });
});


it("chooses a varied first paint before the six-row cap without changing full counts", () => {
  const concerts = Array.from({ length: 8 }, (_, index) => event(`concert-${index}`, `2026-07-14T${String(13 + index).padStart(2, "0")}:00:00.000Z`, {
    title: `Summer Concert ${index}`, venue_name: "Music Hall", category: "music",
  }));
  const walk = event("nature-walk", "2026-07-14T22:00:00.000Z", { title: "Guided Nature Walk", venue_name: "Forest Park", category: "outdoors" });
  const prepared = prepareEventsForBrowse([...concerts, walk], BOUNDS);
  const selected = initialEventsForBrowse(prepared, BOUNDS);
  expect(selected.map(row => row.slug)).toContain(walk.slug);
  expect(selected).toHaveLength(6);
  expect(prepared).toHaveLength(9);
  expect(summarizeEventsForBrowse(prepared, BOUNDS).totalCount).toBe(9);
});
