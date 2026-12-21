import { describe, expect, it, vi } from "vitest";
import type { Hours, Place } from "@/data/places";
import { planPersonalVisit, THEATERS, beforeShowEventEligibility, buildBeforeShowPlan, type BeforeShowEvent, type BeforeShowInputs } from "./before-show";

vi.mock("@/data/place-status-overrides.json", async (original) => ({
  default: {
    ...(await original<{ default: Record<string, unknown> }>()).default,
    "date-limited-venue": {
      status: "operational", effective_at: "2026-12-01", review_after: "2026-12-15",
      source: "https://publisher.example/location", note: "Dated venue correction fixture.",
    },
  },
}));

const now = new Date("2026-12-11T17:00:00Z"); // Friday noon in Frederick.
const clock = now.toISOString();
const event: BeforeShowEvent = {
  slug: "test-concert", title: "Concert at the theater", description: "A performance on the main stage.",
  starts_at: "2026-12-11T19:00:00-05:00", ends_at: "2026-12-11T21:00:00-05:00", timezone: "America/New_York",
  venue_name: "Frederick theater", venue_place_slug: "theater", address: "20 W Patrick Street",
  geom: { lat: 39.4142, lng: -77.4126 }, municipality: "frederick", category: "arts-entertainment",
  audience: ["adults"], is_free: false, source: "seed", is_verified: true, last_verified_at: clock,
  source_url: "https://publisher.example/concert", placement: "venue", geo_confidence: "venue_match",
};
const weekly: Hours = { fri: [{ open: "12:00", close: "21:00" }] };
function place(slug: string, overrides: Partial<Place> = {}): Place {
  return {
    slug, name: slug + " Kitchen", category: "restaurant", short_blurb: "", address: "2 W Patrick Street", city: "Frederick",
    state: "MD", postal_code: "21701", municipality: "frederick", geom: { lat: 39.4142, lng: -77.4134 }, is_operational: "operational",
    is_verified: true, source: "manual", updated_at: clock, hours: weekly, hours_verified: true, hours_updated_at: clock, feature_score: 1, ...overrides,
  };
}
function official(slug: string, hours = weekly): Hours {
  return { ...hours, _official: { slug, source_url: "https://restaurant.example/visit", kind: "merchant", schedule_kind: "weekly",
    observed_at: clock, expires_at: "2026-12-18T17:00:00.000Z", coverage_from: "2026-12-11", coverage_through: "2026-12-18", exceptions: [] } };
}
const build = (places: Place[], input: BeforeShowInputs = {}, anchor = event) => buildBeforeShowPlan(anchor, input, { places, now });

