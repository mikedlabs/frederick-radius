import { describe, expect, it } from "vitest";
import { buildRadiusLoop, buildRadiusLoopIcs, parseLoopParam } from "./radiusLoops";

describe("Radius Loops — multi-stop routing, walk legs, and RFC 5545 .ics export", () => {
  it("parses and sanitizes ?loop= query parameters up to 6 unique stops", () => {
    expect(parseLoopParam("baker-park, delaplaine-arts, baker-park, BAD SLUG!")).toEqual([
      "baker-park",
      "delaplaine-arts",
    ]);
  });

  it("computes walking/driving legs, LineString GeoJSON, and valid VCALENDAR .ics output", () => {
    const loop = buildRadiusLoop(
      [
        {
          slug: "carroll-creek",
          name: "Carroll Creek Park",
          category: "park",
          municipality: "frederick",
          address: "50 E Patrick St, Frederick, MD",
          geom: { lng: -77.4092, lat: 39.4139 },
        },
        {
          slug: "baker-park",
          name: "Baker Park",
          category: "park",
          municipality: "frederick",
          address: "121 N Bentz St, Frederick, MD",
          geom: { lng: -77.4192, lat: 39.4165 },
        },
      ],
      "Saturday Creek to Park Loop",
    );

    expect(loop.legs).toHaveLength(1);
    expect(loop.legs[0]?.walkMinutes).toBeGreaterThanOrEqual(5);
    expect(loop.routeGeoJSON.features).toHaveLength(1);

    const ics = buildRadiusLoopIcs(loop, new Date("2026-12-05T15:00:00.000Z"));
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("SUMMARY:Stop 1: Carroll Creek Park");
    expect(ics).toContain("SUMMARY:Stop 2: Baker Park");
    expect(ics).toContain("END:VCALENDAR");
  });
});
