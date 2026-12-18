import { isCurrentOffer, venueOpenForOffer } from "@/lib/offer-confidence";
import { describe, expect, it } from "vitest";
import { dealsAvailableNow, mapSpecialsToday, scheduledDeal, todayDealAvailability } from "./dealAvailability";

const tue6pm = new Date("2026-07-14T18:00:00-04:00");

const proof = {
  source_url: "https://example.com/menu", confidence: "high", last_verified: "2026-07-14",
  verifiedCurrent: true, venueOpenAt: tue6pm.toISOString(), venueOpenUntil: tue6pm.getTime() + 60_000,
};

describe("mapSpecialsToday", () => {
  it("ends the map filter at the earliest of the offer, the source and Frederick midnight", () => {
    const specials = mapSpecialsToday([
      { ...proof, slug: "expired", last_verified: "2026-06-01" },
      { ...proof, slug: "lunch", hours: "11 AM-2 PM" },
      { ...proof, slug: "dinner", hours: "5-9 PM" },
      { ...proof, slug: "expires", last_verified: "2026-07-07T22:30:00Z" },
      { ...proof, slug: "same-day" },
    ], "Tuesday", tue6pm);
    expect(specials.map(row => [row.slug, new Date(row.expiresAt).toISOString()])).toEqual([
      ["dinner", "2026-07-15T01:00:00.000Z"],
      ["expires", "2026-07-14T22:30:00.000Z"],
      ["same-day", "2026-07-15T04:00:00.000Z"],
    ]);
  });

  it("uses a calendar day on the fall-back weekend", () => {
    const now = new Date("2026-11-01T04:30:00Z");
    const [result] = mapSpecialsToday([{ ...proof, slug: "fall", last_verified: "2026-11-01" }], "Sunday", now);
    expect(new Date(result.expiresAt).toISOString()).toBe("2026-11-02T05:00:00.000Z");
  });
});

describe("scheduledDeal", () => {
  const deal = { ...proof, hours: "5–9 PM", venueOpenUntil: Date.parse("2026-07-15T00:00:00Z") };
  it("expires at the earliest venue, offer or evidence cutoff", () => {
    const timing = (update: Partial<typeof deal> = {}) => scheduledDeal({ ...deal, ...update }, "Tuesday", tue6pm);
    expect(timing()?.expiresAt).toBe(deal.venueOpenUntil);
    expect(timing({ hours: "5–7 PM" })?.expiresAt).toBe(Date.parse("2026-07-14T23:00:00Z"));
    expect(timing({ last_verified: "2026-07-07T22:01:17Z" })?.expiresAt).toBe(Date.parse("2026-07-14T22:01:17Z"));
    expect(timing({ hours: "8–10 PM", last_verified: "2026-07-07T22:01:17Z" })).toBeNull();
    expect(timing({ venueOpenUntil: undefined })?.availability.label).toBe("Check venue hours");
  });
});

