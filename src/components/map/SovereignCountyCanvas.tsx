"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as maplibregl from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import {
  FREDERICK_BROWSE_MAX_BOUNDS,
  FREDERICK_COUNTY_BOUNDS,
} from "@/components/map/constants";
import type { EventPin, MapPinPlace } from "@/components/map/types";
import { installFrederickMapLibreGlobals } from "@/components/map/useFrederickFlavorStyle";
import { getAppearance, subscribeAppearance, type Appearance } from "@/lib/appearance";
import {
  buildFrederickFlavorStyle,
  MAP_LABEL_FONT_MEDIUM,
} from "@/lib/map/frederickFlavorStyle";
import type { UnderlyingGLMap } from "@/lib/spatial/MapAdapter";

const SOURCE_PLACES = "fr-sovereign-places";

function buildPlacesGeoJSON(places: ReadonlyArray<MapPinPlace>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: places
      .filter((p) => Number.isFinite(p.geom?.lng) && Number.isFinite(p.geom?.lat))
      .map((p) => ({
        type: "Feature" as const,
        id: p.slug,
        geometry: {
          type: "Point" as const,
          coordinates: [p.geom.lng, p.geom.lat],
        },
        properties: {
          slug: p.slug,
          name: p.name,
          category: p.category,
          isOpen:
            p.open_status?.state === "open" || p.open_status?.state === "closing-soon"
              ? 1
              : 0,
        },
      })),
  };
}

function installPlaceClusterLayers(map: maplibregl.Map, data: FeatureCollection<Point>, isDark: boolean): void {
  const existing = map.getSource(SOURCE_PLACES) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
    return;
  }

  map.addSource(SOURCE_PLACES, {
    type: "geojson",
    data,
    cluster: true,
    clusterMaxZoom: 13,
    clusterRadius: 44,
  });

  // 1. High-contrast cluster circles
  map.addLayer({
    id: "fr-sovereign-clusters",
    type: "circle",
    source: SOURCE_PLACES,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": [
        "step",
        ["get", "point_count"],
        "#F59E0B",
        25,
        "#FF4F17",
      ],
      "circle-radius": [
        "step",
        ["get", "point_count"],
        16,
        20,
        20,
        75,
        24,
      ],
      "circle-stroke-width": 2.5,
      "circle-stroke-color": isDark ? "#0B0E14" : "#FFFFFF",
    },
  });

  // 2. Cluster count labels (vendored Noto Sans Medium)
  map.addLayer({
    id: "fr-sovereign-cluster-count",
    type: "symbol",
    source: SOURCE_PLACES,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": MAP_LABEL_FONT_MEDIUM,
      "text-size": 12,
    },
    paint: {
      "text-color": "#0B0E14",
    },
  });

  // 3. Individual venue pins (emerald when open right now, Signal Vermilion otherwise)
  map.addLayer({
    id: "fr-sovereign-pins",
    type: "circle",
    source: SOURCE_PLACES,
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10,
        5.5,
        14,
        8,
        16,
        10,
      ],
      "circle-color": [
        "case",
        ["==", ["get", "isOpen"], 1],
        "#22C55E",
        "#FF4F17",
      ],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#FFFFFF",
    },
  });

  // 4. Street-level venue labels
  map.addLayer({
    id: "fr-sovereign-pin-labels",
    type: "symbol",
    source: SOURCE_PLACES,
    filter: ["!", ["has", "point_count"]],
    minzoom: 14,
    layout: {
      "text-field": ["get", "name"],
      "text-font": MAP_LABEL_FONT_MEDIUM,
      "text-size": 11.5,
      "text-offset": [0, 1.15],
      "text-anchor": "top",
      "text-optional": true,
    },
    paint: {
      "text-color": isDark ? "#F5F6FA" : "#111111",
      "text-halo-color": isDark ? "#0B0E14" : "#FFFFFF",
      "text-halo-width": 1.6,
    },
  });
}

/**
 * Zero-key Sovereign Protomaps (`frederick-county.pmtiles`) + MapLibre GL JS
 * 60fps interactive WebGL map. Ensures `/map` renders crisp roads, creeks, parks,
 * town labels, and interactive clustered pins even without a third-party Mapbox token.
 */
