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

    const byId = new Map(OUTING_STARTERS.map((starter) => [starter.id, starter]));
    expect(byId.get("budget-friendly")?.budget).toBe("value");
    expect(byId.get("local-favorites")?.local_only).toBe(true);
    expect(byId.get("walkable-date-night")?.max_distance_m).toBe(1_200);
    expect(byId.get("solo-lunch")?.max_distance_m).toBe(1_200);
    expect(byId.get("sunset-creek-walk")).toMatchObject({
      vibe: "outdoors",
      startMode: "evening",
      max_distance_m: 1_600,
    });
  });
});
