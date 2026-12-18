import { describe, expect, it } from "vitest";
import { outingSelection, readOutingSelection, resolveOutingSelection } from "./outing-selection";
import type { OutingStopOption, SwappableOutingCatalog } from "./swappable-outings";

const stop: OutingStopOption = {
  slug: "cafe", name: "Current name", category: "restaurant", categoryLabel: "Restaurant",
  family: "food", municipality: "frederick", townName: "Frederick",
};
const opt = { ...stop, slug: "dinner" };
const preset = { id: "outing", stops: [stop], municipality: "frederick", townName: "Frederick",
  title: "Dinner", subtitle: "A night out", durationLabel: "2 hours" };
const catalog: SwappableOutingCatalog = { outings: [preset], alternativesByKey: { "county:food": [opt] } };

describe("Today outing choices", () => {
  it("uses only a legacy identity and ignores a stored status or title", () => {
    const saved = readOutingSelection(JSON.stringify({ outingId: preset.id,
      stops: [{ ...opt, name: "Old cafe", openNow: true }] }));
    expect(saved).toEqual({ outingId: "outing", slugs: ["dinner"] });
    expect(resolveOutingSelection(saved, catalog)?.stops?.[0]).toBe(opt);
  });
  it("saves identities only and restores the default guide when nothing changed", () => {
    const saved = outingSelection(preset.id, [stop]);
    expect(Object.keys(saved)).toEqual(["outingId", "slugs"]);
    expect(resolveOutingSelection(readOutingSelection(JSON.stringify(saved)), catalog))
      .toEqual({ outing: preset, stops: null });
  });
  it("never invents a replacement if a stop, family or route disappears", () => {
    const saved = outingSelection(preset.id, [opt]);
    expect(resolveOutingSelection(saved, { ...catalog, alternativesByKey: {} })).toBeNull();
    expect(resolveOutingSelection(saved, { ...catalog, outings: [] })).toBeNull();
    expect(resolveOutingSelection({ ...saved, slugs: ["missing", "cafe"] }, catalog)).toBeNull();
    expect(resolveOutingSelection({ ...saved, slugs: ["../admin"] }, catalog)).toBeNull();
  });
  it("refuses malformed, duplicate and empty local records", () => {
    for (const raw of [null, "{", "null", '{"outingId":"outing","stops":[null]}',
      '{"outingId":"outing","slugs":[]}', '{"outingId":"outing","slugs":["a","a"]}']) {
      expect(readOutingSelection(raw)).toBeNull();
    }
  });
});
