import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNativeSourceReviewEvidence } from "../scripts/lib/native-source-review-evidence";
import { buildOsmHoursArtifact } from "../scripts/refresh-osm-hours";
import { reviewOsmExceptions } from "../scripts/review-osm-exceptions";

vi.mock("../src/lib/loaders/places", () => ({ publicPlaces: () => { throw new Error("Use pinned inputs only"); } }));

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const endpoint = "https://overpass-api.de/api/interpreter";
const query = '[out:json][timeout:45];nwr["opening_hours"](39.20,-77.70,39.75,-77.10);out center tags;';
const revision = "a".repeat(40);
const observed = "2025-12-23T12:00:00.000Z";
const output = "src/data/places-osm-hours.json";
const place = { slug: "fixture-place", name: "Fixture Books", address: "10 Test St", geom: { lat: 39.42, lng: -77.4 } };
const element = (raw: string, id = 3, name = place.name) => ({
  type: "way" as const, id, center: { lat: place.geom.lat, lon: place.geom.lng },
  tags: { name, opening_hours: raw },
});
const encode = (obj: unknown) => Buffer.from(JSON.stringify(obj, null, 2) + "\n");
const baseline = encode(buildOsmHoursArtifact([element("Mo-Su 09:00-17:00")], "2025-12-20T12:00:00.000Z", [place]).artifact);

let root: string;
function capture(elements: ReturnType<typeof element>[]) {
  const checkout = join(root, "work");
  const directory = join(root, "evidence");
  mkdirSync(join(checkout, "src/data"), { recursive: true });
  const sourceId = "frederick-opening-hours";
  const evidence = createNativeSourceReviewEvidence(directory, {
    publisher: "osm-hours", sourceRevision: revision, sourceRun: "123", sourceAttempt: "2",
    sources: [{ id: sourceId, selected: true, urls: [endpoint] }], maxResponses: 3,
    maxResponseBytes: 16_000_000, maxTotalBytes: 48_000_000, checkout, now: () => new Date(observed),
  });
  const inputs = encode([place]);
  writeFileSync(join(directory, "match-inputs.json"), inputs);
  const body = encode({ elements });
  evidence.capture(sourceId, {
    requestedUrl: endpoint, finalUrl: endpoint, method: "POST", status: 200, observedAt: observed, body,
    context: { outcome: "complete_response", endpoint_number: 1, query, request_body: "data=" + encodeURIComponent(query),
      match_inputs_file: "match-inputs.json", match_inputs_sha256: sha(inputs), match_inputs_count: 1 },
  });
  evidence.finish([{ sourceId, status: "complete", observedAt: observed }]);
  const proposal = buildOsmHoursArtifact(elements, observed, [place]).artifact;
  writeFileSync(join(checkout, output), encode(proposal));
  evidence.bindOutputs([output]);
  const index = join(directory, "index.json");
  const args = () => ["--evidence=" + directory, "--index-sha256=" + sha(readFileSync(index)),
    "--revision=" + revision, "--run=123", "--attempt=2"];
  return { directory, index, args, proposal };
}

