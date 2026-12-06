import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { buildOsmHoursArtifact, refreshOsmHours } from "../scripts/refresh-osm-hours";

vi.mock("../src/lib/loaders/places", () => ({
  publicPlaces: () => [
    { slug: "fixture-place", name: "Fixture Books", geom: { lat: 39.42, lng: -77.4 } },
    { slug: "distant-place", name: "Fixture Books", geom: { lat: 39.52, lng: -77.4 } },
  ],
}));

const endpoint = "https://overpass-api.de/api/interpreter";
const second = "https://maps.mail.ru/osm/tools/overpass/api/interpreter";
const revision = "a".repeat(40);
const relativeOutput = "src/data/places-osm-hours.json";
const previous = '{"schema_version":1,"generated_at":"2026-11-02T10:00:00.000Z","places":[]}\n';
const elements = [{ type: "way", id: 3472, center: { lat: 39.42, lon: -77.4 }, tags: { name: "Fixture Books", opening_hours: "Mo-Sa 10:00-18:00" } }];
const original = Buffer.from(JSON.stringify({ elements }, null, 3) + "\r\n");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function reply(url: string, body: Buffer | string = original, status = 200) {
  return Object.defineProperty(new Response(typeof body === "string" ? body : new Uint8Array(body), { status }), "url", { value: url });
}

