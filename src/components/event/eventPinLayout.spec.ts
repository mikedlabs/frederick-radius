import { describe, expect, it } from "vitest";
import { MercatorCoordinate } from "maplibre-gl";
import { groupCamera, layoutEventPins, PIN_SPACING, type EventLocation } from "./eventPinLayout";

const block: EventLocation[] = Array.from({ length: 90 }, (_, i) => ({
  key: "door-" + i,
  pins: [{
    id: String(i), ordinal: i + 1, slug: "listing-" + i, title: "Performance " + i, category: "music",
    geom: { lng: -77.412 + (i % 10) * .00035, lat: 39.413 + Math.floor(i / 10) * .00032 },
  }],
}));

describe("Frederick event marker geometry", () => {
  it.each([0, 31, -63, 90])("keeps hit boxes apart across zooms and a %i degree rotation", bearing => {
    for (const zoom of [10, 13.8, 15.45, 16, 17.125, 19]) {
      const groups = layoutEventPins(block, zoom, "43", bearing);
      expect(groups.flatMap(g => g.locations.map(l => l.key)).sort()).toEqual(block.map(l => l.key).sort());
      expect(groups[0].anchor.key).toBe("door-43");
      const points = groups.map(group => MercatorCoordinate.fromLngLat(group.anchor.pins[0].geom));
      const angle = bearing * Math.PI / 180;
      let minimum = Infinity;
      for (const [i, p] of points.entries()) {
        for (const other of points.slice(i + 1)) {
          const x = (p.x - other.x) * 512 * 2 ** zoom;
          const y = (p.y - other.y) * 512 * 2 ** zoom;
          minimum = Math.min(minimum, Math.max(
            Math.abs(x * Math.cos(angle) + y * Math.sin(angle)),
            Math.abs(y * Math.cos(angle) - x * Math.sin(angle)),
          ));
        }
      }
      expect(minimum).toBeGreaterThanOrEqual(PIN_SPACING - .001);
    }
  });

  it.each([0, 31, 45, -63, 90])("keeps the whole rotated group inside a short phone map at %i degrees", bearing => {
    const initialZoom = 13;
    const [group] = layoutEventPins(block, initialZoom, "43", bearing);
    const { center, zoom, offset } = groupCamera(group, initialZoom, 288, 210, bearing);
    const origin = MercatorCoordinate.fromLngLat(center);
    const angle = bearing * Math.PI / 180;
    expect(zoom).toBeGreaterThan(initialZoom);
    expect(group.locations.length).toBeGreaterThan(1);
    for (const location of group.locations) {
      const point = MercatorCoordinate.fromLngLat(location.pins[0].geom);
      const dx = (point.x - origin.x) * 512 * 2 ** zoom;
      const dy = (point.y - origin.y) * 512 * 2 ** zoom;
      const x = 144 + offset[0] + dx * Math.cos(angle) + dy * Math.sin(angle);
      const y = 105 + offset[1] + dy * Math.cos(angle) - dx * Math.sin(angle);
      expect(x - 26).toBeGreaterThanOrEqual(0);
      expect(x + 26).toBeLessThanOrEqual(288 - 44);
      expect(y - 24).toBeGreaterThanOrEqual(0);
      expect(y + 24).toBeLessThanOrEqual(210 - 20);
    }
  });

  it("reaches each street address on a small phone and leaves the original order intact", () => {
    let zoom = 10;
    const original = block.map(item => item.key);
    for (let i = 0; i < 10; i++) {
      const group = layoutEventPins(block, zoom, null).find(g => g.locations.length > 1);
      if (!group) break;
      const camera = groupCamera(group, zoom, 288, 210);
      expect(camera.zoom).toBeGreaterThan(zoom);
      expect(camera.zoom).toBeLessThanOrEqual(19);
      zoom = camera.zoom;
    }
    expect(layoutEventPins(block, zoom, null)).toHaveLength(block.length);
    expect(block.map(item => item.key)).toEqual(original);
  });
});
