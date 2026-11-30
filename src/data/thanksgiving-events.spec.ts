import { describe, expect, it } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import { applyVenueTimeCorrection } from "./thanksgiving-events";

const GUIDE_URL =
  "https://www.celebratefrederick.com/events/holidays/candlelight-house-tour/";

function makeCandlelightEvent(
  overrides: Partial<EventWithMeta> = {},
): EventWithMeta {
  return {
    slug: "candlelight-house-tour-2026-12-05",
    title: "Candlelight House Tour",
    description: "Annual historic home tour in downtown Frederick.",
    starts_at: "2026-12-05T17:00:00.000Z",
    ends_at: "2026-12-05T21:00:00.000Z",
    timezone: "America/New_York",
    venue_name: "City Hall",
    address: "101 N Court St, Frederick, MD 21701",
    geom: { lng: -77.4105, lat: 39.4143 },
    municipality: "frederick",
    category: "community",
    audience: [],
    is_free: false,
    source: "celebrate",
    is_verified: true,
    source_id: "2609-1796472000-1796486400@www.celebratefrederick.com",
    source_url:
      "https://www.celebratefrederick.com/calendar-event/candlelight-house-tour-sunday/",
    license: "celebrate-frederick",
    confidence: "curated",
    first_seen_at: "2026-11-29T12:00:00.000Z",
    last_verified_at: "2026-11-29T12:00:00.000Z",
    geo_confidence: "venue_match",
    category_name: "Community",
    municipality_name: "Frederick",
    ...overrides,
  };
}

const SUNDAY_EVENT = makeCandlelightEvent({
  slug: "candlelight-house-tour-2026-12-06",
  source_id: "9358-1796576400-1796590800@www.celebratefrederick.com",
  source_url:
    "https://www.celebratefrederick.com/calendar-event/candlelight-house-tour-saturday/",
  starts_at: "2026-12-06T22:00:00.000Z",
  ends_at: "2026-12-07T02:00:00.000Z",
});

describe("applyVenueTimeCorrection (Candlelight House Tour)", () => {
  it("corrects Saturday Dec 5 from 12-4 PM ET to 5-9 PM ET and points to the organizer guide", () => {
    const fixed = applyVenueTimeCorrection(makeCandlelightEvent());
    expect(fixed.starts_at).toBe("2026-12-05T22:00:00.000Z");
    expect(fixed.ends_at).toBe("2026-12-06T02:00:00.000Z");
    expect(fixed.source_url).toBe(GUIDE_URL);
    expect(fixed.slug).toBe("candlelight-house-tour-2026-12-05");
    expect(fixed.source_id).toBe(
      "2609-1796472000-1796486400@www.celebratefrederick.com",
    );
  });

  it("corrects Sunday Dec 6 from 5-9 PM ET to 12-4 PM ET and points to the organizer guide", () => {
    const fixed = applyVenueTimeCorrection(SUNDAY_EVENT);
    expect(fixed.starts_at).toBe("2026-12-06T17:00:00.000Z");
    expect(fixed.ends_at).toBe("2026-12-06T21:00:00.000Z");
    expect(fixed.source_url).toBe(GUIDE_URL);
    expect(fixed.slug).toBe("candlelight-house-tour-2026-12-06");
    expect(fixed.source_id).toBe(
      "9358-1796576400-1796590800@www.celebratefrederick.com",
    );
  });

  it("is idempotent once corrected and leaves upstream organizer fixes untouched", () => {
    const saturdayFixed = applyVenueTimeCorrection(makeCandlelightEvent());
    expect(applyVenueTimeCorrection(saturdayFixed)).toBe(saturdayFixed);
    const sundayFixed = applyVenueTimeCorrection(SUNDAY_EVENT);
    expect(applyVenueTimeCorrection(sundayFixed)).toBe(sundayFixed);
  });

  it.each([
    ["cancelled status", { status: "cancelled" as const }],
    ["postponed status", { status: "postponed" as const }],
    ["all-day listing", { is_all_day: true }],
    ["different source", { source: "visit-frederick" as EventWithMeta["source"] }],
    ["different title", { title: "Holiday Walking Tour" }],
    ["different venue", { venue_name: "Baker Park" }],
    ["different source_id", { source_id: "9999@www.celebratefrederick.com" }],
    ["different source_url", { source_url: GUIDE_URL }],
    ["updated start time", { starts_at: "2026-12-05T18:00:00.000Z" }],
    ["updated end time", { ends_at: "2026-12-05T20:00:00.000Z" }],
  ])("does not alter the event when %s differs", (_label, overrides) => {
    const raw = makeCandlelightEvent(overrides);
    expect(applyVenueTimeCorrection(raw)).toBe(raw);
  });
});
