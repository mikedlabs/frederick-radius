import { describe, expect, it } from "vitest";
import { nearestDowntownGarageWalk } from "./parking-walk";

describe("nearestDowntownGarageWalk", () => {
  it("finds the closest City garage and backup for a downtown Market Street place", () => {
    // Near Carroll Creek / Market Street
    const result = nearestDowntownGarageWalk({
      slug: "cafe-nola",
      category: "restaurant",
      geom: { lng: -77.4104, lat: 39.4143 },
    });
    expect(result).not.toBeNull();
    expect(result!.primary.name).toBe("Carroll Creek Garage");
    expect(result!.primary.walkMinutes).toBeGreaterThanOrEqual(1);
    expect(result!.primary.walkMinutes).toBeLessThanOrEqual(6);
    expect(result!.backup).not.toBeNull();
    expect(result!.backup!.slug).not.toBe(result!.primary.slug);
  });

  it("returns null for places outside downtown Frederick", () => {
    const brunswick = nearestDowntownGarageWalk({
      slug: "beans-in-the-belfry-brunswick",
      category: "coffee",
      geom: { lng: -77.628, lat: 39.3134 },
    });
    expect(brunswick).toBeNull();
  });

  it("returns null for city garages and parking listings themselves", () => {
    const garage = nearestDowntownGarageWalk({
      slug: "carroll-creek-parking-garage-frederick",
      category: "parking",
      geom: { lng: -77.4096093, lat: 39.4134048 },
    });
    expect(garage).toBeNull();
  });

  it("returns null when coordinates are absent", () => {
    expect(nearestDowntownGarageWalk({ slug: "no-coords", category: "coffee", geom: null })).toBeNull();
  });
});
