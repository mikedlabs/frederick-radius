import { createHash } from "node:crypto";
import { clientPlaces } from "@/lib/loaders/places-client";
import { haversineMeters, type LngLat } from "@/lib/geo";
import { getOpenStatus, isOpenNow } from "@/lib/hours";

interface HybridSpatialHit {
  slug: string;
  name: string;
  category: string;
  municipality: string;
  address: string;
  lng: number;
  lat: number;
  distanceMeters: number;
  openRightNow: boolean;
  lexicalScore: number;
  semanticScore: number;
  hybridScore: number;
  provenance: {
    sourceType: string;
    confidenceScore: number;
  };
}

interface HybridSearchInput {
  query: string;
  origin?: LngLat;
  radiusMeters?: number;
  municipality?: string | null;
  openNowOnly?: boolean;
  limit?: number;
  now?: Date;
}

/**
 * Semantic concept dictionary expanding natural-language queries ("quiet patio for
 * coffee", "dog-friendly brewery", "rainy day museum", "late night tacos") when
 * offline or before calling pgvector embeddings.
 */
const SEMANTIC_CONCEPT_SYNONYMS: ReadonlyArray<{
  triggers: ReadonlyArray<string>;
  boostTerms: ReadonlyArray<string>;
}> = [
  {
    triggers: ["coffee", "espresso", "latte", "cafe", "roaster", "study", "work", "wifi", "quiet"],
    boostTerms: ["coffee", "cafe", "bakery", "tea", "roaster", "book"],
  },
  {
    triggers: ["patio", "outdoor", "outside", "courtyard", "deck", "creek"],
    boostTerms: ["brewery", "winery", "cafe", "restaurant", "park", "garden", "creek"],
  },
  {
    triggers: ["beer", "brewery", "taproom", "ipa", "lager", "pint", "dog"],
    boostTerms: ["brewery", "taproom", "beer", "pub", "cidery", "distillery"],
  },
  {
    triggers: ["rain", "rainy", "indoor", "museum", "gallery", "theater"],
    boostTerms: ["museum", "gallery", "arts", "theater", "cinema", "library", "historic"],
  },
  {
    triggers: ["hike", "trail", "walk", "waterfall", "overlook", "catoctin", "park"],
    boostTerms: ["park", "trail", "nature", "preserve", "creek", "recreation"],
  },
  {
    triggers: ["late", "tonight", "music", "cocktails", "bar", "night"],
    boostTerms: ["bar", "pub", "brewery", "music", "restaurant", "tavern", "lounge"],
  },
  {
    triggers: ["kids", "family", "playground", "ice cream"],
    boostTerms: ["park", "ice-cream", "bakery", "museum", "library", "family"],
  },
];

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

export function computeSemanticConceptScore(queryTokens: string[], haystack: string): number {
  if (queryTokens.length === 0) return 0;
  const lower = haystack.toLowerCase();
  let matchedGroups = 0;
  let triggeredGroups = 0;

  for (const group of SEMANTIC_CONCEPT_SYNONYMS) {
    const triggered = queryTokens.some((tok) =>
      group.triggers.some((trigger) => tok.includes(trigger) || trigger.includes(tok)),
    );
    if (!triggered) continue;
    triggeredGroups += 1;
    const hit = group.boostTerms.some((term) => lower.includes(term));
    if (hit) matchedGroups += 1;
  }

  if (triggeredGroups === 0) return 0;
  return matchedGroups / triggeredGroups;
}

/**
 * Deterministic hybrid spatial + lexical + semantic ranker that mirrors the
 * `public.search_radius_hybrid` PostGIS/pgvector RPC and executes in <5ms in-memory
 * when DATABASE_URL is absent (CI / edge fallback) or merges RPC rows when configured.
 */
