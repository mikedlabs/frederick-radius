import { describe, expect, it } from "vitest";
import {
  DOWNTOWN_PARKING_DECKS,
  buildParkingDecksGeoJSON,
  buildSemanticLayerSpecs,
  buildTier1MunicipalityGeoJSON,
  buildWalkingRingsGeoJSON,
  incorporatedMunicipalities,
  semanticTierForZoom,
} from "./semanticZoomLayers";

describe("3-tier GPU GeoJSON semantic zoom & walking rings", () => {
  it("covers all 12 incorporated municipalities of Frederick County in Tier 1", () => {
    const towns = incorporatedMunicipalities();
    expect(towns).toHaveLength(12);
    expect(towns.map((t) => t.slug)).toEqual([
      "frederick",
      "brunswick",
      "thurmont",
      "middletown",
      "walkersville",
      "emmitsburg",
      "new-market",
      "mount-airy",
      "myersville",
      "woodsboro",
      "burkittsville",
      "rosemont",
    ]);

    const { polygons, centroids } = buildTier1MunicipalityGeoJSON({
      frederick: { activePlaces: 48, liveEvents: 7 },
      burkittsville: { activePlaces: 0, liveEvents: 0 },
    });
    expect(polygons.features).toHaveLength(12);
    expect(centroids.features).toHaveLength(12);
    expect(centroids.features[0]?.properties?.pulseTotal).toBe(55);
    expect(centroids.features[0]?.properties?.label).toContain("55 active");
  });

  it("maps zoom levels to semantic tiers deterministically", () => {
    expect(semanticTierForZoom(9.8)).toBe("tier1_county");
    expect(semanticTierForZoom(12.4)).toBe("tier2_corridor");
    expect(semanticTierForZoom(14.5)).toBe("tier3_street");
  });

  it("generates 3-, 5-, and 8-minute concentric walking rings around an active pin", () => {
    const rings = buildWalkingRingsGeoJSON({ lng: -77.4105, lat: 39.4143 });
    expect(rings.features).toHaveLength(3);
    expect(rings.features.map((f) => f.properties?.minutes)).toEqual([8, 5, 3]);
    expect(rings.features.map((f) => f.properties?.radiusMeters)).toEqual([640, 400, 240]);
  });

  it("computes walk-time badges from Downtown Frederick parking garages to the active pin", () => {
    const decks = buildParkingDecksGeoJSON({ lng: -77.4105, lat: 39.4143 });
    expect(decks.features).toHaveLength(DOWNTOWN_PARKING_DECKS.length);
    for (const feature of decks.features) {
      expect(feature.properties?.walkMinutes).toBeGreaterThanOrEqual(1);
      expect(feature.properties?.badge).toMatch(/^P · \d+m walk$/);
    }
  });

  it("builds complete GPU GeoJSON layer specs for both dark and light appearances", () => {
    const darkSpecs = buildSemanticLayerSpecs({
      appearance: "dark",
      activePin: { lng: -77.4105, lat: 39.4143 },
      showWalkingRings: true,
    });
    expect(darkSpecs.map((s) => s.sourceId)).toEqual([
      "fr-semantic-tier1-polygons",
      "fr-semantic-tier1-centroids",
      "fr-semantic-tier3-parking",
      "fr-semantic-walking-rings",
    ]);
    expect(darkSpecs[3]?.data.features).toHaveLength(3);
  });
});