describe("private review of captured OSM exception rules", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "America/New_York");
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No collection"); }));
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2025-12-24T00:00:00.000Z"));
    root = mkdtempSync(join(tmpdir(), "review-osm-exceptions-"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ["Mo-Su 09:00-17:00; PH off", "public_holiday", "interval_conflict"],
    ["May-Oct Mo-Su 09:00-17:00", "calendar", "interval_conflict"],
    ["sunrise-sunset", "daylight", "interval_conflict"],
    ["Mo-Su 09:00-17:00; SH off", "school_holiday", "unresolved_rule"],
    ["Mo-Su 09:00-17:00; Feb 15 off", "calendar", "no_difference_in_window"],
  ])("flags %s for review without making a weekly schedule", (raw, kind, reason) => {
    const { index, args, proposal } = capture([element(raw)]);
    const before = readFileSync(index);
    const review = reviewOsmExceptions(args(), baseline);
    expect(review).toMatchObject({
      semantic_acceptance: false, observed_at: observed, window_end: "2025-12-30T12:00:00.000Z",
      findings: [{ slug: place.slug, object: "way/3", kinds: [kind], reason, baseline_observed_at: "2025-12-20T12:00:00.000Z" }],
    });
    expect(proposal.places).toEqual([]);
    expect(readFileSync(index)).toEqual(before);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses local daylight rather than a generic 6 am to 6 pm interval", () => {
    const { args } = capture([element("sunrise-sunset")]);
    const generic = encode(buildOsmHoursArtifact([element("Mo-Su 06:00-18:00")], "2025-12-20T12:00:00.000Z", [place]).artifact);
    expect(reviewOsmExceptions(args(), generic).findings[0].reason).toBe("interval_conflict");
  });

  it("flags a weekly change as a conflict", () => {
    const item = element("Mo-Su 08:00-17:00");
    const { args } = capture([item]);
    expect(reviewOsmExceptions(args(), baseline).findings[0].reason).toBe("interval_conflict");
  });

  it.each(["brand", "short_name", "alt_name", "official_name"])("uses the collector's %s fallback for an unnamed feature", field => {
    const item = element("Mo-Su 09:00-17:00; PH off", 3, "  ");
    Object.assign(item.tags, { [field]: "  Fixture Books  ", "addr:housenumber": "10", "addr:street": "Test Street" });
    const { args } = capture([item]);
    expect(reviewOsmExceptions(args(), baseline).findings[0]).toMatchObject({ slug: place.slug, reason: "interval_conflict" });
  });

  it("does not override a changed primary name with a matching brand", () => {
    const item = element("sunrise-sunset", 3, "Other shop");
    Object.assign(item.tags, { brand: place.name });
    const { args } = capture([item]);
    expect(reviewOsmExceptions(args(), baseline).findings).toEqual([{ object: "way/3", reason: "check_identity" }]);
  });

  it.each(["Different Street", "North Test St", "Test Lane", "Test"])("holds a mismatched or incomplete street %s even at the same number", street => {
    const item = element("sunrise-sunset");
    Object.assign(item.tags, { "addr:housenumber": "10", "addr:street": street });
    const { args } = capture([item]);
    expect(reviewOsmExceptions(args(), baseline).findings).toEqual([{ object: "way/3", reason: "check_identity" }]);
  });

  it("refuses to interpret a changed house number", () => {
    const item = element("sunrise-sunset");
    Object.assign(item.tags, { "addr:housenumber": "999" });
    const { args } = capture([item]);
    expect(reviewOsmExceptions(args(), baseline).findings).toEqual([{ object: "way/3", reason: "check_identity" }]);
  });

  it("holds guessed windows, renamed businesses, and unbound objects", () => {
    const { args } = capture([element("Mo-Su 10:00+"), element("sunrise-sunset", 55)]);
    const result = reviewOsmExceptions(args(), baseline);
    expect(result.findings[0].reason).toBe("unresolved_rule");
    expect(result.unbound_sample).toEqual([{ object: "way/55", kinds: ["daylight"], reason: "needs_binding" }]);
    const changed = JSON.parse(baseline.toString());
    changed.places[0].osm_name = "A previous tenant";
    expect(reviewOsmExceptions(args(), encode(changed)).findings).toEqual([{ object: "way/3", reason: "check_identity" }]);
    changed.places.push({ ...changed.places[0], slug: "other" });
    expect(reviewOsmExceptions(args(), encode(changed)).findings).toEqual([{ object: "way/3", reason: "ambiguous_binding" }]);
  });

  it("limits Maryland interpretation to in-area objects without attaching names or schedules", () => {
    const distant = element("PH off", 62);
    distant.center.lat = 39.74;
    const { args } = capture([element("SH off", 61), distant]);
    const report = reviewOsmExceptions(args(), baseline);
    expect(report.unbound_reasons).toEqual({ unresolved_rule: 1, outside_or_missing_geometry: 1 });
    expect(report.findings).toEqual([]);
  });

  it("requires the bound proposal, exact run, index, original body and matching inputs", () => {
    const { args, index, directory } = capture([element("sunrise-sunset")]);
    const original = readFileSync(index), pinned = args();
    expect(() => reviewOsmExceptions([...pinned, "--apply"], baseline)).toThrow();
    expect(() => reviewOsmExceptions([...pinned, "--attempt=2"], baseline)).toThrow(/Duplicate/);
    expect(() => reviewOsmExceptions(pinned.map(a => a.replace("--run=123", "--run=321")), baseline)).toThrow();
    const edited = JSON.parse(original.toString());
    edited.output_files[0].sha256 = "0".repeat(64);
    writeFileSync(index, encode(edited));
    expect(() => reviewOsmExceptions(pinned, baseline)).toThrow(/digest/);
    expect(() => reviewOsmExceptions(args(), baseline)).toThrow(/replay/);
    writeFileSync(index, original);
    const inputs = join(directory, "match-inputs.json");
    writeFileSync(inputs, "[]");
    expect(() => reviewOsmExceptions(pinned, baseline)).toThrow(/digest/);
    writeFileSync(inputs, encode([place]));
    writeFileSync(join(directory, edited.records[0].evidence_file), "{}");
    expect(() => reviewOsmExceptions(pinned, baseline)).toThrow(/digest/);
  });
});
