import { describe, expect, it } from "vitest";
import {
  PLACE_CLUSTER_OPTIONS,
  SOVEREIGN_PIN_LAYERS,
  clusterTapPlan,
  sovereignPinKey,
  sovereignPinLabel,
  sovereignTapChoices,
} from "./sovereignTap";

function feature(layer: keyof typeof SOVEREIGN_PIN_LAYERS, x: number, y: number, properties: Record<string, unknown>) {
  return {
    layer: { id: SOVEREIGN_PIN_LAYERS[layer] },
    geometry: { type: "Point" as const, coordinates: [x, y] },
    properties,
  };
}

const project = ([x, y]: [number, number]) => ({ x, y });
const origin = { x: 0, y: 0 };
const place = (x: number, y: number, slug: string) => feature("place", x, y, { name: slug, slug });
const event = (startsAt: string, dateOnly = false) => feature("event", 0, 0, { title: "Repertory show", slug: "show", startsAt, dateOnly });

describe("standalone county map pin selection", () => {
  it("makes a 44px touch target around a small beacon and rejects diagonal near misses", () => {
    const beacon = event("2026-12-12T00:00:00Z");
    expect(sovereignTapChoices([beacon], { x: 22, y: 0 }, project, false)).toHaveLength(1);
    expect(sovereignTapChoices([beacon], { x: 22.01, y: 0 }, project, false)).toEqual([]);
    expect(sovereignTapChoices([beacon], { x: 18, y: 18 }, project, false)).toEqual([]);
  });

  it("lets a clear near miss select the closest projected pin, preserving the choice for a near tie", () => {
    const first = place(10, 0, "east");
    const second = place(-15, 0, "west");
    expect(sovereignTapChoices([second, first], origin, project, false).map(sovereignPinKey)).toEqual(["place:east"]);
    expect(sovereignTapChoices([second, first], { x: -2, y: 0 }, project, false).map(sovereignPinKey)).toEqual(["place:east", "place:west"]);
  });

  it("preserves distinct co-located occurrences along with the venue and drops duplicate tile hits", () => {
    const early = event("2026-12-12T00:00:00Z");
    const late = event("2026-12-12T02:00:00Z");
    const venue = place(0, 0, "theatre");
    const pins = sovereignTapChoices([early, late, venue, early, venue], origin, project, true);
    expect(pins.map(sovereignPinKey)).toEqual(["event:show@2026-12-12T00:00:00Z", "event:show@2026-12-12T02:00:00Z", "place:theatre"]);
    expect(pins.map(sovereignPinLabel)).toEqual([
      "Repertory show · Fri, Dec 11, 7:00 PM",
      "Repertory show · Fri, Dec 11, 9:00 PM",
      "theatre · Place",
    ]);
  });

  it("leaves a clock off the date-only occurrence label", () => {
    const [pin] = sovereignTapChoices([event("2026-12-11T17:00:00Z", true)], origin, project, true);
    expect(sovereignPinLabel(pin)).toBe("Repertory show · Fri, Dec 11");
  });

  it("keeps both actual ink hits, including a cluster whose outer edge is beyond the touch radius", () => {
    const landmark = feature("landmark", 2, 0, { id: "theatre", title: "Opera house" });
    const cluster = feature("cluster", 24, 0, { cluster_id: 0, point_count: 80 });
    const pins = sovereignTapChoices([cluster, landmark], origin, project, true);
    expect(pins.map(sovereignPinKey)).toEqual(["landmark:theatre", "cluster:0"]);
    expect(pins[1]).toEqual({ kind: "cluster", id: 0, count: 80, coordinates: [24, 0] });
  });

  it("ignores non-selectable geometry and incomplete occurrence identities", () => {
    const malformed = feature("event", 0, 0, { slug: "show", title: "Repertory show" });
    const line = { ...place(0, 0, "line"), geometry: { type: "LineString" as const, coordinates: [[0, 0], [1, 1]] } };
    expect(sovereignTapChoices([malformed, line], origin, project, true)).toEqual([]);
  });
});

describe("downtown place groups", () => {
  it("still groups the street-scale camera used by a place deep link", () => {
    expect(PLACE_CLUSTER_OPTIONS.cluster).toBe(true);
    expect(PLACE_CLUSTER_OPTIONS.clusterMaxZoom).toBeGreaterThanOrEqual(Math.floor(15.2));
    expect(PLACE_CLUSTER_OPTIONS.clusterRadius).toBeGreaterThanOrEqual(44);
  });

  it("keeps a county preview short and never pulls back at street scale", () => {
    expect(clusterTapPlan(10, 13, 17.5, 220)).toEqual({ targetZoom: 13, leaves: 32, rows: 8 });
    expect(clusterTapPlan(16.7, 15, 17.5, 4).targetZoom).toBe(17.5);
    expect(clusterTapPlan(16.2, 17, 17.5, 120)).toEqual({ targetZoom: 17.5, leaves: 32, rows: 8 });
    expect(clusterTapPlan(16.2, 18, 17.5, 120)).toEqual({ targetZoom: 17.5, leaves: 120, rows: 120 });
    expect(clusterTapPlan(14, NaN, 17.5, 4).targetZoom).toBeGreaterThan(14);
  });

  it("offers every business sharing a final address, even past the usual preview limit", () => {
    expect(clusterTapPlan(17.5, 18, 17.5, 38)).toEqual({ targetZoom: 17.5, leaves: 38, rows: 38 });
  });
});
