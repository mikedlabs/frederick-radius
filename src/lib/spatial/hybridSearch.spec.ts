import { describe, expect, it, vi } from "vitest";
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

  it("executes hybrid spatial + semantic search within the 150ms cold budget", async () => {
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

  it("uses the catalog's open state and shares the same concepts across results", async () => {
    const now = new Date("2026-12-18T14:05:00Z");
    const { clientPlaces } = await import("@/lib/loaders/places-client");
    const { isOpenNow } = await import("@/lib/hours");
    const places = new Map(clientPlaces(now).map(place => [place.slug, place]));
    const options = { query: "quiet patio", limit: 50, now };
    const hits = await searchRadiusHybrid(options);
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      const place = places.get(hit.slug)!;
      expect(hit.openRightNow).toBe(isOpenNow(place.open_status));
      const text = [place.name, place.category, ...(place.subcategories ?? []), place.municipality, place.short_blurb ?? "", ...(place.tags ?? [])].join(" ");
      expect(hit.semanticScore).toBe(computeSemanticConceptScore(["quiet", "patio"], text));
    }
    // Use a known state for this predicate. Real schedules can expire.
    const loader = await import("@/lib/loaders/places-client");
    const sample = places.get(hits[0].slug)!;
    const stub = vi.spyOn(loader, "clientPlaces").mockReturnValueOnce([
      { ...sample, slug: "open-cafe", open_status: { state: "open", closesAt: "18:00", closingSoon: false } },
      { ...sample, slug: "unknown-cafe", open_status: { state: "unknown" } },
    ]);
    try {
      const open = await searchRadiusHybrid({ ...options, openNowOnly: true });
      expect(open.map(hit => hit.slug)).toEqual(["open-cafe"]);
    } finally {
      stub.mockRestore();
    }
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
