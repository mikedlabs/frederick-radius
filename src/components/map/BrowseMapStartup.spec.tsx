// @vitest-environment jsdom
// Exercise the real browse shell, mobile list and callbacks without a map
// provider, renderer, browser location request or live data.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BrowseMapClient, { BROWSE_MAP_LIST_DELAY_MS } from "./BrowseMapClient";

const edge = vi.hoisted(() => ({
  params: new URLSearchParams(),
  chunkFails: false,
  places: vi.fn(),
  layers: vi.fn(),
  fetch: vi.fn(),
  canvas: {} as { onCanvasLoaded?: () => void; onWebglUnavailable?: () => void },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => edge.params,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/dynamic", () => ({
  default: () => function PendingCanvas(props: typeof edge.canvas) {
    if (props.onCanvasLoaded) {
      edge.canvas = props;
      if (edge.chunkFails) throw new Error("Map module unavailable");
    }
    return null;
  },
}));
vi.mock("./mapPlacesClient", async (importOriginal) => ({
  ...await importOriginal<typeof import("./mapPlacesClient")>(),
  loadMapPlaces: edge.places,
  resetMapPlacesRequest: vi.fn(),
}));
vi.mock("./mapLayersClient", () => ({ loadMapLayers: edge.layers }));
vi.mock("@/components/place/PlaceSheetProvider", () => ({ usePlaceSheet: () => ({ openSheetBySlug: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ haptic: vi.fn() }));

const slug = "monocacy-national-battlefield-frederick"; // Commons-only thumbnail
const fixture = { generatedAt: "2026-12-12T21:00:00Z", places: [{
  slug, name: "Monocacy National Battlefield", category: "park", municipality: "frederick",
  geom: { lat: 39.38, lng: -77.4 }, subcategories: [], open_status: { state: "unknown" },
  source: "manual", is_verified: true,
}] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("browse map startup", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T21:00:00Z"));
    vi.stubGlobal("innerWidth", 320);
    edge.params = new URLSearchParams();
    edge.chunkFails = false;
    edge.canvas = {};
    edge.places.mockReset().mockResolvedValue(fixture);
    edge.layers.mockReset().mockReturnValue(new Promise(() => {}));
    edge.fetch.mockReset().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", edge.fetch);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  async function mount() {
    window.history.replaceState(null, "", "/map" + (edge.params.size ? "?" + edge.params : ""));
    await act(async () => root.render(
      <BrowseMapClient dealSlugsToday={[]} countyBoundary={{ type: "FeatureCollection", features: [] }}
        marcStations={[]} />,
    ));
  }
  const advance = (ms = BROWSE_MAP_LIST_DELAY_MS) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const sheet = () => host.querySelector<HTMLElement>("[data-spatial-bottom-sheet]")!;
  const row = () => sheet().querySelector<HTMLButtonElement>("[data-spatial-venue-row]");
  const loaded = () => act(async () => { edge.canvas.onCanvasLoaded!(); });

  async function openCivic() {
    edge.params.set("snap", "expanded");
    await mount();
    await loaded();
    await act(async () => sheet().querySelector<HTMLButtonElement>('[data-deck-mode-tab="civic"]')!.click());
  }
  const civic = () => sheet().querySelector('[aria-label="Civic telemetry"]')!;
  const civicRequests = () => edge.fetch.mock.calls.filter(([url]) => String(url).startsWith("/api/civic/telemetry"));

  it("never suggests clear weather while the civic request is pending or when it times out", async () => {
    edge.fetch.mockReturnValue(new Promise(() => {}));
    await openCivic();
    expect(civic().textContent).toContain("Checking…");
    await advance(10_000);
    expect(civic().textContent).toContain("Unavailable");
    expect(civic().textContent).not.toMatch(/No active|Clear/);
    expect(civicRequests()).toHaveLength(1);
  });

  it.each([0, 1])("expires a verified NWS count of %i without polling", async (activeCount) => {
    const snapshot = {
      ok: true, temporal: { headline: "Afternoon" }, goldenHour: { badge: "Sunset", sunsetLabel: "4:47 PM" },
      gauges: [], radar: [],
      nws: {
        status: "current", activeCount, headline: activeCount ? "Wind Advisory" : null,
        hasWindAdvisory: Boolean(activeCount), hasRainOrSnowAlert: false,
        checkedAt: "2026-12-12T21:00:00Z", validUntil: "2026-12-12T21:01:00Z",
      },
    };
    edge.fetch.mockImplementation(async (url: string) =>
      url.startsWith("/api/civic/telemetry") ? Response.json(snapshot) : new Response("", { status: 503 }));
    await openCivic();
    expect(civic().textContent).toContain(activeCount ? "1 alert" : "No active alerts");
    await advance(60_000);
    expect(civic().textContent).toContain("Out of date");
    expect(civic().textContent).not.toContain("No active alerts");
    if (activeCount) expect(civic().textContent).toContain("Last report · Wind Advisory");
    expect(civicRequests()).toHaveLength(1);
  });

  it("counts place loading once, opens a useful list and releases an untouched peek on actual load", async () => {
    const pending = Promise.withResolvers<typeof fixture>();
    edge.places.mockReturnValueOnce(pending.promise);
    await mount();
    await advance(4_000);
    expect(edge.layers).not.toHaveBeenCalled();
    await act(async () => pending.resolve(fixture));
    const layerCount = edge.layers.mock.calls.length;
    const requests = edge.fetch.mock.calls.length;
    const original = sheet();
    await advance(BROWSE_MAP_LIST_DELAY_MS - 4_001);
    expect(sheet().dataset.sheetSnap).toBe("peek");
    expect(row()).toBeNull();
    await advance(1);
    expect(sheet()).toBe(original);
    expect(sheet().dataset.sheetSnap).toBe("expanded");
    expect(sheet().textContent).toContain("Map is still loading");
    expect(row()?.dataset.spatialVenueRow).toBe(slug);
    expect(row()?.disabled).toBe(false);
    expect(sheet().querySelector("img")).toBeNull();
    expect(host.querySelector("[data-map-delayed]")).not.toBeNull();
    expect(host.querySelector('[data-sovereign-webgl-map="unavailable"], [data-map-loaded]')).toBeNull();
    await loaded();
    expect(host.querySelector("[data-map-delayed]")).toBeNull();
    expect(sheet().dataset.sheetSnap).toBe("peek");
    expect(location.search).toBe("");
    expect(edge.places).toHaveBeenCalledOnce();
    expect(edge.layers).toHaveBeenCalledTimes(layerCount);
    expect(edge.fetch).toHaveBeenCalledTimes(requests);
  });

  it.each(["focus", "scroll", "pointerdown"])("keeps results in place on late load after %s", async kind => {
    await mount();
    await advance();
    const target = row()!;
    await act(async () => {
      if (kind === "focus") target.focus();
      else if (kind === "scroll") sheet().querySelector("[data-sheet-scroll-body]")!.dispatchEvent(new Event("scroll"));
      else target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    await loaded();
    expect(row()).toBe(target);
    expect(sheet().dataset.sheetSnap).toBe("expanded");
    expect(sheet().textContent).not.toContain("Map is still loading");
    if (kind === "focus") expect(document.activeElement).toBe(target);
    await act(async () => sheet().querySelector<HTMLButtonElement>('[data-sheet-snap-btn="peek"]')!.click());
    expect(sheet().dataset.sheetSnap).toBe("peek");
  });

  it("respects an explicit height or a user adjustment before the deadline", async () => {
    edge.params.set("snap", "half");
    await mount();
    expect(sheet().dataset.sheetSnap).toBe("half");
    await act(async () => sheet().querySelector<HTMLButtonElement>('[data-sheet-snap-btn="peek"]')!.click());
    await advance();
    expect(sheet().dataset.sheetSnap).toBe("peek");
    await loaded();
    expect(sheet().dataset.sheetSnap).toBe("peek");
  });

  it("never reopens a loaded map or relabels a hard failure as a delay", async () => {
    await mount();
    await loaded();
    await advance();
    expect(sheet().dataset.sheetSnap).toBe("peek");
    await act(async () => edge.canvas.onWebglUnavailable!());
    await loaded();
    await advance();
    expect(sheet().dataset.sheetSnap).toBe("expanded");
    expect(host.querySelector("[data-map-delayed]")).toBeNull();
  });

  async function mountWithFailedModule() {
    edge.chunkFails = true;
    await act(async () => root.unmount());
    const caught = vi.fn();
    root = createRoot(host, { onCaughtError: caught });
    await mount();
    expect(caught).toHaveBeenCalledWith(expect.objectContaining({ message: "Map module unavailable" }), expect.anything());
  }

  it("keeps the requested amenity list on a failed map download", async () => {
    edge.params.set("amenity", "restroom");
    await mountWithFailedModule();
    const list = host.querySelector("[data-map-amenity-list]");
    expect(list?.querySelector("h2")?.textContent).toMatch(/restroom/i);
    expect(list?.textContent).toContain("Reload map");
    expect(sheet()).toBeNull();
  });

  it.each(["peek", "half", "expanded"])("keeps a shared %s height on a failed map download", async snap => {
    edge.params.set("snap", snap);
    await mountWithFailedModule();
    await advance();
    expect(sheet().dataset.sheetSnap).toBe(snap);
  });

  it("leaves the list usable when the canvas chunk fails without declaring WebGL unavailable", async () => {
    await mountWithFailedModule();
    await loaded();
    await advance();
    expect(host.querySelector("[data-map-chunk-failure]")).not.toBeNull();
    expect(host.querySelector("[data-map-delayed], [data-map-loaded]")).toBeNull();
    expect(sheet().dataset.sheetSnap).toBe("expanded");
    expect(sheet().textContent).toContain("Map unavailable");
    expect(sheet().textContent).not.toContain("List view");
    expect(row()?.disabled).toBe(false);
  });

  it("keeps recovery local until the user changes the panel height after a module failure", async () => {
    await mountWithFailedModule();
    const button = row()!;
    expect(button.querySelector("img")).toBeNull();
    const calls = edge.places.mock.calls.length;
    await act(async () => sheet().querySelector<HTMLButtonElement>('[data-sheet-snap-btn="half"]')!.click());
    expect(sheet().dataset.sheetSnap).toBe("half");
    expect(row()).toBe(button);
    // This DOM fixture never downloads an image. An existing reviewed
    // thumbnail should become eligible once someone chooses the list.
    const img = button.querySelector("img");
    expect(img).not.toBeNull();
    expect(new URL(img!.src).protocol).toBe("https:");
    await act(async () => img!.dispatchEvent(new Event("error")));
    expect(button.querySelector("img")).toBeNull();
    expect(button.disabled).toBe(false);
    expect(edge.places).toHaveBeenCalledTimes(calls);
  });

  it("clears the startup deadline on unmount", async () => {
    const timers = vi.spyOn(window, "setTimeout");
    const cancel = vi.spyOn(window, "clearTimeout");
    await mount();
    const index = timers.mock.calls.findIndex(([, delay]) => delay === BROWSE_MAP_LIST_DELAY_MS);
    expect(index).toBeGreaterThanOrEqual(0);
    const handle = timers.mock.results[index].value;
    await act(async () => root.render(null));
    expect(cancel).toHaveBeenCalledWith(handle);
  });
});
