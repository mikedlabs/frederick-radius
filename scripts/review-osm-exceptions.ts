/**
 * Read-only diagnostic. The regular publication path continues to accept
 * only reviewed weekly hours. An index digest must come from an already
 * authenticated scheduled artifact (see docs/OSM_HOURS_REVIEW.md).
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import OpeningHours from "opening_hours";
import { z } from "zod";
import { haversineMeters, isInFrederickCountyArea } from "../src/lib/geo";
import { parseCountyAddressInput } from "../src/lib/ingest/fc-address-lookup";
import { osmHoursExpiry, parseOsmOpeningHours, validateOsmHoursArtifact, type OsmHoursRecord } from "../src/lib/osm-hours";
import { buildOsmHoursArtifact } from "./refresh-osm-hours";

const source = "frederick-opening-hours";
const output = "src/data/places-osm-hours.json";
// Pin the scheduled producer's request shape. A different query needs review.
const query = '[out:json][timeout:45];nwr["opening_hours"](39.20,-77.70,39.75,-77.10);out center tags;';
const endpoints = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const number = z.string().regex(/^[1-9]\d*$/);
const pins = z.object({
  evidence: z.string().min(1), run: number, attempt: number,
  revision: z.string().regex(/^[0-9a-f]{40}$/), "index-sha256": digest,
});
const captured = z.object({
  source_id: z.literal(source), method: z.literal("POST"), status: z.literal(200),
  requested_url: z.string(), final_url: z.string(), request_number: z.int().positive(),
  observed_at: z.iso.datetime({ precision: 3 }), body_state: z.literal("captured"),
  bytes: z.int().positive(), source_sha256: digest, evidence_file: z.string(),
  request_context: z.object({
    outcome: z.literal("complete_response"), endpoint_number: z.int().min(1).max(endpoints.length),
    query: z.literal(query), request_body: z.literal("data=" + encodeURIComponent(query)),
    match_inputs_file: z.literal("match-inputs.json"), match_inputs_sha256: digest,
    match_inputs_count: z.int().min(1).max(5_000),
  }),
});

function read(directory: string, filename: string, limit: number, expected: string) {
  const file = resolve(directory, filename);
  const stat = lstatSync(file);
  if (!stat.isFile() || !stat.size || stat.size > limit) throw new Error("Invalid evidence file or size.");
  const bytes = readFileSync(file);
  if (sha(bytes) !== expected) throw new Error("Evidence digest mismatch.");
  return { bytes: bytes.length, json: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown };
}

function loadCapture(input: z.infer<typeof pins>) {
  const index = z.object({
    schema_version: z.literal(1), publisher: z.literal("osm-hours"),
    source_run: z.literal(input.run), source_attempt: z.literal(input.attempt), source_revision: z.literal(input.revision),
    selected_sources: z.tuple([z.literal(source)]), collection_complete: z.literal(true), capture_failed: z.literal(false),
    generated_outputs_bound: z.literal(true), semantic_acceptance: z.literal(false),
    output_files: z.tuple([z.object({ path: z.literal(output), sha256: digest })]),
    source_outcomes: z.tuple([z.object({ source_id: z.literal(source), status: z.literal("complete"), observed_at: z.string() })]),
    records: z.array(z.looseObject({ request_context: z.looseObject({ outcome: z.string() }) })).min(1).max(endpoints.length),
  }).parse(read(input.evidence, "index.json", 128_000, input["index-sha256"]).json);

  // Earlier failed mirrors remain in the original index. Never try them again.
  const row = captured.parse(index.records.at(-1));
  const ctx = row.request_context;
  const file = String(row.request_number).padStart(3, "0") + "-" + row.source_sha256 + ".body";
  if (index.records.filter(r => r.request_context.outcome === "complete_response").length !== 1
    || row.request_number !== index.records.length || row.evidence_file !== file
    || row.requested_url !== endpoints[ctx.endpoint_number - 1] || row.requested_url !== row.final_url
    || row.observed_at !== index.source_outcomes[0].observed_at || Date.parse(row.observed_at) > Date.now()) {
    throw new Error("Ambiguous or mismatched Overpass response.");
  }
  const body = read(input.evidence, file, 16_000_000, row.source_sha256);
  const matches = read(input.evidence, ctx.match_inputs_file, 4_000_000, ctx.match_inputs_sha256);
  const { elements } = z.object({
    remark: z.never().optional(),
    elements: z.array(z.object({
      type: z.enum(["node", "way", "relation"]), id: z.int().positive(),
      lat: z.number().optional(), lon: z.number().optional(),
      center: z.object({ lat: z.number(), lon: z.number() }).optional(),
      tags: z.record(z.string(), z.string()).optional(),
    })).min(1).max(20_000),
  }).parse(body.json);
  const inputs = z.array(z.object({
    slug: z.string().min(1), name: z.string().min(1), geom: z.object({ lat: z.number(), lng: z.number() }),
    address: z.string(), website: z.string().optional(), phone: z.string().optional(),
    is_operational: z.enum(["operational", "closed_temporarily", "closed_permanently", "needs_verification"]).optional(),
  })).length(ctx.match_inputs_count).parse(matches.json);
  const places = new Map(inputs.map(p => [p.slug, p]));
  const ids = new Set(elements.map(el => el.type + "/" + el.id));
  if (body.bytes !== row.bytes || places.size !== inputs.length || ids.size !== elements.length) {
    throw new Error("Inconsistent capture or duplicate identity.");
  }

  const { artifact } = buildOsmHoursArtifact(elements, row.observed_at, inputs);
  const replaySha = sha(JSON.stringify(artifact, null, 2) + "\n");
  if (replaySha !== index.output_files[0].sha256) throw new Error("Collector replay differs from the bound proposal.");
  return { row, places, elements, replaySha };
}

// Use just the County parser, never the GIS lookup. Keep directional
// prefixes and suffixes significant and hold an unparseable street tag.
function sameStreet(address: string, street: string) {
  const expected = parseCountyAddressInput(address);
  if (!expected.ok) return false;
  const actual = parseCountyAddressInput(expected.query.houseNumber + " " + street);
  return actual.ok && !actual.query.city && !actual.query.zip && !actual.query.unitNumber
    && actual.query.streetFull === expected.query.streetFull;
}

function flags(raw: string) {
  const kinds: string[] = [];
  if (/\bPH\b/i.test(raw)) kinds.push("public_holiday");
  if (/\bSH\b/i.test(raw)) kinds.push("school_holiday");
  if (/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|week|easter|20\d\d)\b/i.test(raw)) kinds.push("calendar");
  if (/\b(?:sunrise|sunset|dawn|dusk)\b/i.test(raw)) kinds.push("daylight");
  return kinds;
}

// Compare only within the original observation's seven-day review window.
// The result is historical disagreement with an OSM reference, never a
// prediction of service or a replacement for first-party holiday notices.
function inspectRule(raw: string, lat: number, lng: number, observed: string, prior?: OsmHoursRecord) {
  if (prior && prior.observed_at > observed) return "older_capture";
  if (prior && !isDeepStrictEqual(parseOsmOpeningHours(prior.raw_opening_hours), prior.hours)) return "baseline_mismatch";
  if (/\bSH\b/i.test(raw) || raw.length > 260 || /["|]/.test(raw)) return "unresolved_rule";
  // opening_hours uses the host timezone and requires string coordinates.
  // Numeric coordinates silently fall back to generic 06:00 and 18:00.
  const location = { lat: String(lat), lon: String(lng), address: { country_code: "us", state: "Maryland" } };
  const start = new Date(observed), end = new Date(osmHoursExpiry(observed));
  function intervals(value: string) {
    const parsed = new OpeningHours(value, location);
    if (parsed.getWarnings().length) return null;
    const windows = parsed.getOpenIntervals(start, end);
    if (windows.some(([, , unknown]) => unknown)) return null;
    return windows.map(([a, b]) => [a.getTime(), b.getTime()]);
  }
  try {
    const after = intervals(raw);
    if (!after) return "unresolved_rule";
    if (!prior) return "needs_binding";
    const before = intervals(prior.raw_opening_hours);
    if (!before) return "unresolved_rule";
    return isDeepStrictEqual(before, after) ? "no_difference_in_window" : "interval_conflict";
  } catch {
    return "unresolved_rule";
  }
}

export function reviewOsmExceptions(args: string[], baseline: Buffer) {
  const parsed = parseArgs({ args, tokens: true, options: {
    evidence: { type: "string" }, run: { type: "string" }, attempt: { type: "string" },
    revision: { type: "string" }, "index-sha256": { type: "string" },
  } });
  const input = pins.parse(parsed.values);
  if (parsed.tokens.filter(t => t.kind === "option").length !== Object.keys(input).length) throw new Error("Duplicate evidence pin.");
  if (Intl.DateTimeFormat().resolvedOptions().timeZone !== "America/New_York") throw new Error("Use TZ=America/New_York.");
  const previous: unknown = JSON.parse(baseline.toString());
  validateOsmHoursArtifact(previous);
  const { row, places, elements, replaySha } = loadCapture(input);
  const byObject = new Map<string, OsmHoursRecord | null>();
  for (const prior of previous.places) {
    const key = prior.osm_type + "/" + prior.osm_id;
    byObject.set(key, byObject.has(key) ? null : prior);
  }
  const findings = [];
  let unbound = 0;
  const unboundSample = [];
  const unboundReasons: Record<string, number> = {};
  for (const element of elements) {
    const tags = element.tags;
    const raw = tags?.opening_hours?.trim();
    if (!tags || !raw) continue;
    const key = element.type + "/" + element.id;
    const prior = byObject.get(key);
    const kinds = flags(raw);
    const lat = element.lat ?? element.center?.lat, lng = element.lon ?? element.center?.lon;
    if (prior === undefined) {
      if (kinds.length) {
        unbound++;
        // Overpass covers a wider box than our service area. Avoid applying
        // Maryland holiday rules outside it, or inferring a listing by name.
        const reason = lat === undefined || lng === undefined || !isInFrederickCountyArea(lng, lat)
          ? "outside_or_missing_geometry"
          : unbound > 200 ? "review_limit" : inspectRule(raw, lat, lng, row.observed_at);
        unboundReasons[reason] = (unboundReasons[reason] ?? 0) + 1;
        if (unboundSample.length < 20) unboundSample.push({ object: key, kinds, reason });
      }
      continue;
    }
    if (!prior) {
      findings.push({ object: key, reason: "ambiguous_binding" });
      continue;
    }
    const place = places.get(prior.slug);
    // Match buildOsmHoursArtifact's ordered primary name, including
    // brand-only features. An alias must never override a conflicting name.
    const primaryName = [tags.name, tags.brand, tags.short_name, tags.alt_name, tags.official_name]
      .map(value => value?.trim()).find(Boolean);
    const house = tags["addr:housenumber"];
    const street = tags["addr:street"];
    const phone = tags.phone ?? tags["contact:phone"];
    const digits = (n: string) => n.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (!place || !prior.osm_name || prior.osm_name !== primaryName || place.name !== prior.osm_name
      || (house && house !== place.address.trim().split(/\s+/)[0])
      || (street !== undefined && !sameStreet(place.address, street))
      || (phone && place.phone && digits(phone) !== digits(place.phone))
      || (place.is_operational && place.is_operational !== "operational")
      || lat === undefined || lng === undefined || !isInFrederickCountyArea(lng, lat)
      || haversineMeters(place.geom, { lat, lng }) > 100) {
      findings.push({ object: key, reason: "check_identity" });
      continue;
    }
    if (raw === prior.raw_opening_hours && !kinds.length) continue;
    findings.push({ object: key, slug: prior.slug, kinds, raw, baseline: prior.raw_opening_hours,
      baseline_observed_at: prior.observed_at, baseline_expires_at: prior.expires_at,
      reason: inspectRule(raw, lat, lng, row.observed_at, prior) });
  }
  return {
    mode: "private_review_only", semantic_acceptance: false,
    run: input.run, attempt: input.attempt, revision: input.revision, index_sha256: input["index-sha256"],
    baseline_sha256: sha(baseline), replay_sha256: replaySha, source_sha256: row.source_sha256,
    endpoint: row.requested_url, match_inputs_sha256: row.request_context.match_inputs_sha256,
    observed_at: row.observed_at, window_end: osmHoursExpiry(row.observed_at),
    unbound_conditional_count: unbound, unbound_reasons: unboundReasons, unbound_sample: unboundSample, findings,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = reviewOsmExceptions(process.argv.slice(2), readFileSync(resolve(output)));
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error instanceof z.ZodError ? "Invalid review inputs or source evidence." : "Could not verify the OSM review evidence.");
    console.error("See docs/OSM_HOURS_REVIEW.md for required identity pins and the authenticated capture format.");
    process.exitCode = 1;
  }
}
