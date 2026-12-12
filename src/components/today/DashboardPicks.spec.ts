import { describe, expect, it } from "vitest";
import { reviewedEventVenuePhoto } from "@/components/event/eventVisuals";
import { encodeSpec } from "@/lib/plan/plan-token";
import type { EventWithMeta } from "@/lib/loaders/events";
import { stampEventProvenance } from "@/lib/provenance";
import { dashboardProgram } from "./DashboardPicks";
import { localDiscoveryPlaces } from "@/lib/today/discovery-places";
import { availableEvents, dashboardPicks, dashboardStarter, type DashboardEvent } from "./DashboardPicksTime";
import { cacheSavedEvents, SAVED_HYDRATION_CACHE_TTL_MS } from "@/lib/saved/hydration-cache";
import { getTownPhoto } from "@/lib/integrations/wikimedia";
import { dashboardPlanRows } from "./DashboardPlanRows";

const now = new Date("2026-12-12T21:00:00Z");
const show: DashboardEvent = {
  title: "Show", slug: "show", venue: "Carroll Creek", municipality: "frederick",
  starts_at: "2026-12-13T00:30:00Z", ends_at: "2026-12-13T02:00:00Z", time: "7:30 PM",
  visual: reviewedEventVenuePhoto("carroll-creek-linear-park-frederick"), inBrief: false,
};
const membership = { type: "event" as const, id: "show", saved_at: now.toISOString() };
const saved = [membership];
const returnTo = "/today?in=brunswick#day-plan";
const state = { saved, events: [show], now, selected: now, returnTo, places: new Set<string>(), outings: [] };

