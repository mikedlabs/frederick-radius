import "server-only";
import type { EventWithMeta } from "@/lib/loaders/events";
import { eventWalkTarget } from "@/lib/events/parking-walk";
import { nearestEventParking } from "@/lib/events/parking";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { fieldNotesFor } from "@/lib/loaders/fieldNotes";
import { clientPlaceOperationalState } from "@/lib/place-operational-policy";

/** Use the public, notice-resolved occurrence. Do not serialize place records,
 * notes or the transit network in the Today payload. */
export function savedTrip(event: EventWithMeta, now: Date, verifiedUntil: number) {
  const target = eventWalkTarget(event);
  if (!target || !Number.isFinite(verifiedUntil) || verifiedUntil <= now.getTime()) return {};
  const visit = new Date(Math.max(now.getTime(), Date.parse(event.starts_at)));
  const venue = event.venue_place_slug ? clientPlaceBySlug(event.venue_place_slug, visit) : null;
  if (event.venue_place_slug && (!venue || venue.slug !== event.venue_place_slug ||
      venue.is_operational === "closed_temporarily" || venue.is_operational === "closed_permanently" ||
      !clientPlaceOperationalState(venue, visit).discoverable)) return {};
  const walk = { ...target, until: Math.min(target.until, verifiedUntil) };
  // A venue can specify its own lot or entrance. Defer to the detail view.
  if (venue && fieldNotesFor(venue.slug)?.parking) return { walk };
  return { walk, parkingSlug: nearestEventParking(walk.point)?.slug };
}
