import { stampEventProvenance, type SourceConfidence } from "@/lib/provenance";
import { eventDecisionVerification } from "@/lib/events/decision-verification";
import type { Place } from "@/data/places";
import type { Event } from "@/data/events";
import { isRangeListing } from "@/lib/eventHorizon";
import { publishedEventTime } from "@/lib/events/published-time";
import { hasPhysicalAttendance } from "@/lib/events/attendance";
import { isPublicEvent } from "@/lib/events/classify";
import {
  eventHasPreciseLocation,
  type GeoConfidence,
} from "@/lib/events/geo-confidence";
import { isValidCoord } from "@/lib/geo";

export type EventPlanEligibility =
  | { eligible: true; durationMinutes: number }
  | {
      eligible: false;
      reason:
        | "cancelled"
        | "postponed"
        | "non_public"
        | "not_physical"
        | "location_unknown"
        | "timing_unknown"
        | "already_started"
        | "duration_too_long"
        | "source_unconfirmed"
        | "venue_closed";
    };

type Candidate = Event & { geo_confidence?: GeoConfidence; confidence?: SourceConfidence };
type Conditions = { nowMs: number; hasResolvedVenue?: boolean; venueOperational?: Place["is_operational"] };

/** A meal before a show needs a real arrival deadline, but does not use the end. */
export function eventArrivalEligibility(
  event: Candidate,
  options: Conditions,
): { eligible: true } | Extract<EventPlanEligibility, { eligible: false }> {
  if (event.status === "cancelled" || event.status === "postponed") {
    return { eligible: false, reason: event.status };
  }
  if (!isPublicEvent(event)) {
    return { eligible: false, reason: "non_public" };
  }
  if (options.venueOperational === "closed_permanently" || options.venueOperational === "closed_temporarily") {
    return { eligible: false, reason: "venue_closed" };
  }
  if (!hasPhysicalAttendance(event)) {
    return { eligible: false, reason: "not_physical" };
  }
  if (
    event.placement === "needs_review" ||
    !isValidCoord(event.geom) ||
    !eventHasPreciseLocation(event, options.hasResolvedVenue)
  ) {
    return { eligible: false, reason: "location_unknown" };
  }
  const startMs = Date.parse(event.starts_at);
  if (
    !Number.isFinite(options.nowMs) ||
    !Number.isFinite(startMs) ||
    isRangeListing(event) ||
    publishedEventTime(event) === "date"
  ) {
    return { eligible: false, reason: "timing_unknown" };
  }
  if (startMs <= options.nowMs) {
    return { eligible: false, reason: "already_started" };
  }
  if (Date.parse(event.ends_at) - startMs > 6 * 3_600_000) {
    return { eligible: false, reason: "duration_too_long" };
  }
  const confidence = event.confidence ?? stampEventProvenance(event).confidence;
  if (!eventDecisionVerification({ ...event, confidence }, new Date(options.nowMs)).sourceVerified) {
    return { eligible: false, reason: "source_unconfirmed" };
  }
  return { eligible: true };
}

/** Reserving the entire performance also requires an end the publisher supplied. */
export function eventPlanEligibility(event: Candidate, options: Conditions): EventPlanEligibility {
  const arrival = eventArrivalEligibility(event, options);
  if (!arrival.eligible) return arrival;
  if (publishedEventTime(event) !== "range") return { eligible: false, reason: "timing_unknown" };
  return {
    eligible: true,
    durationMinutes: Math.ceil((Date.parse(event.ends_at) - Date.parse(event.starts_at)) / 60_000),
  };
}
