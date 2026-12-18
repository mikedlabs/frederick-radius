import type { PlaceCardData } from "@/lib/loaders/places";
import type { EventWithMeta } from "@/lib/loaders/events";
import type { EventsBySlugsResolution } from "@/lib/loaders/eventsBySlugs";
import { currentPlaceHours } from "@/lib/hours-availability";
import { clientPlaceOperationalState } from "@/lib/place-operational-policy";
export const SAVED_HYDRATION_CACHE_TTL_MS = 180_000;

type SavedCacheState = {
  places: Map<string, { place: PlaceCardData; at: number }>;
  events: Map<string, { event: EventWithMeta; at: number }>;
};

// Keyed by active fetch implementation so one browser session shares hydrated
// Saved cards across tab switches while isolated test mocks never collide.
const cacheByFetch = new WeakMap<typeof fetch, SavedCacheState>();

function getState(): SavedCacheState | null {
  if (typeof globalThis.fetch !== "function") return null;
  let state = cacheByFetch.get(globalThis.fetch);
  if (!state) {
    state = {
      places: new Map(),
      events: new Map(),
    };
    cacheByFetch.set(globalThis.fetch, state);
  }
  return state;
}

function isFresh(at: number, nowMs: number): boolean {
  const age = nowMs - at;
  return age >= 0 && age <= SAVED_HYDRATION_CACHE_TTL_MS;
}

/** Recompute clock-dependent open status so cached cards stay accurate to the minute. */
function withLiveOpenStatus(place: PlaceCardData, now: Date): PlaceCardData {
  const operational = clientPlaceOperationalState(place, now);
  const schedule = currentPlaceHours(place, now, operational.mayAssertHours);
  return {
    ...place,
    is_operational: operational.status,
    ...schedule,
    google_hours: schedule.hours_verified ? place.google_hours : undefined,
  };
}

export function cacheSavedPlaces(
  requested: readonly string[],
  places: readonly PlaceCardData[],
  nowMs: number = Date.now(),
): void {
  const state = getState();
  if (!state) return;
  const returned = new Set<string>();
  for (const place of places) {
    returned.add(place.slug);
    state.places.set(place.slug, { place, at: nowMs });
  }
  for (const slug of requested) {
    if (!returned.has(slug)) state.places.delete(slug);
  }
}

export function readCachedSavedPlaces(
  slugs: readonly string[],
  nowMs: number = Date.now(),
): { places: Map<string, PlaceCardData>; complete: boolean } {
  const state = getState();
  const places = new Map<string, PlaceCardData>();
  if (!state || slugs.length === 0) {
    return { places, complete: false };
  }
  const now = new Date(nowMs);
  let complete = true;
  for (const slug of slugs) {
    const entry = state.places.get(slug);
    if (entry && isFresh(entry.at, nowMs)) {
      places.set(slug, withLiveOpenStatus(entry.place, now));
      continue;
    }
    complete = false;
  }
  return { places, complete };
}

export function cacheSavedEvents(
  result: EventsBySlugsResolution,
  nowMs: number = Date.now(),
): void {
  const state = getState();
  if (!state) return;
  const byCanonical = new Map<string, EventWithMeta>();
  for (const event of result.events) {
    byCanonical.set(event.slug, event);
    state.events.set(event.slug, { event, at: nowMs });
  }
  for (const binding of result.resolvedSlugs) {
    const event = byCanonical.get(binding.canonicalSlug);
    if (event) state.events.set(binding.requestedSlug, { event, at: nowMs });
  }
  for (const slug of result.missingSlugs) {
    if (!byCanonical.has(slug)) state.events.delete(slug);
  }
}

export function readCachedSavedEvents(
  slugs: readonly string[],
  nowMs: number = Date.now(),
): {
  events: Map<string, EventWithMeta>;
  complete: boolean;
} {
  const state = getState();
  const events = new Map<string, EventWithMeta>();
  if (!state || slugs.length === 0) {
    return { events, complete: false };
  }
  let complete = true;
  for (const slug of slugs) {
    const entry = state.events.get(slug);
    if (entry && isFresh(entry.at, nowMs)) {
      events.set(slug, entry.event);
      events.set(entry.event.slug, entry.event);
      continue;
    }
    complete = false;
  }
  return { events, complete };
}
