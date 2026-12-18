import { describe, expect, it, vi } from "vitest";
import type { Event } from "@/data/events";
import type { SourceConfidence } from "@/lib/provenance";
import { eventCardVisual, parseRecoveryEventVisual } from "@/components/event/eventVisuals";
import {
  isStrongTodayEvent,
  selectTodayEvents,
  selectTomorrowEvent,
  shouldRenderTodayEventSection,
  todayEventPicksMeta,
  type TodayEventCandidate,
} from "./today-events";

const now = new Date("2026-07-16T17:45:00.000Z"); // 1:45 PM Eastern

function event(overrides: Partial<Event> & { confidence?: SourceConfidence } & Pick<Event, "slug" | "title">): Event & { confidence: SourceConfidence } {
  const { slug, title, ...rest } = overrides;
  return {
    slug,
    title,
    description: "A real local event.",
    starts_at: "2026-07-16T23:00:00.000Z",
    ends_at: "2026-07-17T01:00:00.000Z",
    timezone: "America/New_York",
    venue_name: "A real venue",
    address: "Frederick, MD",
    geom: { lng: -77.4105, lat: 39.4143 },
    municipality: "frederick",
    category: "music",
    audience: [],
    is_free: false,
    source: "manual",
    is_verified: true,
    confidence: "curated",
    source_url: "https://www.cityoffrederickmd.gov/calendar/event-control",
    last_verified_at: "2026-07-16T15:00:00.000Z",
    ...rest,
  };
}

