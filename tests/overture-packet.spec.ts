import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildOvertureReview } from "@/lib/overture/review";
import { validatePacket, validateReview } from "../scripts/overture/packet";

const raw = Buffer.from(JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature" }] }));
const receipt = {
  format: 1, release: "2026-12-16.0", rows: 1, observed: "2026-12-18T16:01:59Z",
  source: "s3://overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/*",
  bbox: [-77.7, 39.265, -77.13, 39.745], credit: "Data: Overture Maps Foundation",
  licenses: ["https://cdla.dev/permissive-2-0/", "https://www.apache.org/licenses/LICENSE-2.0"],
  attribution: "https://docs.overturemaps.org/attribution/",
  sha256: createHash("sha256").update(raw).digest("hex"), extractorSha256: "a".repeat(64),
};
const clock = Date.parse("2026-12-18T17:00:00Z");

describe("Overture review inputs", () => {
  it("checks the original bytes and the release before use", () => {
    expect(validatePacket(raw, receipt, clock)).toHaveLength(1);
    expect(() => validatePacket(Buffer.concat([raw, Buffer.from(" ")]), receipt, clock)).toThrow();
  });
  it.each([{ rows: 2 }, { observed: "2026-12-20" }, { release: "latest" }, { licenses: [] },
    { credit: "" }, { bbox: [] }, { source: "https://example.org" }, { extractorSha256: "missing" }])(
    "holds inputs with inconsistent evidence %j", patch => {
      expect(() => validatePacket(raw, { ...receipt, ...patch }, clock)).toThrow();
    });
});

describe("saved Overture reviews", () => {
  const geom = { lng: -77.6289, lat: 39.3143 };
  const catalog = [{ slug: "river-books", name: "River Books", address: "122 W Potomac St", city: "Brunswick", geom }];
  const features = [{
    type: "Feature", geometry: { type: "Point", coordinates: [geom.lng, geom.lat] },
    properties: {
      id: "sample", names: { primary: "River Books" }, sources: [{ dataset: "Fixture" }],
      confidence: 0.95, operating_status: "open", phones: ["3016001234"],
      addresses: [{ freeform: "122 W Potomac St", locality: "Brunswick" }],
    },
  }];
  const expected = {
    reviewOnly: true, receipt,
    identity: { version: "sha256:" + "a".repeat(64), catalogSha256: "one", overridesSha256: "two", knownPlacesSha256: "three" },
    ...buildOvertureReview({ features, catalog, overrides: {}, knownPlaces: catalog }),
  };
  const copy = (): typeof expected => JSON.parse(JSON.stringify(expected));

  it("permits an unrelated release only when all inputs and results still match", () => {
    const saved = copy();
    saved.identity.version = "sha256:" + "b".repeat(64);
    expect(validateReview(saved, expected)).toBe(saved.identity.version);
    saved.identity.knownPlacesSha256 = "other";
    expect(() => validateReview(saved, expected)).toThrow("differs from replay");
  });

  it("holds modified contact proposals, rows, counts and missing groups", () => {
    const changed = copy();
    changed.contacts[0].proposedOverride.patch["river-books"].phone = "301-600-9999";
    expect(() => validateReview(changed, expected)).toThrow("differs from replay");
    expect(() => validateReview({ ...copy(), counts: { contacts: 0 } }, expected)).toThrow("differs from replay");
    for (const group of ["contacts", "statusSignals", "geocodeSuspects", "netNew"]) {
      expect(() => validateReview({ ...copy(), [group]: [{ slug: "unknown" }] }, expected)).toThrow("differs from replay");
      expect(() => validateReview({ ...copy(), [group]: undefined }, expected)).toThrow("differs from replay");
    }
  });
});
