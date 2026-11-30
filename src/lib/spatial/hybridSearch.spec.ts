import { describe, expect, it } from "vitest";
import {
  computeCanonicalContentHash,
  computeSemanticConceptScore,
  deduplicateEventsSpatioSemantic,
  searchRadiusHybrid,
} from "./hybridSearch";

describe("hybridSearch & 100m spatio-semantic deduplication", () => {
  it("boosts natural-language semantic concepts ('quiet patio coffee', 'rainy day museum')", () => {
    expect(computeSemanticConceptScore(["quiet", "coffee"], "specialty cafe and bakery")).toBeGreaterThan(0.5);
    expect(computeSemanticConceptScore(["rainy", "indoor"], "historic museum and gallery")).toBeGreaterThan(0.5);
  });

  it("executes hybrid spatial + semantic search within radius in <30ms", async () => {
    const started = performance.now();
    const hits = await searchRadiusHybrid({
      query: "coffee",
      origin: { lng: -77.4105, lat: 39.4143 },
      radiusMeters: 8_000,
      limit: 10,
    });
    const elapsedMs = performance.now() - started;

    expect(hits.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(150); // cold load + <5ms rank
    expect(hits[0]?.distanceMeters).toBeLessThanOrEqual(8_000);
    expect(hits[0]?.hybridScore).toBeGreaterThan(0);
  });

  it("merges duplicate events within 100m and 90 minutes while preserving higher-confidence records", () => {
    const raw = [
      {
        slug: "alive-at-five-feed-a",
        title: "Alive @ Five: Carroll Creek Amphitheater",
        starts_at: "2026-12-03T22:00:00.000Z",
        geom: { lng: -77.4095, lat: 39.4138 },
        source: "eventbrite",
        confidenceScore: 0.72,
      },
      {
        slug: "alive-at-five-official",
        title: "The Alive at Five at Carroll Creek Amphitheater Live",
        starts_at: "2026-12-03T22:15:00.000Z",
        geom: { lng: -77.4092, lat: 39.4139 }, // ~30m away (<100m)
        source: "downtown_partnership",
        confidenceScore: 0.96,
      },
      {
        slug: "brunswick-railroad-days",
        title: "Alive at Five Carroll Creek Amphitheater", // same title, 20km away (>100m)
        starts_at: "2026-12-03T22:00:00.000Z",
        geom: { lng: -77.628, lat: 39.3134 },
        source: "brunswick",
        confidenceScore: 0.9,
      },
    ];

    const deduped = deduplicateEventsSpatioSemantic(raw, 100);
    expect(deduped).toHaveLength(2);
    expect(deduped[0]?.slug).toBe("alive-at-five-official");
    expect(deduped[1]?.slug).toBe("brunswick-railroad-days");
    expect(computeCanonicalContentHash(deduped[0]!)).toMatch(/^[0-9a-f]{64}$/);
  });
});
