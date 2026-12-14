"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as maplibregl from "maplibre-gl";
import { X } from "lucide-react";
import type { FeatureCollection, Point } from "geojson";
import {
  FREDERICK_BROWSE_MAX_BOUNDS,
  FREDERICK_COUNTY_BOUNDS,
} from "@/components/map/constants";
import type {
  EventPin,
  FoodTruckMapPin,
  MapLineFC,
  MapPinPlace,
  MarcStationPin,
  RoadWorkZoneFC,
} from "@/components/map/types";
import type { ParkingPin } from "@/lib/map/parking";
import { installFrederickMapLibreGlobals } from "@/components/map/useFrederickFlavorStyle";
import { MUNICIPALITIES, MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { THEN_NOW_LANDMARKS } from "@/data/then-now-landmarks";
import { getAppearance, subscribeAppearance, type Appearance } from "@/lib/appearance";
import {
  CATEGORY_FAMILIES,
  categoryFamilyIdForSlug,
  type CategoryFamilyVisual,
} from "@/lib/category-visuals";
import {
  buildFrederickFlavorStyle,
  MAP_LABEL_FONT_MEDIUM,
} from "@/lib/map/frederickFlavorStyle";
import type { UnderlyingGLMap } from "@/lib/spatial/MapAdapter";
import { isDateOnlyEventAnchor } from "@/lib/eventWhenLabel";
import {
  PLACE_CLUSTER_OPTIONS,
  SOVEREIGN_PIN_LAYERS,
  TOUCH_PIN_RADIUS,
  clusterTapPlan,
  sovereignPinKey,
  sovereignPinLabel,
  sovereignTapChoices,
  type SovereignPin,
} from "./sovereignTap";

const SOURCE_PLACES = "fr-sovereign-places";
const SOURCE_EVENTS = "fr-sovereign-events-src";
const SOURCE_TOWNS = "fr-sovereign-town-labels-src";
const SOURCE_LANDMARKS = "fr-sovereign-landmarks-src";
const SOURCE_TRAILS = "fr-sovereign-trails-src";
const SOURCE_WORKZONES = "fr-sovereign-workzones-src";
const SOURCE_PARKING = "fr-sovereign-parking-src";
const SOURCE_MARC = "fr-sovereign-marc-src";

export type SovereignClusterPick = {
  count: number;
  slugs: string[];
  townLabel: string;
};

function markerSpriteId(familyId: string, isOpen: boolean): string {
  return `fr-cat-${familyId}-${isOpen ? "open" : "std"}`;
}

function drawFamilyShapePath(
  ctx: CanvasRenderingContext2D,
  shape: CategoryFamilyVisual["shape"],
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.beginPath();
  switch (shape) {
    case "circle":
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    case "rounded-square": {
      const s = r * 1.82;
      const x = cx - s / 2;
      const y = cy - s / 2;
      const rad = r * 0.45;
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + s, y, x + s, y + s, rad);
      ctx.arcTo(x + s, y + s, x, y + s, rad);
      ctx.arcTo(x, y + s, x, y, rad);
      ctx.arcTo(x, y, x + s, y, rad);
      break;
    }
    case "diamond":
      ctx.moveTo(cx, cy - r * 1.12);
      ctx.lineTo(cx + r * 1.12, cy);
      ctx.lineTo(cx, cy + r * 1.12);
      ctx.lineTo(cx - r * 1.12, cy);
      break;
    case "triangle":
      ctx.moveTo(cx, cy - r * 1.08);
      ctx.lineTo(cx + r * 1.08, cy + r * 0.88);
      ctx.lineTo(cx - r * 1.08, cy + r * 0.88);
      break;
    case "hexagon":
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const px = cx + r * 1.05 * Math.cos(angle);
        const py = cy + r * 1.05 * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      break;
    case "square": {
      const s = r * 1.72;
      const x = cx - s / 2;
      const y = cy - s / 2;
      const rad = r * 0.16;
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + s, y, x + s, y + s, rad);
      ctx.arcTo(x + s, y + s, x, y + s, rad);
      ctx.arcTo(x, y + s, x, y, rad);
      ctx.arcTo(x, y, x + s, y, rad);
      break;
    }
    case "octagon": {
      const k = r * 0.42;
      const d = r * 0.98;
      ctx.moveTo(cx - k, cy - d);
      ctx.lineTo(cx + k, cy - d);
      ctx.lineTo(cx + d, cy - k);
      ctx.lineTo(cx + d, cy + k);
      ctx.lineTo(cx + k, cy + d);
      ctx.lineTo(cx - k, cy + d);
      ctx.lineTo(cx - d, cy + k);
      ctx.lineTo(cx - d, cy - k);
      break;
    }
  }
  ctx.closePath();
}

