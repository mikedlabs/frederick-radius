import { describe, expect, it } from "vitest";
import TRANSIT from "@/data/transit.json";
import NETWORK from "@/data/transit-network.json";
import { fitView, labelLayout, LINES, viewTransform } from "./explorerModel";
import { pointAtArc } from "./routeGeometry";
import { currentTransitVehicles, type LiveVehiclesSnap } from "./useLiveVehicles";

const day = Date.UTC(2026, 9, 23, 18);
const current = day / 1000;
const vehicle = { vehicleId: "unit-10", lat: 39.41, lng: -77.41, routeId: "6154", timestamp: current };
const snap: LiveVehiclesSnap = {
  loaded: true, available: true, status: "ok", fetchedAt: day, feedTimestamp: current,
  predictionsAvailable: true, stale: false, vehicles: [vehicle],
};

describe("Transit route explorer", () => {
  it("preserves every published pattern and only actual route member stops", () => {
    expect(LINES.map(({ id }) => id)).toEqual(TRANSIT.routes.map(({ id }) => id));
    for (const line of LINES) {
      const ids = Object.entries(NETWORK.stopRoutes).filter(([, routes]) => routes.includes(line.id)).map(([id]) => id);
      expect(line.stops.map(({ id }) => id).sort()).toEqual(ids.sort());
      const patterns = NETWORK.shapeVariants[line.id as keyof typeof NETWORK.shapeVariants];
      expect(line.patterns.map(({ id }) => id)).toEqual(patterns.map(({ id }) => id));
      for (const { shape } of line.patterns) {
        expect(pointAtArc(shape, 0)).toMatchObject(shape.pts[0]);
        expect(pointAtArc(shape, shape.total)).toMatchObject(shape.pts.at(-1)!);
      }
    }
  });
  it.each([{ width: 288, height: 224 }, { width: 820, height: 512 }])("fits lines and separates hit targets at $width px", (frame) => {
    for (const line of [...LINES, undefined]) {
      const view = fitView(frame, line, true);
      const { pixel } = viewTransform(frame, view);
      const points = (line ? [line] : LINES).flatMap((item) => item.patterns.flatMap(({ shape }) => shape.pts.map(pixel)));
      expect(points.every(({ x, y }) => x >= 20 && y >= 20 && x <= frame.width - 20 && y <= frame.height - 20)).toBe(true);
    }
    const occupied = [{ x: frame.width / 2, y: frame.height / 2 }];
    const labels = labelLayout(frame, fitView(frame), occupied);
    expect(labels.length).toBeGreaterThan(1);
    for (const { point } of labels) {
      expect(occupied.every((p) => Math.abs(p.x - point.x) >= 60 || Math.abs(p.y - point.y) >= 44)).toBe(true);
      occupied.push(point);
    }
  });

  it("keeps positions independent of arrival availability and requires a dated fix or a dated feed", () => {
    expect(currentTransitVehicles({ ...snap, predictionsAvailable: false, status: "degraded" }, day)).toEqual([vehicle]);
    expect(currentTransitVehicles({ ...snap, feedTimestamp: undefined }, day)).toEqual([vehicle]);
    expect(currentTransitVehicles({ ...snap, feedTimestamp: undefined, vehicles: [{ ...vehicle, timestamp: undefined }] }, day)).toEqual([]);
    expect(currentTransitVehicles({ ...snap, vehicles: [{ ...vehicle, timestamp: undefined }] }, day)).toHaveLength(1);
  });
  it("refuses stale, unavailable, future and out-of-area fixes without affecting healthy reports", () => {
    for (const overrides of [{ stale: true }, { available: false }, { feedTimestamp: current - 41 }, { feedTimestamp: current + 41 }]) {
      expect(currentTransitVehicles({ ...snap, ...overrides }, day)).toEqual([]);
    }
    const mixed = [
      { ...vehicle, vehicleId: "old", timestamp: current - 41 },
      { ...vehicle, vehicleId: "wrong clock", timestamp: current + 41 },
      { ...vehicle, vehicleId: "wrong position", lat: 0 },
      vehicle,
    ];
    expect(currentTransitVehicles({ ...snap, vehicles: mixed }, day)).toEqual([vehicle]);
  });
});
