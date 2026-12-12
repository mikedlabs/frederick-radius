import { describe, expect, it } from "vitest";
import { frame, previewPath, previewPoint, routeLink } from "./TodayTransitGeometry";

describe("Today transit inset", () => {
  it("uses the same north-up projection for every route and GPS fix", () => {
    const center = previewPoint(39.414, -77.422);
    expect(center).toEqual({ x: frame.width / 2, y: frame.height / 2 });
    expect(previewPoint(39.424, -77.412).x).toBeGreaterThan(center.x);
    expect(previewPoint(39.424, -77.412).y).toBeLessThan(center.y);
    expect(previewPath([[39.414, -77.422], [39.414, -77.422], [39.424, -77.412]])).toBe("M405,270L491,159");
    expect(previewPath([[39.41, -77.42], [NaN, 1]])).toBe("");
  });
  it("keeps exact route and vehicle ids separate even with unusual identifiers", () => {
    const url = new URL(routeLink("6156", "A#25&route=1"), "https://example.org");
    expect(url.pathname).toBe("/transit");
    expect([...url.searchParams]).toEqual([["route", "6156"], ["vehicle", "A#25&route=1"]]);
    expect(routeLink("6156")).toBe("/transit?route=6156");
  });
});
