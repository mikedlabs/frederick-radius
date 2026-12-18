import { describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => {
  const observed = "2026-12-18T12:00:00.000Z";
  const hours = { fri: [{ open: "08:00", close: "17:00" }] };
  const good = { hours, hours_verified: true, hours_updated_at: observed, hours_policy_strict: false };
  const evidence = {
    slug: "right", source_url: "https://example.com/", observed_at: observed, expires_at: "2026-12-25T12:00:00Z",
    coverage_from: "2026-12-18", coverage_through: "2026-12-25", exceptions: [], kind: "merchant",
  };
  return [
    { ...good, slug: "ordinary" },
    { ...good, slug: "right", hours: { ...hours, _official: evidence } },
    { ...good, slug: "swapped", hours: { ...hours, _official: evidence } },
    { ...good, slug: "redated", hours: { ...hours, _official: { ...evidence, slug: "redated", observed_at: "2026-12-17T18:00:00Z" } } },
    { ...good, slug: "future", hours_updated_at: "2026-12-18T18:00:00.001Z" },
    { ...good, slug: "undated", hours_updated_at: undefined, hours_policy_strict: undefined },
    { ...good, slug: "unchecked", hours_verified: false },
    { ...good, slug: "stale", hours_updated_at: "2026-12-11T17:59:59Z" },
    { ...good, slug: "the-tasting-room-frederick" },
    { ...good, slug: "service", hours: { ...hours, _official: { ...evidence, slug: "service", qualification: {
      label: "Kitchen", scope: "kitchen", usage: "display_only", note: "Kitchen service only.",
    } } } },
  ];
});

vi.mock("@/data/places-client.json", () => ({ default: rows }));
vi.mock("@/data/places-client-hours.json", () => ({ default: rows }));

vi.mock("@/data/places-enrichment.json", () => ({
  default: {
    "inherited-clock": {
      google_place_id: "ChIJ-unique", display_name: "Fixture Books", has_hours: true,
      weekday_hours: ["Friday: 8:00 AM to 5:00 PM"], enriched_at: "2026-12-18T12:00:00.000Z",
    },
  },
}));

import { PLACES } from "@/data/places";
import { decoratePlace } from "./places";
import { clientPlaces } from "./places-client";
import { clientPlaceHours } from "./places-client-hours";

describe("live eligibility of full and schedule-only place records", () => {
  it("never borrows a verification flag, date or display text from a different source", () => {
    const now = new Date("2026-12-18T18:00:00Z");
    const place = {
      ...PLACES[0], slug: "inherited-clock", name: "Fixture Books", google_place_id: "ChIJ-unique",
      hours: { fri: [{ open: "08:00", close: "16:00" }] }, hours_verified: true,
      hours_updated_at: "2026-12-05T12:00:00Z",
    };
    const date = "2026-12-17T12:00:00Z";
    const stale = decoratePlace(place, undefined, now);
    expect(stale.hours_updated_at).toBe(place.hours_updated_at);
    expect(stale.open_status.state).toBe("unknown");
    const unverified = decoratePlace({ ...place, hours_updated_at: date, hours_verified: false }, undefined, now);
    expect(unverified.hours).toBeUndefined();
    const fresh = decoratePlace({ ...place, hours_updated_at: date }, undefined, now);
    expect(fresh.open_status).toMatchObject({ state: "open", closesAt: "16:00" });
    expect(fresh.google_hours).toBeUndefined();
  });

  it("rejects stale, unverified and misbound rows even when older builds permitted them", () => {
    const now = new Date("2026-12-18T18:00:00.000Z");
    const full = clientPlaces(now);
    const valid = ["ordinary", "right", "service"];
    expect(full.filter(p => p.hours_verified).map(p => p.slug)).toEqual(valid);
    expect(clientPlaceHours(now).map(p => p.slug)).toEqual(valid);
    expect(full.filter(p => p.open_status.state === "open").map(p => p.slug)).toEqual(["ordinary", "right"]);
    expect(full.find(p => p.slug === "service")?.open_status.state).toBe("unknown");
    for (const p of full.filter(row => !valid.includes(row.slug))) {
      expect(p.open_status.state).toBe("unknown");
      expect(p.hours).toBeUndefined();
    }
  });
});