describe("before-show meal planning", () => {
  it("works back from showtime and returns at most two distinct, short estimated trips", () => {
    const nearby = place("A", { hours: official("A") });
    const result = build([place("C", { geom: { lat: 39.4180, lng: -77.4139 } }), place("B", { geom: { lat: 39.4171, lng: -77.4139 } }), nearby, nearby]);
    expect(result).toMatchObject({ status: "ready", reason: null, targetArrivalAt: "2026-12-11T23:45:00.000Z" });
    expect(result.options.map(o => o.slug)).toEqual(["A", "B"]);
    expect(result.options[0]).toMatchObject({
      mealStartsAt: "2026-12-11T22:42:00.000Z", departBy: "2026-12-11T23:42:00.000Z",
      arriveAt: result.targetArrivalAt, travel: { minutes: 3, mode: "walk" },
      hoursObservedAt: clock, hoursValidUntil: "2026-12-18T17:00:00.000Z", hoursSourceUrl: "https://restaurant.example/visit",
    });
    expect(result.options[1].hoursSourceUrl).toBeNull();
  });

  it("can choose an earlier meal ending at posted closing time without crossing a split or promising the target arrival", () => {
    const hours = official("A");
    hours._official!.exceptions = [{ date: "2026-12-11", reason: "Special dining hours", opens_at: "15:00", closes_at: "18:30" }];
    const a = place("A", { hours });
    expect(build([a]).options[0]).toMatchObject({
      mealStartsAt: "2026-12-11T22:30:00.000Z", departBy: "2026-12-11T23:30:00.000Z", arriveAt: "2026-12-11T23:33:00.000Z",
    });
    expect(build([a], { earliestAt: "2026-12-11T22:30:00.001Z" })).toMatchObject({ status: "no_fit", options: [] });
    const split = place("split", { hours: { fri: [{ open: "17:00", close: "17:45" }, { open: "18:10", close: "19:00" }] } });
    expect(build([split]).options).toEqual([]);
  });

  it.each([
    ["2026-12-11T23:40:00-05:00", "2026-12-12T00:55:00-05:00"],
    ["2026-12-12T00:10:00-05:00", "2026-12-12T01:55:00-05:00"],
  ])("uses the evening's dining window for a show spanning or following midnight", (starts_at, ends_at) => {
    const show = { ...event, starts_at, ends_at };
    const hours = official("late", { fri: [{ open: "19:00", close: "02:00" }], sat: [] });
    const restaurant = place("late", { hours });
    hours._official!.exceptions = [{ date: "2026-12-12", closed: true, reason: "Closed Saturday" }];
    expect(build([restaurant], {}, show).options[0]).toMatchObject({
      mealStartsAt: "2026-12-12T02:00:00.000Z", departBy: "2026-12-12T03:00:00.000Z", arriveAt: "2026-12-12T03:03:00.000Z",
    });
    expect(build([restaurant], { earliestAt: "2026-12-11T21:01:00-05:00" }, show).options).toEqual([]);
    hours._official!.exceptions = [{ date: "2026-12-11", closed: true, reason: "Closed Friday" }];
    expect(build([restaurant], {}, show).options).toEqual([]);
  });

  it("requires the full meal after 4 PM, with a start exactly at 4 allowed", () => {
    const show = { ...event, starts_at: "2026-12-11T17:18:00-05:00", ends_at: "2026-12-11T18:30:00-05:00" };
    expect(build([place("A")], {}, show).options[0].mealStartsAt).toBe("2026-12-11T21:00:00.000Z");
    expect(build([place("A")], {}, { ...show, starts_at: "2026-12-11T17:17:00-05:00" }).options).toEqual([]);
  });

  it.each([
    ["2026-12-12T09:45:00-05:00", "2026-12-12T11:00:00-05:00"],
    ["2026-12-12T03:15:00-05:00", "2026-12-12T04:15:00-05:00"],
  ])("does not present breakfast or late-night opening hours as dinner", (starts_at, ends_at) => {
    const placeOpenAtShow = place("A", { hours: { fri: [{ open: "19:00", close: "04:00" }], sat: [{ open: "05:00", close: "12:00" }] } });
    const result = build([placeOpenAtShow], {}, { ...event, starts_at, ends_at });
    expect(result).toMatchObject({ status: "no_fit", options: [] });
    expect(result.reason).toContain("between 4 and 10 PM");
  });

  it("checks source expiry exactly at the proposed departure and never rounds an expiry up", () => {
    const hours = official("A");
    hours._official!.expires_at = "2026-12-11T23:42:00.000Z";
    const a = place("A", { hours });
    expect(build([a]).options[0].departBy).toBe("2026-12-11T23:41:00.000Z");
    expect(build([a], { earliestAt: "2026-12-11T22:42:00Z" })).toMatchObject({ status: "no_fit", options: [] });
    hours._official!.expires_at = "2026-12-11T23:42:00.001Z";
    expect(build([a], { earliestAt: "2026-12-11T22:42:00Z" }).options[0].departBy).toBe("2026-12-11T23:42:00.000Z");
    const provider = place("provider", { hours_updated_at: "2026-12-04T23:42:00Z" });
    expect(build([provider], { earliestAt: "2026-12-11T22:42:00Z" }).options).toEqual([]);
  });

  it("keeps display-only, held, stale, unverified or ambiguous hours out of the ranking", () => {
    const qualified = official("qualified");
    qualified._official!.qualification = { label: "Dinner", scope: "kitchen", note: "The bar stays open later.", usage: "display_only" };
    const closed = official("closed");
    closed._official!.exceptions = [{ date: "2026-12-11", closed: true, reason: "Dated closure" }];
    const group = [
      place("unknown", { hours: undefined }), place("unverified", { hours_verified: false }), place("old", { hours_updated_at: "2025-12-11T12:00:00Z" }),
      place("qualified", { hours: qualified }), place("the-tasting-room-frederick"), place("wrong", { hours: official("someone-else") }),
      place("closed", { hours: closed }), place("unapproved-long-week", { hours: { fri: [{ open: "00:00", close: "00:00" }] } }),
    ];
    expect(build(group)).toMatchObject({ status: "no_fit", options: [] });
    expect(build([group[0]]).reason).toContain("no verified hours");
  });

  it("uses canonical public dining only and never schedules a restaurant at the venue itself", () => {
    const excluded = [
      place("theater"), place("closed", { is_operational: "closed_temporarily" }), place("far", { geom: { lat: 39.502, lng: -77.442 } }),
      place("private", { name: "Elks Lodge" }), place("delivery", { name: "Frederick Catering" }), place("truck", { category: "food-truck" }),
      place("address", { address: "Downtown Frederick" }), place("bar", { category: "bar" }), place("juice", { name: "Juice Bar" }),
    ];
    expect(build(excluded)).toMatchObject({ status: "no_fit", options: [] });
    const drive = build([place("nearby", { geom: { lat: 39.432, lng: -77.416 } })]).options[0];
    expect(drive.travel).toMatchObject({ mode: "drive" });
    expect(drive.travel.meters).toBeGreaterThan(1600);
  });

  it("recomputes a shorter meal, buffer and earliest availability; a late start is reported", () => {
    expect(build([place("A")], { mealMinutes: 30, arrivalBufferMinutes: 30 }).options[0].mealStartsAt).toBe("2026-12-11T22:57:00.000Z");
    expect(build([place("A")], { earliestAt: "2026-12-11T22:30:00Z", delayMinutes: 20 })).toMatchObject({ status: "no_fit", options: [] });
    expect(build([place("A")], { earliestAt: "2026-12-11T23:59:00Z" }).reason).toContain("too little time");
    expect(build([place("A", { hours: { fri: [{ open: "09:00", close: "13:00" }] } })]).options).toEqual([]);
  });

  it.each<BeforeShowInputs>([
    { mealMinutes: 0 }, { mealMinutes: 121 }, { arrivalBufferMinutes: -1 }, { delayMinutes: 181 },
    { earliestAt: "2026-02-30T12:00:00Z" }, { earliestAt: "2026-12-11T18:00" },
  ])("refuses unsupported or ambiguous inputs", input => {
    expect(build([place("A")], input)).toMatchObject({ status: "unavailable", options: [] });
  });

  it("accepts an independently verified publisher record even when its editorial flag is unset, and locates a bound venue", () => {
    const anchor = { ...event, is_verified: false, geo_confidence: "area" as const };
    const venue = place("theater", { geom: event.geom });
    expect(beforeShowEventEligibility(anchor, { now, venue })).toEqual({ eligible: true });
    expect(beforeShowEventEligibility(anchor, { now, venue: place("unrelated") })).toEqual({ eligible: false, reason: "location_unknown" });
    expect(beforeShowEventEligibility(anchor, { now, venue: { ...venue, is_operational: "closed_permanently" } })).toEqual({ eligible: false, reason: "venue_closed" });
  });

  it("checks a bound venue's visitability on the event date, including after its operating correction expires", () => {
    const venue = { ...place("date-limited-venue"), operational_correction: { fallback_status: "closed_temporarily", review_after: "2026-12-15" } };
    const anchor = { ...event, venue_place_slug: venue.slug, starts_at: "2026-12-15T19:00:00-05:00", ends_at: "2026-12-15T21:00:00-05:00" };
    expect(beforeShowEventEligibility(anchor, { now, venue })).toEqual({ eligible: true });
    const nextNight = { ...anchor, starts_at: "2026-12-16T19:00:00-05:00", ends_at: "2026-12-16T21:00:00-05:00" };
    expect(beforeShowEventEligibility(nextNight, { now, venue })).toEqual({ eligible: false, reason: "venue_unconfirmed" });
    expect(buildBeforeShowPlan(nextNight, {}, { now, venue })).toMatchObject({ status: "unavailable", options: [] });
    expect(beforeShowEventEligibility({ ...nextNight, venue_place_slug: undefined, geo_confidence: "exact_address" }, { now })).toEqual({ eligible: true });
  });

  it.each([
    [{ status: "cancelled" }, "cancelled"], [{ status: "postponed" }, "postponed"], [{ attendance_mode: "online" }, "not_physical"],
    [{ description: "Activities at multiple venues." }, "multiple_sites"], [{ published_time: "date" }, "timing_unknown"],
    [{ last_verified_at: "2026-12-01T10:00:00Z" }, "source_unconfirmed"], [{ source_url: undefined }, "source_unconfirmed"],
    [{ address: "Activities at multiple venues" }, "multiple_sites"],
    [{ geo_confidence: "unknown" }, "location_unknown"], [{ venue_name: "Frederick", address: "" }, "location_unknown"],
    [{ starts_at: "2026-12-11T15:00:00Z", ends_at: "2026-12-11T17:30:00Z" }, "already_started"],
  ] as const)("withholds an unconfirmed, ambiguous or passed show", (overrides, reason) => {
    const anchor = { ...event, ...overrides };
    expect(beforeShowEventEligibility(anchor, { now, places: [] })).toEqual({ eligible: false, reason });
    expect(build([place("A")], {}, anchor)).toMatchObject({ status: "unavailable", options: [] });
  });
});

describe("Personal theater plans", () => {
  it.each(THEATERS)("accepts a personal start without manufacturing event data for %s", slug => {
    const theater = place(slug);
    const result = planPersonalVisit(theater, event.starts_at, now);
    expect(result?.target).toBe("2026-12-11T23:45:00.000Z");
    expect(result?.walking.garages).toHaveLength(5);
    expect(result?.walking.options.every(o => o.travel.mode === "walk")).toBe(true);
    expect(planPersonalVisit({ ...theater, is_operational: "closed_temporarily" }, event.starts_at, now)).toBeNull();
    expect(planPersonalVisit(theater, event.starts_at, new Date(event.starts_at))).toBeNull();
  });
  it("cannot turn an arbitrary destination into a theater", () => {
    expect(planPersonalVisit(place("wrong-venue"), event.starts_at, now)).toBeNull();
  });
});