describe("Today dashboard", () => {
  it("projects only current, attributable public events with a single identity", async () => {
    const source = { slug: show.slug, source: "manual" as const, source_url: "https://www.cityoffrederickmd.gov/calendar/test", last_verified_at: now.toISOString() };
    const concert: EventWithMeta = {
      ...source, ...stampEventProvenance(source), confidence: "curated",
      title: "Evening concert", description: "Concert fixture.", category: "music", category_name: "Music",
      starts_at: show.starts_at, ends_at: show.ends_at!, timezone: "America/New_York", audience: [], is_free: true,
      venue_name: show.venue, venue_place_slug: "carroll-creek-linear-park-frederick", municipality: "frederick",
      municipality_name: "Frederick", address: "Frederick, MD", geom: { lng: -77.41, lat: 39.41 },
      geo_confidence: "venue_match", is_verified: true,
    };
    const project = (publicEvents: EventWithMeta[]) => dashboardProgram(Promise.resolve({
      unified: [concert], publicEvents, sourceHealth: { degraded: true, unavailable: ["example"], issues: [] },
    }), now, "county");
    const result = await project([concert]);
    expect(result.partial).toBe(true);
    expect(result.events.map(row => [row.slug, row.visual?.src])).toEqual([[concert.slug, show.visual?.src]]);
    expect((await project([])).events).toEqual([]);
    expect((await project([concert, { ...concert, venue_name: "Different site" }])).events).toEqual([]);
    expect((await project([{ ...concert, status: "cancelled" }])).events).toEqual([]);
    expect((await project([{ ...concert, last_verified_at: null }])).events).toEqual([]);
    expect((await project([{ ...concert, is_all_day: true }])).events).toEqual([]);
    const timed = Array.from({ length: 16 }, (_, index) => ({ ...concert, slug: "concert-" + index }));
    expect((await project([{ ...concert, is_all_day: true }, ...timed])).events).toHaveLength(16);

    const alias = "historical-show";
    const oldSave = { ...state, saved: [{ ...membership, id: alias }] };
    expect(dashboardPlanRows(oldSave).hasOtherEvents).toBe(true);
    cacheSavedEvents({ events: [concert], resolvedSlugs: [{ requestedSlug: alias, canonicalSlug: concert.slug }],
      unresolvedSlugs: [], missingSlugs: [], degraded: false }, now.getTime());
    expect(dashboardPlanRows(oldSave)).toMatchObject({ nextKey: "event:show", hasOtherEvents: false });
    const expired = new Date(now.getTime() + SAVED_HYDRATION_CACHE_TTL_MS + 1);
    expect(dashboardPlanRows({ ...oldSave, now: expired })).toMatchObject({ rows: [], hasOtherEvents: true });
  });

  it("bounds picks by the Eastern date and actual time even when scrubbed backward", () => {
    const during = new Date("2026-12-13T01:00:00Z");
    const ended = new Date(show.ends_at!);
    expect(availableEvents([show], now, during)).toEqual([show]);
    expect(availableEvents([show], now, ended)).toEqual([]);
    expect(availableEvents([show], ended, now)).toEqual([]);
    expect(availableEvents([{ ...show, ends_at: null }], now, during)).toEqual([]);
    expect(availableEvents([{ ...show, ends_at: "2026-12-13T04:59:00Z" }], now, during)).toEqual([]);
    expect(availableEvents([{ ...show, starts_at: "2026-12-13T05:00:00Z" }], now, now)).toEqual([]);
  });

  it("keeps exact venues, filters the active town and never invents a nearby location", () => {
    const events = [show, { ...show, slug: "same-venue" }, { ...show, slug: "no-photo", visual: null }];
    expect(dashboardPicks(events, now, now, "county").filter(item => item.type === "event").map(item => item.slug)).toEqual(["show"]);
    const town = dashboardPicks(events, now, now, "town:brunswick");
    expect(town.map(item => [item.type, item.slug])).toEqual([["town", "brunswick"]]);
    expect(dashboardPicks([], now, now, "town:thurmont")[0]?.slug).toBe("thurmont");
    expect(dashboardPicks([], now, now, "nearme")).toEqual([]);
  });

  it("excludes the active town's doorway and fills a duplicate photo slot", () => {
    const town = "town:frederick";
    expect(dashboardStarter(localDiscoveryPlaces(town).map(place => place.slug), [], town)).toBeUndefined();
    const events = [
      { ...show, visual: { ...show.visual!, src: getTownPhoto("frederick")!.localSrc! } },
      { ...show, slug: "park", visual: reviewedEventVenuePhoto("baker-park-frederick") },
      { ...show, slug: "concert" },
    ];
    expect(dashboardPicks(events, now, now, town).map(item => item.slug)).toEqual(["show", "park", "concert"]);
  });

  it("changes scenic destinations through the day without repeating the local doorway", () => {
    const places = dashboardPicks([], now, now, "county");
    const leads = localDiscoveryPlaces("county").map(place => place.slug);
    expect(places).toHaveLength(3);
    for (const item of places) {
      expect(leads).not.toContain(item.slug);
      expect("photoPlan" in item && item.photoPlan.sources.every(source => /^\/(?:images|place-photos|history-photos)\//.test(source.src))).toBe(true);
    }
    expect(dashboardPicks([], now, new Date("2026-12-13T00:00:00Z"), "county")).not.toEqual(places);
  });

  it("shows confirmed event membership, ignores an unsaved event and tracks the selected time", () => {
    const before = dashboardPlanRows(state);
    expect(before.nextKey).toBe("event:show");
    expect(before.rows[0].time).toBe("7:30 PM");
    expect(dashboardPlanRows({ ...state, selected: new Date("2026-12-13T01:00:00Z") }).nextKey).toBeUndefined();
    expect(dashboardPlanRows({ ...state, saved: [] }).rows).toEqual([]);
  });

  it("opens the exact stored outing and never invents clocks for its individual places", () => {
    const token = encodeSpec({ v: 1, i: { audience: "friends", vibe: "easy", duration_hours: 2, start_at: "2026-12-12T22:00:00Z" }, s: [{ p: "catoctin-mountain-park" }] });
    const { rows, nextKey } = dashboardPlanRows({
      ...state, places: new Set(["historic-utica-covered-bridge-thurmont", "unrecognized"]),
      outings: [{ title: "Private title", token, saved_at: now.toISOString() }],
    });
    expect(nextKey).toBe(token);
    expect(rows.map(row => row.time)).toEqual(["5:00 PM", "7:30 PM", undefined]);
    const params = new URL(rows[0].href, "https://example.invalid").searchParams;
    expect(params.get("p")).toBe(token);
    expect(params.get("returnTo")).toBe(returnTo);
    expect(rows[0].href).not.toContain("Private");
    expect(rows[2].title).toBe("Historic Utica Covered Bridge");
  });
});
