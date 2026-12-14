import { describe, expect, it } from "vitest";
import { prepareEventsForBrowse } from "./browsePayload";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import type { EventWithMeta } from "@/lib/loaders/events";
import { eventMatchesHighlightWeekend, eventMatchesTonight, selectEventHighlights } from "./highlights";

const thursday = new Date("2026-11-19T13:00:00-05:00");
const bounds = buildHorizonBounds(thursday);

function show(slug: string, starts_at: string, ends_at: string, overrides: Partial<EventWithMeta> = {}): EventWithMeta {
  return {
    slug, title: slug, starts_at, ends_at, description: "", timezone: "America/New_York",
    venue_name: "Test venue", address: "10 Main St", municipality: "frederick",
    geom: { lng: -77.41, lat: 39.41 }, category: "music", audience: [], is_free: false,
    source: "seed", source_id: slug, source_url: "https://example.org/show", is_verified: true,
    license: "test", confidence: "curated", first_seen_at: thursday.toISOString(),
    last_verified_at: thursday.toISOString(), geo_confidence: "venue_match",
    municipality_name: "Frederick", category_name: "Music", ...overrides,
  };
}

const late = show("night-music", "2026-11-20T03:00:00Z", "2026-11-20T04:30:00Z");
const saturday = show("park-music", "2026-11-21T19:00:00-05:00", "2026-11-21T21:00:00-05:00");

describe("Tonight in Frederick", () => {
  it("includes an evening after UTC midnight and stops at the following Eastern midnight", () => {
    expect(eventMatchesTonight(late, thursday)).toBe(true);
    expect(eventMatchesTonight(show("midnight", "2026-11-20T00:00:00-05:00", ""), thursday)).toBe(false);
  });

  it("includes an explicit afternoon performance running into the evening, until its end", () => {
    const matinee = show("matinee", "2026-11-19T15:00:00-05:00", "2026-11-19T19:00:00-05:00");
    expect(eventMatchesTonight(matinee, thursday)).toBe(true);
    expect(eventMatchesTonight(matinee, new Date("2026-11-19T18:00:00-05:00"))).toBe(true);
    expect(eventMatchesTonight(matinee, new Date(matinee.ends_at))).toBe(false);
    expect(eventMatchesTonight({ ...matinee, ends_at: "2026-11-19T16:00:00-05:00" }, thursday)).toBe(false);
  });

  it("keeps a 3:30–5:30 library program in today's browse but out of the Tonight filter and highlight", () => {
    const reading = show("reading-buddy", "2026-11-19T15:30:00-05:00", "2026-11-19T17:30:00-05:00");
    const browsable = prepareEventsForBrowse([reading, late], bounds);
    expect(browsable.map(event => event.slug)).toContain(reading.slug);
    expect(browsable.filter(event => eventMatchesTonight(event, thursday)).map(event => event.slug)).toEqual([late.slug]);
    expect(selectEventHighlights(browsable, bounds, new Set([reading.slug])).tonight.map(event => event.slug)).toEqual([late.slug]);
  });

  it.each([
    ["2026-03-08", "-04:00"],
    ["2026-11-01", "-05:00"],
  ])("uses 6 PM Frederick time on the clock-change day %s", (date, offset) => {
    const local = (time: string) => date + "T" + time + ":00" + offset;
    const now = new Date(local("13:00"));
    expect(eventMatchesTonight(show("matinee", local("15:30"), local("18:00")), now)).toBe(false);
    expect(eventMatchesTonight(show("festival", local("15:30"), local("19:00")), now)).toBe(true);
    expect(eventMatchesTonight(show("time-only", local("17:59"), ""), now)).toBe(false);
    expect(eventMatchesTonight(show("time-only", local("18:00"), ""), now)).toBe(true);
  });

  it("honors a future start without inventing an end or still-running status", () => {
    const showtime = { ...late, ends_at: late.starts_at };
    expect(eventMatchesTonight(showtime, thursday)).toBe(true);
    expect(eventMatchesTonight(showtime, new Date("2026-11-20T03:30:00Z"))).toBe(false);
  });

  it("excludes all-day listings, calendar anchors and long generic schedule containers", () => {
    const noon = "2026-11-19T12:00:00-05:00";
    for (const candidate of [
      { ...late, is_all_day: true },
      show("date-only", noon, "2026-11-19T23:59:00-05:00"),
      show("general hours", "2026-11-19T09:00:00-05:00", "2026-11-19T20:00:00-05:00"),
      show("exhibit", noon, "2026-12-19T19:00:00-05:00"),
    ]) expect(eventMatchesTonight(candidate, thursday)).toBe(false);
  });
});