describe("todayDealAvailability", () => {
  it("never treats an unverified timing string as live", () => {
    expect(todayDealAvailability("5–9 PM", "Tuesday", tue6pm).state).toBe("unconfirmed");
    for (const update of [
      { last_verified: "2026-07-07T21:59:59.999Z" }, { last_verified: "2026-07-15" },
      { last_verified: "2026-06-31" }, { last_verified: undefined }, { confidence: "low" },
      { source_url: "javascript:void(0)" }, { source_url: undefined }, { verifiedCurrent: false },
    ]) {
      expect(todayDealAvailability("5–9 PM", "Tuesday", tue6pm, { ...proof, ...update }).state).toBe("unconfirmed");
    }
    expect(isCurrentOffer({ ...proof, last_verified: "2026-07-07T22:00:00Z" }, tue6pm)).toBe(true);
    expect(todayDealAvailability("5–9 PM", "Tuesday", tue6pm, { ...proof, venueOpenAt: undefined }).label).toBe("Check venue hours");
    expect(dealsAvailableNow([{ hours: "5–9 PM" }], "Tuesday", tue6pm)).toEqual([]);
  });

  it("requires independent current venue hours at the exact evaluation clock", () => {
    const venue = { hours_verified: true, hours_updated_at: "2026-07-14T12:00:00Z",
      hours: { tue: [{ open: "15:00", close: "21:00" }] } };
    expect(venueOpenForOffer(venue, tue6pm)).toBe(true);
    expect(venueOpenForOffer({ ...venue, hours_verified: false }, tue6pm)).toBe(false);
    expect(venueOpenForOffer({ ...venue, hours_updated_at: "2026-07-01" }, tue6pm)).toBe(false);
    expect(venueOpenForOffer(venue, new Date("2026-07-14T23:00:00-04:00"))).toBe(false);
  });

  it("keeps the live label through a tick, ending exactly at the venue cutoff", () => {
    const read = (ms: number, until: number | undefined) =>
      todayDealAvailability("5–9 PM", "Tuesday", new Date(tue6pm.getTime() + ms), { ...proof, venueOpenUntil: until });
    expect(read(-1, proof.venueOpenUntil).label).toBe("Check venue hours");
    expect(read(59_999, proof.venueOpenUntil).state).toBe("now");
    expect(read(60_000, proof.venueOpenUntil).label).toBe("Check venue hours");
    for (const missing of [undefined, NaN, Infinity]) expect(read(0, missing).state).not.toBe("now");
  });

  it("labels a currently active range", () => {
    expect(todayDealAvailability("5–9 PM", "Tuesday", tue6pm, proof)).toEqual({
      state: "now",
      label: "Available now",
      when: "5–9 PM",
      rank: 0,
    });
  });

  it("distinguishes later and earlier ranges", () => {
    expect(todayDealAvailability("8–10 PM", "Tuesday", tue6pm, proof).state).toBe("later");
    expect(todayDealAvailability("11 AM–2 PM", "Tuesday", tue6pm, proof).state).toBe("earlier");
  });

  it("keeps an all-day special soft until venue hours are authoritative", () => {
    expect(todayDealAvailability("All day", "Tuesday", tue6pm, proof)).toEqual({
      state: "today",
      label: "Today",
      when: "All day",
      rank: 2,
    });
  });

  it("uses soft copy when a time cannot be interpreted as a range", () => {
    expect(todayDealAvailability("6 PM", "Tuesday", tue6pm, proof)).toEqual({
      state: "today",
      label: "Today",
      when: "6 PM",
      rank: 2,
    });
    // Missing time → empty `when`: the row's soft "Today" label already
    // carries the claim; renderers skip an empty string instead of
    // printing "Time not listed" down the whole stack.
    expect(todayDealAvailability(undefined, "Tuesday", tue6pm, proof)).toEqual({
      state: "today",
      label: "Today",
      when: "",
      rank: 2,
    });
  });

  it("keeps only specials whose window is active now", () => {
    const deals = [
      { ...proof, slug: "active", hours: "5–9 PM" },
      { slug: "later", hours: "8–10 PM" },
      { slug: "earlier", hours: "11 AM–2 PM" },
      { slug: "single-time", hours: "6 PM" },
      { slug: "all-day", hours: "All day" },
      { slug: "unknown" },
    ];

    expect(dealsAvailableNow(deals, "Tuesday", tue6pm)).toEqual([
      { ...proof, slug: "active", hours: "5–9 PM" },
    ]);
  });

  it("returns no live specials late at night when every window has ended or is unknown", () => {
    const tue1130pm = new Date("2026-07-14T23:30:00-04:00");
    const deals = [
      { slug: "lunch", hours: "11 AM–2 PM" },
      { slug: "dinner", hours: "5–9 PM" },
      { slug: "single-time", hours: "6 PM" },
      { slug: "unknown" },
    ];

    expect(dealsAvailableNow(deals, "Tuesday", tue1130pm)).toEqual([]);
  });
});
