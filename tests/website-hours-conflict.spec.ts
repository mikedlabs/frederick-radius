import { afterEach, describe, expect, it, vi } from "vitest";
import WEBSITE from "@/data/places-website-hours.json";
import * as places from "@/lib/loaders/places";
import { applyLivePlaceEvidence } from "@/lib/live-place-evidence";
import { openingHoursJsonLd } from "@/lib/seo/jsonld";
import { indexWebsiteHoursArtifact, websiteHoursForPlace } from "@/lib/website-hours";
import { buildListingMaintenanceReport } from "../scripts/lib/listing-maintenance";
import { refreshWebsiteHours } from "../scripts/refresh-website-hours";

const slug = "the-perfect-blend-cafe";
const retained = WEBSITE.places.find(row => row.slug === slug)!;
const cafe = places.publicPlaces().find(place => place.slug === slug)!;
const index = indexWebsiteHoursArtifact(WEBSITE);

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("reviewed website hours conflict", () => {
  it.each([
    "bakehouse",
    "wing-n-pizza-shack-brunswick",
    "rare-morsel",
    "catoctin-breeze-vineyard-thurmont",
    "simple-theory-wine-co-frederick",
    "elk-run-winery-mount-airy",
  ])(
    "withholds hours from all sources for the reviewed conflict at %s", (slug) => {
      const now = new Date("2026-12-09T17:00:00Z");
      const place = places.publicPlaceBySlug(slug)!;
      const reviewed = places.decoratePlace(place, undefined, now);
      expect(websiteHoursForPlace(place, index, now)).toEqual({ enrolled: true });
      expect(reviewed.hours_source).toBe("first_party");
      expect(reviewed.hours_verified).toBe(false);
      expect(reviewed.hours).toBeUndefined();
      expect(reviewed.open_status.state).toBe("unknown");
      expect(places.storedStaleGoogleHoursForPlace(slug, now)).toBeNull();
      expect(openingHoursJsonLd(reviewed.hours)).toBeUndefined();
    },
  );

  it.each(["2026-12-06T16:00:00Z", "2026-12-08T16:00:00Z"])(
    "preserves the hold, evidence clock and source precedence at %s", (timestamp) => {
      const now = new Date(timestamp);
      expect(websiteHoursForPlace(cafe, index, now)).toEqual({ enrolled: true });
      const place = places.decoratePlace(cafe, undefined, now);
      expect(place.hours_source).toBe("first_party");
      expect(place.hours).toBeUndefined();
      expect(place.hours_verified).toBe(false);
      expect(place.google_hours).toBeUndefined();
      expect(place.open_status.state).toBe("unknown");
      expect(places.storedStaleGoogleHoursForPlace(slug, now)).toBeNull();
      expect(openingHoursJsonLd(place.hours)).toBeUndefined();
      expect(place.google_place_id).toBeTruthy();
      const withProvider = applyLivePlaceEvidence(place, {
        slug, placeId: place.google_place_id!, observedAt: now.toISOString(), businessStatus: null,
        weekdayHours: ["Monday: 7:00 AM – 4:00 PM"],
      }, now);
      expect(withProvider.hours).toBeUndefined();

      const report = buildListingMaintenanceReport({
        places: [place], asOf: now, gitSha: "a".repeat(40),
        dataVersion: `sha256:${"a".repeat(64)}`, websiteHours: index,
      });
      expect(report.rows[0].hours).toMatchObject({
        state: "needs_review", reason: "website_hours_conflict", source_kind: "first_party",
        source_url: retained.source_url, observed_at: retained.observed_at, expires_at: retained.expires_at,
        expiring_within_48h: false,
      });
    },
  );

  it("keeps the complete prior record during a scheduled refresh without fetching the conflicted page", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(Date.parse(retained.expires_at) + 1));
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      vi.spyOn(places, "publicPlaces").mockReturnValue([cafe]);
      const next = await refreshWebsiteHours(["--dry-run"]);
      expect(fetch).not.toHaveBeenCalled();
      const expectedSlugs = [
        "bakehouse",
        "catoctin-breeze-vineyard-thurmont",
        "elk-run-winery-mount-airy",
        "simple-theory-wine-co-frederick",
        slug,
      ];
      expect(next.places.map(row => row.slug).sort()).toEqual(expectedSlugs);
      for (const row of next.places) {
        expect(row).toEqual(WEBSITE.places.find(previous => previous.slug === row.slug));
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
