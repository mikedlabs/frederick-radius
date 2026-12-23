import "server-only";

import CLIENT_PLACES from "@/data/places-client.json";
import AMENITIES_RELEASE from "@/data/releases/amenities.json";
import BASEMAP_RELEASE from "@/data/releases/basemap.json";
import PLACES_RELEASE from "@/data/releases/places.json";
import SOURCES_RELEASE from "@/data/releases/sources.json";
import TRANSIT_RELEASE from "@/data/releases/transit.json";
import VENUE_EVENTS_RELEASE from "@/data/releases/venue-events.json";
import {
  decisionCopyCounts,
  hasActionableContact,
  hasPublishedFreshHours,
  hasUsefulDecisionCopy,
  hasUsefulPhoto,
  type CoveragePlace,
} from "@/lib/quality/coverage";
import { OPEN_NOW_MINIMUM_COVERAGE } from "@/lib/hours-availability";
import {
  GOOGLE_HOURS_POLICY_HOLD_MESSAGE,
  googleHoursRefreshRuntimeEnabled,
} from "@/lib/google-maps-policy";
import { dataReleaseId } from "../../scripts/lib/data-release-version.mjs";

export const PUBLIC_DATA_SNAPSHOT_SCHEMA_VERSION = 1;

const RELEASE_STREAMS = {
  amenities: AMENITIES_RELEASE,
  basemap: BASEMAP_RELEASE,
  places: PLACES_RELEASE,
  sources: SOURCES_RELEASE,
  transit: TRANSIT_RELEASE,
  "venue-events": VENUE_EVENTS_RELEASE,
};

export type AvailablePublicDataCount = {
  status: "available";
  value: number;
  asOf: string;
};

export type UnavailablePublicDataCount = {
  status: "unavailable";
  value: null;
  asOf: null;
  reason: "runtime_only_not_promoted";
};

type PublicPlaceInput = CoveragePlace & {
  is_operational?: string;
  geom?: { lat?: number; lng?: number };
};

type DataReleaseInput = {
  data_version: string;
  streams: Record<string, { promoted_at: string }>;
};

export type PublicDataSnapshot = {
  schemaVersion: typeof PUBLIC_DATA_SNAPSHOT_SCHEMA_VERSION;
  dataVersion: string;
  lastSuccessfulDataPromotion: string;
  counts: {
    activePublicPlaces: AvailablePublicDataCount;
    mappedPlaces: AvailablePublicDataCount;
    placesWithCurrentHours: AvailablePublicDataCount;
    placesWithDecisionCopy: AvailablePublicDataCount;
    placesWithPhoto: AvailablePublicDataCount;
    placesWithAction: AvailablePublicDataCount;
    upcomingCanonicalEvents: UnavailablePublicDataCount;
    decisionReadyEvents: UnavailablePublicDataCount;
    currentSources: UnavailablePublicDataCount;
    degradedSources: UnavailablePublicDataCount;
  };
};

export type PublicHoursProductHealth = {
  status: "current" | "degraded" | "unknown" | "policy_hold";
  mode: "active_refresh" | "policy_hold";
  current: number | null;
  expected: number | null;
  coveragePct: number | null;
  target: number | null;
  targetPct: number;
  checkedAt: string | null;
  operatorMessage: string | null;
};

/**
 * Public Open Now coverage from the exact promoted catalog.
 *
 * This is deliberately separate from collection health: a fresh database row
 * is not public until the reviewed artifact is deployed. When paid collection
 * is authorized, the count therefore catches a stalled nightly publication
 * even while the writer is healthy. When policy holds that collector off, the
 * same real count remains visible but the product reports `policy_hold`
 * instead of turning an intentionally unavailable feature into a site outage.
 */
export function publicHoursProductHealth(
  snapshot: PublicDataSnapshot,
  refreshExpected = googleHoursRefreshRuntimeEnabled(),
): PublicHoursProductHealth {
  const total = snapshot.counts.activePublicPlaces;
  const current = snapshot.counts.placesWithCurrentHours;
  if (total.status !== "available" || current.status !== "available") {
    return {
      status: "unknown",
      mode: refreshExpected ? "active_refresh" : "policy_hold",
      current: null,
      expected: null,
      coveragePct: null,
      target: null,
      targetPct: OPEN_NOW_MINIMUM_COVERAGE * 100,
      checkedAt: null,
      operatorMessage:
        refreshExpected ? null : GOOGLE_HOURS_POLICY_HOLD_MESSAGE,
    };
  }

  const coverage = total.value > 0 ? current.value / total.value : 0;
  const target = Math.ceil(total.value * OPEN_NOW_MINIMUM_COVERAGE);
  return {
    status: !refreshExpected
      ? "policy_hold"
      : current.value > 0 && coverage >= OPEN_NOW_MINIMUM_COVERAGE
        ? "current"
        : "degraded",
    mode: refreshExpected ? "active_refresh" : "policy_hold",
    current: current.value,
    expected: total.value,
    coveragePct: Number((coverage * 100).toFixed(1)),
    target,
    targetPct: OPEN_NOW_MINIMUM_COVERAGE * 100,
    checkedAt: current.asOf,
    operatorMessage:
      refreshExpected ? null : GOOGLE_HOURS_POLICY_HOLD_MESSAGE,
  };
}

