import type { Hours, Place } from "@/data/places";
import { QUALIFIED_HOURS_SOURCES } from "@/lib/qualified-hours-sources";
import { getOpenStatus, isDisplayOnlyHours, isScheduleEvidenceCurrent, type OpenStatus } from "@/lib/hours";
import { mayAssertOpenState } from "@/lib/hours-freshness";
import { mayPublishVisitabilityHours } from "@/lib/hours-visitability";

export const OPEN_NOW_MINIMUM_COVERAGE = 0.6;

export type HoursAvailabilityPlace = {
  slug: string;
  hours?: Hours;
  hours_verified?: boolean;
  hours_updated_at?: string;
  hours_source?: Place["hours_source"];
  is_operational?: Place["is_operational"];
};

export type HoursAvailabilityStatus =
  | "available"
  | "insufficient"
  | "empty";

export type HoursAvailability = {
  status: HoursAvailabilityStatus;
  /** Whether an Open now control may honestly be enabled. */
  enabled: boolean;
  total: number;
  reliable: number;
  /** Ratio in [0, 1]. */
  coverage: number;
  minimumCoverage: number;
  checkedAt: string;
  source: "current-verified-hours";
};

/**
 * Is coverage sufficient to report that we found no confirmed openings?
 * Even a well-covered set can include a place with unconfirmed hours.
 *
 * Decided from open_status because that is where the freshness and
 * visitability policy has already been applied: open, closing-soon, and
 * closed are answers; unverified and unknown are silence. The bar is the same
 * one the Open now control uses to decide whether it may exist at all.
 */
export function mayAssertNoneOpen(
  statuses: readonly OpenStatus[],
  minimumCoverage: number = OPEN_NOW_MINIMUM_COVERAGE,
): boolean {
  if (statuses.length === 0) return false;
  const decided = statuses.filter(
    (status) =>
      status.state === "open" ||
      status.state === "closing-soon" ||
      status.state === "closed",
  ).length;
  return decided / statuses.length >= minimumCoverage;
}

/**
 * Turn a confirmed-open count into a compact UI label without turning an
 * hours-coverage gap into a claim that a place is closed.
 */
export function openNowCountLabel(
  confirmedOpen: number,
  mayReportNoneOpen: boolean,
): string {
  if (confirmedOpen > 0) {
    return `${confirmedOpen.toLocaleString("en-US")} confirmed open`;
  }
  return mayReportNoneOpen ? "No confirmed openings" : "Open hours unconfirmed";
}

/**
 * The filter remains useful when at least one result is confirmed open. With
 * a zero count, it only becomes available after the same coverage gate that
 * permits the UI to say none are open.
 */
export function mayOfferOpenNow(statuses: readonly OpenStatus[]): boolean {
  return (
    statuses.some(
      (status) =>
        status.state === "open" || status.state === "closing-soon",
    ) || mayAssertNoneOpen(statuses)
  );
}

/**
 * A reviewed service table may be displayed even where admission, bar or
 * kitchen hours cannot speak for the whole venue. Recheck at read time so
 * neither old builds nor cached responses can carry claims past expiry.
 */
export function hasDisplayableHours(
  place: HoursAvailabilityPlace,
  now: Date = new Date(),
): boolean {
  const { slug, hours, hours_updated_at: observed } = place;
  if (!slug || !hours || !mayAssertOpenState(place.hours_verified, observed, now)
    || place.is_operational === "closed_temporarily" || place.is_operational === "closed_permanently"
    || !Object.values(hours).some(day => Array.isArray(day) && day.length > 0)) return false;

  const evidence = hours._official;
  if (place.hours_source === "first_party" && !evidence) return false;
  if (evidence && (evidence.slug !== slug || evidence.observed_at !== observed
    || (place.hours_source !== undefined && place.hours_source !== "first_party")
    || !Array.isArray(evidence.exceptions) || !isScheduleEvidenceCurrent(hours, now))) return false;

  // A legacy projection missing the qualification cannot turn a service
  // schedule into a general opening time.
  const owner = QUALIFIED_HOURS_SOURCES.find(source => source.slug === slug);
  if (owner && (owner.url !== evidence?.source_url || !isDisplayOnlyHours(hours))) return false;
  if (evidence?.qualification) return evidence.kind === "merchant" && isDisplayOnlyHours(hours);
  return mayPublishVisitabilityHours(slug, hours, now);
}

export function hasReliableHours(
  place: HoursAvailabilityPlace,
  now: Date = new Date(),
): boolean {
  return !isDisplayOnlyHours(place.hours) && hasDisplayableHours(place, now);
}

/** Recompute from the evidence instead of accepting a precomputed status. */
export function placeOpenStatus(place: HoursAvailabilityPlace, now = new Date()): OpenStatus {
  if (!hasReliableHours(place, now)) return { state: "unknown" };
  return getOpenStatus(place.hours, { verified: true }, now);
}

/** Use this projection when callers also need the displayable weekly table. */
export function currentPlaceHours(place: HoursAvailabilityPlace, now: Date, allowed = true) {
  const verified = allowed && hasDisplayableHours(place, now);
  const hours = verified ? place.hours : undefined;
  return { hours, hours_verified: verified, open_status: getOpenStatus(hours, { verified }, now) };
}

/**
 * One honest availability envelope for every Open now surface. It reports the
 * exact numerator and denominator rather than allowing a UI to infer that a
 * zero result means "nothing is open." Below the coverage threshold the
 * control is disabled/hidden; no hours are fabricated to fill the gap.
 */
export function getHoursAvailability(
  places: readonly HoursAvailabilityPlace[],
  options: {
    now?: Date;
    minimumCoverage?: number;
  } = {},
): HoursAvailability {
  const now = options.now ?? new Date();
  const minimumCoverage =
    options.minimumCoverage ?? OPEN_NOW_MINIMUM_COVERAGE;
  const total = places.length;
  const reliable = places.filter((place) =>
    hasReliableHours(place, now),
  ).length;
  const coverage = total > 0 ? reliable / total : 0;
  const status: HoursAvailabilityStatus =
    total === 0
      ? "empty"
      : coverage >= minimumCoverage
        ? "available"
        : "insufficient";

  return {
    status,
    enabled: status === "available",
    total,
    reliable,
    coverage,
    minimumCoverage,
    checkedAt: now.toISOString(),
    source: "current-verified-hours",
  };
}
