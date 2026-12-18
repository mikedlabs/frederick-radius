import { describe, expect, it } from "vitest";
import type { Event } from "@/data/events";
import { qualifiedSearch, search } from "@/lib/search";
import { searchEventWindow } from "./eventWindow";
import { isWeekendLens, nextWeekend, pinnedWeekend, weekendDates } from "@/lib/events/weekend";

const now = new Date("2026-09-06T16:00:00Z");
function event(slug: string, start: string, end: string, patch: Partial<Event> = {}): Event {
  return {
    slug, title: `Jazz ${slug}`, description: "A live jazz performance.",
    starts_at: start, ends_at: end, timezone: "America/New_York",
    venue_name: "Local stage", address: "1 Main St", municipality: "brunswick",
    geom: { lat: 39.3134, lng: -77.628 }, category: "music", audience: [],
    is_free: true, source: "manual", is_verified: true, ...patch,
  };
}
const tonight = event("tonight", "2026-09-06T23:00:00Z", "2026-09-07T01:00:00Z");
const tomorrow = event("tomorrow", "2026-09-07T23:00:00Z", "2026-09-08T01:00:00Z");
const matinee = event("matinee", "2026-09-06T17:00:00Z", "2026-09-06T19:00:00Z");
const expired = event("past", "2026-09-05T23:00:00Z", "2026-09-06T01:00:00Z");
const nextWeekendShow = event("next-weekend", "2026-09-12T23:00:00Z", "2026-09-13T01:00:00Z");
const pool = [expired, tomorrow, nextWeekendShow, matinee, tonight];

describe("search event constraints", () => {
  it("excludes expired exact-name hits rather than merely downranking them", () => {
    expect(search("Jazz past", 50, [expired], { now }).some((hit) => hit.type === "event")).toBe(false);
  });

  it.each([
    ["events tonight", ["tonight"]],
    ["events tomorrow", ["tomorrow"]],
    ["events today", ["matinee", "tonight"]],
    ["events this weekend", ["matinee", "tonight"]],
    ["events next weekend", ["next-weekend"]],
    ["events on 2026-09-07", ["tomorrow"]],
  ])("applies %s as a hard occurrence window", (query, expected) => {
    const found = qualifiedSearch(query, 50, pool, { now }).hits.flatMap((hit) => hit.type === "event" ? [hit.event.slug] : []);
    expect(found.sort()).toEqual([...expected].sort());
  });

  it("restricts Happening now to verified sessions without hiding dated listings", () => {
    const confirmed = {
      ...event("show", "2026-09-06T15:00:00Z", "2026-09-06T17:00:00Z"),
      source_url: "https://example.org/calendar/show", confidence: "curated",
      last_verified_at: "2026-09-06T14:00:00Z", published_time: "range",
    } as const;
    const rows = [
      confirmed,
      { ...confirmed, slug: "stale", last_verified_at: "2026-09-01T14:00:00Z" },
      { ...confirmed, slug: "unconfirmed", confidence: undefined },
      { ...confirmed, slug: "no-end", published_time: "start" as const },
    ];
    const results = qualifiedSearch("events right now", 10, rows, { now });
    expect(results.meta.eventWindow?.label).toBe("Happening now");
    expect(results.hits.flatMap(hit => hit.type === "event" ? [hit.event.slug] : [])).toEqual(["show"]);
    expect(rows.every(searchEventWindow("events today", now).matches)).toBe(true);
  });

  it("combines town, date and admission without relaxing any of them", () => {
    const paid = { ...tonight, slug: "paid", is_free: false };
    const inFrederick = { ...tonight, slug: "frederick", municipality: "frederick" };
    const { hits, meta } = qualifiedSearch("free events in Brunswick tonight", 50,
      [...pool, paid, inFrederick], { now, municipality: "frederick" });
    expect(hits.flatMap((hit) => hit.type === "event" ? [hit.event.slug] : [])).toEqual(["tonight"]);
    expect(meta).toMatchObject({ scopeMunicipality: "brunswick", eventWindow: { label: "Tonight", freeOnly: true } });
  });

  it("does not invent an evening occurrence from an all-day or month-long listing", () => {
    const window = searchEventWindow("events tonight", now);
    expect(window.matches({ ...tonight, is_all_day: true })).toBe(false);
    expect(window.matches({ ...tonight, starts_at: "2026-09-01T12:00:00Z", ends_at: "2026-09-30T23:00:00Z" })).toBe(false);
  });

  it.each([
    ["2026-10-26T03:59:59Z", "2026-10-30", "2026-10-30T21:00:00Z", "2026-11-02T05:00:00Z"],
    ["2026-10-26T04:00:00Z", "2026-11-06", "2026-11-06T22:00:00Z", "2026-11-09T05:00:00Z"],
    ["2027-03-06T13:00:00Z", "2027-03-12", "2027-03-12T22:00:00Z", "2027-03-15T04:00:00Z"],
    ["2026-12-25T18:00:00Z", "2027-01-01", "2027-01-01T22:00:00Z", "2027-01-04T05:00:00Z"],
  ])("anchors Friday evening through Monday midnight in Eastern time at %s", (instant, key, start, end) => {
    const now = new Date(instant);
    const expected = { now: +now, weekendStart: Date.parse(start), weekendEnd: Date.parse(end) };
    const range = nextWeekend(now);
    expect(range).toEqual({ ...expected, lens: "weekend-" + key });
    expect(pinnedWeekend(range.lens, +now)).toEqual(expected);
    const window = searchEventWindow("events next weekend", now);
    expect(window.meta.weekendLens).toBe(range.lens);
    const iso = (n: number) => new Date(n).toISOString();
    expect(window.matches(event("too-early", iso(Date.parse(start) - 3_600_000), start))).toBe(false);
    expect(window.matches(event("overlap", iso(Date.parse(start) - 3_600_000), iso(Date.parse(start) + 3_600_000)))).toBe(true);
    expect(window.matches(event("friday", start, start))).toBe(true);
    expect(window.matches(event("sunday", iso(Date.parse(end) - 3_600_000), end))).toBe(true);
    expect(window.matches(event("monday", end, iso(Date.parse(end) + 3_600_000)))).toBe(false);
    expect(window.matches(event("season", start, iso(Date.parse(end) + 86_400_000)))).toBe(false);
  });

  it("accepts only real Friday anchors and labels ranges across months", () => {
    expect(weekendDates("weekend-2026-10-30")).toBe("Oct 30–Nov 1");
    for (const key of ["weekend-2026-10-31", "weekend-2026-02-31", "weekend-2026-99-99", "weekend", null]) {
      expect(isWeekendLens(key)).toBe(false);
    }
  });

  it("keeps an honest empty window empty", () => {
    const { hits } = qualifiedSearch("concerts tomorrow in Thurmont", 20, pool, { now });
    expect(hits.some((hit) => hit.type === "event")).toBe(false);
  });

  it("uses the local calendar at midnight and through daylight saving time", () => {
    const midnight = new Date("2026-11-01T04:30:00Z");
    const beforeClockChange = event("dst-early", "2026-11-01T05:00:00Z", "2026-11-01T05:45:00Z");
    const afterClockChange = event("dst-late", "2026-11-01T06:00:00Z", "2026-11-01T07:00:00Z");
    const window = searchEventWindow("events today", midnight);
    expect(window.matches(beforeClockChange)).toBe(true);
    expect(window.matches(afterClockChange)).toBe(true);
    expect(window.matches(event("next-day", "2026-11-02T05:30:00Z", "2026-11-02T06:30:00Z"))).toBe(false);
  });
});
