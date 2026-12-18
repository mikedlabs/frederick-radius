import { describe, expect, it } from "vitest";
import { reviewedEventVenuePhoto } from "@/components/event/eventVisuals";
import { encodeSpec } from "@/lib/plan/plan-token";
import type { EventWithMeta } from "@/lib/loaders/events";
import { stampEventProvenance } from "@/lib/provenance";
import { dashboardProgram } from "./DashboardPicks";
import { availableEvents, type DashboardEvent } from "./DashboardPicksTime";
import { cacheSavedEvents, SAVED_HYDRATION_CACHE_TTL_MS } from "@/lib/saved/hydration-cache";
import { dashboardPlanRows } from "./DashboardPlanRows";
import { personalArrivalVenueKey } from "@/lib/plan/before-show";

const now = new Date("2026-12-12T21:00:00Z");
const show: DashboardEvent = {
  title: "Show", slug: "show", venue: "Carroll Creek", municipality: "frederick",
  starts_at: "2026-12-13T00:30:00Z", ends_at: "2026-12-13T02:00:00Z", time: "7:30 PM",
  visual: reviewedEventVenuePhoto("carroll-creek-linear-park-frederick"),
};
const membership = { type: "event" as const, id: "show", saved_at: now.toISOString() };
const saved = [membership];
const returnTo = "/today?in=brunswick#day-plan";
const state = { saved, events: [show], now, selected: now, returnTo, places: new Set<string>(), outings: [] };

const source = { slug: show.slug, source: "manual" as const, source_url: "https://www.cityoffrederickmd.gov/calendar/test", last_verified_at: now.toISOString() };
const concert: EventWithMeta = {
  ...source, ...stampEventProvenance(source), confidence: "curated",
  title: "Evening concert", description: "Concert fixture.", category: "music", category_name: "Music",
  starts_at: show.starts_at, ends_at: show.ends_at!, timezone: "America/New_York", audience: [], is_free: true,
  venue_name: show.venue, venue_place_slug: "carroll-creek-linear-park-frederick", municipality: "frederick",
  municipality_name: "Frederick", address: "Frederick, MD", geom: { lng: -77.41, lat: 39.41 },
  geo_confidence: "venue_match", is_verified: true,
};
const project = (publicEvents: EventWithMeta[], scope: "county" | "town:frederick" | "town:brunswick" = "county") => dashboardProgram(Promise.resolve({
  unified: [concert], publicEvents, sourceHealth: { degraded: true, unavailable: ["example"], issues: [] },
}), now, scope);