function drawFamilyGlyph(
  ctx: CanvasRenderingContext2D,
  familyId: CategoryFamilyVisual["id"],
  cx: number,
  cy: number,
): void {
  ctx.save();
  ctx.translate(cx, familyId === "outdoors" ? cy + 3 : cy);
  ctx.strokeStyle = "#FFFFFF";
  ctx.fillStyle = "#FFFFFF";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (familyId) {
    case "food": // fork + knife
      ctx.beginPath();
      ctx.moveTo(-4.5, -7.5);
      ctx.lineTo(-4.5, 7.5);
      ctx.moveTo(-7.5, -7.5);
      ctx.lineTo(-7.5, -2);
      ctx.moveTo(-1.5, -7.5);
      ctx.lineTo(-1.5, -2);
      ctx.moveTo(-7.5, -2);
      ctx.lineTo(-1.5, -2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(5.5, -7.5);
      ctx.lineTo(5.5, 7.5);
      ctx.lineTo(3, 7.5);
      ctx.quadraticCurveTo(2, -1, 5.5, -7.5);
      ctx.fill();
      break;
    case "coffee": // mug + handle
      ctx.beginPath();
      ctx.roundRect(-7, -5, 11, 11, 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(5, 0, 3.3, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      break;
    case "drinks": // wine / coupe glass
      ctx.beginPath();
      ctx.moveTo(-6, -7);
      ctx.lineTo(6, -7);
      ctx.lineTo(0, 1);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 1);
      ctx.lineTo(0, 7);
      ctx.moveTo(-4.5, 7);
      ctx.lineTo(4.5, 7);
      ctx.stroke();
      break;
    case "outdoors": // pine tree
      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(6.5, 0.5);
      ctx.lineTo(3.2, 0.5);
      ctx.lineTo(7.5, 5.5);
      ctx.lineTo(-7.5, 5.5);
      ctx.lineTo(-3.2, 0.5);
      ctx.lineTo(-6.5, 0.5);
      ctx.closePath();
      ctx.fill();
      break;
    case "arts": // palette / star frame
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-2.6, -2.2, 1.5, 0, Math.PI * 2);
      ctx.arc(2.6, -2.2, 1.5, 0, Math.PI * 2);
      ctx.arc(-2.6, 2.4, 1.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "shops": // shopping bag
      ctx.beginPath();
      ctx.roundRect(-6.5, -3.5, 13, 10.5, 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -3.5, 3.6, Math.PI, 0);
      ctx.stroke();
      break;
    case "civic": // architectural columns
      ctx.beginPath();
      ctx.moveTo(-7.5, -3.5);
      ctx.lineTo(0, -8);
      ctx.lineTo(7.5, -3.5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5, -2);
      ctx.lineTo(-5, 5.5);
      ctx.moveTo(0, -2);
      ctx.lineTo(0, 5.5);
      ctx.moveTo(5, -2);
      ctx.lineTo(5, 5.5);
      ctx.moveTo(-7.5, 6.5);
      ctx.lineTo(7.5, 6.5);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function registerCategorySprites(map: maplibregl.Map, isDark: boolean): void {
  const size = 60;
  const cx = size / 2;
  const cy = size / 2;

  for (const family of CATEGORY_FAMILIES) {
    const fillHex = isDark ? family.darkHex : family.lightHex;
    for (const isOpen of [false, true]) {
      const id = markerSpriteId(family.id, isOpen);
      if (map.hasImage(id)) {
        map.removeImage(id);
      }
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;

      if (isOpen) {
        // Outer open-now ring in Catoctin emerald so live-open status reads
        // cleanly without overriding the place's category color or shape.
        drawFamilyShapePath(ctx, family.shape, cx, cy, 24.5);
        ctx.strokeStyle = isDark ? "#34D399" : "#15803D";
        ctx.lineWidth = 4.2;
        ctx.stroke();
      }

      drawFamilyShapePath(ctx, family.shape, cx, cy, 19.5);
      ctx.fillStyle = fillHex;
      ctx.fill();
      ctx.strokeStyle = isDark ? "#090A0C" : "#FFFFFF";
      ctx.lineWidth = 3.2;
      ctx.stroke();

      drawFamilyGlyph(ctx, family.id, cx, cy);

      const imageData = ctx.getImageData(0, 0, size, size);
      map.addImage(id, imageData, { pixelRatio: 2 });
    }
  }
}

function buildPlacesGeoJSON(places: ReadonlyArray<MapPinPlace>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: places
      .filter((p) => Number.isFinite(p.geom?.lng) && Number.isFinite(p.geom?.lat))
      .map((p) => {
        const family = categoryFamilyIdForSlug(p.category);
        const isOpen =
          p.open_status?.state === "open" || p.open_status?.state === "closing-soon";
        return {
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
            family,
            markerIcon: markerSpriteId(family, isOpen),
            municipality: p.municipality,
            isOpen: isOpen ? 1 : 0,
          },
        };
      }),
  };
}

function buildEventsGeoJSON(events: ReadonlyArray<EventPin>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: events
      .filter((ev) => Number.isFinite(ev.lng) && Number.isFinite(ev.lat))
      .slice(0, 80)
      .map((ev) => ({
        type: "Feature" as const,
        id: ev.slug + "@@" + ev.starts_at,
        geometry: {
          type: "Point" as const,
          coordinates: [ev.lng, ev.lat],
        },
        properties: {
          slug: ev.slug,
          title: ev.title,
          startsAt: ev.starts_at,
          dateOnly: Boolean(ev.is_all_day || isDateOnlyEventAnchor(ev)),
        },
      })),
  };
}

function buildParkingGeoJSON(parking: ReadonlyArray<ParkingPin>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: parking
      .filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat))
      .map((p) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        properties: { name: p.name },
      })),
  };
}

