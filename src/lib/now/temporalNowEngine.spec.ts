import { describe, expect, it } from "vitest";
import { resolveTemporalWindow, sequencePlacesForNow } from "./temporalNowEngine";

describe("Temporal Now Engine", () => {
  it("switches cleanly across Morning (6-11), Midday (11-16), and Evening (16+) Eastern windows", () => {
    const morning = resolveTemporalWindow(new Date("2026-11-29T13:30:00.000Z")); // 08:30 EST
    const midday = resolveTemporalWindow(new Date("2026-11-29T18:00:00.000Z")); // 13:00 EST
    const evening = resolveTemporalWindow(new Date("2026-11-29T23:30:00.000Z")); // 18:30 EST

    expect(morning.key).toBe("morning");
    expect(midday.key).toBe("midday");
    expect(evening.key).toBe("evening");
  });

  it("ranks and counts only stores whose current schedule supports an opening", () => {
    const now = new Date("2026-11-29T18:00:00.000Z");
    const fresh = {
      slug: "fresh", name: "Corner shop", category: "shop", municipality: "frederick",
      hours: { sun: [{ open: "09:00", close: "14:00" }] },
      hours_verified: true, hours_updated_at: "2026-11-29T13:00:00Z",
    };
    const candidates = [
      fresh,
      { ...fresh, slug: "stale", hours_updated_at: "2026-11-21T18:00:00Z" },
      { ...fresh, slug: "unknown", hours_verified: undefined },
      { ...fresh, slug: "undated", hours_updated_at: undefined },
      { ...fresh, slug: "cached", hours: undefined, openStatusState: "open" as const },
    ];
    const result = sequencePlacesForNow(candidates, { now });
    expect(result.items.filter(p => p.closingBadge).map(p => p.slug)).toEqual(["fresh"]);
    expect(sequencePlacesForNow(candidates, { now, openRightNowOnly: true }).items.map(p => p.slug)).toEqual(["fresh"]);
  });

  it("accepts bounded compact map verdicts only before the transition", () => {
    const pin = { slug: "bounded", name: "Store", category: "shop", municipality: "frederick",
      hours_verified: true, hours_updated_at: "2026-11-29T13:00:00Z", hoursExpires: "2026-11-29T19:00:00Z",
      open_status: { state: "closing-soon" as const, closesAt: "14:00" } };
    const candidates = [pin, { ...pin, slug: "undated", hoursExpires: undefined },
      { ...pin, slug: "expired", hoursExpires: "2026-11-29T18:00:00Z" }];
    const options = { now: new Date("2026-11-29T18:00:00Z"), openRightNowOnly: true };
    expect(sequencePlacesForNow(candidates, options).items).toMatchObject([{ slug: "bounded", closingBadge: "Closes in 60m" }]);
    expect(sequencePlacesForNow(candidates, { ...options, now: new Date(pin.hoursExpires) }).items).toEqual([]);
  });

  it("elevates indoor museums/cafes over outdoor parks during active rain/snow alerts", () => {
    const candidates = [
      {
        slug: "baker-park",
        name: "Baker Park",
        category: "park",
        municipality: "frederick",
        distanceMeters: 400,
      },
      {
        slug: "delaplaine-arts",
        name: "Delaplaine Arts Center",
        category: "gallery",
        municipality: "frederick",
        distanceMeters: 450,
      },
    ];

    const rainy = sequencePlacesForNow(candidates, {
      now: new Date("2026-11-29T18:00:00.000Z"),
      weather: { hasRainOrSnowAlert: true, conditionSummary: "Steady rain advisory" },
    });

    expect(rainy.window.weatherIndoorElevated).toBe(true);
    expect(rainy.items[0]?.slug).toBe("delaplaine-arts");
    expect(rainy.items[0]?.indoorFriendly).toBe(true);
  });
});
