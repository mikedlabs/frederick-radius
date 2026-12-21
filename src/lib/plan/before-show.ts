import "server-only";
import { PARKING_GARAGES } from "@/data/parking-garages";
import { createHash } from "node:crypto";
import type { ArrivalVenue } from "./arrival";
import type { Event } from "@/data/events";
import type { Place } from "@/data/places";
import type { SourceConfidence } from "@/lib/provenance";
import { eventGeoConfidence, eventHasPreciseDisplayLocation, type GeoConfidence } from "@/lib/events/geo-confidence";
import { eventDetailDestinations } from "@/lib/events/detail-destinations";
import { isValidCoord, type LngLat } from "@/lib/geo";
import { getOpenStatus, isDisplayOnlyHours, isScheduleEvidenceCurrent } from "@/lib/hours";
import { HOURS_MAX_AGE_DAYS, isHoursFresh } from "@/lib/hours-freshness";
import { mayPublishVisitabilityHours } from "@/lib/hours-visitability";
import { estimateTravel, isPublicPlanCandidate } from "@/lib/integrations/planner";
import { clientPlaceBySlug, clientPlacesWithinRadius } from "@/lib/loaders/places-client";
import { currentMeal, matchMeal, MEALS } from "@/lib/meal";
import { isCalendarDate } from "@/lib/official-hours";
import { clientPlaceOperationalState } from "@/lib/place-operational-policy";
import { hasQualifiedHoursOwner } from "@/lib/qualified-hours-sources";
import { isRecommendable } from "@/lib/relevance";
import { eventArrivalEligibility, type EventPlanEligibility } from "./event-plan-eligibility";

export type BeforeShowEvent = Event & { geo_confidence?: GeoConfidence; confidence?: SourceConfidence };
export type BeforeShowInputs = {
  mealMinutes?: number;
  arrivalBufferMinutes?: number;
  delayMinutes?: number;
  /** Earliest start at the restaurant, with an explicit UTC offset. */
  earliestAt?: string;
};
export const BEFORE_SHOW_LIMITS = {
  mealMinutes: { min: 15, max: 120, default: 60 },
  arrivalBufferMinutes: { min: 0, max: 60, default: 15 },
  delayMinutes: { min: 0, max: 180, default: 0 },
} as const;
export type BeforeShowContext = { allOptions?: boolean; now?: Date; places?: readonly Place[]; venue?: Place | null };
export type BeforeShowOption = {
  slug: string;
  name: string;
  address: string;
  mealStartsAt: string;
  departBy: string;
  arriveAt: string;
  travel: { minutes: number; meters: number; mode: "walk" | "drive" };
  hoursObservedAt: string;
  hoursValidUntil: string;
  hoursSourceUrl: string | null;
};
export type BeforeShowPlan = {
  status: "ready" | "no_fit" | "unavailable";
  /** A human-readable explanation when a plan is unavailable. */
  reason: string | null;
  showStartsAt: string;
  targetArrivalAt: string | null;
  options: BeforeShowOption[];
};

const MINUTE = 60_000;
const NEARBY_METERS = 2 * 1_609.344;
// A restaurant that closes earlier can still work without turning lunch into a pre-show dinner.
const MAX_EARLY_ARRIVAL_MINUTES = 120;
type EventFailure = Extract<EventPlanEligibility, { eligible: false }>["reason"] | "multiple_sites" | "venue_unconfirmed";
const eventReasons: Record<EventFailure, string> = {
  cancelled: "The organizer lists this event as cancelled.",
  postponed: "The organizer lists this event as postponed.",
  non_public: "A public outing is unavailable for this listing.",
  not_physical: "This event has no confirmed in-person stop.",
  location_unknown: "The event needs a confirmed venue location before travel can be estimated.",
  timing_unknown: "The event needs a confirmed time before a meal can be scheduled.",
  already_started: "The listed event start time has passed.",
  duration_too_long: "This listing is outside the timed event planner’s supported range.",
  source_unconfirmed: "The event needs a recent publisher confirmation.",
  venue_closed: "The event venue is listed as closed.",
  venue_unconfirmed: "The venue’s operating status needs confirmation for this event date.",
  multiple_sites: "The event lists multiple sites. Check the organizer for your arrival location.",
};

function resolveVenue(event: BeforeShowEvent, context: BeforeShowContext, now: Date): Place | null {
  if (!event.venue_place_slug) return null;
  if (context.venue !== undefined) return context.venue?.slug === event.venue_place_slug ? context.venue : null;
  if (context.places) return context.places.find(place => place.slug === event.venue_place_slug) ?? null;
  return clientPlaceBySlug(event.venue_place_slug, now) ?? null;
}

