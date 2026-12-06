/**
 * Free OpenStreetMap Overpass collector for Frederick County opening_hours.
 * Matches OSM features conservatively by proximity + exact phone/website/house+name
 * verification, then writes src/data/places-osm-hours.json.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createNativeSourceReviewEvidence,
  NativeEvidenceError,
  readNativeResponseBytes,
  type NativeResponseEvidence,
} from "./lib/native-source-review-evidence";
import { publicPlaces } from "../src/lib/loaders/places";
import { haversineMeters } from "../src/lib/geo";
import { mayPublishVisitabilityHours } from "../src/lib/hours-visitability";
import {
  osmHoursExpiry,
  parseOsmOpeningHours,
  validateOsmHoursArtifact,
  type OsmHoursArtifact,
  type OsmHoursRecord,
} from "../src/lib/osm-hours";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
] as const;

const STOP_WORDS = new Set([
  "the", "and", "of", "in", "at", "on", "for", "by", "to", "a", "an",
  "frederick", "md", "maryland", "llc", "inc", "co", "company", "corp",
  "restaurant", "cafe", "coffee", "shop", "store", "market", "bar", "grill",
  "pub", "kitchen", "bakery", "brewing", "brewery", "winery", "roasters",
  "center", "plaza", "branch", "salon", "spa", "auto", "care", "service",
  "services", "studio", "fitness", "church", "park", "library",
]);

const GENERIC_HOSTS = new Set([
  "facebook.com", "instagram.com", "twitter.com", "x.com", "yelp.com",
  "google.com", "maps.google.com", "linktr.ee", "square.site", "toasttab.com",
  "frederickcountymd.gov", "cityoffrederickmd.gov", "fcpl.org",
]);

function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function houseNumber(address: string | undefined): string | null {
  const match = address?.trim().match(/^(\d{1,6})\b/);
  return match ? match[1] : null;
}

function phoneDigits(value: string | undefined): string {
  if (!value) return "";
  return value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}

function registrableHost(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const withProto = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
    const host = new URL(withProto).hostname.toLowerCase().replace(/^www\./, "");
    if (!host || host.indexOf(".") === -1) return null;
    const parts = host.split(".");
    const root = parts.length >= 2 ? parts.slice(-2).join(".") : host;
    return GENERIC_HOSTS.has(root) ? null : root;
  } catch {
    return null;
  }
}

function isStrongNameMatch(placeName: string, osmNames: string[]): boolean {
  const aCompact = placeName.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!aCompact) return false;
  const aTokens = nameTokens(placeName);
  for (const osmName of osmNames) {
    const bCompact = osmName.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!bCompact) continue;
    if (aCompact === bCompact) return true;
    if (aCompact.length >= 6 && bCompact.length >= 6 && (aCompact.includes(bCompact) || bCompact.includes(aCompact))) {
      return true;
    }
    const bTokens = new Set(nameTokens(osmName));
    if (aTokens.length >= 2 && bTokens.size >= 2) {
      const overlap = aTokens.filter((token) => bTokens.has(token)).length;
      if (overlap >= 2 && overlap >= Math.min(aTokens.length, bTokens.size)) return true;
    }
  }
  return false;
}

function namesMatch(placeName: string, osmNames: string[]): boolean {
  const aCompact = placeName.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!aCompact) return false;
  const aTokens = nameTokens(placeName);
  for (const osmName of osmNames) {
    const bCompact = osmName.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!bCompact) continue;
    if (aCompact === bCompact) return true;
    if (aCompact.length >= 5 && bCompact.length >= 5 && (aCompact.includes(bCompact) || bCompact.includes(aCompact))) {
      return true;
    }
    const bTokens = new Set(nameTokens(osmName));
    if (aTokens.length === 0 || bTokens.size === 0) continue;
    const overlap = aTokens.filter((token) => bTokens.has(token)).length;
    const minLen = Math.min(aTokens.length, bTokens.size);
    if (overlap >= minLen && overlap / Math.max(aTokens.length, bTokens.size) >= 0.5) return true;
  }
  return false;
}

type OverpassElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

const QUERY = '[out:json][timeout:45];nwr["opening_hours"](39.20,-77.70,39.75,-77.10);out center tags;';
const REQUEST_BODY = `data=${encodeURIComponent(QUERY)}`;
const OUTPUT_FILE = "src/data/places-osm-hours.json";
const SOURCE_ID = "frederick-opening-hours";
const MAX_RESPONSE_BYTES = 16_000_000;

type Evidence = ReturnType<typeof createNativeSourceReviewEvidence>;
class HeldOverpassResponse extends Error {}

type MatchPlace = Pick<ReturnType<typeof publicPlaces>[number], "slug" | "name" | "geom" | "address" | "phone" | "website" | "is_operational">;
type FetchedHours = { elements: OverpassElement[]; observedAt: string; original: NativeResponseEvidence };

async function fetchFrederickOsmHours(evidence?: Evidence): Promise<FetchedHours> {
  for (const [index, endpoint] of OVERPASS_ENDPOINTS.entries()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        redirect: "manual",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "FrederickRadiusHoursBot/1.0 (+https://frederickradius.app/trust)",
        },
        body: REQUEST_BODY,
        signal: controller.signal,
      });
      if (response.url !== endpoint || response.redirected) {
        throw new HeldOverpassResponse("The Overpass response did not identify the exact requested endpoint.");
      }
      const original = (bytes: Buffer | null, outcome: string, observedAt: string, bodyState?: "read_failed"): NativeResponseEvidence => ({
        requestedUrl: endpoint, finalUrl: response.url, method: "POST", status: response.status,
        body: bytes, bodyState, observedAt,
        context: { endpoint_number: index + 1, query: QUERY, request_body: REQUEST_BODY, outcome },
      });
      if (!response.ok) {
        evidence?.capture(SOURCE_ID, original(null, "http_failure", new Date().toISOString()));
        if (response.status >= 300 && response.status < 400) {
          throw new HeldOverpassResponse("The Overpass endpoint redirected. The response cannot renew schedules.");
        }
        continue;
      }
      let bytes: Buffer;
      try {
        bytes = await readNativeResponseBytes(response, MAX_RESPONSE_BYTES, 45_000);
      } catch (error) {
        evidence?.capture(SOURCE_ID, original(null, "read_failed", new Date().toISOString(), "read_failed"));
        // A new retention limit must never cause a request to another mirror.
        if (error instanceof Error && error.message.includes("byte limit")) throw new HeldOverpassResponse(error.message);
        throw error;
      }
      const observedAt = new Date().toISOString();
      let body: { elements?: OverpassElement[]; remark?: unknown } | null;
      try {
        body = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        evidence?.capture(SOURCE_ID, original(bytes, "invalid_json", observedAt));
        continue;
      }
      if (!Array.isArray(body?.elements)) {
        evidence?.capture(SOURCE_ID, original(bytes, "missing_elements", observedAt));
        continue;
      }
      if (response.status !== 200 || body.remark || body.elements.length === 0) {
        evidence?.capture(SOURCE_ID, original(bytes, "incomplete_result", observedAt));
        throw new HeldOverpassResponse("The Overpass result was incomplete. The response cannot renew schedules.");
      }
      return { elements: body.elements, observedAt, original: original(bytes, "complete_response", observedAt) };
    } catch (error) {
      if (error instanceof NativeEvidenceError || error instanceof HeldOverpassResponse) throw error;
      // The existing collector tries the next endpoint on transfer or parse failure.
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Overpass API unavailable across all endpoints.");
}

/** Replay the retained elements with their original clock and captured place identities/geometry. */
export function buildOsmHoursArtifact(elements: OverpassElement[], observedAt: string, places: readonly MatchPlace[]) {
  const expiresAt = osmHoursExpiry(observedAt);
  const candidates = elements
    .map((el) => {
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      const tags = el.tags ?? {};
      const osmNames = [tags.name, tags.brand, tags.short_name, tags.alt_name, tags.official_name]
        .map((v) => v?.trim())
        .filter((v): v is string => Boolean(v));
      const primaryName = osmNames[0];
      const raw = tags.opening_hours?.trim();
      if (typeof lat !== "number" || typeof lng !== "number" || !primaryName || !raw) return null;
      const hours = parseOsmOpeningHours(raw);
      if (!hours) return null;
      const phone = phoneDigits(tags.phone ?? tags["contact:phone"]);
      const host = registrableHost(tags.website ?? tags["contact:website"]);
      return {
        type: el.type,
        id: el.id,
        name: primaryName,
        osmNames,
        lat,
        lng,
        raw,
        hours,
        houseNumber: houseNumber(tags["addr:housenumber"]),
        phone: phone.length === 10 ? phone : null,
        host,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const records: OsmHoursRecord[] = [];
  for (const place of places) {
    if (place.is_operational && place.is_operational !== "operational") continue;
    const placeHouse = houseNumber(place.address);
    const placePhone = phoneDigits(place.phone);
    const placeHost = registrableHost(place.website);
    let best: { score: number; dist: number; candidate: (typeof candidates)[number] } | null = null;
    for (const candidate of candidates) {
      if (Math.abs(candidate.lat - place.geom.lat) > 0.005 || Math.abs(candidate.lng - place.geom.lng) > 0.005) {
        continue;
      }
      const dist = haversineMeters(place.geom, { lat: candidate.lat, lng: candidate.lng });
      if (dist > 450) continue;

      const samePhone = Boolean(placePhone.length === 10 && candidate.phone && placePhone === candidate.phone);
      const sameHost = Boolean(placeHost && candidate.host && placeHost === candidate.host);
      const sameHouse = Boolean(placeHouse && candidate.houseNumber && placeHouse === candidate.houseNumber);
      const strongName = isStrongNameMatch(place.name, candidate.osmNames);
      const softName = strongName || namesMatch(place.name, candidate.osmNames);

      let matched = false;
      let score = 0;
      if (samePhone && dist <= 450) {
        matched = true;
        score = 400 - dist * 0.2;
      } else if (sameHost && softName && dist <= 350) {
        matched = true;
        score = 350 - dist * 0.2;
      } else if (sameHouse && softName && dist <= 280) {
        matched = true;
        score = 300 - dist * 0.3;
      } else if (strongName && dist <= 220) {
        matched = true;
        score = 220 - dist * 0.4;
      } else if (softName && dist <= 100) {
        matched = true;
        score = 120 - dist * 0.5;
      }

      if (!matched) continue;
      if (!best || score > best.score || (score === best.score && dist < best.dist)) {
        best = { score, dist, candidate };
      }
    }
    if (!best) continue;
    if (!mayPublishVisitabilityHours(place.slug, best.candidate.hours, new Date(observedAt))) {
      continue;
    }
    records.push({
      slug: place.slug,
      osm_type: best.candidate.type,
      osm_id: best.candidate.id,
      osm_name: best.candidate.name,
      raw_opening_hours: best.candidate.raw,
      observed_at: observedAt,
      expires_at: expiresAt,
      hours: best.candidate.hours,
    });
  }

  records.sort((a, b) => a.slug.localeCompare(b.slug));
  const artifact: OsmHoursArtifact = {
    schema_version: 1,
    generated_at: observedAt,
    places: records,
  };
  validateOsmHoursArtifact(artifact);

  return { artifact, parsedOsmFeatures: candidates.length };
}

export async function refreshOsmHours(args = process.argv.slice(2), checkout = process.cwd()) {
  const outputPath = resolve(checkout, OUTPUT_FILE);
  const directory = process.env.OSM_HOURS_REVIEW_EVIDENCE_DIR;
  if (directory && (!process.env.GITHUB_RUN_ID || !process.env.GITHUB_RUN_ATTEMPT)) {
    throw new Error("OSM review evidence requires the scheduled producer run and attempt.");
  }
  const evidence = directory ? createNativeSourceReviewEvidence(directory, {
    publisher: "osm-hours", checkout, sourceRevision: process.env.GITHUB_SHA ?? "",
    sourceRun: process.env.GITHUB_RUN_ID, sourceAttempt: process.env.GITHUB_RUN_ATTEMPT,
    sources: [{ id: SOURCE_ID, urls: [...OVERPASS_ENDPOINTS], selected: true }],
    maxResponses: OVERPASS_ENDPOINTS.length, maxResponseBytes: MAX_RESPONSE_BYTES,
    maxTotalBytes: OVERPASS_ENDPOINTS.length * MAX_RESPONSE_BYTES,
  }) : undefined;
  let fetched: FetchedHours;
  try {
    fetched = await fetchFrederickOsmHours(evidence);
  } catch (error) {
    if (error instanceof NativeEvidenceError) throw error;
    evidence?.finish([{ sourceId: SOURCE_ID, status: "failed", observedAt: new Date().toISOString() }]);
    if (args.includes("--strict") || !existsSync(outputPath)) throw error;
    const existing: unknown = JSON.parse(readFileSync(outputPath, "utf8"));
    validateOsmHoursArtifact(existing);
    console.log(JSON.stringify({ status: "retained-previous", reason: error instanceof Error ? error.message : String(error),
      retainedPlaces: existing.places.length, generatedAt: existing.generated_at }));
    return;
  }

  const { elements, observedAt, original } = fetched;
  // The public catalog also applies time-sensitive visibility. Pin the actual
  // identity and geometry inputs, so later replay can use the same listing set.
  const places = publicPlaces().map(({ slug, name, geom, address, phone, website, is_operational }) => ({
    slug, name, geom, address, phone, website, is_operational,
  }));
  if (directory && evidence) {
    const file = "match-inputs.json";
    const bytes = Buffer.from(JSON.stringify(places) + "\n");
    if (bytes.length > 4_000_000) throw new NativeEvidenceError("OSM match inputs exceed the review artifact size limit.");
    writeFileSync(resolve(directory, file), bytes, { flag: "wx", mode: 0o600 });
    evidence.capture(SOURCE_ID, { ...original, context: { ...original.context, match_inputs_file: file,
      match_inputs_sha256: createHash("sha256").update(bytes).digest("hex"), match_inputs_count: places.length } });
  }
  const { artifact, parsedOsmFeatures } = buildOsmHoursArtifact(elements, observedAt, places);
  evidence?.finish([{ sourceId: SOURCE_ID, status: "complete", observedAt }]);
  const tempPath = `${outputPath}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(artifact, null, 2)}\n`);
  renameSync(tempPath, outputPath);
  evidence?.bindOutputs([OUTPUT_FILE]);

  console.log(
    JSON.stringify({
      status: "complete",
      osmFeaturesWithHours: elements.length,
      parsedOsmFeatures,
      matchedPlaces: artifact.places.length,
    }),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  refreshOsmHours().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