describe("scheduled Overpass original and offline matcher", () => {
  let root: string, checkout: string, directory: string, output: string;
  const fetch = vi.fn<typeof globalThis.fetch>();
  const index = () => JSON.parse(readFileSync(join(directory, "index.json"), "utf8"));

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "osm-original-test-"));
    checkout = join(root, "checkout");
    directory = join(root, "evidence");
    output = join(checkout, relativeOutput);
    mkdirSync(join(checkout, "src/data"), { recursive: true });
    writeFileSync(output, previous);
    vi.stubEnv("OSM_HOURS_REVIEW_EVIDENCE_DIR", directory);
    vi.stubEnv("GITHUB_SHA", revision);
    vi.stubEnv("GITHUB_RUN_ID", "12345");
    vi.stubEnv("GITHUB_RUN_ATTEMPT", "2");
    vi.stubGlobal("fetch", fetch.mockReset());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("binds the exact POST, response bytes, source clock, revision and proposal hash", async () => {
    fetch.mockResolvedValueOnce(reply(endpoint));
    await refreshOsmHours([], checkout);
    expect(fetch).toHaveBeenCalledTimes(1);
    const meta = index();
    expect(meta).toMatchObject({ source_revision: revision, source_run: "12345", source_attempt: "2",
      collection_complete: true, generated_outputs_bound: true, capture_failed: false, semantic_acceptance: false });
    const [record] = meta.records;
    const [, options] = fetch.mock.calls[0];
    expect(record).toMatchObject({ requested_url: endpoint, final_url: endpoint, method: "POST", status: 200,
      body_state: "captured", bytes: original.length, source_sha256: sha(original), request_context: {
        endpoint_number: 1, outcome: "complete_response", request_body: options?.body,
        query: new URLSearchParams(String(options?.body)).get("data"),
      } });
    const retained = readFileSync(join(directory, record.evidence_file));
    expect(retained.equals(original)).toBe(true);
    const inputBytes = readFileSync(join(directory, record.request_context.match_inputs_file));
    expect(record.request_context).toMatchObject({ match_inputs_sha256: sha(inputBytes), match_inputs_count: 2 });
    const places = JSON.parse(inputBytes.toString());
    const replay = buildOsmHoursArtifact(JSON.parse(retained.toString()).elements, record.observed_at, places);
    expect(buildOsmHoursArtifact(JSON.parse(retained.toString()).elements, record.observed_at, [places[1]]).artifact.places).toEqual([]);
    expect(replay.artifact.places.map(row => [row.slug, row.osm_type, row.osm_id])).toEqual([["fixture-place", "way", 3472]]);
    const replayBytes = Buffer.from(JSON.stringify(replay.artifact, null, 2) + "\n");
    expect(readFileSync(output).equals(replayBytes)).toBe(true);
    expect(meta.output_files).toEqual([{ path: relativeOutput, sha256: sha(replayBytes) }]);
    expect(meta.source_outcomes).toEqual([{ source_id: "frederick-opening-hours", status: "complete", observed_at: record.observed_at }]);
  });

  it("keeps ordinary mirror failover and distinguishes an invalid original from the usable response", async () => {
    fetch.mockResolvedValueOnce(reply(endpoint, "incomplete JSON")).mockResolvedValueOnce(reply(second));
    await refreshOsmHours([], checkout);
    expect(fetch.mock.calls.map(call => call[0])).toEqual([endpoint, second]);
    const [first, next] = index().records;
    expect(first.request_context.outcome).toBe("invalid_json");
    expect(readFileSync(join(directory, first.evidence_file), "utf8")).toBe("incomplete JSON");
    expect(next.request_context).toMatchObject({ endpoint_number: 2, outcome: "complete_response" });
  });

  it.each([
    ["missing final URL", () => reply("")],
    ["unexpected final path", () => reply(endpoint + "/other")],
    ["redirect", () => reply(endpoint, "", 302)],
    ["partial HTTP response", () => reply(endpoint, original, 206)],
    ["partial Overpass result", () => reply(endpoint, JSON.stringify({ elements, remark: "runtime error" }))],
    ["empty result", () => reply(endpoint, '{"elements":[]}')],
    ["oversized response", () => { const res = reply(endpoint); res.headers.set("content-length", "16000001"); return res; }],
  ] as const)("holds %s without another request or changing the existing clocks", async (_, response) => {
    fetch.mockResolvedValueOnce(response());
    await refreshOsmHours([], checkout);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readFileSync(output, "utf8")).toBe(previous);
    expect(index()).toMatchObject({ generated_outputs_bound: false, source_outcomes: [{ status: "failed" }] });
  });

  it("preserves existing output and writes a failed outcome after all real transport failures", async () => {
    fetch.mockRejectedValue(new Error("connection unavailable"));
    await refreshOsmHours([], checkout);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(readFileSync(output, "utf8")).toBe(previous);
    expect(index()).toMatchObject({ generated_outputs_bound: false, records: [], source_outcomes: [{ status: "failed" }] });
  });

  it("stops on local capture failure without requesting a mirror or replacing the prior output", async () => {
    fetch.mockImplementationOnce(async () => {
      writeFileSync(join(directory, "index.json.pending"), "existing evidence");
      return reply(endpoint);
    });
    await expect(refreshOsmHours([], checkout)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readFileSync(output, "utf8")).toBe(previous);
    expect(index().generated_outputs_bound).toBe(false);
  });

  it("requires the pinned run and attempt before requesting a response", async () => {
    vi.stubEnv("GITHUB_RUN_ATTEMPT", "");
    await expect(refreshOsmHours([], checkout)).rejects.toThrow(/run and attempt/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uploads a separate private artifact for seven days through the existing owner", () => {
    const workflow = parse(readFileSync(".github/workflows/data-steward.yml", "utf8"));
    const steps = workflow.jobs["official-hours"].steps;
    expect(steps.filter((s: { run?: string }) => s.run === "npm run refresh:osm-hours")).toHaveLength(1);
    const capture = steps.find((s: { run?: string }) => s.run === "npm run refresh:osm-hours");
    const upload = steps.find((s: { with?: { name?: string } }) => s.with?.name?.startsWith("osm-hours-review-evidence-"));
    expect(upload["if"]).toBe("${{ always() }}");
    expect(upload.with).toMatchObject({ name: "osm-hours-review-evidence-${{ github.run_id }}-${{ github.run_attempt }}",
      path: capture.env.OSM_HOURS_REVIEW_EVIDENCE_DIR, "retention-days": 7 });
    expect(workflow.jobs["official-hours-publish"].with.allowed_paths).not.toContain("review-evidence");
  });
});
