import { describe, expect, it, vi } from "vitest";
import type { FeatureCollection } from "geojson";
import {
  MapAdapter,
  SPATIAL_THEME_PALETTES,
  ensurePMTilesProtocol,
  normalizeBoundsTuple,
  type UnderlyingGLMap,
} from "./MapAdapter";

function createMockMap(): UnderlyingGLMap & {
  sources: Map<string, { data: FeatureCollection; setData: (next: FeatureCollection) => void }>;
  layers: Map<string, Record<string, unknown>>;
  layoutCalls: Array<[string, string, unknown]>;
  paintCalls: Array<[string, string, unknown]>;
} {
  const sources = new Map<string, { data: FeatureCollection; setData: (next: FeatureCollection) => void }>();
  const layers = new Map<string, Record<string, unknown>>();
  const layoutCalls: Array<[string, string, unknown]> = [];
  const paintCalls: Array<[string, string, unknown]> = [];

  return {
    sources,
    layers,
    layoutCalls,
    paintCalls,
    flyTo: vi.fn(),
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    setPadding: vi.fn(),
    getZoom: () => 11.5,
    getCenter: () => ({ lng: -77.4105, lat: 39.4143 }),
    isStyleLoaded: () => true,
    getStyle: () => ({
      layers: [
        { id: "background", type: "background" },
        { id: "water", type: "fill" },
        { id: "poi-label", type: "symbol" },
        { id: "road-number-shield", type: "symbol" },
        { id: "fr-venues-circle", type: "circle" },
      ],
    }),
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, source: Record<string, unknown>) => {
      const setDataFn = vi.fn((next: FeatureCollection) => {
        entry.data = next;
      });
      const entry = {
        data: source.data as FeatureCollection,
        setData: setDataFn as unknown as (next: FeatureCollection) => void,
      };
      sources.set(id, entry);
    },
    getLayer: (id: string) => layers.get(id),
    addLayer: (layer: Record<string, unknown>) => {
      layers.set(String(layer.id), layer);
    },
    setLayoutProperty: (layerId, name, value) => {
      layoutCalls.push([layerId, name, value]);
    },
    setPaintProperty: (layerId, name, value) => {
      paintCalls.push([layerId, name, value]);
    },
    setFog: vi.fn(),
  };
}

describe("MapAdapter", () => {
  it("normalizes 4-element bbox tuples and nested coordinate pairs", () => {
    expect(normalizeBoundsTuple([-77.66, 39.29, -77.13, 39.72])).toEqual([
      [-77.66, 39.29],
      [-77.13, 39.72],
    ]);
    expect(
      normalizeBoundsTuple([
        [-77.46, 39.38],
        [-77.37, 39.45],
      ]),
    ).toEqual([
      [-77.46, 39.38],
      [-77.37, 39.45],
    ]);
  });

  it("can focus a place without zooming back out of a group the visitor just opened", () => {
    const map = createMockMap();
    const adapter = new MapAdapter(map, "maplibre-pmtiles");
    const point = { center: [-77.41, 39.415] as [number, number], minZoom: 15.2 };
    adapter.flyTo(point);
    expect(map.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 15.2 }));
    map.getZoom = () => 17.5;
    adapter.flyTo(point);
    expect(map.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 17.5 }));
  });

  it("syncs viewport padding and forwards unobstructed padding to flyTo and fitBounds", () => {
    const map = createMockMap();
    const adapter = new MapAdapter(map, "mapbox");

    const updated = adapter.setViewportPadding({ left: 420, bottom: 24, top: 64, right: 16 });
    expect(updated).toEqual({ top: 64, right: 16, bottom: 24, left: 420 });
    expect(map.setPadding).toHaveBeenCalledWith({ top: 64, right: 16, bottom: 24, left: 420 });

    adapter.flyTo({ center: [-77.4105, 39.4143], zoom: 14 });
    expect(map.flyTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [-77.4105, 39.4143],
        zoom: 14,
        padding: { top: 64, right: 16, bottom: 24, left: 420 },
      }),
    );

    adapter.fitBounds({ bounds: [-77.46, 39.38, -77.37, 39.45], maxZoom: 14.5 });
    expect(map.fitBounds).toHaveBeenCalledWith(
      [
        [-77.46, 39.38],
        [-77.37, 39.45],
      ],
      expect.objectContaining({
        maxZoom: 14.5,
        padding: { top: 80, right: 32, bottom: 40, left: 436 },
      }),
    );
  });

  it("idempotently mounts and updates GPU GeoJSON layers without duplicating sources", () => {
    const map = createMockMap();
    const adapter = new MapAdapter(map, "maplibre-pmtiles");
    const initial: FeatureCollection = { type: "FeatureCollection", features: [] };
    const updated: FeatureCollection = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [-77.4105, 39.4143] },
          properties: { slug: "weinberg-center" },
        },
      ],
    };

    expect(
      adapter.syncGeoJSONLayer({
        sourceId: "fr-tier3-venues",
        data: initial,
        cluster: true,
        layers: [{ id: "fr-tier3-venues-dots", type: "circle", paint: { "circle-radius": 6 } }],
      }),
    ).toBe(true);
    expect(map.sources.size).toBe(1);
    expect(map.layers.has("fr-tier3-venues-dots")).toBe(true);

    expect(
      adapter.syncGeoJSONLayer({
        sourceId: "fr-tier3-venues",
        data: updated,
        cluster: true,
        layers: [{ id: "fr-tier3-venues-dots", type: "circle", paint: { "circle-radius": 6 } }],
      }),
    ).toBe(true);
    expect(map.sources.get("fr-tier3-venues")?.setData).toHaveBeenCalledWith(updated);
  });

  it("declutters commercial POIs and highway shields while applying Obsidian Dark & Editorial Daylight", () => {
    const map = createMockMap();
    const adapter = new MapAdapter(map);

    adapter.setThemeStyle("dark");
    expect(map.layoutCalls).toContainEqual(["poi-label", "visibility", "none"]);
    expect(map.layoutCalls).toContainEqual(["road-number-shield", "visibility", "none"]);
    expect(map.paintCalls).toContainEqual(["background", "background-color", SPATIAL_THEME_PALETTES.dark.background]);
    expect(map.paintCalls).toContainEqual(["water", "fill-color", SPATIAL_THEME_PALETTES.dark.water]);

    adapter.setThemeStyle("light");
    expect(map.paintCalls).toContainEqual(["background", "background-color", SPATIAL_THEME_PALETTES.light.background]);
  });

  it("registers the Protomaps pmtiles:// protocol cleanly for MapLibre", () => {
    const addProtocol = vi.fn();
    const protocol = ensurePMTilesProtocol(addProtocol);
    expect(protocol).toBeDefined();
    expect(addProtocol).toHaveBeenCalledWith("pmtiles", expect.any(Function));
  });
});
