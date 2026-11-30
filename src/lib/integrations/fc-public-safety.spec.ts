import { describe, expect, it } from "vitest";
import {
  normalizeCitySnowSummary,
  normalizeCountyShelters,
} from "./fc-public-safety";

describe("Frederick County emergency shelters & City snow summary", () => {
  it("normalizes and dedupes County emergency shelter records", () => {
    const shelters = normalizeCountyShelters({
      features: [
        {
          attributes: {
            OBJECTID: 2,
            NAME: "Walkersville High School",
            ADDRESS: "81 W Frederick St",
            CITY: "Walkersville, MD",
            ZIP_CODE: "21793",
            GENERATOR: "Y",
            KITCHEN: "Y",
            ARC: "Y",
          },
        },
        {
          attributes: {
            OBJECTID: 1,
            NAME: "Liberty Elementary",
            ADDRESS: "11820 Liberty Road",
            CITY: "Libertytown, MD",
            ZIP_CODE: "21762",
            GENERATOR: "Y",
            KITCHEN: "N",
            ARC: "N",
          },
        },
        {
          attributes: {
            OBJECTID: 3,
            NAME: "Liberty Elementary",
            ADDRESS: "11820 Liberty Road",
          },
        },
      ],
    });

    expect(shelters).toHaveLength(2);
    expect(shelters[0]).toMatchObject({
      name: "Liberty Elementary",
      hasGenerator: true,
      hasKitchen: false,
      redCrossDesignated: false,
    });
    expect(shelters[1]).toMatchObject({
      name: "Walkersville High School",
      hasGenerator: true,
      hasKitchen: true,
      redCrossDesignated: true,
    });
  });

  it("summarizes City SnowRemoval grouped status counts cleanly", () => {
    const summary = normalizeCitySnowSummary({
      features: [
        { attributes: { Status: "Plowed", segment_count: 180, latest_updated: Date.now() - 3600_000 } },
        { attributes: { Status: "In Progress", segment_count: 42, latest_updated: Date.now() - 600_000 } },
      ],
    });

    expect(summary.available).toBe(true);
    expect(summary.totalSegments).toBe(222);
    expect(summary.byStatus).toEqual({ Plowed: 180, "In Progress": 42 });
    expect(summary.activeOperation).toBe(true);
  });
});
