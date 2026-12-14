// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { eventTravel, type EventTravel } from "@/lib/events/event-travel";
import { MARC_HOLIDAY_URL } from "@/lib/transit-service-calendar";
import GettingThere from "./GettingThere";

const now = new Date("2026-12-10T17:00:00Z");
const show = {
  title: "Winter concert", description: "", venue_name: "Community room", address: "50 DePaul Street",
  starts_at: "2026-12-16T19:00:00-05:00", ends_at: "2026-12-16T21:30:00-05:00",
  published_time: "range", geo_confidence: "exact_address", geom: { lat: 39.70536, lng: -77.32479 },
} as const;

function render(travel: EventTravel) {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(createElement(GettingThere, { travel }));
  return root;
}

describe("Getting there", () => {
  it("keeps walking and driving first even when the only nearby travel data is a bus stop", () => {
    const trip = eventTravel(show, null, now)!;
    const root = render(trip);
    const primary = Array.from(root.querySelectorAll("a")).filter(a => !a.closest("details"));
    expect(primary.map(link => link.textContent)).toEqual(["Walk to venue", "Drive to venue"]);
    expect(primary.map(link => new URL(link.href).searchParams.get("travelmode"))).toEqual(["walking", "driving"]);
    for (const link of primary) {
      const params = new URL(link.href).searchParams;
      expect(params.get("destination")).toBe("39.70536,-77.32479");
      expect(params.has("origin")).toBe(false);
    }
    const transit = root.querySelector('a[href="/transit?stop=163120#my-stop-heading"]')!.closest("details")!;
    expect(transit.open).toBe(false);
    expect(transit.querySelector("summary")?.textContent).toBe("By bus");
    expect(transit.textContent).toContain("Plan bus ride home");
    expect(root.textContent).not.toContain("Drive to garage");
  });

  it("keeps both holiday notices with the transit option and omits a cancelled bus ride home", () => {
    const trip = eventTravel({
      ...show, venue_name: "Weinberg Center for the Arts", address: "20 W Patrick St",
      geom: { lat: 39.4141261, lng: -77.4116974 },
      starts_at: "2026-12-24T21:00:00-05:00", ends_at: "2026-12-25T00:30:00-05:00",
    }, null, now)!;
    const root = render(trip);
    const transit = root.querySelector(`a[href="${MARC_HOLIDAY_URL}"]`)!.closest("details")!;
    expect(transit.open).toBe(false);
    expect(transit.querySelector("summary")?.textContent).toBe("Bus and train · Service change");
    expect(transit.textContent).toContain(trip.bus!.outbound!.text);
    expect(transit.textContent).toContain(trip.bus!.returning!.text);
    expect(transit.textContent).toContain(trip.rail!.outbound!.notice);
    expect(transit.textContent).toContain(trip.rail!.returning!.notice);
    expect(transit.textContent).toContain("Plan bus trip");
    expect(root.textContent).not.toContain("Plan bus ride home");
    expect(root.textContent).toContain("Walk back to Court Street Garage");
  });

  it("shows a single county cancellation without offering either bus leg", () => {
    const root = render(eventTravel({
      ...show, starts_at: "2026-12-25T15:00:00-05:00", ends_at: "2026-12-25T17:00:00-05:00",
    }, null, now)!);
    expect(root.textContent).toContain("By bus · Service change");
    expect(root.querySelectorAll('a[href*="travelmode=transit"]')).toHaveLength(0);
    expect(root.querySelectorAll('a[href*="frederickcountymd.gov"]')).toHaveLength(1);
    expect(root.textContent).toContain("Drive to venue");
  });

  it("preserves the venue’s own parking source without suggesting another garage", () => {
    const venue = { slug: "hootch-and-banter-frederick", geom: { lng: -77.411407, lat: 39.4130041 } };
    const trip = eventTravel({ ...show, venue_place_slug: venue.slug, venue_name: "Hootch & Banter", geom: venue.geom }, venue, now)!;
    const root = render(trip);
    expect(root.textContent).toContain(trip.note!.text);
    expect(root.textContent).toContain(`Checked ${trip.note!.checked}`);
    expect(root.querySelector(`a[href="${trip.note!.url}"]`)?.textContent).toBe("Parking source");
    expect(root.textContent).toContain("Drive to venue");
    expect(root.textContent).not.toContain("Drive to garage");
  });
});
