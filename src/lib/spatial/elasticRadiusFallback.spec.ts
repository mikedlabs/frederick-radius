import { describe, expect, it } from "vitest";
import { resolveWithElasticRadiusFallback } from "./elasticRadiusFallback";

describe("Elastic Radius Fallback (Anti-Ghost-Town Rule)", () => {
  const sampleCatalog = [
    {
      slug: "beans-in-the-belfry",
      municipality: "brunswick",
      geom: { lng: -77.6265, lat: 39.3142 },
    },
    {
      slug: "smoketown-brewing",
      municipality: "brunswick",
      geom: { lng: -77.6278, lat: 39.3138 },
    },
    {
      slug: "main-cup-middletown",
      municipality: "middletown",
      geom: { lng: -77.5441, lat: 39.4436 },
    },
  ];

  it("never returns 0 results for Rosemont or Burkittsville, expanding to nearby corridor with drive badges", () => {
    const rosemont = resolveWithElasticRadiusFallback(sampleCatalog, "rosemont");
    expect(rosemont.inTownCount).toBe(0);
    expect(rosemont.usedElasticFallback).toBe(true);
    expect(rosemont.results.length).toBeGreaterThan(0);
    expect(rosemont.results[0]?.corridorBadge).toMatch(/min drive · .* mi \(Brunswick\)/);
    expect(rosemont.bannerCopy).toContain("Rosemont");

    const burkittsville = resolveWithElasticRadiusFallback(sampleCatalog, "burkittsville");
    expect(burkittsville.usedElasticFallback).toBe(true);
    expect(burkittsville.results.length).toBeGreaterThan(0);
    expect(burkittsville.results[0]?.driveMinutes).toBeLessThanOrEqual(12);
  });

  it("returns exact in-town items without fallback when active items exist in the municipality", () => {
    const brunswick = resolveWithElasticRadiusFallback(sampleCatalog, "brunswick");
    expect(brunswick.usedElasticFallback).toBe(false);
    expect(brunswick.inTownCount).toBe(2);
    expect(brunswick.results).toHaveLength(2);
    expect(brunswick.results[0]?.corridorBadge).toBeNull();
  });
});