describe("Today event shortlist", () => {
  it("labels briefing counts as picks instead of calendar totals", () => {
    expect(todayEventPicksMeta({
      todayPicks: 1,
      tonightPicks: 1,
      degraded: true,
    })).toBe(
      "1 event pick today · 1 event pick tonight · Whole county · Partial coverage",
    );
    expect(todayEventPicksMeta({
      todayPicks: 3,
      tonightPicks: 2,
      degraded: false,
    })).toBe("3 event picks today · 2 event picks tonight · Whole county");
    expect(todayEventPicksMeta({
      todayPicks: 2,
      tonightPicks: 1,
      degraded: false,
      scopeLabel: "Middletown",
    })).toBe("2 event picks today · 1 event pick tonight · Middletown");
    expect(todayEventPicksMeta({
      todayPicks: 0,
      tonightPicks: 0,
      degraded: true,
    })).toBe("Partial calendar coverage");
  });

  it("rejects the bad all-day nighttime label and venue-less noise", () => {
    expect(isStrongTodayEvent(event({
      slug: "night-bingo",
      title: "Thursday Night Bingo",
      is_all_day: true,
      starts_at: "2026-07-16T04:00:00.000Z",
      ends_at: "2026-07-17T03:59:00.000Z",
    }), now)).toBe(false);
    expect(isStrongTodayEvent(event({
      slug: "mystery-act",
      title: "Mystery Act",
      venue_name: "",
    }), now)).toBe(false);
  });

  it("keeps tomorrow separate across Eastern midnight, excluding cancelled events, later dates and duplicate identities", () => {
    const next = event({ slug: "next", title: "Concert", starts_at: "2026-07-17T04:30:00Z", ends_at: "2026-07-17T06:00:00Z" });
    const today = event({ slug: "today", title: "Play" });
    const pool = [today, { ...next, slug: "today" }, { ...next, slug: "cancelled", status: "cancelled" as const },
      { ...next, slug: "too-late", starts_at: "2026-07-18T04:00:00Z", ends_at: "2026-07-18T06:00:00Z" }];
    const picks = selectTodayEvents(pool, now, 1);
    expect(picks.map(row => row.slug)).toEqual(["today"]);
    expect(selectTomorrowEvent(pool, now, picks)).toBeUndefined();
    expect(selectTomorrowEvent([...pool, next], now, picks)).toMatchObject({ slug: "next", time: "12:30 AM" });
    expect(selectTomorrowEvent([{ ...next, starts_at: "2026-07-17T22:00:00Z", ends_at: "2026-07-17T23:00:00Z" }], now, picks))
      .toMatchObject({ time: "6:00 PM", moment: "Later" });
  });

  it("groups eligible performances before the single-card cut, keeping My Plan occurrence-based", () => {
    const shared = { title: "Concert", venue_place_slug: "baker-park-bandshell", venue_name: "Baker Park Bandshell",
      ticket_url: "https://example.test/shows/concert" };
    const matinee = { ...event({ ...shared, slug: "matinee", starts_at: "2026-07-16T18:00Z",
      ends_at: "2026-07-16T20:00Z" }), ticket_status: "sold_out" as const };
    const evening = { ...event({ ...shared, slug: "evening", starts_at: "2026-07-16T23:30Z",
      ends_at: "2026-07-17T01:30Z" }), ticket_status: "check_tickets" as const };
    const pool = [
      evening, matinee,
      { ...matinee, slug: "cancelled", status: "cancelled" as const, starts_at: "2026-07-16T18:15Z" },
      { ...matinee, slug: "stale", last_verified_at: null, starts_at: "2026-07-16T18:30Z" },
      { ...matinee, slug: "ended", starts_at: "2026-07-16T12:00Z", ends_at: "2026-07-16T13:00Z" },
    ];
    const resolveVisual = vi.fn(() => null);
    const cards = selectTodayEvents(pool, now, 1, resolveVisual, "cards");
    expect(resolveVisual).toHaveBeenCalledTimes(1);
    expect(cards).toHaveLength(1);
    expect(cards[0].showtimes?.map(row => [row.slug, row.time, row.ticket_status])).toEqual([
      ["matinee", "2:00 PM", "sold_out"], ["evening", "7:30 PM", "check_tickets"],
    ]);
    expect(selectTodayEvents(pool, now, 16).map(row => row.slug)).toEqual(["matinee", "evening"]);
    expect(selectTodayEvents(pool, new Date("2026-07-16T21:00Z"), 1, undefined, "cards"))
      .toMatchObject([{ slug: "evening" }]);
    const tomorrow = [
      { ...matinee, slug: "next-early", starts_at: "2026-07-17T18:00Z", ends_at: "2026-07-17T20:00Z" },
      { ...evening, slug: "next-late", starts_at: "2026-07-17T23:30Z", ends_at: "2026-07-18T01:30Z" },
      { ...evening, starts_at: "2026-07-17T21:00Z", ends_at: "2026-07-17T22:00Z" },
    ];
    expect(selectTomorrowEvent(tomorrow, now, cards)?.showtimes?.map(row => row.slug))
      .toEqual(["next-early", "next-late"]);
  });

  it("builds a useful now, later, tonight sequence", () => {
    const result = selectTodayEvents([
      event({ slug: "live", title: "Lunch Concert", starts_at: "2026-07-16T17:00:00.000Z", ends_at: "2026-07-16T18:30:00.000Z" }),
      event({ slug: "later", title: "Afternoon Art", starts_at: "2026-07-16T19:00:00.000Z", ends_at: "2026-07-16T20:00:00.000Z", category: "arts" }),
      event({ slug: "tonight", title: "Evening Concert", starts_at: "2026-07-16T23:00:00.000Z", ends_at: "2026-07-17T01:00:00.000Z" }),
    ], now);
    expect(result.map((item) => item.moment)).toEqual(["Now", "Later", "Tonight"]);
    expect(result[0]).toMatchObject({
      sourceLabel: "Frederick Radius editorial", checkedAt: "2026-07-16T15:00:00.000Z",
    });
  });

  it("trusts an official publisher row without pretending Radius verified it", () => {
    const official = event({
      slug: "library-concert",
      title: "Library Concert",
      source: "fcpl",
      confidence: "verified",
      is_verified: false,
    });
    const aggregator = event({
      slug: "unknown-feed-concert",
      title: "Unknown Feed Concert",
      source: "eventbrite",
      confidence: "scraped",
      is_verified: false,
    });

    expect(isStrongTodayEvent(official, now)).toBe(true);
    expect(official.is_verified).toBe(false);
    expect(isStrongTodayEvent(aggregator, now)).toBe(false);
  });

  it("keeps a program publisher's ordinary rows out of the headline picks", () => {
    // Production led Today with this campus table on Nov 9, 2026.
    const table = event({
      slug: "fcc-recruitment-table",
      title: "On Campus Recruitment UMD, College Park Biocomputational Engineering",
      source: "fcc",
      confidence: "verified",
      category: "community",
      venue_name: "Frederick Community College",
    });
    const recital = event({
      slug: "fcc-recital",
      title: "FCC Chamber Ensemble Recital",
      source: "fcc",
      confidence: "verified",
      venue_name: "Frederick Community College",
    });
    expect(isStrongTodayEvent(table, now)).toBe(false);
    expect(isStrongTodayEvent(recital, now)).toBe(true);
    expect(selectTodayEvents([table, recital], now).map((item) => item.slug)).toEqual(["fcc-recital"]);
  });

  it.each(["Frederick", "Frederick County", "Downtown Frederick", "Off Campus", "TBD"])(
    "keeps unresolved destination %s out of the prime brief",
    (venue_name) => {
      expect(selectTodayEvents([event({ slug: "unresolved-draw", title: "Community concert", venue_name })], now)).toEqual([]);
    },
  );

  it.each([
    { label: "missing check", last_verified_at: null },
    { label: "stale check", last_verified_at: "2026-07-15T17:44:59.000Z" },
    { label: "future check", last_verified_at: "2026-07-16T17:51:00.000Z" },
  ])("requires fresh source evidence: $label", ({ last_verified_at }) => {
    expect(selectTodayEvents([event({ slug: "unchecked-draw", title: "Community concert", last_verified_at })], now)).toEqual([]);
  });

  it("requires an actual source page even for a recognized publisher", () => {
    expect(selectTodayEvents([event({ slug: "source-less-draw", title: "Community concert", source: "fcpl", source_url: null })], now)).toEqual([]);
  });

  it("preserves a supplied presenter without inventing an event title", () => {
    const production = event({ slug: "theatre-draw", title: "Live Theatre Production" });
    expect(selectTodayEvents([production], now)[0]?.title).toBe("Live Theatre Production");
    const presented = { ...production, presenter: "Other Voices Theatre" };
    expect(selectTodayEvents([presented], now)[0]).toMatchObject({
      slug: presented.slug,
      title: "Live Theatre Production",
      presenter: "Other Voices Theatre",
      venue: "A real venue",
    });
    expect(presented.title).toBe("Live Theatre Production");
    expect(presented.presenter).toBe("Other Voices Theatre");
  });

  it("keeps actionable online events and labels their attendance honestly", () => {
    const online = event({ slug: "online-draw", title: "A local history conversation", venue_name: "", attendance_mode: "online", online_url: "https://example.test/join/local-history" });
    expect(selectTodayEvents([online], now)[0]).toMatchObject({ slug: online.slug, venue: "Online" });
    expect(selectTodayEvents([{ ...online, online_url: undefined, source_url: "https://example.test/calendar.ics" }], now)).toEqual([]);
  });

  it("hides an empty degraded section but keeps trustworthy empty-day copy", () => {
    expect(shouldRenderTodayEventSection({
      degraded: true,
      featurePromoted: false,
      programCount: 0,
      earlierCount: 0,
    })).toBe(false);
    expect(shouldRenderTodayEventSection({
      degraded: false,
      featurePromoted: false,
      programCount: 0,
      earlierCount: 0,
    })).toBe(true);
    expect(shouldRenderTodayEventSection({
      degraded: true,
      featurePromoted: false,
      programCount: 1,
      earlierCount: 0,
    })).toBe(true);
  });
});


