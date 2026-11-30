import type { PlaceCardData } from "@/lib/loaders/places";
import type { EventWithMeta } from "@/lib/loaders/events";
import type { EventsBySlugsResolution } from "@/lib/loaders/eventsBySlugs";
import { getOpenStatus } from "@/lib/hours";
import { MAX_FOLLOWED_PLACES } from "@/lib/follows-contract";
import { normalizeRequestedEventSlugList } from "@/lib/events/eventSlugBatch";
import { fetchSavedEventsHydration } from "@/lib/events/saved-event-hydration";

export const SAVED_HYDRATION_CACHE_TTL_MS = 180_000;
const SAVED_ITEMS_KEY = "fr:saved:v1";
const RECENT_PLACES_KEY = "fr:recent-places:v1";
const NOTES_KEY = "fr:notes:v1";
const BEEN_KEY = "fr:been:v1";

type SavedCacheState = {
  places: Map<string, { place: PlaceCardData; at: number }>;
  events: Map<string, { event: EventWithMeta; at: number }>;
  warmPlacesInFlight?: Promise<void>;
  warmEventsInFlight?: Promise<void>;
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

function browserSavesData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(connection?.saveData);
}

function isFresh(at: number, nowMs: number): boolean {
  const age = nowMs - at;
  return age >= 0 && age <= SAVED_HYDRATION_CACHE_TTL_MS;
}

/** Recompute clock-dependent open status so cached cards stay accurate to the minute. */
function withLiveOpenStatus(place: PlaceCardData, now: Date): PlaceCardData {
  if (!place.hours) return place;
  return {
    ...place,
    open_status: getOpenStatus(place.hours, { verified: place.hours_verified ?? false }, now),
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

function readLocalSavedSlugs(): { placeSlugs: string[]; eventSlugs: string[] } {
  if (typeof window === "undefined") return { placeSlugs: [], eventSlugs: [] };
  const placeSet = new Set<string>();
  const eventList: string[] = [];
  try {
    const rawSaved = window.localStorage.getItem(SAVED_ITEMS_KEY);
    if (rawSaved) {
      const parsed = JSON.parse(rawSaved) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== "object") continue;
          const record = item as { type?: unknown; id?: unknown };
          if (record.type === "place" && typeof record.id === "string" && record.id.trim()) {
            placeSet.add(record.id.trim());
          } else if (record.type === "event" && typeof record.id === "string" && record.id.trim()) {
            eventList.push(record.id.trim());
          }
        }
      }
    }
  } catch {
    // Storage reads are optional during speculative warming.
  }
  for (const key of [RECENT_PLACES_KEY, BEEN_KEY]) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (typeof entry === "string" && entry.trim()) placeSet.add(entry.trim());
        }
      }
    } catch {
      // Ignore unavailable storage.
    }
  }
  try {
    const rawNotes = window.localStorage.getItem(NOTES_KEY);
    if (rawNotes) {
      const parsed = JSON.parse(rawNotes) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const slug of Object.keys(parsed as Record<string, unknown>)) {
          if (slug.trim()) placeSet.add(slug.trim());
        }
      }
    }
  } catch {
    // Ignore unavailable storage.
  }
  return {
    placeSlugs: Array.from(placeSet),
    eventSlugs: normalizeRequestedEventSlugList(eventList),
  };
}

/** Speculatively hydrate device-saved places and events when reaching for the Saved tab. */
export function warmSavedHydration(): void {
  if (browserSavesData()) return;
  const state = getState();
  if (!state) return;
  const { placeSlugs, eventSlugs } = readLocalSavedSlugs();

  if (placeSlugs.length > 0 && !state.warmPlacesInFlight) {
    const cached = readCachedSavedPlaces(placeSlugs);
    if (!cached.complete) {
      const missingOrStale = placeSlugs.filter((slug) => !cached.places.has(slug));
      const request = (async () => {
        const fetched: PlaceCardData[] = [];
        for (let offset = 0; offset < missingOrStale.length; offset += MAX_FOLLOWED_PLACES) {
          const batch = missingOrStale.slice(offset, offset + MAX_FOLLOWED_PLACES);
          const response = await fetch(`/api/places/by-slugs?slugs=${encodeURIComponent(batch.join(","))}`);
          if (!response.ok) return;
          const data = (await response.json()) as { places?: PlaceCardData[] };
          if (Array.isArray(data.places)) fetched.push(...data.places);
        }
        cacheSavedPlaces(missingOrStale, fetched);
      })()
        .catch(() => undefined)
        .finally(() => {
          if (state.warmPlacesInFlight === request) state.warmPlacesInFlight = undefined;
        });
      state.warmPlacesInFlight = request;
    }
  }

  if (eventSlugs.length > 0 && !state.warmEventsInFlight) {
    const cached = readCachedSavedEvents(eventSlugs);
    if (!cached.complete) {
      const request = fetchSavedEventsHydration(eventSlugs)
        .then((result) => {
          cacheSavedEvents(result);
        })
        .catch(() => undefined)
        .finally(() => {
          if (state.warmEventsInFlight === request) state.warmEventsInFlight = undefined;
        });
      state.warmEventsInFlight = request;
    }
  }
}
