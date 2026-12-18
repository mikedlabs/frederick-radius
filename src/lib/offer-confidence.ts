import type { PlaceCardData } from "@/lib/loaders/places";
import { getOpenStatus, hoursStatusExpiresAt, isOpenNow } from "@/lib/hours";
import { easternParts, easternWallToUtcISO } from "@/lib/tz";
import { HOURS_MAX_AGE_DAYS, isHoursFresh, mayAssertOpenState } from "@/lib/hours-freshness";

export type OfferEvidence = {
  source_url?: string;
  confidence?: string;
  last_verified?: string;
};

export function offerSource(url?: string): string | null {
  if (!url) return null;
  try {
    const source = new URL(url);
    if (!["http:", "https:"].includes(source.protocol) || source.username || source.password) return null;
    return source.hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

// A recorded source check is per offer. A recent menu scrape, open venue
// or another note in the same record cannot renew a special.
export function isCurrentOffer(note: OfferEvidence, now: Date): boolean {
  const stamp = note.last_verified;
  if (!stamp || !offerSource(note.source_url) || !["high", "medium"].includes(note.confidence ?? "")) return false;
  // Field Notes also records day-only checks. Count from the start of
  // that recorded UTC day, never from the end or the deployment clock.
  return isHoursFresh(stamp.length === 10 ? stamp + "T00:00:00Z" : stamp, now, HOURS_MAX_AGE_DAYS);
}

export function offerTransitionAt(now: Date, minute: number): number {
  const { year, month, day } = easternParts(now);
  const stop = Math.min(minute, 1440);
  return Date.parse(easternWallToUtcISO(year, month, day, Math.floor(stop / 60), stop % 60));
}

/** A snapshot may be removed, never promoted, by a browser clock. */
export function offerExpiresAt(note: OfferEvidence, now: Date, minute = 1440, venueUntil = Infinity): number {
  if (!note.last_verified || !isCurrentOffer(note, now)) return now.getTime();
  const checkedUntil = Date.parse(note.last_verified) + HOURS_MAX_AGE_DAYS * 86_400_000;
  return Math.min(offerTransitionAt(now, minute), checkedUntil, venueUntil);
}

type VenueHours = Pick<PlaceCardData, "hours" | "hours_verified" | "hours_updated_at">;

// A menu check cannot extend a venue schedule. Return only the bounded
// verdict to server-rendered offer cards, never the weekly table.
export function venueOfferWindow(place: VenueHours, now: Date) {
  if (!mayAssertOpenState(place.hours_verified, place.hours_updated_at, now)) return null;
  const status = getOpenStatus(place.hours, { verified: true }, now);
  if (!isOpenNow(status)) return null;
  const until = hoursStatusExpiresAt(status, now, place.hours_updated_at, place.hours?._official?.expires_at);
  return until && Date.parse(until) > now.getTime()
    ? { venueOpenAt: now.toISOString(), venueOpenUntil: Date.parse(until) }
    : null;
}

export function venueOpenForOffer(place: VenueHours, now: Date): boolean {
  return venueOfferWindow(place, now) !== null;
}
