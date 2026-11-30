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
