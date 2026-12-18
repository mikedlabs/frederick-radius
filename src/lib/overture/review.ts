/**
 * Offline, deterministic screening. A match is a lead for an editor. Nothing
 * here changes a place, declares it closed, or advances an hours timestamp.
 */
import { z } from "zod";
import { normName, R_EXACT_M, type DedupeRecord } from "@/lib/dedupe";
import { formatPhone } from "@/lib/format/usPhone";
import { haversineMeters, isInFrederickCountyArea, pointInCountyRing } from "@/lib/geo";
import { parseCountyAddressInput } from "@/lib/ingest/fc-address-lookup";
import type { PatchFields } from "@/lib/overrides";
import { publishablePlaceWebsite } from "@/lib/place-website-policy";
import { findNewCandidates, normalizeOvertureFeature } from "./candidates";

const MAX_DISTANCE_M = 120;
const MIN_CONFIDENCE = 0.90;
const PER_CATEGORY = 15;
const DISCOVERY = new Set([
  "restaurant", "cafe", "coffee_shop", "bakery", "ice_cream_shop", "brewery", "winery",
  "farmers_market", "farmersmarket", "bookstore", "book_store", "art_gallery", "museum",
  "library", "performing_arts_venue", "performing_arts_theater", "theater", "theatre",
  "music_venue", "concert_hall", "community_center", "recreation_center", "historic_site",
  "park", "public_park", "dog_park", "playground", "nature_reserve", "hiking_trail",
]);

const text = z.string().max(300).trim().min(1);
const id = z.string().regex(/^[\w-][\w.:-]{0,127}$/);
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,199}$/).refine(s => s !== "constructor");
const catalogSchema = z.array(z.object({
  slug, name: text, address: z.string(), geom: z.object({ lng: z.number(), lat: z.number() }),
  city: z.string().nullish(), postal_code: z.string().nullish(), state: z.string().nullish(),
  phone: z.string().nullish(), website: z.string().nullish(), is_operational: z.string().nullish(),
})).max(10_000);
const overrideSchema = z.object({
  remove: z.array(slug).default([]),
  keepApart: z.array(slug).default([]),
  fold: z.record(slug, slug).default({}),
  patch: z.record(slug, z.looseObject({})).default({}),
});
const category = z.object({ primary: text.nullish() }).nullish();
const addresses = z.array(z.object({
  freeform: text.nullish(), locality: text.nullish(), postcode: text.nullish(),
  region: text.nullish(), country: text.nullish(),
})).max(1).nullish();

const featureSchema = z.object({
  type: z.literal("Feature"),
  geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
  properties: z.object({
    id, names: z.object({ primary: text }), taxonomy: category, categories: category,
    basic_category: text.nullish(), confidence: z.number().min(0).max(1),
    addresses, sources: z.array(z.object({ dataset: text }).catchall(z.json())).min(1).max(32),
    operating_status: text.nullish(), version: z.union([z.string(), z.number()]).nullish(),
    observed_at: text.nullish(), update_time: text.nullish(),
    websites: z.array(z.string().max(2048)).max(32).nullish(),
    phones: z.array(z.string().max(80)).max(32).nullish(),
  }),
});

type AddressFields = {
  freeform?: string | null; locality?: string | null; postcode?: string | null;
  region?: string | null; country?: string | null;
};

function street(value?: AddressFields) {
  const parsed = parseCountyAddressInput(value?.freeform ?? "");
  if (!parsed.ok || !value) return null;
  const { houseNumber, houseNumberSuffix, streetFull, unitType, unitNumber, city, zip } = parsed.query;
  const locality = value.locality?.replace(/\./g, "").trim().toUpperCase();
  const postal = value.postcode?.slice(0, 5);
  if (
    (value.region && !/^(?:MD|Maryland|US-MD)$/i.test(value.region)) ||
    (value.country && !/^(?:US|USA)$/i.test(value.country)) ||
    (value.postcode && !/^\d{5}(?:-\d{4})?$/.test(value.postcode)) ||
    (city && locality && city !== locality) || (zip && postal && zip !== postal)
  ) return null;
  // No fuzzy suite, directional, house suffix or house number matching.
  const key = JSON.stringify([houseNumber, houseNumberSuffix, streetFull, unitType, unitNumber]);
  return { key, city: city || locality, zip: zip || postal };
}

function nameKey(name: string) {
  return normName(name.normalize("NFKD").replace(/\p{M}/gu, ""));
}

