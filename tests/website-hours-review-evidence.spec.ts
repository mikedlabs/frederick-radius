import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import WEBSITE from "@/data/places-website-hours.json";
import * as places from "@/lib/loaders/places";
import { websiteHoursForPlace, type WebsiteHoursRecord } from "@/lib/website-hours";
import { createWebsiteHoursEvidence, sha256, type WebsitePage } from "../scripts/lib/website-hours-review-evidence";
import * as evidence from "../scripts/lib/website-hours-review-evidence";
import { refreshWebsiteHours } from "../scripts/refresh-website-hours";

const prior = WEBSITE.places.find(p => p.slug === "roasthouse-pub-frederick")!;
const place = places.publicPlaceBySlug(prior.slug)!;
const website = place.website!;
const observedAt = "2026-12-30T12:00:00.000Z";
const pageHtml = Buffer.from('\uFEFF<script type="application/ld+json">' + JSON.stringify({
  "@context": "https://schema.org", "@type": "Restaurant", name: place.name,
  telephone: place.phone, openingHours: ["Mo-Su 12:00-21:00"],
}) + '</script>');

const folders: string[] = [];
function archive() {
  const parent = mkdtempSync(join(tmpdir(), "website-hours-"));
  folders.push(parent);
  const dir = join(parent, "archive");
  vi.stubEnv("WEBSITE_HOURS_REVIEW_EVIDENCE_DIR", dir);
  vi.stubEnv("GITHUB_SHA", "a".repeat(40));
  vi.stubEnv("GITHUB_RUN_ID", "123");
  vi.stubEnv("GITHUB_RUN_ATTEMPT", "2");
  return dir;
}
function response(body: BodyInit | null, url: string, status = 200, redirected = false) {
  const res = new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "set-cookie": "private-cookie" } });
  Object.defineProperties(res, { url: { value: url }, redirected: { value: redirected } });
  return res;
}
function index(dir: string) {
  const raw = readFileSync(join(dir, "index.json"));
  expect(readFileSync(join(dir, "index.sha256"), "utf8")).toBe(sha256(raw) + "  index.json\n");
  return JSON.parse(raw.toString());
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("scheduled website evidence", () => {
  it("keeps every prior record and clock when a previously matched website fails or is outside the roster", async () => {
    const dir = archive();
    vi.spyOn(places, "publicPlaces").mockReturnValue([place]);
    const fetch = vi.fn().mockRejectedValue(new Error("transport failure"));
    vi.stubGlobal("fetch", fetch);
    const output = await refreshWebsiteHours(["--dry-run"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(output.places).toEqual([...WEBSITE.places].sort((a, b) => a.slug.localeCompare(b.slug)));
    expect(websiteHoursForPlace(place, output, new Date(prior.expires_at))).toEqual({ enrolled: false });
    const i = index(dir);
    expect(i.skipped_previous_slugs).toHaveLength(WEBSITE.places.length - 1);
    expect(i.records).toMatchObject([{ outcome: "fetch_failed", response_url: null, observed_at: null, evidence_file: null }]);
  });

  it("pins the one matched subpage, its actual redirect and the candidate output to the same bytes", async () => {
    const dir = archive();
    const destination = new URL("/visit-us", website).href;
    vi.spyOn(places, "publicPlaces").mockReturnValue([place]);
    const fetch = vi.fn()
      .mockResolvedValueOnce(response('<a href="/hours">Hours</a>', website))
      .mockResolvedValueOnce(response(pageHtml, destination, 200, true));
    vi.stubGlobal("fetch", fetch);
    const output = await refreshWebsiteHours(["--dry-run"]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([website, new URL("/hours", website).href]);
    const i = index(dir);
    expect(i).toMatchObject({
      source_revision: "a".repeat(40), source_run: "123", source_attempt: "2", collection_complete: true,
      semantic_acceptance: false, proposed_output_sha256: sha256(JSON.stringify(output, null, 2) + "\n"),
      previous_sha256: sha256(readFileSync("src/data/places-website-hours.json")),
      requests_sha256: sha256(readFileSync(join(dir, "requests.jsonl"))),
    });
    expect(i.records[0]).toMatchObject({ outcome: "no_match", evidence_file: null, requested_url: website });
    const recorded = i.records[1];
    expect(recorded).toMatchObject({
      outcome: "captured", identity: { slug: place.slug }, requested_url: new URL("/hours", website).href,
      response_url: destination, redirected: true, http_status: 200, source_sha256: sha256(pageHtml), bytes: pageHtml.length,
    });
    expect(gunzipSync(readFileSync(join(dir, recorded.evidence_file)))).toEqual(pageHtml);
    const expected = output.places.find(p => p.slug === place.slug);
    expect(recorded.candidate).toEqual(expected);
    expect(expected?.observed_at).toBe(recorded.observed_at);
    expect(expected?.source_sha256).toBe(sha256(pageHtml));
    expect(JSON.stringify(i)).not.toContain("private-cookie");
    await expect(refreshWebsiteHours(["--dry-run"])).rejects.toThrow(/EEXIST/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["http_error", () => response(null, website, 403)],
    ["missing_response_url", () => response(pageHtml, "")],
    ["withheld_url", () => response(pageHtml, website + "?token=private-secret", 200, true)],
    ["unsupported_content_type", () => Object.defineProperty(new Response("Not HTML"), "url", { value: website })],
    ["missing_body", () => response(null, website)],
    ["invalid_utf8", () => response(new Uint8Array([0xff, 0xfe]), website)],
    ["response_over_limit", () => response(new Uint8Array(3_145_729), website)],
    ["no_match", () => response("No weekly hours", website)],
  ] as const)("records %s and preserves the complete prior row", async (kind, makeResponse) => {
    const dir = archive();
    vi.spyOn(places, "publicPlaces").mockReturnValue([place]);
    const fetch = vi.fn().mockResolvedValue(makeResponse());
    vi.stubGlobal("fetch", fetch);
    const output = await refreshWebsiteHours(["--dry-run"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(output.places.find(p => p.slug === place.slug)).toEqual(prior);
    const i = index(dir);
    expect(i.records).toMatchObject([{ outcome: kind, evidence_file: null, candidate: null }]);
    expect(JSON.stringify([i, output])).not.toContain("private-secret");
  });

  it("reserves separate, bounded compressed storage for existing and new sources", () => {
    const dir = archive();
    const e = createWebsiteHoursEvidence(dir, Buffer.from("prior"), { existing: 0, new: 2048 });
    const candidate = { ...prior, observed_at: observedAt, source_sha256: sha256(pageHtml), source_url: website } as WebsiteHoursRecord;
    const page: WebsitePage = { outcome: "html", body: { url: website, observedAt, html: pageHtml.toString(), raw: pageHtml },
      meta: { requested_url: website, response_url: website, redirected: false, http_status: 200, content_type: "text/html",
        observed_at: observedAt, attempted_at: observedAt, bytes: pageHtml.length, source_sha256: sha256(pageHtml) } };
    expect(e.record(place, page, candidate, true)).toBe(false);
    const other = { ...place, slug: "other-location" };
    expect(e.record(other, page, { ...candidate, slug: other.slug }, false)).toBe(true);
    e.finish("output", []);
    const i = index(dir);
    expect(i.records.map((r: { outcome: string }) => r.outcome)).toEqual(["retention_limit", "captured"]);
    expect(i.bytes_retained.existing).toBe(0);
    expect(i.bytes_retained.new).toBeLessThanOrEqual(2048);
  });

  it("retains the earlier expiring record first when the compressed budget holds only one", async () => {
    const dir = archive();
    const second = places.publicPlaceBySlug("roggenart-european-bakery-bistro-cafe-frederick")!;
    const htmlFor = (name: string, phone: string | undefined) => '<script type="application/ld+json">' +
      JSON.stringify({ "@context": "https://schema.org", "@type": "Restaurant", name, telephone: phone, openingHours: "Mo-Su 10:00-21:00" }) + "</script>";
    const htmls = new Map([place, second].map(p => [p.website!, htmlFor(p.name, p.phone)]));
    const bytes = Math.max(...[...htmls.values()].map(x => gzipSync(x, { level: 3 }).length));
    const originalWriter = evidence.createWebsiteHoursEvidence;
    vi.spyOn(evidence, "createWebsiteHoursEvidence").mockImplementation((root, input) => originalWriter(root, input, { existing: bytes, new: 0 }));
    vi.spyOn(places, "publicPlaces").mockReturnValue([place, second]);
    const fetch = vi.fn(async (url: string) => response(htmls.get(url)!, url));
    vi.stubGlobal("fetch", fetch);
    const output = await refreshWebsiteHours(["--dry-run"]);
    expect(fetch).toHaveBeenCalledTimes(2);
    const ordered = WEBSITE.places.filter(p => [place.slug, second.slug].includes(p.slug))
      .sort((a, b) => a.expires_at.localeCompare(b.expires_at) || a.slug.localeCompare(b.slug));
    const i = index(dir);
    expect(i.records.map((r: { identity: { slug: string }; outcome: string }) => [r.identity.slug, r.outcome])).toEqual([
      [ordered[0].slug, "captured"], [ordered[1].slug, "retention_limit"],
    ]);
    expect(output.places.find(p => p.slug === ordered[1].slug)).toEqual(ordered[1]);
  });

  it("holds an overlapping collection before source reads and a changed input at commit", async () => {
    const dir = archive();
    const output = join(dirname(dir), "places-website-hours.json");
    writeFileSync(output, readFileSync("src/data/places-website-hours.json"));
    vi.spyOn(places, "publicPlaces").mockReturnValue([place]);
    const fetch = vi.fn(async () => {
      writeFileSync(output, "newer owner bytes");
      return response(pageHtml, website);
    });
    vi.stubGlobal("fetch", fetch);
    writeFileSync(output + ".collect.lock", "another writer");
    await expect(refreshWebsiteHours([], output)).rejects.toThrow(/another/i);
    expect(fetch).not.toHaveBeenCalled();
    expect(readFileSync(output + ".collect.lock", "utf8")).toBe("another writer");
    rmSync(output + ".collect.lock");
    await expect(refreshWebsiteHours([], output)).rejects.toThrow(/changed/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readFileSync(output, "utf8")).toBe("newer owner bytes");
    expect(JSON.parse(readFileSync(join(dir, "run.json"), "utf8")).collection_complete).toBe(false);
    expect(index(dir)).toMatchObject({ purpose: "unaccepted_website_hours_proposal", semantic_acceptance: false });
    expect(existsSync(output + ".collect.lock")).toBe(false);
  });

  it("keeps the original source bytes on a private index write failure", async () => {
    const dir = archive();
    const output = join(dirname(dir), "places-website-hours.json");
    const previous = readFileSync("src/data/places-website-hours.json");
    writeFileSync(output, previous);
    vi.spyOn(places, "publicPlaces").mockReturnValue([place]);
    vi.stubGlobal("fetch", vi.fn(async () => {
      writeFileSync(join(dir, "index.sha256"), "occupied");
      return response(pageHtml, website);
    }));
    await expect(refreshWebsiteHours([], output)).rejects.toThrow(/EEXIST/);
    expect(readFileSync(output)).toEqual(previous);
    expect(existsSync(join(dir, "index.json"))).toBe(false);
  });

  it("stops dequeuing after an archive failure and holds the collection lock until all started visits finish", async () => {
    const dir = archive();
    const output = join(dirname(dir), "source.json");
    const before = readFileSync("src/data/places-website-hours.json");
    writeFileSync(output, before);
    const roster = Array.from({ length: 35 }, (_, n) => ({
      ...place, slug: "new-place-" + n, website: "https://example.org/place/" + n,
    }));
    vi.spyOn(places, "publicPlaces").mockReturnValue(roster);
    const originalWriter = evidence.createWebsiteHoursEvidence;
    let sawFailure!: () => void;
    const failure = new Promise<void>(resolve => { sawFailure = resolve; });
    vi.spyOn(evidence, "createWebsiteHoursEvidence").mockImplementation((root, source) => {
      const writer = originalWriter(root, source);
      return { ...writer, record: (...args) => {
        if (args[0].slug === roster[0].slug) {
          sawFailure();
          throw new Error("archive unavailable");
        }
        return writer.record(...args);
      } };
    });
    let resume!: () => void;
    const drain = new Promise<void>(resolve => { resume = resolve; });
    const fetch = vi.fn(async (url: string) => {
      if (url !== roster[0].website) await drain;
      return response('<a href="/hours">Hours</a>', url);
    });
    vi.stubGlobal("fetch", fetch);
    const collection = refreshWebsiteHours([], output);
    await failure;
    expect(fetch).toHaveBeenCalledTimes(28);
    expect(existsSync(output + ".collect.lock")).toBe(true);
    await expect(refreshWebsiteHours([], output)).rejects.toThrow(/another/i);
    resume();
    await expect(collection).rejects.toThrow("archive unavailable");
    expect(fetch).toHaveBeenCalledTimes(28);
    expect(existsSync(output + ".collect.lock")).toBe(false);
    expect(existsSync(join(dir, "index.json"))).toBe(false);
    expect(readFileSync(output)).toEqual(before);
  });

  it("uploads the private index outside the public proposal using the existing scheduled job", () => {
    const workflow = parse(readFileSync(".github/workflows/data-steward.yml", "utf8"));
    const steps = workflow.jobs["official-hours"].steps;
    const dir = "${{ runner.temp }}/website-hours-review-evidence";
    expect(steps.find((s: { run?: string }) => s.run === "npm run refresh:website-hours").env.WEBSITE_HOURS_REVIEW_EVIDENCE_DIR).toBe(dir);
    expect(steps.find((s: { with?: { path?: string } }) => s.with?.path === dir)).toMatchObject({
      if: "${{ always() }}",
      with: { name: "website-hours-review-evidence-${{ github.run_id }}-${{ github.run_attempt }}", "retention-days": 7 },
    });
    expect(workflow.jobs["official-hours-publish"].with.allowed_paths).not.toContain("website-hours-review-evidence");
  });
});
