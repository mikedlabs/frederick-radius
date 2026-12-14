import "server-only";

import { PARKING_GARAGES, garageRateSummary } from "@/data/parking-garages";
import type { PlaceCardData } from "@/lib/loaders/places";
import { clientPlaceOperationalState } from "@/lib/place-operational-policy";
import TRANSIT from "@/data/transit.json";
import NETWORK from "@/data/transit-network.json";
import { isEventListingEnded } from "@/lib/eventHorizon";
import { formatDistance, haversineMeters, type LngLat } from "@/lib/geo";
import type { EventWithMeta } from "@/lib/loaders/events";
import { formatCheckedDay } from "@/lib/trust";
import { fieldNotesFor } from "@/lib/loaders/fieldNotes";
import { CURRENT_TRANSIT_STOPS } from "@/lib/transit-static";
import {
  brunswickHolidayService,
  countyTransitBulletinUrlForDay,
  countyTransitException,
} from "@/lib/transit-service-calendar";
import { easternDayKey } from "@/lib/tz";
import { classifyEvent } from "./classify";
import { SHORT_OVERNIGHT_MAX_MS } from "./format";
import { hasPhysicalAttendance } from "./attendance";
import { eventHasMultipleSites } from "./detail-destinations";
import { eventHasPreciseDisplayLocation } from "./geo-confidence";
import { venueWalkUntil } from "./parking-walk";
import { nearestEventParking } from "./parking";
import { publishedEventTime } from "./published-time";
import { eventNearbyStation } from "./travel";

const routeNames = new Map(TRANSIT.routes.map(route => [route.id, route.short]));
const stopRoutes: Record<string, string[]> = NETWORK.stopRoutes;
const endTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
});

// Same radius as the event map. Match the exact platform, never the opposite
// side of the street or other stops that happen to share the same name.
function nearbyStop(point: LngLat, day: string) {
  let nearest: (typeof CURRENT_TRANSIT_STOPS)[number] | undefined;
  let meters = 700;
  for (const stop of CURRENT_TRANSIT_STOPS) {
    const distance = haversineMeters(point, stop);
    if (distance > meters || (distance === meters && nearest && nearest.id <= stop.id)) continue;
    nearest = stop;
    meters = distance;
  }
  if (!nearest) return null;
  const { serviceWindowStart, serviceWindowEnd } = TRANSIT.staticFeed;
  const withinWindow = day >= serviceWindowStart && day <= serviceWindowEnd;
  const routes = withinWindow
    ? (stopRoutes[nearest.id] ?? []).flatMap(id => routeNames.get(id) ?? [])
    : [];
  const parts = /^(.+?) \(([^()]+)\)$/.exec(nearest.name);
  return {
    id: nearest.id,
    name: parts?.[1] ?? nearest.name,
    location: parts?.[2],
    distance: formatDistance(meters),
    routes: [...new Set(routes)],
  };
}

function cityGarage(point: LngLat, date: Date) {
  const parking = nearestEventParking(point);
  if (!parking) return null;
  const garage = PARKING_GARAGES.find(item => item.slug === parking.slug);
  if (!garage?.geom) return null;
  return {
    slug: garage.slug, name: garage.name, address: garage.address, geom: garage.geom,
    distance: parking.distanceLabel, rates: garageRateSummary(date),
  };
}

function busNotice(day: string) {
  const notice = countyTransitException(day);
  return notice ? { ...notice, url: countyTransitBulletinUrlForDay(day) } : null;
}

type TravelEvent = Pick<EventWithMeta, "geom" | "geo_confidence" | "venue_place_slug" |
  "placement" | "title" | "venue_name" | "address" | "description" | "attendance_mode" | "status" |
  "starts_at" | "ends_at" | "is_all_day" | "published_time"> & { source?: string };

// Run after the owner notice override in both resolvers. Keep the transit
// network and private lookup work on the server, out of every event card.
export function eventTravel(
  event: TravelEvent,
  venue: Pick<PlaceCardData, "slug" | "geom" | "is_operational" | "operational_correction"> | null | undefined,
  now: Date,
) {
  const start = Date.parse(event.starts_at);
  const finish = Date.parse(event.ends_at);
  const pin = venue ? { geom: venue.geom, geo_confidence: "venue_match" as const } : event;
  if (!Number.isFinite(start) || !Number.isFinite(finish) || !Number.isFinite(now.getTime()) ||
    (event.status ?? "scheduled") !== "scheduled" || isEventListingEnded(event, now) ||
    event.placement === "needs_review" || !hasPhysicalAttendance(event) || eventHasMultipleSites(event) ||
    venue?.is_operational === "closed_temporarily" || venue?.is_operational === "closed_permanently" ||
    !eventHasPreciseDisplayLocation(pin)) return null;

  const visit = new Date(Math.max(start, now.getTime()));
  const lane = classifyEvent(event);
  if (lane !== "public" && lane !== "civic_meeting") return null;
  if (venue && (venue.slug !== event.venue_place_slug || !clientPlaceOperationalState(venue, visit).discoverable)) return null;
  const day = easternDayKey(visit);
  // A listing window or a synthetic end is not a departure time.
  const end = finish - start <= SHORT_OVERNIGHT_MAX_MS && publishedEventTime(event) === "range"
    ? new Date(event.ends_at) : null;
  const returnDay = end ? easternDayKey(end) : day;
  const point = pin.geom;
  const note = venue && event.venue_place_slug ? fieldNotesFor(event.venue_place_slug)?.parking : undefined;
  // The venue may designate a different garage or its own lot.
  const garage = note ? null : cityGarage(point, visit);
  const stop = nearbyStop(point, day);
  const station = eventNearbyStation(point);
  if (!note && !garage && !stop && !station) return null;

  return {
    point, garage,
    ...(garage && { walkUntil: venueWalkUntil(event) }),
    note: note ? { text: note.text, url: note.source_url, checked: formatCheckedDay(note.last_verified) } : null,
    bus: stop ? { ...stop, outbound: busNotice(day), returning: busNotice(returnDay) } : null,
    rail: station ? {
      ...station,
      outbound: brunswickHolidayService(day),
      returning: returnDay === day ? null : brunswickHolidayService(returnDay),
    } : null,
    endLabel: end ? endTime.format(end) : null,
  };
}

export type EventTravel = NonNullable<ReturnType<typeof eventTravel>>;