function phone(value: string) {
  if (!/^(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[ .-]?[2-9]\d{2}[ .-]?\d{4}$/.test(value)) return;
  const digits = value.replace(/\D/g, "").slice(-10);
  if (/^(\d)\1{9}$|^\d11|^\d{4}11/.test(digits)) return;
  return formatPhone(digits);
}

function website(value: string) {
  if (!/^https?:\/\/[a-z0-9.-]+(?:\/[^\s\\?#]*)?$/i.test(value) || !publishablePlaceWebsite(value)) return;
  const url = new URL(value);
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname)) return;
  if (/(^|\.)(localhost|local|internal|invalid|test|onion|bit\.ly|tinyurl\.com|t\.co|goo\.gl)$/.test(url.hostname)) return;
  return value;
}

function domain(value: string) {
  try { return new URL(value).hostname.replace(/^www\./, ""); } catch { return undefined; }
}

function extract(raw: unknown, featureIndex: number) {
  const result = featureSchema.safeParse(raw);
  if (!result.success) return;
  const point = normalizeOvertureFeature(result.data);
  if (!point) return;
  const p = result.data.properties;
  const location = p.addresses?.[0];
  const address = street(location);
  const name = nameKey(point.name);
  if (!name || (location && !address)) return;
  const evidence = {
    gersId: p.id, featureIndex, overtureName: point.name, overtureAddress: location?.freeform ?? null,
    locality: location?.locality ?? null, postcode: location?.postcode ?? null, region: location?.region ?? null,
    category: point.category ?? null, basicCategory: p.basic_category ?? null,
    lat: point.lat, lng: point.lng, confidence: p.confidence, operatingStatus: p.operating_status ?? null,
    sources: p.sources, version: p.version ?? null, observedAt: p.observed_at ?? null, updateTime: p.update_time ?? null,
  };
  return { name, address, point, evidence, websites: p.websites ?? [], phones: p.phones ?? [] };
}

type Entry = NonNullable<ReturnType<typeof extract>>;
type Evidence = Entry["evidence"];
type Match = Evidence & {
  slug: string; name: string; address: string; distanceM: number; catalogStatus: string | null;
};
type ContactFields = Pick<PatchFields, "website" | "phone">;
type Contact = Match & { proposedOverride: { patch: Record<string, ContactFields> } };
type Signal = Match & { requiresIndependentConfirmation: true };
type Suspect = Match & { catalogLat: number; catalogLng: number };
type Discovery = Evidence & { discoveryCategory: string };

function relevant(entry: Entry) {
  for (const value of [entry.evidence.category, entry.evidence.basicCategory]) {
    if (!value) continue;
    if (DISCOVERY.has(value)) return value;
    if (/^[a-z_]+_restaurant$/.test(value)) return "restaurant";
  }
}

export function buildOvertureReview({ features, catalog, overrides, knownPlaces }: {
  /** Before closure, seasonal, removal and fold filters. Only excludes discoveries. */
  knownPlaces: readonly DedupeRecord[];
  features: readonly unknown[]; catalog: readonly unknown[]; overrides: unknown;
}) {
  // Reject oversize or incomplete inputs rather than making decisions on a
  // truncated set where a conflicting branch or override may be absent.
  if (!Array.isArray(features) || features.length > 50_000) throw new Error("Expected one bounded county extract");
  const places = catalogSchema.parse(catalog);
  if (new Set(places.map(p => p.slug)).size !== places.length) throw new Error("Duplicate catalog slug");
  const policy = overrideSchema.parse(overrides);
  const held = new Set([...policy.remove, ...policy.keepApart, ...Object.keys(policy.fold)]);
  const counts = {
    features: features.length, catalog: places.length, invalid: 0, duplicateIds: 0, ambiguous: 0,
    conflicts: 0, matched: 0, contacts: 0, statusSignals: 0, geocodeSuspects: 0, netNew: 0, netNewShown: 0,
  };
  const contacts: Contact[] = [];
  const statusSignals: Signal[] = [];
  const geocodeSuspects: Suspect[] = [];
  const netNew: Discovery[] = [];

  const identities = new Map<string, (typeof places)[number][]>();
  // Compare discoveries with both the original names and any reviewed renames.
  // Only public catalog rows may populate the contact/status match index below.
  const exclusions = [...knownPlaces];
  for (const place of knownPlaces) {
    const name = policy.patch[place.slug]?.name;
    if (typeof name === "string" && name !== place.name) exclusions.push({ ...place, name });
  }
  const names = new Set(exclusions.map(p => nameKey(p.name)));
  for (const place of places) {
    const name = nameKey(place.name);
    names.add(name);
    const address = street({
      freeform: place.address, locality: place.city, region: place.state, postcode: place.postal_code,
    });
    if (!name || !address || !isInFrederickCountyArea(place.geom.lng, place.geom.lat)) continue;
    const key = name + ":" + address.key;
    const group = identities.get(key) ?? [];
    group.push(place);
    identities.set(key, group);
  }

  const seen = new Set<string>();
  const duplicateIds = new Set<string>();
  const matches = new Map<string, Entry[]>();
  const discoveries = new Map<string, Entry>();
  features.forEach((raw, index) => {
    const rawId = (raw as { properties?: { id?: unknown } } | null)?.properties?.id;
    if (typeof rawId === "string") {
      if (seen.has(rawId)) duplicateIds.add(rawId);
      seen.add(rawId);
    }
    const entry = extract(raw, index);
    if (!entry) { counts.invalid++; return; }
    if (names.has(entry.name)) {
      const key = entry.name + ":" + entry.address?.key;
      if (!identities.has(key)) { counts.conflicts++; return; }
      const group = matches.get(key) ?? [];
      group.push(entry);
      matches.set(key, group);
    } else if (
      entry.evidence.confidence >= MIN_CONFIDENCE && entry.evidence.operatingStatus === "open" &&
      pointInCountyRing(entry.point.lng, entry.point.lat) && relevant(entry)
    ) {
      discoveries.set(entry.point.id, entry);
    }
  });
  counts.duplicateIds = duplicateIds.size;

  for (const [key, entries] of matches) {
    const targets = identities.get(key)!;
    if (targets.length !== 1 || entries.length !== 1) { counts.ambiguous++; continue; }
    const [entry] = entries;
    const [place] = targets;
    const { evidence } = entry;
    if (duplicateIds.has(evidence.gersId)) continue;
    const existing = policy.patch[place.slug] ?? {};
    const address = street({ freeform: place.address, locality: place.city, postcode: place.postal_code })!;
    const other = entry.address!;
    if (
      held.has(place.slug) || existing.clearEnrichment ||
      (existing.name && existing.name !== place.name) ||
      (existing.address && existing.address !== place.address) ||
      (existing.city && existing.city !== place.city) ||
      (existing.postal_code && existing.postal_code !== place.postal_code) ||
      (address.city && other.city && address.city !== other.city) ||
      (address.zip && other.zip && address.zip !== other.zip) ||
      !(address.city && other.city || address.zip && other.zip)
    ) { counts.conflicts++; continue; }

    const distanceM = haversineMeters(place.geom, entry.point);
    const match = {
      ...evidence, slug: place.slug, name: place.name, address: place.address, distanceM,
      catalogStatus: place.is_operational ?? null,
    };
    if (distanceM > R_EXACT_M) {
      geocodeSuspects.push({ ...match, catalogLat: place.geom.lat, catalogLng: place.geom.lng });
      continue;
    }
    if (distanceM > MAX_DISTANCE_M) { counts.conflicts++; continue; }
    counts.matched++;
    const { operatingStatus } = evidence;
    if (
      operatingStatus === "permanently_closed" || operatingStatus === "temporarily_closed" ||
      (operatingStatus === "open" && place.is_operational && place.is_operational !== "operational")
    ) {
      // Overture's permanent closures can have zero confidence. This is a
      // request for fresh independent evidence, never a closure instruction.
      statusSignals.push({ ...match, requiresIndependentConfirmation: true });
      continue;
    }
    if (operatingStatus !== "open" || evidence.confidence < MIN_CONFIDENCE) continue;

    const [site] = entry.websites;
    const [number] = entry.phones;
    const proposed: ContactFields = {};
    if (
      entry.websites.length > 1 || entry.phones.length > 1 ||
      (site && place.website && domain(site) !== domain(place.website)) ||
      (number && place.phone && phone(number) !== phone(place.phone))
    ) { counts.conflicts++; continue; }
    const validPhone = number && phone(number);
    const validSite = site && website(site);
    if (!place.phone && !Object.hasOwn(existing, "phone") && validPhone) proposed.phone = validPhone;
    if (!place.website && !Object.hasOwn(existing, "website") && validSite) proposed.website = validSite;
    if (proposed.phone || proposed.website) {
      contacts.push({ ...match, proposedOverride: { patch: { [place.slug]: proposed } } });
    }
  }

  // Highest confidence wins a discovery tie. Only this exploratory list is
  // capped. Every cleanup item and every proposed contact survives intact.
  const ordered = Array.from(discoveries.values())
    .filter(entry => !duplicateIds.has(entry.point.id))
    .sort((a, b) => b.evidence.confidence - a.evidence.confidence || a.point.id.localeCompare(b.point.id));
  const perCategory = new Map<string, number>();
  for (const point of findNewCandidates(ordered.map(row => row.point), [...places, ...exclusions])) {
    const entry = discoveries.get(point.id)!;
    const discoveryCategory = relevant(entry)!;
    counts.netNew++;
    const n = perCategory.get(discoveryCategory) ?? 0;
    if (n >= PER_CATEGORY) continue;
    netNew.push({ ...entry.evidence, discoveryCategory });
    perCategory.set(discoveryCategory, n + 1);
  }
  counts.contacts = contacts.length;
  counts.statusSignals = statusSignals.length;
  counts.geocodeSuspects = geocodeSuspects.length;
  counts.netNewShown = netNew.length;
  return { contacts, statusSignals, geocodeSuspects, netNew, counts };
}
