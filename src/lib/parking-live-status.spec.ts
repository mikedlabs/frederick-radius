import { describe, expect, it } from "vitest";
import { liveParkingFreeStatus } from "./parking-visit";

describe("liveParkingFreeStatus", () => {
  it("reports Thanksgiving weekend free across garages and street", () => {
    const status = liveParkingFreeStatus(new Date("2026-11-29T18:00:00.000Z")); // Sun Nov 29, 1 PM EST
    expect(status.isFreeNow).toBe(true);
    expect(status.headline).toContain("Free right now");
  });

  it("reports December holiday weekend Saturday afternoon free in City garages", () => {
    const status = liveParkingFreeStatus(new Date("2026-12-05T19:00:00.000Z")); // Sat Dec 5, 2 PM EST
    expect(status.isFreeNow).toBe(true);
    expect(status.headline).toContain("City garages");
  });

  it("reports next free Saturday window on a December weekday afternoon", () => {
    const status = liveParkingFreeStatus(new Date("2026-12-02T19:00:00.000Z")); // Wed Dec 2, 2 PM EST
    expect(status.isFreeNow).toBe(false);
    expect(status.headline).toContain("Saturday at 8 AM");
  });

  it("reports ordinary Sunday morning free in City garages", () => {
    const status = liveParkingFreeStatus(new Date("2026-06-14T15:00:00.000Z")); // Sun Jun 14, 11 AM EDT
    expect(status.isFreeNow).toBe(true);
    expect(status.headline).toContain("City garages");
  });
});