describe("This weekend in Frederick", () => {
  it("uses actual overlap with Friday 5 pm and excludes the Monday edge", () => {
    const friday = show("afternoon", "2026-11-20T16:00:00-05:00", "2026-11-20T17:00:00-05:00");
    expect(eventMatchesHighlightWeekend(friday, bounds)).toBe(false);
    expect(eventMatchesHighlightWeekend({ ...friday, ends_at: "2026-11-20T18:00:00-05:00" }, bounds)).toBe(true);
    expect(eventMatchesHighlightWeekend({ ...friday, ends_at: "" }, bounds)).toBe(false);
    expect(eventMatchesHighlightWeekend(show("Monday", "2026-11-23T00:00:00-05:00", ""), bounds)).toBe(false);
  });

  it("allows Saturday/Sunday date-only listings without inferring a Friday evening session", () => {
    const anchor = (date: string) => show("date only", date + "T12:00:00-05:00", date + "T23:59:00-05:00");
    expect(eventMatchesHighlightWeekend(anchor("2026-11-20"), bounds)).toBe(false);
    expect(eventMatchesHighlightWeekend(anchor("2026-11-21"), bounds)).toBe(true);
    const friday = show("weekend fair", "2026-11-20T00:00:00-05:00", "2026-11-21T00:00:00-05:00", { is_all_day: true });
    expect(eventMatchesHighlightWeekend(friday, bounds)).toBe(false);
    expect(eventMatchesHighlightWeekend({ ...friday, ends_at: "2026-11-23T00:00:00-05:00" }, bounds)).toBe(true);
    expect(eventMatchesHighlightWeekend({ ...saturday, is_all_day: true, ends_at: "" }, bounds)).toBe(true);
    expect(eventMatchesHighlightWeekend({ ...saturday, is_all_day: true, ends_at: "2027-01-01T00:00:00-05:00" }, bounds)).toBe(false);
  });

  it("distinguishes a date placeholder from a published all-day event on the same Saturday", () => {
    const dateOnly = show("time-not-listed", "2026-11-21T12:00:00-05:00", "2026-11-21T23:59:00-05:00");
    const allDay = show("all-day", "2026-11-21T00:00:00-05:00", "2026-11-22T00:00:00-05:00", { is_all_day: true });
    const rows = [dateOnly, allDay];
    for (const [at, expected] of [
      ["2026-11-21T14:00:00-05:00", ["time-not-listed", "all-day"]],
      ["2026-11-21T21:00:00-05:00", ["all-day"]],
      ["2026-11-22T00:01:00-05:00", []],
    ] as const) {
      const current = buildHorizonBounds(new Date(at));
      expect(prepareEventsForBrowse(rows, current).map(row => row.slug)).toEqual(expected);
      expect(rows.filter(row => eventMatchesHighlightWeekend(row, current)).map(row => row.slug)).toEqual(expected);
      expect(rows.some(row => eventMatchesTonight(row, new Date(at)))).toBe(false);
    }
  });

  it("keeps both fall-back hours in the same weekend and drops ended or unconfirmed ongoing rows", () => {
    const clock = buildHorizonBounds(new Date("2026-11-01T01:40:00-04:00"));
    const first = show("first set", "2026-11-01T01:00:00-04:00", "2026-11-01T01:30:00-04:00");
    const second = show("second set", "2026-11-01T01:00:00-05:00", "");
    expect(eventMatchesHighlightWeekend(first, clock)).toBe(false);
    expect(eventMatchesHighlightWeekend({ ...first, ends_at: "" }, clock)).toBe(false);
    expect(eventMatchesHighlightWeekend(second, clock)).toBe(true);
    expect(eventMatchesHighlightWeekend({ ...second, starts_at: "2026-11-02T00:00:00-05:00" }, clock)).toBe(false);
  });
});

