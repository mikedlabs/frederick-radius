import { describe, expect, it } from "vitest";
import { parkingChoices, parkingPlan, type Walking } from "./park-timing";

const target = Date.parse("2026-12-22T00:15:00Z");
const iso = (mins: number) => new Date(target - mins * 60000).toISOString();
const data: Walking = {
  garages: [{ slug: "court", direct: 6 }, { slug: "church", direct: 9 }],
  options: [60, 30].map(minutes => ({
    slug: "test", name: "Example", address: "", minutes, point: { lat: 39.41, lng: -77.41 },
    mealStartsAt: iso(minutes + 8), departBy: iso(8), arriveAt: iso(0),
    travel: { mode: "walk", minutes: 8, meters: 550 }, walks: { court: 8, church: 19 },
    hoursObservedAt: iso(400), hoursValidUntil: iso(-60), hoursSourceUrl: null,
  })),
};
describe("Park Once", () => {
  it("uses both walks and responds to the chosen garage", () => {
    const times = parkingChoices(target, target - 100 * 60000);
    expect(times.map(t => parkingPlan(data, "court", t, target)?.choice?.minutes)).toEqual([60, 30, undefined]);
    expect(parkingPlan(data, "church", times[0], target)?.choice?.minutes).toBe(30);
    expect(parkingPlan(data, "unknown", times[0], target)).toBeNull();
  });
  it("checks the exact last minute, rejects expired evidence and never replaces a walk with a drive", () => {
    const t = Date.parse(iso(76));
    expect(parkingPlan(data, "court", t, target)?.choice?.minutes).toBe(60);
    expect(parkingPlan(data, "court", t + 1, target)?.choice?.minutes).toBe(30);
    const mixed: Walking = { ...data, options: [{ ...data.options[0], hoursValidUntil: iso(9) },
      { ...data.options[1], travel: { ...data.options[1].travel, mode: "drive" } }] };
    expect(parkingPlan(mixed, "court", t, target)?.choice).toBeUndefined();
    expect(parkingChoices(target, target - 1000)).toEqual([target]);
  });
});
