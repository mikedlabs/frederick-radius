/**
 * Free OpenStreetMap Overpass collector for Frederick County opening_hours.
 * Matches OSM features conservatively by proximity + exact phone/website/house+name
 * verification, then writes src/data/places-osm-hours.json.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

async function fetchFrederickOsmHours(): Promise<{ elements: OverpassElement[]; observedAt: string }> {
  const query = `[out:json][timeout:45];nwr["opening_hours"](39.20,-77.70,39.75,-77.10);out center tags;`;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "FrederickRadiusHoursBot/1.0 (+https://frederickradius.app/trust)",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!response.ok) continue;
      const body = (await response.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(body.elements)) {
        return { elements: body.elements, observedAt: new Date().toISOString() };
      }
    } catch {
      // Try secondary endpoint.
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Overpass API unavailable across all endpoints.");
}

export async function refreshOsmHours(args = process.argv.slice(2)) {
  const strict = args.includes("--strict");
  const outputPath = resolve("src/data/places-osm-hours.json");

  let fetched: { elements: OverpassElement[]; observedAt: string };
  try {
    fetched = await fetchFrederickOsmHours();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (!strict && existsSync(outputPath)) {
      const existing = JSON.parse(readFileSync(outputPath, "utf8")) as unknown;
      validateOsmHoursArtifact(existing);
      console.log(
        JSON.stringify({
          status: "retained-previous",
          reason,
          retainedPlaces: existing.places.length,
          generatedAt: existing.generated_at,
        }),
      );
      return;
    }
    throw error;
  }

  const { elements, observedAt } = fetched;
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
  const places = publicPlaces();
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

  const tempPath = `${outputPath}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(artifact, null, 2)}\n`);
  renameSync(tempPath, outputPath);

  console.log(
    JSON.stringify({
      status: "complete",
      osmFeaturesWithHours: elements.length,
      parsedOsmFeatures: candidates.length,
      matchedPlaces: records.length,
    }),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  refreshOsmHours().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
