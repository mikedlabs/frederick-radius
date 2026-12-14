import { effectiveTimedEventEndMs } from "@/lib/eventWhenLabel";
import type { EventWithMeta } from "@/lib/loaders/events";
import { hasPhysicalAttendance } from "./attendance";
import { classifyEvent } from "./classify";
import { eventHasMultipleSites } from "./detail-destinations";
import { eventHasPreciseDisplayLocation } from "./geo-confidence";
import { nearestEventParking } from "./parking";
import { publishedEventTime } from "./published-time";

// A start-only listing cannot justify sending someone there after it begins.
// Date-only entries carry no clock for an outbound walk.
export function venueWalkUntil(event: Parameters<typeof publishedEventTime>[0]) {
  const timing = publishedEventTime(event);
  if (timing === "date") return null;
  const until = timing === "start" ? Date.parse(event.starts_at) : effectiveTimedEventEndMs(event);
  return Number.isFinite(until) ? until : null;
}

// Callers own selection and source freshness. The outbound link is for a
// single, actionable downtown destination, never an area pin or a town proxy.
export function eventWalkTarget(event: EventWithMeta) {
  if ((event.status ?? "scheduled") !== "scheduled" || event.placement === "needs_review" ||
    !eventHasPreciseDisplayLocation(event) || !hasPhysicalAttendance(event) || eventHasMultipleSites(event) ||
    !nearestEventParking(event.geom)) return null;
  const lane = classifyEvent(event);
  if (lane !== "public" && lane !== "civic_meeting") return null;
  const until = venueWalkUntil(event);
  return until ? {
    point: { lat: event.geom.lat, lng: event.geom.lng }, until, name: event.venue_name?.trim() || "venue",
  } : null;
}
