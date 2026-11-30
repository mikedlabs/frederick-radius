import { describe, it, expect } from "vitest";
import { OVERLAYS, parseLayersParam, serializeLayers } from "@/lib/overlays";

/**
 * Overlay registry + URL state (6.3, 6.4). The map opens clean (nothing
 * active by default is a render concern), the overlays are the single
 * source of truth, and the ?layers= round-trip is stable and tamper-safe
 * so a shared view restores exactly and a junk URL toggles nothing.
 *
 * Trails and cemeteries are deliberately NOT overlays: they ship as live
 * map layers with their own counts, so listing them here too printed a
 * duplicate (and a "soon" placeholder) in the Layers tab.
 */
describe("overlay registry", () => {
  it("defines exactly the GIS overlays with no live-layer twin", () => {
    expect(OVERLAYS.map((o) => o.key)).toEqual([
      "parks",
      "planning",
      "mobility",
      "cultural-assets",
      "rustic-roads",
      "bikeways",
      "park-and-ride",
      "aerial-1958",
      "art",
    ]);
  });

  it("has no duplicate trails or cemeteries overlay (they are live layers)", () => {
    const keys = OVERLAYS.map((o) => o.key);
    expect(keys).not.toContain("trails");
    expect(keys).not.toContain("historic");
  });

  it("does not advertise a layer before its reviewed data is ready", () => {
    const ready = OVERLAYS.filter((o) => o.ready).map((o) => o.key).sort();
    expect(ready).toEqual([
      "aerial-1958",
      "bikeways",
      "cultural-assets",
      "mobility",
      "park-and-ride",
      "parks",
      "planning",
      "rustic-roads",
    ]);
  });
});

describe("parseLayersParam", () => {
  it("parses a comma list and drops unknown keys", () => {
    expect(parseLayersParam("art,parks")).toEqual(["art", "parks"]);
    expect(parseLayersParam("art,phantom,bridges")).toEqual(["art"]);
    // Retired keys no longer toggle a layer from a stale shared URL.
    expect(parseLayersParam("art,historic,trails")).toEqual(["art"]);
    expect(parseLayersParam("mobility,phantom")).toEqual(["mobility"]);
  });

  it("is whitespace and case tolerant, dedupes, and handles empty", () => {
    expect(parseLayersParam(" ART , art , Parks ")).toEqual(["art", "parks"]);
    expect(parseLayersParam("")).toEqual([]);
    expect(parseLayersParam(null)).toEqual([]);
  });
});

describe("serializeLayers", () => {
  it("round-trips in stable registry order", () => {
    expect(serializeLayers(["art", "parks"])).toBe("parks,art");
    expect(serializeLayers(["parks", "art"])).toBe("parks,art");
    expect(parseLayersParam(serializeLayers(["bridges", "art"]))).toEqual(["art"]);
    expect(serializeLayers(["bridges", "parks"])).toBe("parks");
    expect(serializeLayers(["mobility", "parks"])).toBe("parks,mobility");
  });

  it("is empty when nothing is active, so the param drops from the URL", () => {
    expect(serializeLayers([])).toBe("");
  });
});
