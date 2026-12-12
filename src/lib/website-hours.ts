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

const REVIEWED_WEBSITE_HOURS_CONFLICTS = [
  // The visible weekday closing time and Restaurant JSON-LD differ.
  {
    slug: "the-perfect-blend-cafe",
    source_url: "https://theperfectblendfrederick.com/",
    observed_at: "2026-12-06T12:41:42.866Z",
    source_sha256: "aa947475782384c11b5f98a6da88a6c095ca85001fc9ca0bff9fd210f212a943",
  },
  // Bakehouse’s Frederick storefront hours include a sellout condition. The parsed
  // timetable belongs to demo locations in New York.
  {
    slug: "bakehouse",
    source_url: "https://www.bakehousemd.com/",
    observed_at: "2026-12-07T12:44:07.751Z",
    source_sha256: "5a49786b0b3fcc7d2dd0b36451b66cbe17a1aad6dbe48b9b4343f31d42305cae",
  },
  // The Brunswick location lists different times from the OSM week and omits Monday.
  {
    slug: "wing-n-pizza-shack-brunswick",
    source_url: "https://wingnpizzashack.com/",
    observed_at: "2026-12-07T12:44:06.167Z",
    source_sha256: "3917e43c3ce1e6ed960c202cfc40549a3bd38e2156b6c28ebea1d8eee404378a",
  },
  // The store contact block differs from OSM and gives an approximate Sunday closing time.
  {
    slug: "rare-morsel",
    source_url: "https://www.raremorsel.com/",
    observed_at: "2026-12-03T12:54:37.466Z",
    source_sha256: "da5420e649e6ddd31b7f573d9812cab36d275d9ff364bdcddb525cac77e12438",
  },
  // The tasting room closes Tuesday and Wednesday. Its visible Friday closing time differs from the structured week.
  {
    slug: "catoctin-breeze-vineyard-thurmont",
    source_url: "https://www.catoctinbreeze.com/",
    observed_at: "2026-12-08T12:44:00.326Z",
    source_sha256: "fdc13cc82202f138a0dd67e39847cf3915ea0a94c833e4c3f22b36dd70be3cbc",
  },
  // These hours apply only to a tasting lounge for guests 21 and over.
  {
    slug: "simple-theory-wine-co-frederick",
    source_url: "https://simpletheorywines.com/",
    observed_at: "2026-12-04T12:44:29.889Z",
    source_sha256: "cc444e99d6c86b45e3652bcd48a3654d8628239bd827c0b185397b035ffa5d46",
  },
  // Elk Run publishes a separate October–April visiting week. Its structured
  // data still gives summer hours and the winter notice leaves Monday unspecified.
  {
    slug: "elk-run-winery-mount-airy",
    source_url: "https://elkrun.com/",
    observed_at: "2026-12-09T12:48:52.005Z",
    source_sha256: "865120494d6a1e6ad35355bd3a028eec8a13c5b8e1a714b082992d701ef5b3c6",
  },
  // Juliet’s posted hours end at 5:30 p.m.; its structured week ends at 6:30.
  {
    slug: "juliets-italian-market-cafe-frederick",
    source_url: "https://www.julietsitalianmarketandcafe.com/",
    observed_at: "2026-12-10T12:51:08.788Z",
    source_sha256: "69f890aab542d7cee1b26b6a00dc4f0f7dee05100cc01d3a93ebcb37223d91cd",
  },
] as const;

export function reviewedWebsiteHoursConflict(slug: string) {
  return REVIEWED_WEBSITE_HOURS_CONFLICTS.find((entry) => entry.slug === slug);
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