function validIso(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

function latestPromotion(release: DataReleaseInput): string {
  const promotions = Object.values(release.streams)
    .map((stream) => stream.promoted_at)
    .filter(validIso)
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  if (!promotions[0]) {
    throw new Error("promoted data release has no valid promotion timestamp");
  }
  return promotions[0];
}

function available(value: number, asOf: string): AvailablePublicDataCount {
  return { status: "available", value, asOf };
}

function unavailable(): UnavailablePublicDataCount {
  return {
    status: "unavailable",
    value: null,
    asOf: null,
    reason: "runtime_only_not_promoted",
  };
}

function isActivePublicPlace(place: PublicPlaceInput): boolean {
  return place.is_operational !== "closed_permanently" &&
    place.is_operational !== "closed_temporarily";
}

function isMapped(place: PublicPlaceInput): boolean {
  return Number.isFinite(place.geom?.lat) && Number.isFinite(place.geom?.lng);
}

/**
 * Build the public count contract from promoted inputs.
 *
 * Counts that are properties of the DATA are evaluated at the place stream's
 * promotion time, so the same data version always returns the same answer.
 * Hours coverage is the exception and is evaluated at request time: it is a
 * property of the data's age rather than its content, so a promotion-anchored
 * value stops being true the moment it is written. See the comment at the
 * count itself. Event inventory and source health still depend on runtime
 * systems; those values are explicitly unavailable until their canonical read
 * models are promoted as artifacts too.
 */
export function buildPublicDataSnapshot(
  release: DataReleaseInput,
  places: readonly PublicPlaceInput[],
  now: Date = new Date(),
): PublicDataSnapshot {
  if (!/^sha256:[0-9a-f]{64}$/.test(release.data_version)) {
    throw new Error("promoted data release has an invalid data version");
  }
  const placePromotion = release.streams.places?.promoted_at;
  if (!placePromotion || !validIso(placePromotion)) {
    throw new Error("promoted data release has no valid places timestamp");
  }

  const activePlaces = places.filter(isActivePublicPlace);
  const copyCounts = decisionCopyCounts(activePlaces);

  return {
    schemaVersion: PUBLIC_DATA_SNAPSHOT_SCHEMA_VERSION,
    dataVersion: release.data_version,
    lastSuccessfulDataPromotion: latestPromotion(release),
    counts: {
      activePublicPlaces: available(activePlaces.length, placePromotion),
      mappedPlaces: available(activePlaces.filter(isMapped).length, placePromotion),
      // Hours coverage is the ONE count here that is not a property of the
      // promoted data — it is a property of the data's AGE, and it decays to
      // zero on a 7-day timer whether or not anything is promoted. Anchoring
      // it to promotion time froze it at its best-ever value and published
      // that number indefinitely: /trust claimed "713 of 1,569 places (45%)"
      // while the live figure, recomputed from the same rows, was 0. On the
      // page whose entire job is to be checkable, a number that cannot go
      // down is worse than no number. Evaluate it at request time and stamp
      // it with that time, so the reader sees what is true when they look.
      // Every other count below is genuinely immutable per data version and
      // stays anchored to the promotion.
      placesWithCurrentHours: available(
        activePlaces.filter((place) => hasPublishedFreshHours(place, now))
          .length,
        now.toISOString(),
      ),
      placesWithDecisionCopy: available(
        activePlaces.filter((place) =>
          hasUsefulDecisionCopy(place, copyCounts),
        ).length,
        placePromotion,
      ),
      placesWithPhoto: available(
        activePlaces.filter(hasUsefulPhoto).length,
        placePromotion,
      ),
      placesWithAction: available(
        activePlaces.filter(hasActionableContact).length,
        placePromotion,
      ),
      upcomingCanonicalEvents: unavailable(),
      decisionReadyEvents: unavailable(),
      currentSources: unavailable(),
      degradedSources: unavailable(),
    },
  };
}

export function publicDataSnapshot(): PublicDataSnapshot {
  return buildPublicDataSnapshot(
    {
      data_version: dataReleaseId({ streams: RELEASE_STREAMS }),
      streams: RELEASE_STREAMS,
    },
    CLIENT_PLACES as PublicPlaceInput[],
  );
}