describe("a chosen arrival on Today", () => {
  const arrival = { slug: show.slug, title: "Private title", start: Date.parse(show.starts_at),
    venue: { key: personalArrivalVenueKey(concert, now)!, name: show.venue },
    mode: "drive" as const, minutes: 20, dinner: true, afterDinner: 3 };
  it("prioritizes the exact performance over earlier bookmarks without saving it twice", async () => {
    const earlier = { ...show, slug: "other", starts_at: "2026-12-12T22:00:00Z" };
    const { events } = await project([concert]);
    const plan = dashboardPlanRows({ ...state, saved: [{ ...membership, id: earlier.slug }], events: [earlier, ...events], arrival });
    expect(plan.nextKey).toBe("event:show");
    expect(plan.rows.find(row => row.key === plan.nextKey)).toMatchObject({
      departure: "Leave by 5:42 PM", title: concert.title, href: expect.stringMatching(/#arrival$/),
    });
    expect(plan.recheck).toBeNull();
    expect(dashboardPlanRows({ ...state, events, arrival }).rows).toHaveLength(1);
  });
  it("keeps sold-out status for a valid performance from the county supplement", async () => {
    const batch = await project([{ ...concert, ticket_status: "sold_out" }], "town:brunswick");
    expect(dashboardPlanRows({ ...state, ...batch, saved: [], arrival }).rows[0]).toMatchObject({
      departure: "Leave by 5:42 PM", pick: { event: { ticket_status: "sold_out" } },
    });
  });
  it("offers a listing check instead of stale or moved times, even when also bookmarked", async () => {
    const { events } = await project([concert]);
    for (const records of [[], [{ ...events[0], starts_at: "2026-12-13T01:30:00Z" }],
      [{ ...events[0], arrivalVenueKey: null }], [{ ...events[0], verifiedUntil: now.getTime() }]]) {
      const plan = dashboardPlanRows({ ...state, events: records, arrival });
      expect(plan.rows).toHaveLength(0);
      expect(plan.recheck).toMatch(/^\/events\/show\?returnTo=/);
      expect(plan.recheck).not.toContain("Private");
    }
  });
  it("withdraws a changed destination from the main and compact lists, including bookmarked shows", async () => {
    const moved = { ...concert, venue_name: "New Spire Arts", address: "15 W Patrick St",
      venue_place_slug: undefined, geom: { lat: 39.4144, lng: -77.411 } };
    const newKey = personalArrivalVenueKey(moved, now);
    expect(newKey).toBeTruthy();
    expect(newKey).not.toBe(arrival.venue.key);
    expect(personalArrivalVenueKey({ ...moved, address: "A different address" }, now)).not.toBe(newKey);
    expect(personalArrivalVenueKey({ ...moved, geom: concert.geom }, now)).not.toBe(newKey);
    for (const scope of ["county", "town:brunswick"] as const) {
      const batch = await project([moved], scope);
      for (const reminder of [arrival, { ...arrival, venue: undefined }]) {
        const result = dashboardPlanRows({ ...state, ...batch, arrival: reminder });
        expect(result.rows).toHaveLength(0);
        expect(result.recheck).toContain("/events/show?");
      }
      const reconfirmed = { ...arrival, venue: { key: newKey!, name: moved.venue_name } };
      expect(dashboardPlanRows({ ...state, ...batch, arrival: reconfirmed }).rows[0].departure).toBe("Leave by 5:42 PM");
    }
  });
  it("shows a listing check the night before an overnight departure, without extending the feed", () => {
    const empty = { ...state, events: [], saved: [] };
    const overnight = { ...arrival, start: Date.parse("2026-12-13T05:15:00Z") };
    expect(dashboardPlanRows({ ...empty, arrival: overnight }).recheck).toContain("/events/show?");
    expect(dashboardPlanRows({ ...empty, arrival: { ...overnight, start: overnight.start + 86400000 } }).recheck).toBeNull();
  });
});

describe("Today dashboard", () => {
  it("projects only current, attributable public events with a single identity", async () => {
    const result = await project([concert]);
    const { events } = await project([{ ...concert, ticket_status: "sold_out" }]);
    expect(dashboardPlanRows({ ...state, events }).rows[0].pick).toMatchObject({
      type: "event", event: { slug: concert.slug, ticket_status: "sold_out" },
    });
    expect((await project([concert], "town:frederick")).events).toEqual(result.events);
    expect((await project([concert], "town:brunswick")).events).toEqual([]);
    expect((await project([concert, { ...concert, municipality: "brunswick" }], "town:frederick")).events).toEqual([]);
    expect(result.partial).toBe(true);
    const [downtown] = (await project([{ ...concert, venue_place_slug: undefined,
      geom: { lat: 39.414, lng: -77.411 } }])).events;
    expect(downtown.walk?.point).toEqual({ lat: 39.414, lng: -77.411 });
    expect(downtown.parkingSlug).toBeTruthy();
    expect((await project([{ ...concert, venue_place_slug: "missing-venue" }])).events[0].walk).toBeUndefined();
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

  it("matches a saved performance past the scoped 16 and in another town without mixing ticket states", async () => {
    const shows = Array.from({ length: 17 }, (_, index) => ({
      ...concert, slug: "concert-" + index, starts_at: new Date(now.getTime() + (index + 1) * 60_000).toISOString(),
    }));
    const batch = await project(shows, "town:frederick");
    expect(batch.events).toHaveLength(16);
    expect(batch.savedTimes).toHaveLength(1);
    const [slug] = batch.savedTimes[0];
    expect(batch.events.some(row => row.slug === slug)).toBe(false);
    const pending = dashboardPlanRows({ ...state, ...batch, saved: [{ ...membership, id: slug }] });
    expect(pending.rows).toHaveLength(1);
    expect(pending.nextKey).toBe("event:" + slug);

    const distant = await project([{ ...concert, ticket_status: "sold_out" }, ...shows], "town:brunswick");
    expect(distant.events).toEqual([]);
    const plan = dashboardPlanRows({ ...state, ...distant });
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0]).toMatchObject({
      time: "7:30 PM", detail: "Carroll Creek · Frederick City", startsAt: concert.starts_at,
      pick: { type: "event", event: { slug: "show", ticket_status: "sold_out", visual: null } },
    });
    expect(plan.rows[0].href).toContain("/events/show?");
    expect(dashboardPlanRows({ ...state, ...distant, saved: [] })).toMatchObject({ rows: [], hasOtherEvents: false });
  });

  it("never restores an ineligible or deleted show from a warm Saved alias", async () => {
    const alias = "former-show";
    cacheSavedEvents({ events: [concert], resolvedSlugs: [{ requestedSlug: alias, canonicalSlug: concert.slug }],
      unresolvedSlugs: [], missingSlugs: [], degraded: false }, now.getTime());
    const old = { ...state, saved: [{ ...membership, id: alias }] };
    const rejected: EventWithMeta[][] = [
      [], [concert, { ...concert, municipality: "brunswick" }], [{ ...concert, status: "cancelled" }],
      [{ ...concert, status: "postponed" }], [{ ...concert, last_verified_at: null }], [{ ...concert, is_all_day: true }],
      [{ ...concert, starts_at: "2026-12-13T05:00:00Z" }], [{ ...concert, source_url: null }],
    ];
    for (const pool of rejected) {
      const group = await project(pool, "town:brunswick");
      expect(group.savedTimes).toEqual([]);
      expect(dashboardPlanRows({ ...old, ...group })).toMatchObject({ rows: [], hasOtherEvents: true });
    }
    const updated = await project([{ ...concert, last_verified_at: "2026-12-11T21:01:00Z", ticket_status: "sold_out" }], "town:brunswick");
    expect(dashboardPlanRows({ ...old, ...updated }).rows[0].pick).toMatchObject({ event: { ticket_status: "sold_out" } });
    const later = new Date(now.getTime() + 61_000);
    expect(dashboardPlanRows({ ...old, ...updated, now: later })).toMatchObject({ rows: [], hasOtherEvents: true });
  });

  it("bounds extra public facts in both count and UTF-8 bytes, even for long titles", async () => {
    const many = Array.from({ length: 48 }, (_, index) => ({ ...concert, slug: "show-" + index }));
    const compact = await project(many, "town:brunswick");
    expect(compact.savedTimes).toHaveLength(24);
    const large = await project(many.map(row => ({ ...row, title: "Concert " + "é".repeat(200) })), "town:brunswick");
    expect(large.savedTimes.length).toBeGreaterThan(0);
    expect(large.savedTimes.length).toBeLessThan(24);
    const payload = JSON.stringify(large.savedTimes);
    expect(new TextEncoder().encode(payload).byteLength).toBeLessThanOrEqual(4096);
    expect(payload).not.toContain(concert.description);
    expect(payload).not.toContain("https://");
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

  it("does not fill an empty plan with an unselected event, unknown place or nearby substitute", () => {
    expect(dashboardPlanRows({ ...state, saved: [], places: new Set(["unrecognized"]) }).rows).toEqual([]);
    expect(dashboardPlanRows({ ...state, events: [{ ...show, slug: "another-show" }] }).rows).toEqual([]);
  });

  it("shows confirmed event membership, ignores an unsaved event and tracks the selected time", () => {
    const before = dashboardPlanRows(state);
    expect(before.nextKey).toBe("event:show");
    expect(before.rows[0].time).toBe("7:30 PM");
    const url = new URL(before.rows[0].href, "https://example.invalid");
    expect(url.pathname).toBe("/events/show");
    expect(url.searchParams.get("returnTo")).toBe(returnTo);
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
