import { describe, expect, it } from "vitest";
import {
  decoratePlace,
  getOpenNowSnapshot,
  getPlaceBySlug,
  publicPlaces,
  storedStaleGoogleHoursForPlace,
} from "./places";

describe("storedStaleGoogleHoursForPlace", () => {
  const NOV_2026 = new Date("2026-11-30T18:00:00Z");

  it("returns stored August 2026 Google Places hours for stale-only places without affecting live open-now state", () => {
    const slug = "cugino-forno-frederick";
    const place = getPlaceBySlug(slug);
    expect(place).not.toBeNull();
    // Hard isolation invariant: canonical decorated place keeps hours hidden and open_status unknown.
    expect(place!.hours).toBeUndefined();
    expect(place!.hours_verified).toBe(false);
    expect(place!.google_hours).toBeUndefined();
    expect(place!.open_status.state).toBe("unknown");

    const stale = storedStaleGoogleHoursForPlace(slug, NOV_2026);
    expect(stale).not.toBeNull();
    expect(stale!.checkedLabel).toBe("Aug 2026");
    expect(stale!.weekdayLines).toHaveLength(7);
    expect(stale!.weekdayLines[0]).toMatch(/^Monday:\s+/);
    // Clean text hygiene: zero em dashes or en dashes in rendered schedule lines.
    for (const line of stale!.weekdayLines) {
      expect(line).not.toMatch(/[—–]/);
    }
  });

  it("returns null once fresh verified hours exist (including after a Places refresh)", () => {
    // Verified-fresh free source (website/merchant/OSM/official)
    expect(storedStaleGoogleHoursForPlace("dublin-roasters-frederick", NOV_2026)).toBeNull();

    // When the August 2026 Google check is still fresh, decoratePlace asserts verified hours
    // and storedStaleGoogleHoursForPlace automatically yields to the fresh data.
    const AUG_2026 = new Date("2026-08-23T16:00:00Z");
    expect(storedStaleGoogleHoursForPlace("cugino-forno-frederick", AUG_2026)).toBeNull();
  });

  it("respects first-party enrollment and human hours patches", () => {
    expect(storedStaleGoogleHoursForPlace("the-curious-iguana-frederick", NOV_2026)).toBeNull();
    expect(storedStaleGoogleHoursForPlace("sumittra-thai-cuisine", NOV_2026)).toBeNull();
    expect(storedStaleGoogleHoursForPlace("lima-soul-restaurant-frederick", NOV_2026)).toBeNull();
  });

  it("never lets stale-only places enter the Open Right Now snapshot", () => {
    const places = publicPlaces();
    const staleOnlySlugs = new Set<string>();
    for (const raw of places) {
      const decorated = decoratePlace(raw, undefined, NOV_2026);
      const stale = storedStaleGoogleHoursForPlace(raw.slug, NOV_2026);
      if (stale) {
        expect(decorated.hours).toBeUndefined();
        expect(decorated.hours_verified).toBe(false);
        expect(decorated.open_status.state).toBe("unknown");
        staleOnlySlugs.add(raw.slug);
      }
    }
    expect(staleOnlySlugs.size).toBeGreaterThan(700);

    const openNow = getOpenNowSnapshot(NOV_2026);
    expect(openNow.count).toBeGreaterThan(0);
    for (const item of openNow.places) {
      expect(staleOnlySlugs.has(item.slug)).toBe(false);
    }
  });
});