function buildMarcGeoJSON(stations: ReadonlyArray<MarcStationPin>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: stations
      .filter((s) => Number.isFinite(s.lng) && Number.isFinite(s.lat))
      .map((s) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
        properties: { name: s.name },
      })),
  };
}

function buildTownLabelsGeoJSON(): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: MUNICIPALITIES.map((town) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: [town.centroid.lng, town.centroid.lat],
      },
      properties: {
        slug: town.slug,
        name: town.name.replace(" City", ""),
        priority: town.slug === "frederick" ? 1 : 2,
      },
    })),
  };
}

function buildLandmarksGeoJSON(showHistoric: boolean, showPhotos: boolean): FeatureCollection<Point> {
  const features =
    showHistoric || showPhotos
      ? THEN_NOW_LANDMARKS.filter((landmark) => {
          if (showHistoric && showPhotos) return true;
          if (showHistoric) return true;
          return landmark.kind === "then-now";
        }).map((landmark) => ({
          type: "Feature" as const,
          id: landmark.id,
          geometry: {
            type: "Point" as const,
            coordinates: [landmark.geom.lng, landmark.geom.lat],
          },
          properties: {
            id: landmark.id,
            title: landmark.title,
            year: String(landmark.year),
            kind: landmark.kind,
          },
        }))
      : [];
  return { type: "FeatureCollection", features };
}

function buildClusterProperties(): Record<string, unknown[]> {
  return Object.fromEntries(
    CATEGORY_FAMILIES.map((family) => [
      `cf_${family.id}`,
      ["+", ["case", ["==", ["get", "family"], family.id], 1, 0]],
    ]),
  );
}

function dominantClusterColorExpression(isDark: boolean): maplibregl.ExpressionSpecification {
  const branches: unknown[] = [];
  for (const family of CATEGORY_FAMILIES) {
    const key = `cf_${family.id}`;
    const own = ["coalesce", ["get", key], 0];
    const cond = [
      "all",
      [">", own, 0],
      ...CATEGORY_FAMILIES.filter((other) => other.id !== family.id).map((other) => [
        ">=",
        own,
        ["coalesce", ["get", `cf_${other.id}`], 0],
      ]),
    ];
    branches.push(cond, isDark ? family.darkHex : family.lightHex);
  }
  return ["case", ...branches, isDark ? "#FF6B42" : "#C8401B"] as maplibregl.ExpressionSpecification;
}

