import { describe, expect, it, vi } from "vitest";
import { brunchSpots } from "./brunch";

vi.mock("@/data/business-status.json", () => ({
  default: {
    overrides: {
      "hootch-and-banter-frederick": {
        place_id: "ChIJ8c9uPVrayYkRRqdoS3xKoEw",
        is_operational: "closed_temporarily",
        refreshed_at: "2026-12-01T12:00:00Z",
      },
      "dutchs-daughter-frederick": {
        place_id: "ChIJqWdysLvbyYkRB5YyVLiNarc",
        is_operational: "closed_permanently",
        refreshed_at: "2026-12-01T12:00:00Z",
      },
    },
  },
}));

describe("brunch guide discovery", () => {
  it("honors catalog closures and retains independently sourced, unlinked spots", () => {
    const spots = brunchSpots(new Date("2026-12-06T17:00:00Z"));
    expect(spots.some((s) => s.slug === "hootch-and-banter-frederick")).toBe(false);
    expect(spots.some((s) => s.slug === "dutchs-daughter-frederick")).toBe(false);
    expect(spots.some((s) => s.slug === "7th-sister")).toBe(true);
    expect(spots.some((s) => !s.slug && s.name === "Mariachi Restaurant")).toBe(true);
  });
});