export default function SovereignCountyCanvas({
  places,
  countyBoundary,
  initialCenter,
  initialZoom,
  onMapInstance,
  onPickPlaceSlug,
}: {
  places: MapPinPlace[];
  events?: EventPin[];
  countyBoundary?: GeoJSON.FeatureCollection;
  initialCenter?: [number, number];
  initialZoom?: number;
  onMapInstance?: (map: UnderlyingGLMap) => void;
  onPickPlaceSlug?: (slug: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const onPickRef = useRef(onPickPlaceSlug);
  const onMapInstanceRef = useRef(onMapInstance);

  useEffect(() => {
    onPickRef.current = onPickPlaceSlug;
    onMapInstanceRef.current = onMapInstance;
  }, [onMapInstance, onPickPlaceSlug]);

  const appearance = useSyncExternalStore<Appearance>(
    subscribeAppearance,
    getAppearance,
    () => "dark",
  );
  const placesGeoJSON = useMemo(() => buildPlacesGeoJSON(places), [places]);
  const placesGeoJSONRef = useRef(placesGeoJSON);
  useEffect(() => {
    placesGeoJSONRef.current = placesGeoJSON;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded()) {
      const src = map.getSource(SOURCE_PLACES) as maplibregl.GeoJSONSource | undefined;
      src?.setData(placesGeoJSON);
    }
  }, [placesGeoJSON]);

  // Initialize MapLibre WebGL canvas once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return;

    const origin = window.location.origin;
    installFrederickMapLibreGlobals(origin);
    const initialDark = getAppearance() === "dark";

    const map = new maplibregl.Map({
      container: el,
      style: buildFrederickFlavorStyle(origin, { pois: false, dark: initialDark }),
      center: initialCenter ?? [-77.4105, 39.4143],
      zoom: initialZoom ?? 10.6,
      minZoom: 8.6,
      maxZoom: 17.5,
      maxBounds: FREDERICK_BROWSE_MAX_BOUNDS,
      attributionControl: false,
    });
    map.touchZoomRotate?.disableRotation();
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-right",
    );
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-right",
    );

    const mountOverlays = () => {
      if (countyBoundary && !map.getSource("fr-county-outline")) {
        map.addSource("fr-county-outline", {
          type: "geojson",
          data: countyBoundary,
        });
        map.addLayer({
          id: "fr-county-outline-line",
          type: "line",
          source: "fr-county-outline",
          paint: {
            "line-color": getAppearance() === "dark" ? "#FF7849" : "#C23305",
            "line-width": 2,
            "line-opacity": 0.65,
            "line-dasharray": [3, 2],
          },
        });
      }
      installPlaceClusterLayers(map, placesGeoJSONRef.current, getAppearance() === "dark");
      onMapInstanceRef.current?.(map as unknown as UnderlyingGLMap);
    };

    map.on("load", () => {
      if (!initialCenter) {
        map.fitBounds(FREDERICK_COUNTY_BOUNDS, {
          padding:
            window.innerWidth >= 1024
              ? { top: 36, right: 36, bottom: 36, left: 456 }
              : { top: 76, right: 24, bottom: 140, left: 24 },
          duration: 0,
        });
      }
      mountOverlays();
    });

    map.on("style.load", () => {
      mountOverlays();
    });

    map.on("click", "fr-sovereign-clusters", async (e) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const clusterId = feature.properties?.cluster_id as number | undefined;
      const src = map.getSource(SOURCE_PLACES) as maplibregl.GeoJSONSource | undefined;
      if (!src || clusterId === undefined) return;
      try {
        const zoom = await src.getClusterExpansionZoom(clusterId);
        map.easeTo({
          center: feature.geometry.coordinates as [number, number],
          zoom: Math.min(zoom, 15.5),
          duration: 380,
        });
      } catch {
        // Ignore transient cluster zoom error
      }
    });

    map.on("click", "fr-sovereign-pins", (e) => {
      const slug = e.features?.[0]?.properties?.slug;
      if (typeof slug === "string" && slug.length > 0) {
        onPickRef.current?.(slug);
      }
    });

    for (const layerId of ["fr-sovereign-clusters", "fr-sovereign-pins"]) {
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    mapInstanceRef.current = map;
    return () => {
      mapInstanceRef.current = null;
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically swap Obsidian Dark <-> Editorial Daylight vector basemap style
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const map = mapInstanceRef.current;
    if (!map || typeof window === "undefined") return;
    map.setStyle(
      buildFrederickFlavorStyle(window.location.origin, {
        pois: false,
        dark: appearance === "dark",
      }),
    );
  }, [appearance]);

  return (
    <div
      ref={containerRef}
      data-sovereign-webgl-map
      className="h-full w-full"
      style={{ background: "var(--app-bg)" }}
    />
  );
}