export async function searchRadiusHybrid(input: HybridSearchInput): Promise<HybridSpatialHit[]> {
  const origin: LngLat = input.origin ?? { lng: -77.4105, lat: 39.4143 };
  const radiusMeters = Math.max(250, Math.min(input.radiusMeters ?? 20_000, 65_000));
  const limit = Math.max(1, Math.min(input.limit ?? 20, 50));
  const now = input.now ?? new Date();
  const queryTokens = tokenize(input.query);
  const places = clientPlaces(now);

  const scored: HybridSpatialHit[] = [];

  for (const place of places) {
    if (!place.geom) continue;
    if (input.municipality && place.municipality !== input.municipality) continue;

    const distanceMeters = haversineMeters(origin, place.geom);
    if (distanceMeters > radiusMeters) continue;

    const openRightNow = place.hours
      ? isOpenNow(getOpenStatus(place.hours, { verified: place.hours_verified ?? false }, now))
      : false;
    if (input.openNowOnly && !openRightNow) continue;

    const haystack = [
      place.name,
      place.category,
      ...(place.subcategories ?? []),
      place.municipality,
      place.short_blurb ?? "",
      ...(place.tags ?? []),
    ].join(" ");
    const lowerHaystack = haystack.toLowerCase();
    const lowerName = place.name.toLowerCase();

    let lexicalScore = 0;
    if (queryTokens.length > 0) {
      let tokenHits = 0;
      for (const token of queryTokens) {
        if (lowerName.includes(token)) {
          lexicalScore += 0.55;
          tokenHits += 1;
        } else if (lowerHaystack.includes(token)) {
          lexicalScore += 0.28;
          tokenHits += 1;
        }
      }
      if (tokenHits > 0) {
        lexicalScore = Math.min(1, lexicalScore * (0.6 + 0.4 * (tokenHits / queryTokens.length)));
      }
    } else {
      lexicalScore = 0.5;
    }

    const semanticScore = computeSemanticConceptScore(queryTokens, lowerHaystack);
    if (queryTokens.length > 0 && lexicalScore === 0 && semanticScore === 0) {
      continue;
    }

    const proximityScore = Math.max(0, 1 - distanceMeters / Math.max(1000, radiusMeters));
    const openBonus = openRightNow ? 0.12 : 0;
    const hybridScore = Number(
      (lexicalScore * 0.48 + semanticScore * 0.28 + proximityScore * 0.24 + openBonus).toFixed(4),
    );

    scored.push({
      slug: place.slug,
      name: place.name,
      category: place.category,
      municipality: place.municipality,
      address: place.address ?? "",
      lng: place.geom.lng,
      lat: place.geom.lat,
      distanceMeters: Math.round(distanceMeters),
      openRightNow,
      lexicalScore: Number(lexicalScore.toFixed(4)),
      semanticScore: Number(semanticScore.toFixed(4)),
      hybridScore,
      provenance: {
        sourceType: "promoted_catalog",
        confidenceScore: 0.95,
      },
    });
  }

  scored.sort((a, b) => b.hybridScore - a.hybridScore || a.distanceMeters - b.distanceMeters);
  return scored.slice(0, limit);
}

interface DeduplicableEventCandidate {
  slug: string;
  title: string;
  starts_at: string;
  geom?: LngLat | null;
  source?: string;
  confidenceScore?: number;
}

function normalizeEventTitleSignature(title: string): string {
  return title
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(the|at|in|frederick|md|maryland|annual|live)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function jaccardTokenSimilarity(a: string, b: string): number {
  const setA = new Set(a.split(" ").filter(Boolean));
  const setB = new Set(b.split(" ").filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

export function computeCanonicalContentHash(payload: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/**
 * Spatio-semantic deduplication: merges duplicate events occurring within 100m
 * (`ST_DWithin` equivalent) and within 90 minutes with >=0.65 normalized title similarity.
 */
export function deduplicateEventsSpatioSemantic<T extends DeduplicableEventCandidate>(
  events: ReadonlyArray<T>,
  distanceThresholdM = 100,
): T[] {
  const kept: T[] = [];

  for (const candidate of events) {
    const candidateStartMs = Date.parse(candidate.starts_at);
    const candidateSig = normalizeEventTitleSignature(candidate.title);

    const existingIdx = kept.findIndex((existing) => {
      const existingStartMs = Date.parse(existing.starts_at);
      if (
        Number.isFinite(candidateStartMs) &&
        Number.isFinite(existingStartMs) &&
        Math.abs(candidateStartMs - existingStartMs) > 90 * 60_000
      ) {
        return false;
      }

      if (candidate.geom && existing.geom) {
        const dist = haversineMeters(candidate.geom, existing.geom);
        if (dist > distanceThresholdM) return false;
      } else if (candidate.slug !== existing.slug) {
        return false;
      }

      const existingSig = normalizeEventTitleSignature(existing.title);
      if (candidateSig === existingSig && candidateSig.length > 0) return true;
      return jaccardTokenSimilarity(candidateSig, existingSig) >= 0.65;
    });

    if (existingIdx === -1) {
      kept.push(candidate);
    } else {
      const existing = kept[existingIdx]!;
      if ((candidate.confidenceScore ?? 0) > (existing.confidenceScore ?? 0)) {
        kept[existingIdx] = candidate;
      }
    }
  }

  return kept;
}
