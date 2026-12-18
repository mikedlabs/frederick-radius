import { describe, expect, it } from "vitest";
import { eventArrivalDeadline } from "@/lib/events/decision-verification";
import { arrivalClock, arrivalTiming, dinnerFits, departureLabel, matchesArrival, parseArrival, type ArrivalPlan } from "./arrival";

const minute = 60_000;
const hour = 60 * minute;
const start = Date.parse("2026-12-19T00:30:00Z");
const plan: ArrivalPlan = {
  slug: "winter-concert", start, title: "Winter concert", mode: "walk", minutes: 20, dinner: false,
  venue: { key: "W".repeat(22), name: "Weinberg Center" },
};

describe("a plan belongs to one performance", () => {
  it("round-trips personal choices and matches both slug and exact showtime", () => {
    const saved = parseArrival(JSON.stringify(plan));
    expect(saved).toEqual(plan);
    const key = plan.venue!.key;
    expect(matchesArrival(saved, plan.slug, start, key)).toBe(true);
    expect(matchesArrival(saved, plan.slug, start + 2 * hour, key)).toBe(false);
    expect(matchesArrival(saved, "other-show", start, key)).toBe(false);
    expect(matchesArrival(null, plan.slug, start, key)).toBe(false);
    expect(matchesArrival(saved, plan.slug, start, "N".repeat(22))).toBe(false);
    expect(matchesArrival(saved, plan.slug, start, null)).toBe(false);
  });

  it("keeps an unbound legacy reminder readable without treating it as travel advice", () => {
    const legacy = parseArrival(JSON.stringify({ ...plan, venue: undefined }));
    expect(legacy?.slug).toBe(plan.slug);
    expect(matchesArrival(legacy, plan.slug, start, undefined)).toBe(false);
    expect(matchesArrival(legacy, plan.slug, start, plan.venue!.key)).toBe(false);
  });

  it("rejects broken or oversized storage, unresolvable slugs and unexpected private data", () => {
    for (const raw of [null, "{", "null", "[]", " ".repeat(2048) + JSON.stringify(plan)]) {
      expect(parseArrival(raw)).toBeNull();
    }
    for (const patch of [
      { slug: "../tickets" }, { slug: "constructor" }, { title: " " }, { title: "x".repeat(241) },
      { venue: null }, { venue: { ...plan.venue, key: "invalid" } }, { venue: { ...plan.venue, latitude: 39.4 } },
      { venue: { ...plan.venue, name: " " } }, { latitude: 39.4 }, { ticket: "private" }, { mode: "train" }, { dinner: "false" }, { minutes: 61 },
    ]) {
      expect(parseArrival(JSON.stringify({ ...plan, ...patch }))).toBeNull();
    }
  });

  it("rejects invalid and out-of-range JavaScript dates, even safe integers", () => {
    for (const value of [0, -1, start + 0.5, String(start), NaN, 8_640_000_000_000_001]) {
      expect(parseArrival(JSON.stringify({ ...plan, start: value }))).toBeNull();
    }
  });
});