function eligibleAt(event: BeforeShowEvent, venue: Place | null, now: Date): { eligible: true } | { eligible: false; reason: EventFailure } {
  const boundVenue = venue && isValidCoord(venue.geom);
  const gate = eventArrivalEligibility(event, {
    nowMs: now.getTime(),
    hasResolvedVenue: Boolean(boundVenue),
    venueOperational: venue ? clientPlaceOperationalState(venue, now).status : undefined,
  });
  if (!gate.eligible) return gate;
  if (venue) {
    const atShow = clientPlaceOperationalState(venue, new Date(event.starts_at));
    if (!atShow.discoverable) {
      return { eligible: false, reason: atShow.status === "needs_verification" ? "venue_unconfirmed" : "venue_closed" };
    }
  }
  const site = eventDetailDestinations(event, venue?.name);
  if (site.multipleSites) return { eligible: false, reason: "multiple_sites" };
  if (!site.sourceHref) return { eligible: false, reason: "source_unconfirmed" };
  const precise = eventHasPreciseDisplayLocation({ geom: event.geom, geo_confidence: event.geo_confidence ?? eventGeoConfidence(event) });
  if (!site.hasNamedSite || (!boundVenue && !precise)) return { eligible: false, reason: "location_unknown" };
  return { eligible: true };
}

/** Bind the approved stop, not just its display name. A move can keep the
 * same event slug, start, or even the same merchant slug. Only public listing
 * fields contribute to the compact digest shared with Today and the device. */
export function arrivalVenueIdentity(event: BeforeShowEvent, venue: Place | null): ArrivalVenue | null {
  if (event.venue_place_slug && venue?.slug !== event.venue_place_slug) return null;
  const name = (venue?.name || event.venue_name || event.address)?.trim();
  if (!name || name.length > 240) return null;
  const site = JSON.stringify([venue?.slug, name, event.municipality, event.venue_name, event.address,
    event.geom.lat, event.geom.lng, venue?.address, venue?.geom?.lat, venue?.geom?.lng]);
  return { key: createHash("sha256").update(site).digest("base64url").slice(0, 22), name };
}

export function personalArrivalVenueKey(event: BeforeShowEvent, now: Date): string | null {
  const venue = resolveVenue(event, {}, now);
  return eligibleAt(event, venue, now).eligible ? arrivalVenueIdentity(event, venue)?.key ?? null : null;
}

export function beforeShowEventEligibility(event: BeforeShowEvent, context: BeforeShowContext = {}): { eligible: true } | { eligible: false; reason: EventFailure } {
  const now = context.now ?? new Date();
  if (!Number.isFinite(now.getTime())) return { eligible: false, reason: "timing_unknown" };
  return eligibleAt(event, resolveVenue(event, context, now), now);
}

/** Gate only the restaurant link. The flexible finder allows shorter meals
 * and earlier finishes than the personal one-hour arrival plan. */
export function canOfferBeforeShowDinner(start: number, now: number): boolean {
  const minimum = BEFORE_SHOW_LIMITS.mealMinutes.min * MINUTE;
  if (!Number.isFinite(start) || now + minimum >= start) return false;
  // Bound the last possible meal start and the earliest useful dinner.
  // Both can fall on the night before a performance just after midnight.
  const latest = start - minimum;
  // Within two miles estimateTravel tops out at a 22-minute walk.
  const windowMinutes = MAX_EARLY_ARRIVAL_MINUTES + BEFORE_SHOW_LIMITS.arrivalBufferMinutes.max + 22;
  const earliest = Math.max(now, latest - windowMinutes * MINUTE);
  const fits = (from: number) => currentMeal(new Date(from)).key === "dinner"
    && currentMeal(new Date(from + minimum - 1)).key === "dinner";
  // The search window is shorter than dinner service, so a possible
  // interval must include at least one endpoint of this window.
  return fits(latest) || fits(earliest);
}

function validMinutes(value: number, limits: { min: number; max: number }) {
  return Number.isInteger(value) && value >= limits.min && value <= limits.max;
}

