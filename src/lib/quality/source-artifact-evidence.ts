import MERCHANT_HOURS_RAW from "@/data/places-merchant-hours.json" with { type: "json" };
import { MERCHANT_HOURS_SOURCES, validateMerchantHoursArtifact } from "@/lib/merchant-hours";
import OFFICIAL_HOURS_RAW from "@/data/places-official-hours.json" with { type: "json" };
import { validateOfficialHoursArtifact } from "@/lib/official-hours";
import BUSINESS_INFO_RAW from "@/data/business-info.json" with { type: "json" };
import MUNICIPAL_CIVIC_RAW from "@/data/municipal-civic.json" with { type: "json" };
import { validatedStateParkCapture } from "@/lib/integrations/mdStateParkCapture";
import TRANSIT_RAW from "@/data/transit.json" with { type: "json" };
import VENUE_EVENTS_RAW from "@/data/venue-events.json" with { type: "json" };
import type { SourceEvidence } from "./source-ledger";

type TimestampedSource = {
  source?: { fetchedAt?: unknown };
  commerce_source?: { checkedAt?: unknown };
};

type TransitArtifact = {
  generatedAt?: unknown;
  routes?: unknown;
};

export type ArtifactEvidenceInput = {
  sourceKey: string;
  timestamps: readonly unknown[];
  recordCount: number;
  /**
   * Row-backed artifacts need one valid timestamp per published record. A
   * single generated-at timestamp may cover an entire atomic artifact (for
   * example, the transit GTFS snapshot).
   */
  timestampCoverage?: "records" | "artifact";
};

/**
 * Return the timestamp that truthfully covers one published business-info
 * row. Editorial extraction is the primary evidence. Commerce verification is
 * a per-row fallback only when editorial evidence is absent; a row with
 * neither timestamp still makes the complete artifact fail closed.
 */
export function businessInfoRowEvidenceTimestamp(
  row: TimestampedSource,
): unknown {
  return row.source?.fetchedAt ?? row.commerce_source?.checkedAt;
}

function oldestTimestamp(values: readonly unknown[]): string | null {
  let oldest: { iso: string; time: number } | null = null;
  for (const value of values) {
    if (typeof value !== "string") return null;
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return null;
    if (!oldest || time < oldest.time) {
      oldest = { iso: new Date(time).toISOString(), time };
    }
  }
  return oldest?.iso ?? null;
}

/**
 * Embedded timestamps are conservative publication proof. Row-backed
 * artifacts use the oldest row only when every published row is timestamped,
 * so a newly refreshed record cannot make an otherwise stale batch look
 * current. Atomic artifacts may use one generated-at timestamp for the whole
 * file. File mtimes and deployment time never count, so a no-op build cannot
 * manufacture freshness.
 */
export function buildSourceArtifactEvidence(
  inputs: readonly ArtifactEvidenceInput[],
): SourceEvidence[] {
  return inputs.flatMap((input) => {
    const recordCount = Number.isFinite(input.recordCount)
      ? Math.max(0, Math.floor(input.recordCount))
      : 0;
    const timestampCoverage = input.timestampCoverage ?? "records";
    if (
      timestampCoverage === "records"
      && input.timestamps.length !== recordCount
    ) {
      return [];
    }
    const publishedAt = oldestTimestamp(input.timestamps);
    if (!publishedAt) return [];
    return [{
      sourceKey: input.sourceKey,
      kind: "artifact" as const,
      attemptedAt: publishedAt,
      outcome: "success" as const,
      succeededAt: publishedAt,
      publishedAt,
      recordCount,
    }];
  });
}

/** Source-specific observations and failed review attempts never become a county-wide success. */
export function merchantSourceArtifactEvidence(value: unknown): SourceEvidence[] {
  try { validateMerchantHoursArtifact(value); } catch { return []; }
  return MERCHANT_HOURS_SOURCES.flatMap((source) => {
    const row = value.places.find((item) => item.slug === source.slug);
    const review = value.review.find((item) => item.slug === source.slug);
    const evidence: SourceEvidence[] = row ? [{ sourceKey: source.ledger_id, kind: "artifact", attemptedAt: row.observed_at, outcome: "success", succeededAt: row.observed_at, publishedAt: row.observed_at, expiresAt: row.expires_at, recordCount: 1 }] : [];
    if (review) evidence.push({ sourceKey: source.ledger_id, kind: "artifact", attemptedAt: review.checked_at, outcome: "failure", error: `Official merchant hours require review: ${review.reason}. The last schedule was not reverified.` });
    return evidence;
  });
}

export function bundledSourceArtifactEvidence(): SourceEvidence[] {
  const businessInfo = BUSINESS_INFO_RAW as Record<string, TimestampedSource>;
  const municipalCivic =
    MUNICIPAL_CIVIC_RAW as Record<string, TimestampedSource>;
  const venueEvents = VENUE_EVENTS_RAW as TimestampedSource[];
  const transit = TRANSIT_RAW as TransitArtifact;
  const transitRoutes = Array.isArray(transit.routes)
    ? transit.routes.length
    : 0;

  const parks = validatedStateParkCapture();
  let officialHours: ArtifactEvidenceInput[] = [];
  try {
    validateOfficialHoursArtifact(OFFICIAL_HOURS_RAW);
    officialHours = [{ sourceKey: "fcpl_branch_hours", timestamps: [OFFICIAL_HOURS_RAW.weekly.observed_at, OFFICIAL_HOURS_RAW.closures.observed_at], recordCount: OFFICIAL_HOURS_RAW.places.length, timestampCoverage: "artifact" }];
  } catch { /* Missing/invalid evidence cannot report a successful publication. */ }
  return [...merchantSourceArtifactEvidence(MERCHANT_HOURS_RAW), ...buildSourceArtifactEvidence([
    ...officialHours,
    ...(parks ? [{
      sourceKey: "md_dnr_owned_state_parks",
      timestamps: [parks.metadata.observedAt],
      recordCount: parks.features.length,
      timestampCoverage: "artifact" as const,
    }] : []),
    {
      sourceKey: "business_info_extraction",
      timestamps: Object.values(businessInfo).map(
        businessInfoRowEvidenceTimestamp,
      ),
      recordCount: Object.keys(businessInfo).length,
    },
    {
      sourceKey: "municipal_civic_extraction",
      timestamps: Object.values(municipalCivic).map(
        (row) => row.source?.fetchedAt,
      ),
      recordCount: Object.keys(municipalCivic).length,
    },
    {
      sourceKey: "venue_event_extraction",
      timestamps: venueEvents.map((row) => row.source?.fetchedAt),
      recordCount: venueEvents.length,
    },
    {
      sourceKey: "transit_gtfs",
      timestamps: [transit.generatedAt],
      recordCount: transitRoutes,
      timestampCoverage: "artifact",
    },
  ])];
}
