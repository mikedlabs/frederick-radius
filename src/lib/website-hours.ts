import type { Hours, Place } from "@/data/places";
import { HOURS_MAX_AGE_DAYS, isHoursFresh } from "@/lib/hours-freshness";
import { isCalendarDate, WEEKDAYS } from "@/lib/official-hours";
import { mayPublishVisitabilityHours } from "@/lib/hours-visitability";
import { easternDayKey } from "@/lib/tz";

export type WebsiteHoursIdentityProof = {
  hostname: string;
  matched_fields: ("phone" | "street" | "postal" | "name")[];
};

export type WebsiteHoursRecord = {
  slug: string;
  source_url: string;
  source_name: string;
  source_sha256: string;
  observed_at: string;
  expires_at: string;
  coverage_from: string;
  coverage_through: string;
  identity_proof: WebsiteHoursIdentityProof;
  hours: Hours;
};

export type WebsiteHoursArtifact = {
  schema_version: 1;
  generated_at: string;
  places: WebsiteHoursRecord[];
};

const VALID_STAMP = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));

const VALID_CLOCK = (value: unknown): value is string =>
  typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

const VALID_MATCH_FIELDS = new Set(["phone", "street", "postal", "name"]);

export function websiteHoursExpiry(observedAt: string): string {
  return new Date(Date.parse(observedAt) + HOURS_MAX_AGE_DAYS * 86_400_000).toISOString();
}

export function validateWebsiteHoursArtifact(value: unknown): asserts value is WebsiteHoursArtifact {
  const artifact = value as WebsiteHoursArtifact;
  if (
    !artifact ||
    typeof artifact !== "object" ||
    artifact.schema_version !== 1 ||
    !VALID_STAMP(artifact.generated_at) ||
    !Array.isArray(artifact.places)
  ) {
    throw new Error("Invalid website JSON-LD hours artifact.");
  }

  const seen = new Set<string>();
  for (const row of artifact.places) {
    if (
      !row ||
      typeof row !== "object" ||
      typeof row.slug !== "string" ||
      !row.slug.trim() ||
      seen.has(row.slug) ||
      typeof row.source_url !== "string" ||
      !/^https?:\/\//.test(row.source_url) ||
      typeof row.source_name !== "string" ||
      !row.source_name.trim() ||
      typeof row.source_sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(row.source_sha256) ||
      !VALID_STAMP(row.observed_at) ||
      !VALID_STAMP(row.expires_at) ||
      !isCalendarDate(row.coverage_from) ||
      !isCalendarDate(row.coverage_through) ||
      row.coverage_from > row.coverage_through ||
      !row.identity_proof ||
      typeof row.identity_proof.hostname !== "string" ||
      !row.identity_proof.hostname.trim() ||
      !Array.isArray(row.identity_proof.matched_fields) ||
      row.identity_proof.matched_fields.length === 0 ||
      row.identity_proof.matched_fields.some((f) => !VALID_MATCH_FIELDS.has(f)) ||
      !row.hours ||
      typeof row.hours !== "object" ||
      Object.keys(row.hours).length !== 7
    ) {
      throw new Error(`Invalid website JSON-LD hours record: ${String((row as { slug?: unknown })?.slug ?? "unknown")}`);
    }
    seen.add(row.slug);

    const expectedExpiry = websiteHoursExpiry(row.observed_at);
    if (
      row.coverage_from !== easternDayKey(new Date(row.observed_at)) ||
      row.expires_at !== expectedExpiry ||
      row.coverage_through !== easternDayKey(new Date(expectedExpiry))
    ) {
      throw new Error(`Website JSON-LD hours expiry window mismatch for ${row.slug}.`);
    }

    for (const day of WEEKDAYS) {
      const slots = row.hours[day];
      if (
        !Array.isArray(slots) ||
        slots.length > 2 ||
        slots.some((slot) => !VALID_CLOCK(slot.open) || !VALID_CLOCK(slot.close) || slot.open === slot.close)
      ) {
        throw new Error(`Incomplete or invalid website JSON-LD schedule for ${row.slug}.`);
      }
    }

    if (!mayPublishVisitabilityHours(row.slug, row.hours, new Date(row.observed_at))) {
      throw new Error(`Website JSON-LD hours require visitability review for ${row.slug}.`);
    }
  }
}

export type WebsiteHoursIndex = ReadonlyMap<string, WebsiteHoursRecord>;

// The header and footer close at 3 p.m. on weekdays, but the Restaurant JSON-LD
// says 4 p.m. Keep the accepted record until a reviewed original resolves this.
const PERFECT_BLEND_CONFLICT = {
  slug: "the-perfect-blend-cafe",
  source_url: "https://theperfectblendfrederick.com/",
  observed_at: "2026-12-06T12:41:42.866Z",
  source_sha256: "aa947475782384c11b5f98a6da88a6c095ca85001fc9ca0bff9fd210f212a943",
} as const;

export function reviewedWebsiteHoursConflict(slug: string) {
  return slug === PERFECT_BLEND_CONFLICT.slug ? PERFECT_BLEND_CONFLICT : undefined;
}

export function indexWebsiteHoursArtifact(artifact: unknown): WebsiteHoursIndex | null {
  try {
    validateWebsiteHoursArtifact(artifact);
  } catch {
    return null;
  }
  return new Map(artifact.places.map((row) => [row.slug, row]));
}

export function websiteHoursForPlace(
  place: Pick<Place, "slug">,
  artifactOrIndex: unknown,
  now = new Date(),
): { enrolled: false } | { enrolled: true; hours?: Hours; observedAt?: string } {
  if (reviewedWebsiteHoursConflict(place.slug)) return { enrolled: true };
  let record: WebsiteHoursRecord | undefined;
  if (artifactOrIndex instanceof Map) {
    record = (artifactOrIndex as WebsiteHoursIndex).get(place.slug);
  } else {
    try {
      validateWebsiteHoursArtifact(artifactOrIndex);
    } catch {
      return { enrolled: false };
    }
    record = artifactOrIndex.places.find((row) => row.slug === place.slug);
  }
  if (!record) return { enrolled: false };

  const observedMs = Date.parse(record.observed_at);
  const expiresMs = Date.parse(record.expires_at);
  const nowMs = now.getTime();
  if (
    !Number.isFinite(observedMs) ||
    !Number.isFinite(expiresMs) ||
    nowMs < observedMs ||
    nowMs >= expiresMs ||
    !isHoursFresh(record.observed_at, now)
  ) {
    return { enrolled: false };
  }

  return {
    enrolled: true,
    observedAt: record.observed_at,
    hours: {
      ...record.hours,
      _official: {
        slug: record.slug,
        kind: "merchant",
        schedule_kind: "weekly",
        source_name: record.source_name,
        source_url: record.source_url,
        observed_at: record.observed_at,
        expires_at: record.expires_at,
        coverage_from: record.coverage_from,
        coverage_through: record.coverage_through,
        exceptions: [],
      },
    },
  };
}