function installPlaceClusterLayers(
  map: maplibregl.Map,
  data: FeatureCollection<Point>,
  eventsData: FeatureCollection<Point>,
  landmarksData: FeatureCollection<Point>,
  isDark: boolean,
): void {
  registerCategorySprites(map, isDark);

  const existing = map.getSource(SOURCE_PLACES) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
  } else {
    map.addSource(SOURCE_PLACES, {
      type: "geojson",
      data,
      ...PLACE_CLUSTER_OPTIONS,
      clusterProperties: buildClusterProperties() as Record<string, unknown>,
    });

    // 1. Dominant-category cluster circles
    map.addLayer({
      id: "fr-sovereign-clusters",
      type: "circle",
      source: SOURCE_PLACES,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": dominantClusterColorExpression(isDark),
        "circle-radius": [
          "step",
          ["get", "point_count"],
          15,
          20,
          19,
          75,
          23,
        ],
        "circle-stroke-width": 2.5,
        "circle-stroke-color": isDark ? "#090A0C" : "#FFFFFF",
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
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": isDark ? "#090A0C" : "#FFFFFF",
      },
    });

    // 3. Individual venue pins: unified category shape + color + vector glyph
    // (with outer emerald ring when verified open right now)
    map.addLayer({
      id: "fr-sovereign-pins",
      type: "symbol",
      source: SOURCE_PLACES,
      filter: ["!", ["has", "point_count"]],
      layout: {
        "icon-image": ["get", "markerIcon"],
        "icon-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          0.66,
          13,
          0.84,
          16,
          1.0,
        ],
        "icon-allow-overlap": true,
        "icon-ignore-placement": false,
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
        "text-offset": [0, 1.35],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: {
        "text-color": isDark ? "#F5F6FA" : "#111111",
        "text-halo-color": isDark ? "#090A0C" : "#FFFFFF",
        "text-halo-width": 1.6,
      },
    });
  }

  // 5. Upcoming public event beacons (amber ringed markers)
  const existingEvents = map.getSource(SOURCE_EVENTS) as maplibregl.GeoJSONSource | undefined;
  if (existingEvents) {
    existingEvents.setData(eventsData);
  } else {
    map.addSource(SOURCE_EVENTS, {
      type: "geojson",
      data: eventsData,
    });
    map.addLayer({
      id: "fr-sovereign-events",
      type: "circle",
      source: SOURCE_EVENTS,
      minzoom: 11,
      paint: {
        "circle-radius": 6,
        "circle-color": "#F59E0B",
        "circle-stroke-width": 2,
        "circle-stroke-color": isDark ? "#090A0C" : "#FFFFFF",
      },
    });
  }

  // 6. Protected municipality town labels lifted above clusters so bubbles never hide town names
  if (!map.getSource(SOURCE_TOWNS)) {
    map.addSource(SOURCE_TOWNS, {
      type: "geojson",
      data: buildTownLabelsGeoJSON(),
    });
    map.addLayer({
      id: "fr-sovereign-town-labels",
      type: "symbol",
      source: SOURCE_TOWNS,
      maxzoom: 13.4,
      layout: {
        "text-field": ["get", "name"],
        "text-font": MAP_LABEL_FONT_MEDIUM,
        "text-size": [
          "case",
          ["==", ["get", "priority"], 1],
          13.5,
          11.5,
        ],
        "text-offset": [0, -1.9],
        "text-anchor": "bottom",
        "text-padding": 6,
        "symbol-sort-key": ["get", "priority"],
      },
      paint: {
        "text-color": isDark ? "#F5F5F3" : "#111111",
        "text-halo-color": isDark ? "#090A0C" : "#F6F5F1",
        "text-halo-width": 2.2,
      },
    });
  }

  // 7. Opt-in Historic & Then/Now landmark pins (empty when layers are OFF by default)
  const existingLandmarks = map.getSource(SOURCE_LANDMARKS) as maplibregl.GeoJSONSource | undefined;
  if (existingLandmarks) {
    existingLandmarks.setData(landmarksData);
  } else {
    map.addSource(SOURCE_LANDMARKS, {
      type: "geojson",
      data: landmarksData,
    });
    map.addLayer({
      id: "fr-sovereign-landmarks",
      type: "circle",
      source: SOURCE_LANDMARKS,
      paint: {
        "circle-radius": 8,
        "circle-color": "#7E2C6F",
        "circle-stroke-width": 2.2,
        "circle-stroke-color": "#F59E0B",
      },
    });
    map.addLayer({
      id: "fr-sovereign-landmark-labels",
      type: "symbol",
      source: SOURCE_LANDMARKS,
      minzoom: 11,
      layout: {
        "text-field": ["concat", ["get", "title"], " (", ["get", "year"], ")"],
        "text-font": MAP_LABEL_FONT_MEDIUM,
        "text-size": 11,
        "text-offset": [0, 1.2],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: {
        "text-color": isDark ? "#FDE68A" : "#581C4D",
        "text-halo-color": isDark ? "#090A0C" : "#FFFFFF",
        "text-halo-width": 1.8,
      },
    });
  }
}

/**
 * Zero-key Sovereign Protomaps (`frederick-county.pmtiles`) + MapLibre GL JS
 * 60fps interactive WebGL map with unified 7-family category shape+color+icon
 * sprites, dominant-family clusters, and opt-in historic layers.
 */
