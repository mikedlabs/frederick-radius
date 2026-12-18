import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import HOURS_RAW from "@/data/places-client-hours.json" with { type: "json" };
import PLACES_RAW from "@/data/places-client.json" with { type: "json" };
import type { Hours, Place } from "@/data/places";
import { clientPlaceHours } from "./places-client-hours";
import { projectClientHours } from "./project-client-hours";

type HoursRow = {
  slug: string;
  hours: Hours;
  hours_verified: true;
  hours_updated_at?: string;
  hours_source?: Place["hours_source"];
  hours_policy_strict: boolean;
};

type ClientPlaceRow = {
  slug: string;
  hours?: Hours;
  hours_verified?: boolean;
  hours_updated_at?: string;
  hours_source?: Place["hours_source"];
  hours_policy_strict: boolean;
};

describe("map time-scrubber hours payload", () => {
  it("contains only the compact fields AppMap needs", () => {
    const rows = HOURS_RAW as HoursRow[];
    expect(Array.isArray(rows)).toBe(true);

    for (const row of rows) {
      expect(row.slug).toEqual(expect.any(String));
      expect(row.slug.length).toBeGreaterThan(0);
      expect(row.hours).toEqual(expect.any(Object));
      expect(row.hours_verified).toBe(true);
      expect(row.hours_policy_strict).toEqual(expect.any(Boolean));
      expect(Object.keys(row).sort()).toEqual(
        [
          "hours",
          "hours_policy_strict",
          "hours_source",
          "hours_updated_at",
          "hours_verified",
          "is_operational",
          "operational_correction",
          "slug",
        ].filter(key => key in row),
      );
    }
  });

  it("is generated from the public client catalog without photo data", () => {
    const hoursRows = HOURS_RAW as HoursRow[];
    const places = PLACES_RAW as unknown as ClientPlaceRow[];
    const placeBySlug = new Map(places.map((place) => [place.slug, place]));
    const publishableSchedules = places.filter(
      (place) => place.hours && place.hours_verified,
    );

    expect(hoursRows).toHaveLength(publishableSchedules.length);
    expect(JSON.stringify(places.flatMap(projectClientHours))).toBe(JSON.stringify(hoursRows));

    for (const row of hoursRows) {
      const place = placeBySlug.get(row.slug);
      expect(place, row.slug).toBeDefined();
      expect(row.hours, row.slug).toEqual(place?.hours);
      expect(row.hours_updated_at, row.slug).toBe(place?.hours_updated_at);
      expect(row.hours_source, row.slug).toBe(place?.hours_source);
      expect(row.hours_policy_strict, row.slug).toBe(place?.hours_policy_strict);
    }

    const serialized = JSON.stringify(hoursRows);
    expect(serialized).not.toContain("google_photo_url");
    expect(serialized.length).toBeLessThan(JSON.stringify(places).length / 2);
  });

  it("preserves the source gate without rejecting a legacy dated weekly schedule", () => {
    const observed_at = "2026-12-18T12:00:00Z";
    const hours = { fri: [{ open: "09:00", close: "18:00" }] };
    const base = { hours, hours_verified: true, hours_updated_at: observed_at, hours_policy_strict: true };
    const official = { slug: "misbound", source_url: "https://example.com/", observed_at,
      expires_at: "2026-12-25T12:00:00Z", coverage_from: "2026-12-18", coverage_through: "2026-12-24", exceptions: [] };
    const rows = [
      ...projectClientHours({ ...base, slug: "legacy" }),
      ...projectClientHours({ ...base, slug: "missing", hours_source: "first_party" }),
      ...projectClientHours({ ...base, slug: "misbound", hours_source: "osm", hours: { ...hours, _official: official } }),
    ];
    expect(rows.map(row => row.hours_source)).toEqual([undefined, "first_party", "osm"]);
    expect(clientPlaceHours(new Date("2026-12-18T16:00:00Z"), rows).map(row => row.slug)).toEqual(["legacy"]);
  });

  it("preserves closures and expired operational corrections from the full record", () => {
    const place = { slug: "fixture", hours: { fri: [{ open: "08:00", close: "18:00" }] },
      hours_verified: true, hours_updated_at: "2026-12-18T12:00:00Z", hours_policy_strict: true };
    const rows = [
      ...projectClientHours(place),
      ...projectClientHours({ ...place, slug: "closed", is_operational: "closed_temporarily" }),
      ...projectClientHours({ ...place, slug: "lapsed", is_operational: "operational",
        operational_correction: { fallback_status: "closed_permanently", review_after: "2026-12-17" } }),
    ];
    expect(clientPlaceHours(new Date("2026-12-18T16:00:00Z"), rows).map(p => p.slug)).toEqual(["fixture"]);
  });

  it("keeps AppMap off the photo-rich client catalog", () => {
    const appMap = readFileSync(
      new URL("../../components/map/AppMap.tsx", import.meta.url),
      "utf8",
    );

    expect(appMap).toContain(
      'import("@/lib/loaders/places-client-hours")',
    );
    expect(appMap).not.toMatch(
      /import\(["']@\/lib\/loaders\/places-client["']\)/,
    );
    expect(appMap).not.toContain("@/data/places-client.json");
  });
});
