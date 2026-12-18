import { describe, expect, it } from "vitest";
import { patchRecord } from "@/lib/overrides";
import { buildOvertureReview } from "./review";

const geom = { lng: -77.6289, lat: 39.3143 };
const place = {
  slug: "river-books", name: "River Books", address: "122 W Potomac St", city: "Brunswick",
  state: "MD", postal_code: "21716", geom, is_operational: "operational",
};
const address = {
  freeform: "122 West Potomac Street", locality: "Brunswick", postcode: "21716-0001",
  country: "US", region: "US-MD",
};
const sources = [{
  dataset: "Example", property: "/phones", record_id: "original", version: 2,
  update_time: "2026-01-17T14:45:00Z", license: "source-specific",
}];

function feature(props: Record<string, unknown> = {}, point = geom) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [point.lng, point.lat] },
    properties: {
      id: "gers-1", version: 3, names: { primary: "River Books LLC" }, taxonomy: { primary: "book_store" },
      addresses: [address], confidence: 0.93, operating_status: "open", sources,
      websites: ["https://riverbooks.example/"], phones: ["+13016001234"], ...props,
    },
  };
}

function review(features: unknown[], catalog: unknown[] = [place], overrides: unknown = {}) {
  return buildOvertureReview({ features, catalog, overrides, knownPlaces: [] });
}