export default function SovereignCountyCanvas({
  places,
  events = [],
  parking = [],
  marcStations = [],
  trailLines,
  roadWorkZones,
  foodTruckPins = [],
  countyBoundary,
  initialCenter,
  initialZoom,
  showHistoricLayer = false,
  showPhotosLayer = false,
  onMapInstance,
  onPickPlaceSlug,
  onPickEventSlug,
  onPickCluster,
  onPickLandmark,
  onWebglUnavailable,
  onCanvasLoaded,
}: {
  places: MapPinPlace[];
  events?: EventPin[];
  parking?: ParkingPin[];
  marcStations?: MarcStationPin[];
  trailLines?: MapLineFC;
  roadWorkZones?: RoadWorkZoneFC;
  foodTruckPins?: FoodTruckMapPin[];
  countyBoundary?: GeoJSON.FeatureCollection;
  initialCenter?: [number, number];
  initialZoom?: number;
  showHistoricLayer?: boolean;
  showPhotosLayer?: boolean;
  onMapInstance?: (map: UnderlyingGLMap) => void;
  onPickPlaceSlug?: (slug: string) => void;
  onPickEventSlug?: (slug: string, startsAt: string) => void;
  onPickCluster?: (cluster: SovereignClusterPick) => void;
  onPickLandmark?: (landmarkId: string) => void;
  onWebglUnavailable?: () => void;
  onCanvasLoaded?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const appliedAppearance = useRef<Appearance | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [pinMenu, setPinMenu] = useState<{
    generation: number;
    pins: SovereignPin[];
    choose: (pin: SovereignPin) => void;
  } | null>(null);
  const pinSelectRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (pinMenu) pinSelectRef.current?.focus({ preventScroll: true });
  }, [pinMenu]);

  function dismissPinMenu() {
    setPinMenu(null);
    mapInstanceRef.current?.getCanvas().focus({ preventScroll: true });
  }
  const onPickRef = useRef(onPickPlaceSlug);
  const onPickEventRef = useRef(onPickEventSlug);
  const onPickClusterRef = useRef(onPickCluster);
  const onPickLandmarkRef = useRef(onPickLandmark);
  const onMapInstanceRef = useRef(onMapInstance);
  const onWebglUnavailableRef = useRef(onWebglUnavailable);
  const onCanvasLoadedRef = useRef(onCanvasLoaded);

  useEffect(() => {
    onPickRef.current = onPickPlaceSlug;
    onPickEventRef.current = onPickEventSlug;
    onPickClusterRef.current = onPickCluster;
    onPickLandmarkRef.current = onPickLandmark;
    onMapInstanceRef.current = onMapInstance;
    onWebglUnavailableRef.current = onWebglUnavailable;
    onCanvasLoadedRef.current = onCanvasLoaded;
  }, [onCanvasLoaded, onMapInstance, onPickCluster, onPickEventSlug, onPickLandmark, onPickPlaceSlug, onWebglUnavailable]);

  const appearance = useSyncExternalStore<Appearance>(
    subscribeAppearance,
    getAppearance,
    () => "dark",
  );
  const placesGeoJSON = useMemo(() => buildPlacesGeoJSON(places), [places]);
  const eventsGeoJSON = useMemo(() => buildEventsGeoJSON(events), [events]);
  const parkingGeoJSON = useMemo(() => buildParkingGeoJSON(parking), [parking]);
  const marcGeoJSON = useMemo(() => buildMarcGeoJSON(marcStations), [marcStations]);
  const landmarksGeoJSON = useMemo(
    () => buildLandmarksGeoJSON(showHistoricLayer, showPhotosLayer),
    [showHistoricLayer, showPhotosLayer],
  );
  const placesGeoJSONRef = useRef(placesGeoJSON);
  const eventsGeoJSONRef = useRef(eventsGeoJSON);
  const parkingGeoJSONRef = useRef(parkingGeoJSON);
  const marcGeoJSONRef = useRef(marcGeoJSON);
  const trailLinesRef = useRef(trailLines);
  const roadWorkZonesRef = useRef(roadWorkZones);
  const landmarksGeoJSONRef = useRef(landmarksGeoJSON);
  void foodTruckPins;

  useEffect(() => {
    placesGeoJSONRef.current = placesGeoJSON;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded()) {
      const src = map.getSource(SOURCE_PLACES) as maplibregl.GeoJSONSource | undefined;
      src?.setData(placesGeoJSON);
    }
  }, [placesGeoJSON]);

  useEffect(() => {
    eventsGeoJSONRef.current = eventsGeoJSON;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded()) {
      const src = map.getSource(SOURCE_EVENTS) as maplibregl.GeoJSONSource | undefined;
      src?.setData(eventsGeoJSON);
    }
  }, [eventsGeoJSON]);

  useEffect(() => {
    parkingGeoJSONRef.current = parkingGeoJSON;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded()) {
      const src = map.getSource(SOURCE_PARKING) as maplibregl.GeoJSONSource | undefined;
      src?.setData(parkingGeoJSON);
    }
  }, [parkingGeoJSON]);

  useEffect(() => {
    marcGeoJSONRef.current = marcGeoJSON;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded()) {
      const src = map.getSource(SOURCE_MARC) as maplibregl.GeoJSONSource | undefined;
      src?.setData(marcGeoJSON);
    }
  }, [marcGeoJSON]);

  useEffect(() => {
    trailLinesRef.current = trailLines;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded() && trailLines) {
      const src = map.getSource(SOURCE_TRAILS) as maplibregl.GeoJSONSource | undefined;
      src?.setData(trailLines as unknown as GeoJSON.FeatureCollection);
    }
  }, [trailLines]);

  useEffect(() => {
    roadWorkZonesRef.current = roadWorkZones;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded() && roadWorkZones) {
      const src = map.getSource(SOURCE_WORKZONES) as maplibregl.GeoJSONSource | undefined;
      src?.setData(roadWorkZones as unknown as GeoJSON.FeatureCollection);
    }
  }, [roadWorkZones]);

  useEffect(() => {
    landmarksGeoJSONRef.current = landmarksGeoJSON;
    const map = mapInstanceRef.current;
    if (map && map.isStyleLoaded()) {
      const src = map.getSource(SOURCE_LANDMARKS) as maplibregl.GeoJSONSource | undefined;
      src?.setData(landmarksGeoJSON);
    }
  }, [landmarksGeoJSON]);

  // Initialize MapLibre WebGL canvas once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return;

    const origin = window.location.origin;
    installFrederickMapLibreGlobals(origin);
    appliedAppearance.current = getAppearance();
    const initialDark = appliedAppearance.current === "dark";

    let webglOk = false;
    try {
      const probe = document.createElement("canvas");
      webglOk = Boolean(
        probe.getContext("webgl2") ||
          probe.getContext("webgl") ||
          probe.getContext("experimental-webgl"),
      );
    } catch {
      webglOk = false;
    }

    let disposed = false;
    const failStartup = () => {
      queueMicrotask(() => {
        if (disposed) return;
        setWebglUnavailable(true);
        onWebglUnavailableRef.current?.();
      });
      return () => { disposed = true; };
    };
    if (!webglOk) return failStartup();

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: buildFrederickFlavorStyle(origin, { pois: false, dark: initialDark }),
        center: initialCenter ?? [-77.4105, 39.4143],
        zoom: initialZoom ?? 10.6,
        minZoom: 8.6,
        maxZoom: 17.5,
        maxBounds: FREDERICK_BROWSE_MAX_BOUNDS,
        attributionControl: false,
      });
    } catch {
      return failStartup();
    }
    map.on("error", () => {
      // Keep the spatial overlay responsive even when basemap tiles or WebGL fail.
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
      const isDarkNow = getAppearance() === "dark";
      if (!map.getSource(SOURCE_TRAILS)) {
        map.addSource(SOURCE_TRAILS, {
          type: "geojson",
          data: (trailLinesRef.current ?? { type: "FeatureCollection", features: [] }) as unknown as GeoJSON.FeatureCollection,
        });
        map.addLayer({
          id: "fr-sovereign-trails",
          type: "line",
          source: SOURCE_TRAILS,
          minzoom: 11.5,
          paint: {
            "line-color": isDarkNow ? "#34D399" : "#256B45",
            "line-width": 2,
            "line-opacity": 0.55,
            "line-dasharray": [2, 1.5],
          },
        });
      }
      if (!map.getSource(SOURCE_WORKZONES)) {
        map.addSource(SOURCE_WORKZONES, {
          type: "geojson",
          data: (roadWorkZonesRef.current ?? { type: "FeatureCollection", features: [] }) as unknown as GeoJSON.FeatureCollection,
        });
        map.addLayer({
          id: "fr-sovereign-workzones-line",
          type: "line",
          source: SOURCE_WORKZONES,
          minzoom: 10.5,
          paint: {
            "line-color": "#F59E0B",
            "line-width": 3,
            "line-opacity": 0.85,
          },
        });
      }
      if (!map.getSource(SOURCE_PARKING)) {
        map.addSource(SOURCE_PARKING, {
          type: "geojson",
          data: parkingGeoJSONRef.current,
        });
        map.addLayer({
          id: "fr-sovereign-parking",
          type: "circle",
          source: SOURCE_PARKING,
          minzoom: 13.2,
          paint: {
            "circle-radius": 5.5,
            "circle-color": isDarkNow ? "#38BDF8" : "#1D5E7E",
            "circle-stroke-width": 1.5,
            "circle-stroke-color": isDarkNow ? "#090A0C" : "#FFFFFF",
          },
        });
      }
      if (!map.getSource(SOURCE_MARC)) {
        map.addSource(SOURCE_MARC, {
          type: "geojson",
          data: marcGeoJSONRef.current,
        });
        map.addLayer({
          id: "fr-sovereign-marc",
          type: "circle",
          source: SOURCE_MARC,
          minzoom: 11,
          paint: {
            "circle-radius": 6,
            "circle-color": isDarkNow ? "#94A3B8" : "#475569",
            "circle-stroke-width": 2,
            "circle-stroke-color": "#F59E0B",
          },
        });
      }
      installPlaceClusterLayers(
        map,
        placesGeoJSONRef.current,
        eventsGeoJSONRef.current,
        landmarksGeoJSONRef.current,
        isDarkNow,
      );
      onMapInstanceRef.current?.(map as unknown as UnderlyingGLMap);
    };

    map.on("load", () => {
      if (disposed) return;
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
      el.dataset.mapLoaded = "true";
      onCanvasLoadedRef.current?.();
    });

    map.on("style.load", () => {
      mountOverlays();
    });

    // Zoom into a group and open its place list. At the zoom limit a
    // shared address still has a single tappable count and a complete list.
    let tapGeneration = 0;
    async function openCluster(pin: Extract<SovereignPin, { kind: "cluster" }>, generation: number) {
      const clusterId = pin.id;
      const src = map.getSource(SOURCE_PLACES) as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      try {
        const currentZoom = map.getZoom();
        const expansionZoom = await src.getClusterExpansionZoom(clusterId);
        if (generation !== tapGeneration) return;
        const plan = clusterTapPlan(currentZoom, expansionZoom, map.getMaxZoom(), pin.count);
        const reducedMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        map.easeTo({
          center: pin.coordinates,
          zoom: plan.targetZoom,
          duration: reducedMotion ? 0 : 380,
        });

        const leaves = await src.getClusterLeaves(clusterId, plan.leaves, 0);
        if (generation !== tapGeneration) return;
        const muniCounts = new Map<string, number>();
        for (const leaf of leaves) {
          const muni = leaf.properties?.municipality;
          if (typeof muni === "string" && muni.length > 0) {
            muniCounts.set(muni, (muniCounts.get(muni) ?? 0) + 1);
          }
        }
        const topMuni = [...muniCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        const townLabel =
          (topMuni && MUNICIPALITY_BY_SLUG[topMuni]?.name) || "Frederick County";
        const slugs = [...leaves]
          .sort((a, b) => {
            const aInTown = a.properties?.municipality === topMuni ? 1 : 0;
            const bInTown = b.properties?.municipality === topMuni ? 1 : 0;
            if (bInTown !== aInTown) return bInTown - aInTown;
            const aOpen = Number(a.properties?.isOpen ?? 0);
            const bOpen = Number(b.properties?.isOpen ?? 0);
            return bOpen - aOpen;
          })
          .map((leaf) => leaf.properties?.slug)
          .filter((slug): slug is string => typeof slug === "string" && slug.length > 0)
          .slice(0, plan.rows);
        if (slugs.length > 0) {
          onPickClusterRef.current?.({
            count: Math.max(pin.count, slugs.length),
            slugs,
            townLabel,
          });
        }
      } catch {
        // Ignore transient cluster zoom error
      }
    }

    map.on("click", e => {
      const generation = ++tapGeneration;
      setPinMenu(null);
      const layers: string[] = [SOVEREIGN_PIN_LAYERS.cluster];
      if (onPickRef.current) layers.push(SOVEREIGN_PIN_LAYERS.place);
      if (onPickEventRef.current) layers.push(SOVEREIGN_PIN_LAYERS.event);
      if (onPickLandmarkRef.current) layers.push(SOVEREIGN_PIN_LAYERS.landmark);
      const options = { layers: layers.filter(id => map.getLayer(id)) };
      if (options.layers.length === 0) return;
      const project = (coordinates: [number, number]) => map.project(coordinates);
      const direct = map.queryRenderedFeatures(e.point, options);
      let pins = sovereignTapChoices(direct, e.point, project, true);
      if (!pins.length && window.matchMedia("(any-pointer: coarse)").matches) {
        const { x, y } = e.point;
        const nearby = map.queryRenderedFeatures([
          [x - TOUCH_PIN_RADIUS, y - TOUCH_PIN_RADIUS],
          [x + TOUCH_PIN_RADIUS, y + TOUCH_PIN_RADIUS],
        ], options);
        pins = sovereignTapChoices(nearby, e.point, project, false);
      }
      if (!pins.length) return;

      function choose(pin: SovereignPin) {
        if (generation !== tapGeneration) return;
        switch (pin.kind) {
          case "cluster": void openCluster(pin, generation); break;
          case "place": onPickRef.current?.(pin.slug); break;
          case "event": onPickEventRef.current?.(pin.slug, pin.startsAt); break;
          case "landmark": onPickLandmarkRef.current?.(pin.id); break;
        }
      }
      if (pins.length === 1) {
        choose(pins[0]);
        return;
      }
      // Use the short place sheet for up to eight nearby pins. Keep all choices
      // accessible in the native chooser when a denser block exceeds it.
      if (onPickClusterRef.current && pins.length <= 8 && pins.every(pin => pin.kind === "place")) {
        const firstTown = pins[0].town;
        const town = pins.every(pin => pin.town === firstTown) ? firstTown : "";
        onPickClusterRef.current({
          count: pins.length,
          slugs: pins.map(pin => pin.slug),
          townLabel: MUNICIPALITY_BY_SLUG[town]?.name ?? "Frederick County",
        });
        return;
      }
      setPinMenu({ generation, pins, choose });
    });
    map.on("movestart", () => setPinMenu(null));
    map.on("dragstart", () => { tapGeneration++; });

    for (const layerId of [
      "fr-sovereign-clusters",
      "fr-sovereign-pins",
      "fr-sovereign-events",
      "fr-sovereign-landmarks",
    ]) {
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    mapInstanceRef.current = map;
    return () => {
      tapGeneration++;
      disposed = true;
      delete el.dataset.mapLoaded;
      mapInstanceRef.current = null;
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically swap Obsidian Dark <-> Editorial Daylight vector basemap style
  // A development remount or hydration can replay the initial snapshot
  // while the first vector style is loading. Only change an actual theme.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || appearance !== getAppearance() || appliedAppearance.current === appearance) return;
    appliedAppearance.current = appearance;
    map.setStyle(
      buildFrederickFlavorStyle(window.location.origin, {
        pois: false,
        dark: appearance === "dark",
      }),
    );
  }, [appearance]);

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        data-sovereign-webgl-map={webglUnavailable ? "unavailable" : "active"}
        className="h-full w-full"
        style={{ background: "var(--app-bg)" }}
      />
      {pinMenu && (
        <form
          key={pinMenu.generation}
          aria-label="Overlapping map pins"
          className="absolute right-2 top-20 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-[var(--app-radius-md)] border border-[var(--app-control-border)] bg-[var(--app-bg-elevated-solid)] p-1 text-[var(--app-ink)] shadow-md lg:top-3"
          onKeyDown={e => {
            if (e.key === "Escape") dismissPinMenu();
          }}
          onSubmit={e => {
            e.preventDefault();
            const pin = pinMenu.pins.find(item => sovereignPinKey(item) === pinSelectRef.current?.value);
            if (!pin) return;
            dismissPinMenu();
            pinMenu.choose(pin);
          }}
        >
          <select
            ref={pinSelectRef}
            aria-label="Choose a map pin"
            required
            defaultValue=""
            className="min-h-11 min-w-0 max-w-64 flex-1 bg-[var(--app-bg-elevated-solid)] px-1 text-base"
          >
            <option value="">Choose a pin ({pinMenu.pins.length})</option>
            {pinMenu.pins.map(pin => (
              <option key={sovereignPinKey(pin)} value={sovereignPinKey(pin)}>{sovereignPinLabel(pin)}</option>
            ))}
          </select>
          <button type="submit" className="min-h-11 min-w-11 px-1 font-semibold text-[var(--app-link)]">Open</button>
          <button type="button" aria-label="Close pin choices" onClick={dismissPinMenu} className="grid h-11 w-11 shrink-0 place-items-center">
            <X size={18} aria-hidden="true" />
          </button>
        </form>
      )}
    </div>
  );
}
