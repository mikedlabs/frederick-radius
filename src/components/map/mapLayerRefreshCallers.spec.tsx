// @vitest-environment jsdom

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeferredBrowseLayers, MapLayerGroup } from "./deferredBrowseLayers";

const edge = vi.hoisted(() => ({
  mapProps: {} as Record<string, unknown>,
  radiusProps: {} as Record<string, unknown>,
  places: vi.fn(),
  track: vi.fn(),
  params: new URLSearchParams("q=test"),
}));
vi.mock("@/lib/track", () => ({ track: edge.track }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => edge.params,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("./mapPlacesClient", async (importOriginal) => ({
  ...await importOriginal<typeof import("./mapPlacesClient")>(),
  loadMapPlaces: edge.places,
  resetMapPlacesRequest: vi.fn(),
}));
vi.mock("./AppMapClient", () => ({ default: (props: Record<string, unknown>) => { edge.mapProps = props; return null; } }));
vi.mock("./MapLoadingScene", () => ({ default: () => null }));
vi.mock("@/components/radius/RadiusBuilder", () => ({ default: (props: Record<string, unknown>) => { edge.radiusProps = props; return createElement("div", null, props.sourceNotice as ReactNode); } }));

import BrowseMapClient from "./BrowseMapClient";
import DeferredRadiusBuilder from "@/components/radius/DeferredRadiusBuilder";
import { resetMapLayersRequest } from "./mapLayersClient";
import { resetMapPerf } from "./mapPerf";

let root: Root;
let container: HTMLDivElement;
let visibility: DocumentVisibilityState;
let fetchMock: ReturnType<typeof vi.fn>;
const counts = new Map<string, number>();

function groups(): string[] {
  return fetchMock.mock.calls.map(([url]) => new URL(String(url), "https://radius.test").searchParams.get("groups")!);
}
function demand(active: MapLayerGroup[]): void {
  (edge.mapProps.onActiveLayerGroupsChange as (groups: MapLayerGroup[]) => void)(active);
  if (active.length) (edge.mapProps.onLayerDemand as (groups: MapLayerGroup[]) => void)(active);
}
async function flush(): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}
async function mountBrowse(dealSlugsToday: string[] = []): Promise<void> {
  const specialsToday = dealSlugsToday.map(slug => ({ slug, admittedAt: Date.now(), expiresAt: Date.now() + 60_000 }));
  await act(async () => root.render(createElement(BrowseMapClient, {
    specialsToday, countyBoundary: { type: "FeatureCollection", features: [] }, marcStations: [],
  })));
  await flush();
}

beforeEach(() => {
  resetMapPerf();
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(1);
  edge.track.mockClear();
  vi.setSystemTime(new Date("2026-10-06T20:00:00Z"));
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  edge.mapProps = {}; edge.radiusProps = {}; edge.params = new URLSearchParams("q=test"); edge.places.mockReset().mockResolvedValue({ generatedAt: new Date().toISOString(), places: [] });
  counts.clear();
  fetchMock = vi.fn().mockImplementation(async (url: string) => {
    const group = new URL(url, "https://radius.test").searchParams.get("groups")!;
    const count = (counts.get(group) ?? 0) + 1; counts.set(group, count);
    return new Response(JSON.stringify({
      sourceHealth: { [group]: { status: "current", unavailable: [], asOf: new Date().toISOString() } },
      ...(group === "signals" ? { smartSignals: { conditionsStatus: "current", activeWeatherAlert: false, marketsOpenTodayCount: count, roadsTrendingLongerCount: 0 } } : {}),
      ...(group === "parking" ? { parking: [{ id: "garage", name: "Garage", lng: -77.41, lat: 39.41, available: count }] } : {}),
      ...(group === "events" ? { weekEvents: [{ slug: `event-${count}`, title: `Event ${count}`, starts_at: "2026-10-06T21:00:00Z", lng: -77.41, lat: 39.41 }] } : {}),
    }));
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); resetMapPerf(); resetMapLayersRequest();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("Map refresh through its real callers", () => {
  it.each([{ random: 0, sampled: true }, { random: 1, sampled: false }])(
    "keeps all fetch assertions about layer work when telemetry sampled=$sampled",
    async ({ random, sampled }) => {
      vi.mocked(Math.random).mockReturnValue(random);
      await mountBrowse();
      // Keep the real source/performance caller: only outbound analytics is a boundary mock.
      expect(groups()).toEqual(["context"]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(edge.track).toHaveBeenCalledTimes(sampled ? 1 : 0);
      if (sampled) {
        for (const [event, props] of edge.track.mock.calls) {
          expect(event).toBe("map_source_timing");
          expect(props).toMatchObject({ source: "other" });
        }
      }
    },
  );
  it.each(["show=parking", "mode=browse&intent=parking"])("opens %s at downtown garage scale", async query => {
    edge.params = new URLSearchParams(query);
    await mountBrowse();
    expect(edge.mapProps.initialCenter).toEqual([-77.4105, 39.4143]);
    expect(edge.mapProps.initialZoom).toBeGreaterThanOrEqual(13.2);
    expect(groups()).toEqual(["context", "parking"]);
  });

  it("keeps an explicit garage coordinate", async () => {
    edge.params = new URLSearchParams("show=parking&at=39.42,-77.43");
    await mountBrowse();
    expect(edge.mapProps.initialCenter).toEqual([-77.43, 39.42]);
  });

  it.each([
    ["intent=coffee", ["cafe", "bread"]],
    ["intent=coffee&sub=coffee-shops", ["cafe"]],
    ["deals=today", ["bread", "park"]],
    ["intent=coffee&deals=today", ["bread"]],
    ["intent=invalid", ["cafe", "bread", "park"]],
  ] as const)("filters the actual county pins and linked collection for %s", async (query, expected) => {
    const places = [["cafe", "coffee"], ["bread", "bakery"], ["park", "park"]].map(([slug, category]) => ({
      name: slug, slug, category, municipality: "frederick", subcategories: [],
      geom: { lat: 39.41, lng: -77.41 }, open_status: { state: "unknown" },
    }));
    edge.params = new URLSearchParams(query);
    edge.places.mockResolvedValue({ generatedAt: new Date().toISOString(), places });
    await mountBrowse(["bread", "park"]);
    const pins = edge.mapProps.places as { slug: string }[];
    expect(pins.map(pin => pin.slug)).toEqual(expected);
    const overlay = edge.mapProps.children as { props: { places: unknown; linkedPlaces: unknown } };
    expect(overlay.props.linkedPlaces).toBe(pins);
    expect(overlay.props.places).toEqual(places);
  });

  it("removes expired specials from the pins and list on the existing map clock", async () => {
    const place = { slug: "fixture", name: "Fixture", category: "bakery", municipality: "frederick",
      subcategories: [], geom: { lat: 39.41, lng: -77.41 }, open_status: { state: "unknown" } };
    edge.params = new URLSearchParams("deals=today");
    edge.places.mockResolvedValue({ generatedAt: new Date().toISOString(), places: [place] });
    await mountBrowse([place.slug]);
    expect(edge.mapProps.places).toHaveLength(1);
    await act(async () => vi.advanceTimersByTimeAsync(60_101));
    expect(edge.mapProps.places).toEqual([]);
    const overlay = edge.mapProps.children as { props: { linkedPlaces: unknown } };
    expect(overlay.props.linkedPlaces).toBe(edge.mapProps.places);
    expect(edge.places).toHaveBeenCalledTimes(1);
  });

  it("retires the same opening on the canvas and deck at its exact deadline", async () => {
    const checked = Date.now();
    const pin = { slug: "short", name: "Short", category: "coffee", municipality: "frederick",
      geom: { lat: 39.41, lng: -77.41 }, subcategories: [], hours_verified: true,
      hours_updated_at: new Date(checked).toISOString(), hoursExpires: new Date(checked + 500).toISOString(),
      open_status: { state: "open", closesAt: "18:00", closingSoon: false } };
    edge.places.mockResolvedValue({ generatedAt: new Date(checked).toISOString(), places: [pin] });
    await mountBrowse();
    const overlay = () => (edge.mapProps.children as { props: { mapClock: number;
      onSpatialFilterChange: (filter: { openNowOnly: boolean; catFilter: string }) => void;
      linkedPlaces: typeof pin[] } }).props;
    await act(async () => overlay().onSpatialFilterChange({ openNowOnly: true, catFilter: "all" }));
    expect(edge.mapProps.places).toEqual([pin]);
    expect(overlay().linkedPlaces[0].open_status.state).toBe("open");
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(overlay().mapClock).toBe(checked + 500);
    expect(overlay().linkedPlaces[0].open_status.state).toBe("unknown");
    expect(edge.mapProps.places).toEqual([]);
    expect(edge.places).toHaveBeenCalledTimes(1);
  });

  it("refreshes visible places without clearing pins or carrying old hours through an outage", async () => {
    const pin = {
      slug: "test", name: "Test", category: "coffee", municipality: "frederick",
      geom: { lat: 39.41, lng: -77.41 }, subcategories: [], open_status: { state: "open", closesAt: "18:00", closingSoon: false },
      hours_verified: true, hours_updated_at: "2026-10-06T19:50:00Z", hoursExpires: "2026-10-06T22:00:00Z",
    };
    const next = Promise.withResolvers<never>();
    edge.places
      .mockResolvedValueOnce({ generatedAt: "2026-10-06T19:56:00Z", places: [pin] })
      .mockReturnValueOnce(next.promise)
      .mockImplementation(() => Promise.resolve({ generatedAt: new Date().toISOString(), places: [pin] }));
    await mountBrowse();
    expect(edge.mapProps.places).toEqual([pin]);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(edge.places).toHaveBeenCalledTimes(2);
    expect(edge.mapProps.places).toEqual([{ ...pin, open_status: { state: "unknown" } }]);
    await act(async () => {
      window.dispatchEvent(new Event("pageshow"));
      next.reject(new Error("offline"));
    });
    expect(edge.mapProps.places).toEqual([{ ...pin, open_status: { state: "unknown" } }]);
    await act(async () => {
      visibility = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(310_000);
    });
    expect(edge.places).toHaveBeenCalledTimes(2);
    await act(async () => {
      visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(edge.places).toHaveBeenCalledTimes(3);
    expect(edge.mapProps.places).toEqual([pin]);
    expect(counts.get("context")).toBe(1);
  });

  it("waits for the usable place map before starting optional source work", async () => {
    edge.params = new URLSearchParams();
    edge.places.mockReturnValue(new Promise(() => {}));
    await mountBrowse();
    await act(async () => { await vi.advanceTimersByTimeAsync(120_100); });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fills default county event pins after the place map renders and keeps them fresh", async () => {
    edge.params = new URLSearchParams();
    const respond = fetchMock.getMockImplementation() as (url: string) => Promise<Response>;
    const eventResponse = Promise.withResolvers<void>();
    fetchMock.mockImplementation((url: string) => url.endsWith("groups=events") && !counts.has("events")
      ? eventResponse.promise.then(() => respond(url))
      : respond(url));

    await mountBrowse();
    expect(groups()).toEqual(["context", "signals", "events"]);
    expect(edge.mapProps.places).toEqual([]);
    expect(edge.mapProps.events).toEqual([]);
    expect(edge.mapProps.sceneContext).toMatchObject({ conditions: "current" });

    eventResponse.resolve();
    await flush();
    expect(edge.mapProps.events).toEqual([expect.objectContaining({ slug: "event-1" })]);
    await act(async () => { await vi.advanceTimersByTimeAsync(240_100); });
    expect(counts.get("events")).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(counts.get("events")).toBe(2);
    expect(counts.get("signals")).toBe(1);
    expect(edge.mapProps.events).toEqual([expect.objectContaining({ slug: "event-2" })]);
  });

  it("refreshes only active operational groups and stops polling a disabled layer", async () => {
    await mountBrowse();
    expect(groups()).toEqual(["context"]);
    await act(async () => demand(["parking", "outdoors"])); await flush();
    expect(groups()).toEqual(["context", "parking", "outdoors"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_100); });
    expect(groups().slice(3)).toEqual(["parking"]);
    expect((edge.mapProps.parking as { available: number }[])[0].available).toBe(2);
    await act(async () => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("pageshow")); });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await act(async () => demand([]));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(groups().slice(4)).toEqual([]);
    expect(groups().filter((group) => group === "context" || group === "outdoors")).toEqual(["context", "outdoors"]);
  });

  it("does no hidden work and updates expired active evidence once on return", async () => {
    await mountBrowse();
    await act(async () => demand(["parking"])); await flush();
    await act(async () => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    await act(async () => { await vi.advanceTimersByTimeAsync(180_100); window.dispatchEvent(new Event("focus")); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      visibility = "visible"; document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pageshow")); window.dispatchEvent(new Event("focus"));
    });
    expect(groups().slice(2)).toEqual(["parking"]);
    expect((edge.mapProps.parking as { available: number }[])[0].available).toBe(2);
  });

  it("propagates retained older evidence after failure and permits an explicit recovery", async () => {
    await mountBrowse();
    await act(async () => demand(["parking"])); await flush();
    fetchMock.mockImplementationOnce(async () => { throw new Error("offline"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_100); });
    const health = edge.mapProps.mapLayerSourceHealth as DeferredBrowseLayers["sourceHealth"];
    expect(health.parking).toMatchObject({ status: "partial", stale: true, asOf: "2026-10-06T20:00:00.000Z" });
    expect((edge.mapProps.parking as { available: number }[])[0].available).toBe(1);
    await act(async () => (edge.mapProps.onLayerDemand as (groups: MapLayerGroup[]) => void)(["parking"]));
    expect((edge.mapProps.mapLayerSourceHealth as DeferredBrowseLayers["sourceHealth"]).parking?.stale).not.toBe(true);
    expect((edge.mapProps.parking as { available: number }[])[0].available).toBe(2);
  });

  it("renders legacy Radius failure with the retained event timestamp and a working retry", async () => {
    await act(async () => root.render(createElement(DeferredRadiusBuilder))); await flush();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { await vi.advanceTimersByTimeAsync(300_100); });
    const notice = container.querySelector('[role="status"]');
    expect(notice?.textContent).toContain("could not be updated");
    expect(notice?.textContent).toContain("Last snapshot: Oct 6, 4:00 PM.");
    expect((edge.radiusProps.events as { title: string }[])[0].title).toBe("Event 1");
    await act(async () => (notice!.querySelector("button") as HTMLButtonElement).click());
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect((edge.radiusProps.events as { title: string }[])[0].title).toBe("Event 2");
  });

  it("distinguishes a first unavailable Radius snapshot from an empty nearby result", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await act(async () => root.render(createElement(DeferredRadiusBuilder))); await flush();
    expect(container.querySelector('[role="status"]')?.textContent).toContain("An empty result does not mean nothing is nearby.");
    expect(container.querySelector('[role="status"]')?.textContent).not.toContain("Last snapshot:");
  });

  it("keeps the radius caller's event and amenity intervals separate from stable context", async () => {
    await act(async () => root.render(createElement(DeferredRadiusBuilder))); await flush();
    expect(groups()).toEqual(["amenities", "events", "context"]);
    expect((edge.radiusProps.events as { title: string }[])[0].title).toBe("Event 1");
    await act(async () => { await vi.advanceTimersByTimeAsync(300_100); });
    expect(counts.get("events")).toBe(2);
    expect(counts.has("signals")).toBe(false);
    expect(counts.get("amenities")).toBe(1);
    expect(counts.get("context")).toBe(1);
    expect((edge.radiusProps.events as { title: string }[])[0].title).toBe("Event 2");
    await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
    expect(counts.get("events")).toBe(4); expect(counts.get("amenities")).toBe(2); expect(counts.get("context")).toBe(1);
  });
});
