import { describe, expect, it } from "vitest";
import TRANSIT from "@/data/transit.json";
import { eventTravel } from "./event-travel";

const now = new Date("2026-12-10T17:00:00Z");
const venue = {
  slug: "weinberg-center-for-the-arts-frederick",
  geom: { lat: 39.4141261, lng: -77.4116974 },
  is_operational: "operational",
} as const;
const show = {
  title: "Winter concert", description: "", venue_name: "Weinberg Center for the Arts",
  address: "20 W Patrick St", venue_place_slug: venue.slug,
  starts_at: "2026-12-16T19:00:00-05:00", ends_at: "2026-12-16T21:30:00-05:00",
  published_time: "range", geo_confidence: "area", geom: { lat: 39.4143, lng: -77.4109 },
} as const;

describe("Event travel", () => {
  it("uses the resolved venue, the exact platform and the city's garage, not the feed center", () => {
    const trip = eventTravel(show, venue, now)!;
    expect(trip.point).toEqual(venue.geom);
    expect(trip.walkUntil).toBe(Date.parse(show.ends_at));
    expect(trip.garage).toMatchObject({ name: "Court Street Garage", address: "2 S Court St, Frederick, MD", distance: "237 ft" });
    expect(trip.garage?.rates).toContain("Sat 8 AM");
    expect(trip.bus).toMatchObject({ name: "Square Corner", id: "162876", distance: "249 ft" });
    expect(trip.rail?.name).toBe("Frederick");
    expect(trip.endLabel).toMatch(/9:30\s*PM/);
    expect(JSON.stringify(trip).length).toBeLessThan(1800);
  });

  it("reports only route membership from the applicable static feed", () => {
    const day = TRANSIT.staticFeed.serviceWindowStart;
    const start = new Date(day + "T16:00:00Z");
    const current = { ...show, starts_at: start.toISOString(), ends_at: new Date(+start + 3_600_000).toISOString() };
    expect(eventTravel(current, venue, start)?.bus?.routes).toEqual(["40", "61", "BJS"]);
    const future = { ...show, starts_at: "2099-02-12T18:00:00Z", ends_at: "2099-02-12T20:00:00Z" };
    expect(eventTravel(future, venue, now)?.bus?.routes).toEqual([]);
  });

  it("supports a standalone street address with only a bus, and omits areas with no travel data", () => {
    const single = { ...show, geo_confidence: "exact_address", venue_place_slug: undefined, venue_name: "Community room",
      address: "50 DePaul Street", geom: { lat: 39.70536, lng: -77.32479 } } as const;
    expect(eventTravel(single, null, now)).toMatchObject({ bus: { id: "163120" }, garage: null, rail: null });
    expect(eventTravel({ ...single, geom: { lat: 39.64, lng: -77.32 } }, null, now)).toBeNull();
  });

  it("follows a sourced parking note even if a different garage is closer", () => {
    const host = { slug: "hootch-and-banter-frederick", geom: { lng: -77.411407, lat: 39.4130041 } };
    const trip = eventTravel({ ...show, venue_name: "Hootch & Banter", venue_place_slug: host.slug }, host, now)!;
    expect(trip.note?.text).toContain("Carroll Creek");
    expect(trip.note?.url).toMatch(/^https:\/\//);
    expect(trip.note?.checked).toBeTruthy();
    expect(trip.garage).toBeNull();
  });

  it("checks both local dates for an overnight event", () => {
    const overnight = { ...show, starts_at: "2026-12-24T21:00:00-05:00", ends_at: "2026-12-25T00:30:00-05:00" };
    const trip = eventTravel(overnight, venue, now)!;
    expect(trip.bus?.outbound?.kind).toBe("modified");
    expect(trip.bus?.returning?.kind).toBe("cancelled");
    expect(trip.rail?.outbound?.kind).toBe("reduced");
    expect(trip.rail?.returning?.kind).toBe("cancelled");
    expect(trip.endLabel).toContain("Dec 25");
    const festival = eventTravel({ ...overnight, ends_at: "2026-12-25T21:00:00-05:00" }, venue, now)!;
    expect(festival.endLabel).toBeNull();
    expect(festival.bus?.returning?.kind).toBe("modified");
  });

  it("never treats a hidden, synthetic or all-day end as a trip time", () => {
    expect(eventTravel({ ...show, published_time: "start" }, venue, now)?.walkUntil).toBe(Date.parse(show.starts_at));
    expect(eventTravel({ ...show, is_all_day: true }, venue, now)?.walkUntil).toBeNull();
    expect(eventTravel({ ...show, published_time: "start" }, venue, now)?.endLabel).toBeNull();
    expect(eventTravel({ ...show, is_all_day: true }, venue, now)?.endLabel).toBeNull();
    expect(eventTravel({ ...show, published_time: undefined, source: "hood", ends_at: "2026-12-16T21:00:00-05:00" }, venue, now)?.endLabel).toBeNull();
    expect(eventTravel({ ...show, ends_at: show.starts_at }, venue, now)?.endLabel).toBeNull();
  });

  it("declines non-visits, ambiguous locations and unconfirmed venue matches", () => {
    expect(eventTravel(show, null, now)).toBeNull();
    expect(eventTravel(show, { ...venue, slug: "different" }, now)).toBeNull();
    expect(eventTravel(show, { ...venue, geom: { lat: 0, lng: 0 } }, now)).toBeNull();
    expect(eventTravel(show, { ...venue, is_operational: "closed_temporarily" }, now)).toBeNull();
    expect(eventTravel(show, { ...venue, operational_correction: { fallback_status: "closed_permanently", review_after: "2026-12-15" } }, now)).toBeNull();
    expect(eventTravel(show, venue, new Date("2026-12-17T12:00Z"))).toBeNull();
    for (const changes of [
      { attendance_mode: "online" }, { status: "cancelled" }, { status: "postponed" },
      { title: "Cancelled: Winter concert" }, { description: "Multiple venues downtown" },
      { placement: "needs_review" }, { starts_at: "not a date" },
    ] as const) expect(eventTravel({ ...show, ...changes }, venue, now)).toBeNull();
  });
});