describe("offline Overture signals", () => {
  it("proposes missing contacts only and retains the exact record and source clocks", () => {
    const source = feature({ hours: "Never copy", observed_at: "2026-12-16T09:01:02Z" });
    const overrides = { patch: { [place.slug]: { category: "shopping" } } };
    const result = review([null, source], [place], overrides);
    expect(result.counts).toMatchObject({ features: 2, invalid: 1, matched: 1, contacts: 1 });
    const candidate = result.contacts[0];
    const fields = { website: "https://riverbooks.example/", phone: "301-600-1234" };
    expect(candidate).toMatchObject({
      featureIndex: 1, gersId: "gers-1", slug: place.slug, name: place.name, address: place.address,
      operatingStatus: "open", confidence: 0.93, distanceM: 0, version: 3,
      overtureName: "River Books LLC", overtureAddress: address.freeform,
      observedAt: "2026-12-16T09:01:02Z", sources,
    });
    expect(candidate.proposedOverride).toEqual({ patch: { [place.slug]: fields } });
    expect(patchRecord(place, candidate.proposedOverride.patch)).toEqual({ ...place, ...fields });
    expect(overrides.patch[place.slug]).toEqual({ category: "shopping" });
    expect(place).not.toHaveProperty("phone");
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("never replaces a public contact, an explicit blank or an existing human field", () => {
    const p = { ...place, phone: "(301) 600-1234" };
    expect(review([feature()], [p]).contacts[0].proposedOverride.patch[place.slug])
      .toEqual({ website: "https://riverbooks.example/" });
    for (const website of ["", "https://another.example"]) {
      expect(review([feature()], [p], { patch: { [p.slug]: { website } } }).contacts).toEqual([]);
    }
    expect(review([feature()], [{ ...place, phone: "301-600-9999" }]).contacts).toEqual([]);
    expect(review([feature()], [{ ...place, website: "https://other.example/" }]).contacts).toEqual([]);
    expect(review([feature({ phones: ["3016001234", "3016001235"] })]).contacts).toEqual([]);
  });

  it.each([
    { remove: [place.slug] }, { fold: { [place.slug]: "another-shop" } }, { keepApart: [place.slug] },
    { patch: { [place.slug]: { clearEnrichment: true } } },
    { patch: { [place.slug]: { address: "9 E Main St" } } },
  ])("respects protected overrides %j", overrides => {
    expect(review([feature()], [place], overrides).contacts).toEqual([]);
  });

  it.each([
    "javascript:alert(1)", "https://user:password@riverbooks.example", "https://127.0.0.1",
    "http://[::1]/", "https://localhost", "https://directory.local", "https://goo.gl/short",
    "https://www.yelp.com/biz/store", "https://site.example/redirect?url=elsewhere",
  ])("holds unsafe or directory destinations %s", website => {
    expect(review([feature({ websites: [website], phones: [] })]).contacts).toEqual([]);
  });

  it.each(["911", "0000000000", "301555", "3016001234 ext 1", "+441492654321", "301-911-1234"])(
    "holds non-dialable or ambiguous numbers %s", number => {
      expect(review([feature({ websites: [], phones: [number] })]).contacts).toEqual([]);
    },
  );

  it.each([
    { freeform: "122 East Potomac St" }, { freeform: "122A W Potomac St" },
    { freeform: "122 W Potomac St #2" }, { freeform: "123 W Potomac St" },
    { locality: "Frederick" }, { postcode: "21701" }, { region: "US-VA" },
    { freeform: "PO Box 122" }, { freeform: "122 W Potomac St, Richmond VA" },
  ])("never transfers a claim across branch or address conflicts %j", change => {
    const result = review([feature({ addresses: [{ ...address, ...change }] })]);
    expect(result.counts.matched).toBe(0);
    expect(result.netNew).toEqual([]);
  });

  it("holds ambiguous identities in either direction, including conflicting GERS records", () => {
    const other = feature({ id: "gers-2", operating_status: "permanently_closed" });
    const multiple = review([feature(), other]);
    expect(multiple.counts).toMatchObject({ ambiguous: 1, contacts: 0, statusSignals: 0 });
    expect(review([feature()], [place, { ...place, slug: "book-branch" }]).counts.ambiguous).toBe(1);
    const duplicate = review([feature(), feature({ names: { primary: "Other shop" } })]);
    expect(duplicate.counts).toMatchObject({ duplicateIds: 1, contacts: 0, netNew: 0 });
  });

  it.each(["permanently_closed", "temporarily_closed"])(
    "routes a %s signal to fresh independent review even at zero confidence", operating_status => {
      const queue = review([feature({ operating_status, confidence: 0 })]);
      expect(queue.contacts).toEqual([]);
      expect(queue.statusSignals[0]).toMatchObject({
        operatingStatus: operating_status, sources, catalogStatus: "operational",
        requiresIndependentConfirmation: true, confidence: 0, slug: place.slug, gersId: "gers-1",
      });
      expect(queue.statusSignals[0]).not.toHaveProperty("proposedOverride");
      expect(queue.netNew).toEqual([]);
    },
  );

  it("never treats a provider opening as clearing a catalog hold", () => {
    const result = review([feature()], [{ ...place, is_operational: "needs_verification" }]);
    expect(result.contacts).toEqual([]);
    expect(result.statusSignals[0]).toMatchObject({ requiresIndependentConfirmation: true });
    for (const props of [{ confidence: 0.89 }, { operating_status: null }]) {
      expect(review([feature(props)]).contacts).toEqual([]);
    }
  });

  it("separates displaced points from matches, new places and actual corrections", () => {
    const result = review([feature({}, { ...geom, lat: geom.lat + 0.003 })]);
    expect(result.counts).toMatchObject({ contacts: 0, statusSignals: 0, geocodeSuspects: 1, netNew: 0 });
    expect(result.geocodeSuspects[0].distanceM).toBeGreaterThan(250);
    expect(result.geocodeSuspects[0]).not.toHaveProperty("proposedOverride");
    const uncertain = review([feature({}, { ...geom, lat: geom.lat + 0.0015 })]);
    expect(uncertain.counts).toMatchObject({ matched: 0, geocodeSuspects: 0, contacts: 0 });
  });

  it("rejects malformed or missing provenance and refuses a partial catalog or malformed policy", () => {
    const bad = [
      feature({ id: "" }), feature({ sources: [] }), feature({ confidence: NaN }),
      feature({ sources: [{ dataset: "Example", bad: 1n }] }), feature({ confidence: "1" }),
      { ...feature(), geometry: { type: "LineString", coordinates: [geom.lng, geom.lat] } },
    ];
    expect(review(bad).counts).toMatchObject({ invalid: bad.length, contacts: 0 });
    expect(() => review([], [place, place])).toThrow("Duplicate catalog slug");
    expect(() => review([], [place], { patch: null })).toThrow();
    expect(() => review(Array(50_001))).toThrow("bounded county extract");
  });

  it("permits the reviewed Mount Airy footprint for existing places only", () => {
    const point = { lng: -77.148, lat: 39.376 };
    const local = { freeform: "12 S Main St", locality: "Mount Airy", postcode: "21771", region: "MD" };
    const entry = feature({ addresses: [local] }, point);
    const here = { ...place, geom: point, address: local.freeform, city: local.locality, postal_code: local.postcode };
    expect(review([entry], [here]).contacts).toHaveLength(1);
    expect(review([entry], []).netNew).toEqual([]);
  });

  it("keeps only high-confidence, in-county discoveries with a useful category and no curated twin", () => {
    const features = [
      feature({ id: "attic", taxonomy: null, basic_category: "book_store", confidence: 0.90 }),
      feature({ id: "copy", confidence: 0.90 }),
      feature({ id: "agents", names: { primary: "Brokers" }, taxonomy: { primary: "real_estate_agent" } }),
      feature({ id: "old", names: { primary: "Past shop" }, operating_status: "permanently_closed" }),
      feature({ id: "weak", names: { primary: "Weak shop" }, confidence: 0.899 }),
      feature({ id: "outside" }, { lng: -77.5728, lat: 39.6556 }),
    ];
    const result = review(features, []);
    expect(result.netNew.map(n => n.gersId)).toEqual(["attic"]);
    expect(result.netNew[0]).not.toHaveProperty("proposedOverride");
    expect(review(features, [{ ...place, name: "River Books and Gifts" }]).netNew).toEqual([]);
  });

  it("excludes closed, removed, folded and renamed identities without promoting them to edit targets", () => {
    const known = { ...place, is_operational: "closed_permanently" };
    const names = ["River Books", "River Books and Gifts", "Quarry Editions", "Quarry Editions and Gifts", "Garden Baking"];
    const features = names.map((primary, i) => feature({ id: "store-" + i, names: { primary } }));
    for (const hold of [{}, { remove: [place.slug] }, { fold: { [place.slug]: "other" } }]) {
      const overrides = { ...hold, patch: { [place.slug]: { name: "Quarry Editions" } } };
      const queue = buildOvertureReview({ features, catalog: [], overrides, knownPlaces: [known] });
      expect(queue.netNew.map(item => item.overtureName)).toEqual(["Garden Baking"]);
      expect(queue.counts).toMatchObject({ matched: 0, contacts: 0, statusSignals: 0, geocodeSuspects: 0 });
    }
    const publicQueue = buildOvertureReview({ features: [feature()], catalog: [place], overrides: {}, knownPlaces: [place] });
    expect(publicQueue.contacts).toHaveLength(1);
  });

  it("caps only the discovery list per category and reports pre-cap totals", () => {
    const rows = Array.from({ length: 18 }, (_, i) => feature({ id: "shop-" + i, names: { primary: "Books " + i } }));
    expect(review(rows, []).counts).toMatchObject({ netNew: 18, netNewShown: 15 });
  });
});
