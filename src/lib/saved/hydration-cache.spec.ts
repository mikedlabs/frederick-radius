// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceCardData } from "@/lib/loaders/places";
import type { EventWithMeta } from "@/lib/loaders/events";
import {
  SAVED_HYDRATION_CACHE_TTL_MS,
  cacheSavedEvents,
  cacheSavedPlaces,
  readCachedSavedEvents,
  readCachedSavedPlaces,
  warmSavedHydration,
} from "./hydration-cache";

const samplePlace = (slug: string): PlaceCardData =>
  ({
    slug,
    name: "Thai Table",
    category: "restaurant",
    municipality: "frederick",
    geom: { lng: -77.41, lat: 39.41 },
    hours_verified: true,
    hours: {
      mon: [{ open: "11:00", close: "21:00" }],
      tue: [{ open: "11:00", close: "21:00" }],
      wed: [{ open: "11:00", close: "21:00" }],
      thu: [{ open: "11:00", close: "21:00" }],
      fri: [{ open: "11:00", close: "21:00" }],
      sat: [{ open: "11:00", close: "21:00" }],
      sun: [{ open: "11:00", close: "21:00" }],
    },
    open_status: { state: "unknown" },
  }) as PlaceCardData;

const sampleEvent = (slug: string): EventWithMeta =>
  ({
    slug,
    title: "Evening Concert",
    starts_at: "2026-12-05T23:00:00Z",
    category: "live-music",
    municipality: "frederick",
    source: "curated",
  }) as unknown as EventWithMeta;

describe("saved hydration cache", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    Reflect.deleteProperty(navigator, "connection");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "connection");
  });

  it("returns fresh cached places with live open status and requires live lookup for uncached slugs", () => {
    const cachedAt = Date.parse("2026-11-30T17:00:00Z"); // 12:00 PM ET (Monday, open 11-21)
    cacheSavedPlaces(["thai-table-frederick", "gone-place"], [samplePlace("thai-table-frederick")], cachedAt);

    const hit = readCachedSavedPlaces(["thai-table-frederick"], cachedAt + 10_000);
    expect(hit.complete).toBe(true);
    expect(hit.places.get("thai-table-frederick")?.open_status.state).toBe("open");

    const partial = readCachedSavedPlaces(["thai-table-frederick", "gone-place"], cachedAt + 10_000);
    expect(partial.complete).toBe(false);
    expect(partial.places.size).toBe(1);

    const expired = readCachedSavedPlaces(
      ["thai-table-frederick"],
      cachedAt + SAVED_HYDRATION_CACHE_TTL_MS + 1,
    );
    expect(expired.complete).toBe(false);
    expect(expired.places.size).toBe(0);
  });

  it("caches resolved saved events by canonical and alias slugs without caching transient failures", () => {
    const cachedAt = Date.parse("2026-11-30T17:00:00Z");
    const event = sampleEvent("concert-new");
    cacheSavedEvents(
      {
        events: [event],
        resolvedSlugs: [{ requestedSlug: "concert-old", canonicalSlug: "concert-new" }],
        missingSlugs: ["removed-event"],
        unresolvedSlugs: ["flaky-event"],
        degraded: true,
      },
      cachedAt,
    );

    const hit = readCachedSavedEvents(["concert-old"], cachedAt + 1_000);
    expect(hit.complete).toBe(true);
    expect(hit.events.get("concert-old")?.slug).toBe("concert-new");

    expect(readCachedSavedEvents(["concert-old", "removed-event"], cachedAt + 1_000).complete).toBe(false);
    expect(readCachedSavedEvents(["flaky-event"], cachedAt + 1_000).complete).toBe(false);
  });

  it("warms saved place slugs on demand and skips warming when saveData is enabled", async () => {
    window.localStorage.setItem(
      "fr:saved:v1",
      JSON.stringify([{ type: "place", id: "thai-table-frederick", saved_at: "2026-11-30T00:00:00Z" }]),
    );
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ places: [samplePlace("thai-table-frederick")] }),
    });

    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
    warmSavedHydration();
    expect(fetchMock).not.toHaveBeenCalled();

    Reflect.deleteProperty(navigator, "connection");
    warmSavedHydration();
    warmSavedHydration(); // deduplicated while in flight
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(readCachedSavedPlaces(["thai-table-frederick"]).complete).toBe(true);
    });
  });
});