describe("Frederick departure times", () => {
  it("offers dinner only when the whole meal fits, including the time to reach the venue", () => {
    const at = (clock: string) => Date.parse(`2026-12-18T${clock}:00-05:00`);
    expect(dinnerFits(at("10:30"))).toBe(false);
    expect(dinnerFits(at("17:25"))).toBe(true);
    expect(dinnerFits(at("17:25"), 11)).toBe(false);
    expect(dinnerFits(at("22:25"))).toBe(true);
    expect(dinnerFits(at("22:26"))).toBe(false);
    expect(dinnerFits(at("22:26"), 11)).toBe(true);
    expect(dinnerFits(Date.parse("2026-07-18T17:25:00-04:00"))).toBe(true);
  });

  it("always allows 15 minutes for arrival and adds parking and a meal only when chosen", () => {
    expect(arrivalTiming(start, plan)).toEqual({
      leave: start - 35 * minute, arrival: start - 15 * minute, parking: 0, meal: 0,
    });
    expect(arrivalTiming(start, { ...plan, mode: "drive", dinner: true })).toEqual({
      leave: start - 115 * minute, arrival: start - 15 * minute, parking: 10, meal: 60,
    });
  });

  it("allows a restaurant-to-venue estimate and accounts for it only on a dinner trip", () => {
    const dinner = { ...plan, mode: "drive" as const, dinner: true, afterDinner: 3 };
    expect(parseArrival(JSON.stringify(dinner))).toEqual(dinner);
    expect(departureLabel(start, dinner, start - 3 * hour)).toBe("Leave by 5:42 PM");
    expect(arrivalTiming(start, { ...dinner, dinner: false }).leave).toBe(start - 45 * minute);
    for (const afterDinner of [-1, 0.5, 1000, "3", null]) {
      expect(parseArrival(JSON.stringify({ ...dinner, afterDinner }))).toBeNull();
    }
  });

  it("labels the preceding Eastern day when a midnight show requires leaving the day before", () => {
    const midnight = Date.parse("2026-12-19T05:00:00Z");
    expect(departureLabel(midnight, plan, midnight - hour)).toBe("Leave by 11:25 PM · Fri, Dec 18");
    // The UTC date changes here, but the Eastern date stays the same.
    expect(departureLabel(start, plan, start - hour)).toBe("Leave by 6:55 PM");
  });

  it("uses elapsed minutes across both Eastern daylight saving transitions", () => {
    const spring = Date.parse("2027-03-14T03:10:00-04:00");
    const fall = Date.parse("2027-11-07T01:10:00-05:00");
    expect(departureLabel(spring, plan, spring - hour)).toBe("Leave by 1:35 AM");
    expect(departureLabel(fall, plan, fall - hour)).toBe("Leave by 1:35 AM EDT");
    expect(arrivalClock(fall)).toBe("1:10 AM EST");
    expect(arrivalTiming(fall, plan).leave).toBe(Date.parse("2027-11-07T01:35:00-04:00"));
  });

  it("distinguishes leaving now, a missed departure and an already started performance", () => {
    const leave = start - 35 * minute;
    expect(departureLabel(start, plan, leave)).toBe("Leave by 6:55 PM");
    expect(departureLabel(start, plan, leave + 1)).toMatch(/passed/i);
    expect(departureLabel(start, plan, start)).toBeNull();
  });
});

describe("eventArrivalDeadline", () => {
  const now = new Date("2026-12-18T15:00:00Z");
  const at = (hours: number) => now.getTime() + hours * hour;
  const event = (until: number, age: number) => ({
    starts_at: new Date(at(until)).toISOString(),
    last_verified_at: new Date(at(-age)).toISOString(),
    source_url: "https://venue.example/schedule",
    confidence: "verified" as const,
  });

  it("fails closed on invalid dates, untrusted pages, future checks or started events", () => {
    const row = event(12, 1);
    for (const input of [
      { ...row, starts_at: "invalid" }, { ...row, last_verified_at: null }, { ...row, source_url: "file:///tmp" },
      { ...row, confidence: "scraped" as const }, event(12, -1), event(0, 0), event(-1, 1),
    ]) {
      expect(eventArrivalDeadline(input, now)).toBeNull();
    }
  });

  it("caps a near-term check at the start or its 24-hour expiry, whichever comes first", () => {
    expect(eventArrivalDeadline(event(3, 1), now)).toBe(at(3));
    expect(eventArrivalDeadline(event(48, 23), now)).toBe(at(1));
    expect(eventArrivalDeadline(event(48, 25), now)).toBeNull();
  });

  it("stops an older check at the instant the performance enters the 48-hour window", () => {
    const row = event(50, 23);
    expect(eventArrivalDeadline(row, now)).toBe(at(2));
    expect(eventArrivalDeadline(row, new Date(at(2)))).toBeNull();
  });

  it("lets a fresh check survive the transition only for the remainder of its first day", () => {
    const row = event(50, 3);
    expect(eventArrivalDeadline(row, now)).toBe(at(21));
    expect(eventArrivalDeadline(row, new Date(at(2)))).toBe(at(21));
  });

  it("never extends a distant performance past the seven-day verification limit", () => {
    expect(eventArrivalDeadline(event(300, 167), now)).toBe(at(1));
    expect(eventArrivalDeadline(event(300, 169), now)).toBeNull();
  });
});