describe("Today selected event visual resolution", () => {
  function live(patch: Partial<TodayEventCandidate> = {}) {
    return event({ slug: "live-choice", title: "Community concert", presenter: "Supplied presenter",
      starts_at: "2026-07-16T17:00:00.000Z", ends_at: "2026-07-16T18:30:00.000Z", ...patch });
  }

  it("resolves each selected source record after eligibility, ordering and limiting", () => {
    const first = Object.freeze(live({ venue_place_slug: "baker-park-bandshell" }));
    const later = Object.freeze(event({ slug: "later-choice", title: "Evening concert",
      venue_place_slug: "carroll-creek-linear-park-frederick", ticket_url: "https://example.test/tickets/evening" }));
    const rejected = Object.freeze(event({ slug: "unchecked-decoy", title: "Unverified concert",
      last_verified_at: null, hero_image: "https://s1.ticketm.net/dam/a/decoy.jpg" }));
    const pool = Object.freeze([later, rejected, first]);
    const before = JSON.stringify(pool);
    const baseline = selectTodayEvents(pool, now, 2);
    const visual = eventCardVisual(first, { venuePhotos: "owned-only" })!;
    const resolveVisual = vi.fn<(source: TodayEventCandidate) => typeof visual>(() => visual);
    const selected = selectTodayEvents(pool, now, 2, resolveVisual);
    expect(selected.map(row => row.slug)).toEqual([first.slug, later.slug]);
    expect(selected[0]).toEqual({ ...baseline[0], visual });
    expect(selected[1]).toEqual({ ...baseline[1], visual });
    expect(resolveVisual).toHaveBeenCalledTimes(2);
    expect(resolveVisual.mock.calls[0][0]).toBe(first);
    expect(selected[0]).toMatchObject({ title: first.title, presenter: first.presenter, visual });
    expect(resolveVisual.mock.calls[1][0]).toBe(later);
    expect(JSON.stringify(pool)).toBe(before);
  });

  it("keeps each selected image on its own source event, including a photo-less first choice", () => {
    const first = live();
    const later = event({ slug: "illustrated-later-choice", title: "Evening concert", venue_place_slug: "baker-park-bandshell" });
    const resolveVisual = vi.fn((source: TodayEventCandidate) =>
      parseRecoveryEventVisual(eventCardVisual(source, { venuePhotos: "owned-only" })));
    const selected = selectTodayEvents([later, first], now, 3, resolveVisual);
    expect(selected.map(row => row.slug)).toEqual([first.slug, later.slug]);
    expect(resolveVisual).toHaveBeenCalledTimes(2);
    expect(resolveVisual.mock.calls[0][0]).toBe(first);
    expect(selected[0]).not.toHaveProperty("visual");
    expect(selected[1].visual).toEqual(eventCardVisual(later, { venuePhotos: "owned-only" }));
    expect(eventCardVisual(later, { venuePhotos: "owned-only" })).not.toBeNull();
  });

  it("keeps factual choices and canonical identity when the optional resolver throws", () => {
    const first = Object.freeze(live());
    const later = Object.freeze(event({ slug: "later-choice", title: "Evening concert" }));
    const pool = Object.freeze([later, first]);
    const baseline = selectTodayEvents(pool, now);
    const resolveVisual = vi.fn<(source: TodayEventCandidate) => never>(() => { throw new Error("Optional visual unavailable"); });
    expect(selectTodayEvents(pool, now, 3, resolveVisual)).toEqual(baseline);
    expect(resolveVisual).toHaveBeenCalledTimes(2);
    expect(resolveVisual.mock.calls[0][0]).toBe(first);
    expect(first.title).toBe("Community concert");
    expect(first.presenter).toBe("Supplied presenter");
  });

  it("does no visual work when no event survives selection or the requested result limit is zero", () => {
    const resolveVisual = vi.fn<(source: TodayEventCandidate) => null>(() => null);
    expect(selectTodayEvents([], now, 3, resolveVisual)).toEqual([]);
    expect(selectTodayEvents([live({ last_verified_at: null })], now, 3, resolveVisual)).toEqual([]);
    expect(selectTodayEvents([live()], now, 0, resolveVisual)).toEqual([]);
    expect(resolveVisual).not.toHaveBeenCalled();
  });
});