export function isBeforeShowInstant(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    && isCalendarDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

function evidenceUntil(place: Place, now: Date): number | undefined {
  const hours = place.hours;
  if (!place.hours_verified || !hours || !isHoursFresh(place.hours_updated_at, now) || isDisplayOnlyHours(hours)
    || hasQualifiedHoursOwner(place.slug) || !mayPublishVisitabilityHours(place.slug, hours, now)
    || !isScheduleEvidenceCurrent(hours, now) || !clientPlaceOperationalState(place, now).mayAssertHours) return;
  const reviewedUntil = Date.parse(place.hours_updated_at!) + HOURS_MAX_AGE_DAYS * 86_400_000;
  if (!hours._official) return reviewedUntil;
  if (hours._official.slug !== place.slug) return;
  return Math.min(reviewedUntil, Date.parse(hours._official.expires_at));
}

/** Check the whole meal minute by minute in reverse once per candidate. A
 * split service, dated exception, midnight or DST transition breaks a run
 * exactly where the shared local-hours evaluator changes state. */
function latestMeal(place: Place, latestDeparture: number, earliest: number, duration: number, expiry: number): number | null {
  // Times presented to users are minute-precision. Never round a source expiry
  // up to the end of its minute, nor start before a fractional earliest time.
  const last = Math.min(Math.floor(latestDeparture / MINUTE), Math.ceil(expiry / MINUTE) - 1);
  const first = Math.max(Math.ceil(earliest / MINUTE), Math.ceil(latestDeparture / MINUTE) - MAX_EARLY_ARRIVAL_MINUTES - duration);
  const hours = place.hours!;
  let consecutive = 0;
  for (let minute = last - 1; minute >= first; minute--) {
    const start = new Date(minute * MINUTE);
    // The departure instant can be 10 PM. Each minute spent at dinner
    // belongs to Frederick's dinner period, including when the show is tomorrow.
    const state = currentMeal(start).key === "dinner" ? getOpenStatus(hours, { verified: true }, start).state : null;
    if ((state !== "open" && state !== "closing-soon") || !mayPublishVisitabilityHours(place.slug, hours, start)
      || !clientPlaceOperationalState(place, start).mayAssertHours) {
      consecutive = 0;
      continue;
    }
    consecutive++;
    if (consecutive >= duration) {
      const end = new Date((minute + duration) * MINUTE);
      if (isScheduleEvidenceCurrent(hours, end) && clientPlaceOperationalState(place, end).mayAssertHours) return start.getTime();
    }
  }
  return null;
}

export function buildBeforeShowPlan(event: BeforeShowEvent, inputs: BeforeShowInputs = {}, context: BeforeShowContext = {}): BeforeShowPlan {
  const now = context.now ?? new Date();
  const empty: BeforeShowPlan = { status: "unavailable", reason: null, options: [], showStartsAt: event.starts_at, targetArrivalAt: null };
  if (!Number.isFinite(now.getTime())) return { ...empty, reason: eventReasons.timing_unknown };
  const venue = resolveVenue(event, context, now);
  const gate = eligibleAt(event, venue, now);
  if (!gate.eligible) return { ...empty, reason: eventReasons[gate.reason] };

  const location = venue && isValidCoord(venue.geom) ? venue.geom : event.geom;
  return dinnerOptions(event.starts_at, event.venue_place_slug, location, inputs, context, now);
}

function dinnerOptions(start: string, venueSlug: string | undefined | null, location: LngLat,
  inputs: BeforeShowInputs, context: BeforeShowContext, now: Date): BeforeShowPlan {
  const empty: BeforeShowPlan = { status: "unavailable", reason: null, options: [], showStartsAt: start, targetArrivalAt: null };
  const meal = inputs.mealMinutes ?? BEFORE_SHOW_LIMITS.mealMinutes.default;
  const margin = inputs.arrivalBufferMinutes ?? BEFORE_SHOW_LIMITS.arrivalBufferMinutes.default;
  const delay = inputs.delayMinutes ?? BEFORE_SHOW_LIMITS.delayMinutes.default;
  if (!validMinutes(meal, BEFORE_SHOW_LIMITS.mealMinutes) || !validMinutes(margin, BEFORE_SHOW_LIMITS.arrivalBufferMinutes)
    || !validMinutes(delay, BEFORE_SHOW_LIMITS.delayMinutes) || (inputs.earliestAt !== undefined && !isBeforeShowInstant(inputs.earliestAt))) {
    return { ...empty, reason: "Choose a supported meal length, arrival buffer and earliest start." };
  }
  const earliest = Math.max(now.getTime(), inputs.earliestAt ? Date.parse(inputs.earliestAt) : now.getTime()) + delay * MINUTE;
  const target = Date.parse(start) - margin * MINUTE;
  const result = { ...empty, showStartsAt: new Date(start).toISOString(), targetArrivalAt: new Date(target).toISOString() };
  const tooLate = "There is too little time for this meal and the trip to the venue. Try a shorter meal or an earlier start.";
  if (earliest + meal * MINUTE >= target) return { ...result, status: "no_fit", reason: tooLate };

  const places = context.places ?? clientPlacesWithinRadius(location, NEARBY_METERS, undefined, now);
  let nearby = 0;
  let enoughTime = 0;
  let hasEvidence = false;
  const selectedSlugs = new Set<string>();
  const options: BeforeShowOption[] = [];
  for (const place of places) {
    if (selectedSlugs.has(place.slug) || place.slug === venueSlug || !["restaurant", "pizza"].includes(place.category) || !isValidCoord(place.geom)
      || !matchMeal(MEALS.dinner, place) || !isPublicPlanCandidate(place) || !isRecommendable(place) || !clientPlaceOperationalState(place, now).discoverable) continue;
    const travel = estimateTravel(place.geom, location);
    if (travel.meters > NEARBY_METERS) continue;
    nearby++;
    const leave = target - travel.minutes * MINUTE;
    if (earliest + meal * MINUTE > leave) continue;
    enoughTime++;
    const expiry = evidenceUntil(place, now);
    if (expiry === undefined || expiry <= earliest + meal * MINUTE) continue;
    hasEvidence = true;
    const start = latestMeal(place, leave, earliest, meal, expiry);
    if (start === null) continue;
    selectedSlugs.add(place.slug);
    const departure = start + meal * MINUTE;
    const url = place.hours?._official?.source_url;
    options.push({
      slug: place.slug, name: place.name, address: place.address, mealStartsAt: new Date(start).toISOString(),
      departBy: new Date(departure).toISOString(), arriveAt: new Date(departure + travel.minutes * MINUTE).toISOString(),
      travel: { ...travel, meters: Math.round(travel.meters) }, hoursObservedAt: place.hours_updated_at!,
      hoursValidUntil: new Date(expiry).toISOString(), hoursSourceUrl: url && /^https?:\/\//i.test(url) ? url : null,
    });
  }
  options.sort((a, b) => Date.parse(b.mealStartsAt) - Date.parse(a.mealStartsAt) || a.travel.meters - b.travel.meters || a.slug.localeCompare(b.slug));
  if (options.length) return { ...result, status: "ready", options: context.allOptions ? options : options.slice(0, 2) };
  let reason = "No nearby option fits the full meal between 4 and 10 PM and gets you to the event on time.";
  if (!nearby) reason = "There are no public dining places in the catalog within two miles of this venue.";
  else if (!enoughTime) reason = tooLate;
  else if (!hasEvidence) reason = "Nearby restaurants have no verified hours covering this visit. Check directly before setting out.";
  return { ...result, status: "no_fit", reason };
}

/** Keep the selected garage private. Send a small table of walking allowances
 * for the five public garages instead of making a request on every change. */
export function buildWalkingDinner(event: BeforeShowEvent, inputs: BeforeShowInputs, context: BeforeShowContext, destination: LngLat, full: BeforeShowPlan) {
  return walkingMeals(inputs, context, destination, full,
    minutes => buildBeforeShowPlan(event, { ...inputs, mealMinutes: minutes }, { ...context, allOptions: true }));
}

export const THEATERS = ["weinberg-center-for-the-arts-frederick", "new-spire-arts", "maryland-ensemble-theatre"] as const;

/** A visitor's own appointment is not a publisher-verified performance.
 * Never manufacture an event or change event eligibility to accept it. */
export function planPersonalVisit(venue: Place, start: string, now: Date) {
  const at = new Date(start);
  if (!THEATERS.some(slug => slug === venue.slug) || !isValidCoord(venue.geom) ||
    !(at.getTime() > now.getTime()) || !clientPlaceOperationalState(venue, now).discoverable ||
    !clientPlaceOperationalState(venue, at).discoverable) return null;
  const context = { now, venue, allOptions: true };
  const options = (mealMinutes: number) => dinnerOptions(start, venue.slug, venue.geom, { mealMinutes }, context, now);
  const full = options(BEFORE_SHOW_LIMITS.mealMinutes.default);
  if (!full.targetArrivalAt) return null;
  return { target: full.targetArrivalAt, walking: walkingMeals({}, context, venue.geom, full, options) };
}

function walkingMeals(inputs: BeforeShowInputs, context: BeforeShowContext, destination: LngLat, full: BeforeShowPlan,
  shorter: (duration: number) => BeforeShowPlan) {
  const garages = PARKING_GARAGES.flatMap(({ slug, geom }) => {
    if (!geom) return [];
    const direct = estimateTravel(geom, destination);
    return direct.mode === "walk" ? [{ slug, geom, direct: direct.minutes }] : [];
  });
  const meal = inputs.mealMinutes ?? BEFORE_SHOW_LIMITS.mealMinutes.default;
  const durations = meal > 30 ? [meal, 30] : [meal];
  const options = durations.flatMap(minutes => {
    const result = minutes === meal ? full : shorter(minutes);
    return result.options.flatMap(option => {
      const point = (context.places ? context.places.find(p => p.slug === option.slug) : clientPlaceBySlug(option.slug, context.now))?.geom;
      if (!point || !isValidCoord(point) || option.travel.mode !== "walk") return [];
      const walks: Record<string, number> = {};
      for (const garage of garages) {
        const walk = estimateTravel(garage.geom, point);
        if (walk.mode === "walk") walks[garage.slug] = walk.minutes;
      }
      return [{ ...option, point, walks, minutes }];
    });
  });
  return { options, garages: garages.map(({ slug, direct }) => ({ slug, direct })) };
}
