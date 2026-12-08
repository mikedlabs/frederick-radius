import { describe, expect, it } from "vitest";
import { MUNICIPALITIES } from "@/data/municipalities";
import { OUTING_STARTERS } from "./outing-starters";

describe("OUTING_STARTERS", () => {
  it("maps every starter preset to a valid scope, duration, and unique id", () => {
    const validAreas = new Set(["county", ...MUNICIPALITIES.map((m) => m.slug)]);
    const seen = new Set<string>();
    for (const starter of OUTING_STARTERS) {
      expect(seen.has(starter.id)).toBe(false);
      seen.add(starter.id);
      expect(validAreas.has(starter.area)).toBe(true);
      expect([2, 3, 4, 6]).toContain(starter.duration_hours);
      expect(starter.label.length).toBeGreaterThan(3);
      if (starter.budget !== undefined) {
        expect(["free", "value"]).toContain(starter.budget);
      }
    }
    expect(OUTING_STARTERS.length).toBe(9);
  });
});