it("never presents a placeholder clock or duration as a publisher fact", () => {
  const show = event({ slug: "show", title: "Community Concert" });
  const day = selectTodayEvents([{ ...show, published_time: "date" }], now)[0];
  expect(day).toMatchObject({ moment: "Today", time: "Time not listed" });
  expect(day).not.toHaveProperty("endTime");
  const start = selectTodayEvents([{ ...show, published_time: "start" }], now)[0];
  expect(start.time).toBe("7:00 PM");
  expect(start).not.toHaveProperty("endTime");
});

it("carries only published admission and end clocks into the Today choice", () => {
  const published = event({ slug: "published", title: "Concert", price_text: "$10 at the door" });
  const unknown = event({ slug: "unknown", title: "Art Opening", category: "arts", ends_at: undefined, price_text: undefined, is_free: false });
  const picks = selectTodayEvents([published, unknown], now);
  expect(picks.find(row => row.slug === published.slug)).toMatchObject({ time: "7:00 PM", endTime: "9:00 PM", price: "$10 at the door" });
  expect(picks.find(row => row.slug === unknown.slug)).not.toHaveProperty("price");
  expect(picks.find(row => row.slug === unknown.slug)).not.toHaveProperty("endTime");
});

it("keeps a varied same-time shortlist instead of filling it with one venue", () => {
  const concerts = [0, 1, 2, 3].map(index => event({ slug: `concert-${index}`, title: `Concert ${index}`, venue_name: "Music Hall" }));
  const walk = event({ slug: "walk", title: "Guided Walk", category: "outdoors", venue_name: "Forest Park", starts_at: "2026-07-17T00:00:00.000Z" });
  const result = selectTodayEvents([...concerts, walk], now, 2);
  expect(result.map(row => row.slug)).toContain(walk.slug);
  expect(result).toHaveLength(2);
});


it.each([
  ["zero duration", "2026-07-16T13:00:00.000Z"],
  ["backward end", "2026-07-16T12:59:00.000Z"],
  ["publisher end-of-day sentinel", "2026-07-17T03:59:00.000Z"],
  ["invalid published end", "not-a-date"],
])("does not turn %s into a published duration in Today", (_label, ends_at) => {
  const candidate = event({ slug: "unknown-duration", title: "Community Concert",
    starts_at: "2026-07-16T13:00:00.000Z", ends_at,
    last_verified_at: "2026-07-16T11:00:00.000Z" });
  const picks = selectTodayEvents([candidate], new Date("2026-07-16T12:00:00.000Z"));
  expect(picks).toHaveLength(1);
  expect(picks[0]).toMatchObject({ slug: candidate.slug, time: "9:00 AM" });
  expect(picks[0]).not.toHaveProperty("endTime");
});