describe("the Events overview", () => {
  it("returns one occurrence once on a weekend and distinguishes overlap from an empty weekend", () => {
    const current = buildHorizonBounds(new Date("2026-11-21T16:00:00-05:00"));
    const duplicate = { ...saturday, starts_at: "2026-11-22T00:00:00Z" };
    expect(selectEventHighlights([saturday, duplicate], current)).toEqual({
      tonight: [saturday],
      weekend: [],
      weekendIncludesTonight: true,
      tonightWindow: "tonight",
      weekendWindow: "this",
    });
    expect(selectEventHighlights([late], bounds)).toEqual({
      tonight: [late],
      weekend: [],
      weekendIncludesTonight: false,
      tonightWindow: "tonight",
      weekendWindow: "this",
    });
  });

  it("keeps matinee and evening in one day card even when the evening wins Tonight", () => {
    const common = { title: "Concert", ticket_url: "https://example.org/shows/concert", venue_name: "New Spire Arts" };
    const early = show("early", "2026-11-19T14:00-05:00", "2026-11-19T15:30-05:00", { ...common, ticket_status: "sold_out" });
    const evening = { ...late, ...common };
    const picks = selectEventHighlights([evening, early], bounds);
    expect(picks.tonightWindow).toBe("today");
    expect(picks.tonight).toMatchObject([{ showtimes: [
      { slug: early.slug, ticket_status: "sold_out" }, { slug: evening.slug },
    ] }]);
    expect(picks.weekend).toHaveLength(0);
    const scoped = selectEventHighlights([evening, early].filter(row => eventMatchesTonight(row, thursday)), bounds);
    expect(scoped.tonight).toEqual([evening]);
    expect(scoped.tonightWindow).toBe("tonight");
  });

  it("keeps the evening pick after a matinee with an unconfirmed end has started", () => {
    const common = { title: "Concert", ticket_url: "https://example.org/shows/concert" };
    const early = show("early", "2026-11-19T14:00-05:00", "2026-11-19T23:59-05:00", common);
    const evening = { ...late, ...common };
    const current = buildHorizonBounds(new Date("2026-11-19T14:05-05:00"));
    expect(selectEventHighlights([early], current).tonight).toEqual([]);
    const picks = selectEventHighlights([early, evening], current);
    expect(picks.tonight).toMatchObject([{ showtimes: [{ slug: early.slug }, { slug: evening.slug }] }]);
    expect(picks.tonightWindow).toBe("today");
    const after = buildHorizonBounds(new Date("2026-11-19T18:05-05:00"));
    expect(selectEventHighlights([early, evening], after).tonight).toEqual([evening]);
  });

  it("keeps a distinct later showing with the same event slug", () => {
    const repeat = { ...saturday, slug: late.slug };
    expect(selectEventHighlights([late, repeat], bounds)).toEqual({
      tonight: [late],
      weekend: [repeat],
      weekendIncludesTonight: false,
      tonightWindow: "tonight",
      weekendWindow: "this",
    });
  });

  it("rolls an empty Sunday evening weekend forward to next weekend and fills empty Tonight with Coming up next", () => {
    const sundayNight = buildHorizonBounds(new Date("2026-11-29T19:30:00-05:00"));
    const mondayShow = show("monday-jazz", "2026-11-30T19:00:00-05:00", "2026-11-30T21:00:00-05:00");
    const nextSat = show("candlelight-sat", "2026-12-05T17:00:00-05:00", "2026-12-05T21:00:00-05:00");
    const nextSun = show("candlelight-sun", "2026-12-06T12:00:00-05:00", "2026-12-06T16:00:00-05:00");

    const result = selectEventHighlights([mondayShow, nextSat, nextSun], sundayNight);
    expect(result.tonightWindow).toBe("upcoming");
    expect(result.tonight.map((e) => e.slug)).toEqual(["monday-jazz"]);
    expect(result.weekendWindow).toBe("next");
    expect(result.weekend.map((e) => e.slug)).toEqual(["candlelight-sat", "candlelight-sun"]);
    expect(result.weekendIncludesTonight).toBe(false);
  });

  it("uses Coming up next on a quiet weekday without stealing from This weekend", () => {
    const mondayMorning = buildHorizonBounds(new Date("2026-11-30T08:00:00-05:00"));
    const tuesdayShow = show("tuesday-film", "2026-12-01T19:00:00-05:00", "2026-12-01T21:00:00-05:00");
    const satShow = show("saturday-market", "2026-12-05T10:00:00-05:00", "2026-12-05T14:00:00-05:00");

    const result = selectEventHighlights([tuesdayShow, satShow], mondayMorning);
    expect(result.tonightWindow).toBe("upcoming");
    expect(result.tonight.map((e) => e.slug)).toEqual(["tuesday-film"]);
    expect(result.weekendWindow).toBe("this");
    expect(result.weekend.map((e) => e.slug)).toEqual(["saturday-market"]);
  });

  it("keeps cancellations, private events, meetings and online listings without a joining link out", () => {
    const unavailable = [
      { ...late, status: "cancelled" as const },
      { ...late, title: "Private party" },
      { ...late, title: "City Council meeting" },
      { ...late, attendance_mode: "online" as const, source_url: "https://example.org/calendar.ics" },
    ];
    expect(selectEventHighlights(unavailable, bounds).tonight).toEqual([]);
  });

  it("favors an exact venue photo over a held proxy, retains editorial picks and breaks ties consistently", () => {
    const held = { ...late, slug: "a", hero_image: "/api/place-photo?name=held" };
    const noPhoto = { ...late, slug: "b" };
    const venue = { ...late, slug: "c", venue_place_slug: "mccurdy-field", venue_name: "McCurdy Field" };
    expect(selectEventHighlights([held, venue, noPhoto], bounds).tonight).toEqual([venue]);
    expect(selectEventHighlights([held, venue, noPhoto], bounds, new Set(["b"])).tonight).toEqual([noPhoto]);
    expect(selectEventHighlights([noPhoto, held], bounds).tonight).toEqual([held]);
    expect(selectEventHighlights([held, noPhoto], bounds).tonight).toEqual([held]);
  });
});
