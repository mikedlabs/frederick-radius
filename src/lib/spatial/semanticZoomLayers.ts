import type { Feature, FeatureCollection, Point, Polygon } from "geojson";
import { MUNICIPALITIES, type Municipality } from "@/data/municipalities";
import type { LngLat } from "@/lib/geo";
import type { SyncGeoJSONLayerOptions } from "./MapAdapter";

type SemanticZoomTier = "tier1_county" | "tier2_corridor" | "tier3_street";

const TIER1_MAX_ZOOM = 11.2;
const TIER2_MAX_ZOOM = 13.8;

/** Average comfortable urban walking speed: 80 meters / minute (~3.0 mph). */
export const WALKING_METERS_PER_MINUTE = 80;
const WALKING_RING_MINUTES = [3, 5, 8] as const;

interface DowntownParkingDeck {
  slug: string;
  name: string;
  address: string;
  coords: LngLat;
  totalSpaces: number;
}

export const DOWNTOWN_PARKING_DECKS: ReadonlyArray<DowntownParkingDeck> = [
  {
    slug: "carroll-creek-deck",
    name: "Carroll Creek Garage",
    address: "44 E Patrick St",
    coords: { lng: -77.4092, lat: 39.4139 },
    totalSpaces: 1129,
  },
  {
    slug: "church-street-deck",
    name: "Church Street Garage",
    address: "17 E Church St",
    coords: { lng: -77.4098, lat: 39.4158 },
    totalSpaces: 662,
  },
  {
    slug: "court-street-deck",
    name: "Court Street Garage",
    address: "2 S Court St",
    coords: { lng: -77.4126, lat: 39.4141 },
    totalSpaces: 547,
  },
  {
    slug: "west-patrick-deck",
    name: "West Patrick Street Garage",
    address: "138 W Patrick St",
    coords: { lng: -77.4152, lat: 39.4146 },
    totalSpaces: 595,
  },
  {
    slug: "east-all-saints-deck",
    name: "East All Saints Street Garage",
    address: "125 E All Saints St",
    coords: { lng: -77.4076, lat: 39.4119 },
    totalSpaces: 423,
  },
];

export function semanticTierForZoom(zoom: number): SemanticZoomTier {
  if (zoom < TIER1_MAX_ZOOM) return "tier1_county";
  if (zoom < TIER2_MAX_ZOOM) return "tier2_corridor";
  return "tier3_street";
}

/**
 * Returns the 12 incorporated municipalities of Frederick County in canonical order.
 */
export function incorporatedMunicipalities(): Municipality[] {
  return MUNICIPALITIES.filter((m) => m.type !== "unincorporated");
}

function bboxToPolygonRing([west, south, east, north]: [number, number, number, number]): number[][] {
  return [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ];
}

/**
 * Tier 1 (County Overview): 12 incorporated municipality boundary envelopes + centroids
 * annotated with live venue/event pulse counts for GPU fill/line/symbol rendering.
 */
export function buildTier1MunicipalityGeoJSON(
  countsBySlug: Record<string, { activePlaces?: number; liveEvents?: number }> = {},
): {
  polygons: FeatureCollection<Polygon>;
  centroids: FeatureCollection<Point>;
} {
  const towns = incorporatedMunicipalities();
  const polygons: Feature<Polygon>[] = [];
  const centroids: Feature<Point>[] = [];

  for (const town of towns) {
    const counts = countsBySlug[town.slug] ?? {};
    const activePlaces = Math.max(0, counts.activePlaces ?? 0);
    const liveEvents = Math.max(0, counts.liveEvents ?? 0);
    const pulseTotal = activePlaces + liveEvents;
    const label =
      pulseTotal > 0 ? `${town.name}\n${pulseTotal} active` : town.name;

    polygons.push({
      type: "Feature",
      id: town.slug,
      geometry: {
        type: "Polygon",
        coordinates: [bboxToPolygonRing(town.bbox)],
      },
      properties: {
        slug: town.slug,
        name: town.name,
        type: town.type,
        population: town.population,
        activePlaces,
        liveEvents,
        pulseTotal,
      },
    });

    centroids.push({
      type: "Feature",
      id: town.slug,
      geometry: {
        type: "Point",
        coordinates: [town.centroid.lng, town.centroid.lat],
      },
      properties: {
        slug: town.slug,
        name: town.name,
        label,
        activePlaces,
        liveEvents,
        pulseTotal,
      },
    });
  }

  return {
    polygons: { type: "FeatureCollection", features: polygons },
    centroids: { type: "FeatureCollection", features: centroids },
  };
}

/**
 * Generates concentric geodesic walking-distance rings (default: 3, 5, and 8 minutes)
 * around a target coordinate (`origin`) for GPU GeoJSON rendering.
 */
export function buildWalkingRingsGeoJSON(
  origin: LngLat,
  minutes: ReadonlyArray<number> = WALKING_RING_MINUTES,
  steps = 64,
): FeatureCollection<Polygon> {
  const earthRadiusM = 6_371_000;
  const latRad = (origin.lat * Math.PI) / 180;
  const cosLat = Math.max(0.01, Math.cos(latRad));

  const features: Feature<Polygon>[] = [...minutes]
    .sort((a, b) => b - a) // outer-first so inner rings draw cleanly above
    .map((mins) => {
      const radiusMeters = mins * WALKING_METERS_PER_MINUTE;
      const dLat = (radiusMeters / earthRadiusM) * (180 / Math.PI);
      const dLng = (radiusMeters / (earthRadiusM * cosLat)) * (180 / Math.PI);
      const ring: number[][] = [];
      for (let i = 0; i <= steps; i += 1) {
        const theta = (i / steps) * Math.PI * 2;
        ring.push([
          Number((origin.lng + Math.cos(theta) * dLng).toFixed(6)),
          Number((origin.lat + Math.sin(theta) * dLat).toFixed(6)),
        ]);
      }
      return {
        type: "Feature",
        id: `walk-${mins}m`,
        geometry: {
          type: "Polygon",
          coordinates: [ring],
        },
        properties: {
          minutes: mins,
          radiusMeters,
          label: `${mins} min walk`,
        },
      };
    });

  return {
    type: "FeatureCollection",
    features,
  };
}

export function buildParkingDecksGeoJSON(activePin?: LngLat | null): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: DOWNTOWN_PARKING_DECKS.map((deck) => {
      let walkMinutes: number | null = null;
      if (activePin) {
        const dx = (deck.coords.lng - activePin.lng) * 111_320 * Math.cos((activePin.lat * Math.PI) / 180);
        const dy = (deck.coords.lat - activePin.lat) * 110_540;
        const straightMeters = Math.hypot(dx, dy);
        // Street-grid Manhattan factor ~1.25x straight-line distance
        walkMinutes = Math.max(1, Math.round((straightMeters * 1.25) / WALKING_METERS_PER_MINUTE));
      }
      return {
        type: "Feature",
        id: deck.slug,
        geometry: {
          type: "Point",
          coordinates: [deck.coords.lng, deck.coords.lat],
        },
        properties: {
          slug: deck.slug,
          name: deck.name,
          address: deck.address,
          totalSpaces: deck.totalSpaces,
          walkMinutes,
          badge: walkMinutes !== null ? `P · ${walkMinutes}m walk` : `P · ${deck.totalSpaces}`,
        },
      };
    }),
  };
}

/**
 * Ready-to-mount GPU GeoJSON layer specs for `MapAdapter.syncGeoJSONLayer`.
 */
export function buildSemanticLayerSpecs({
  countsBySlug,
  activePin,
  showWalkingRings,
  appearance,
}: {
  countsBySlug?: Record<string, { activePlaces?: number; liveEvents?: number }>;
  activePin?: LngLat | null;
  showWalkingRings?: boolean;
  appearance: "dark" | "light";
}): SyncGeoJSONLayerOptions[] {
  const { polygons, centroids } = buildTier1MunicipalityGeoJSON(countsBySlug);
  const isDark = appearance === "dark";
  const specs: SyncGeoJSONLayerOptions[] = [
    {
      sourceId: "fr-semantic-tier1-polygons",
      data: polygons,
      promoteId: "slug",
      layers: [
        {
          id: "fr-semantic-tier1-fill",
          type: "fill",
          maxzoom: TIER2_MAX_ZOOM,
          paint: {
            "fill-color": "#FF4F17",
            "fill-opacity": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8.5,
              isDark ? 0.08 : 0.06,
              TIER1_MAX_ZOOM,
              0.03,
              TIER2_MAX_ZOOM,
              0,
            ],
          },
        },
        {
          id: "fr-semantic-tier1-line",
          type: "line",
          maxzoom: TIER2_MAX_ZOOM,
          paint: {
            "line-color": isDark ? "rgba(255, 255, 255, 0.22)" : "rgba(17, 17, 17, 0.22)",
            "line-width": 1,
            "line-dasharray": [2, 2],
          },
        },
      ],
    },
    {
      sourceId: "fr-semantic-tier1-centroids",
      data: centroids,
      promoteId: "slug",
      layers: [
        {
          id: "fr-semantic-tier1-pulse-dot",
          type: "circle",
          maxzoom: TIER1_MAX_ZOOM + 0.8,
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["get", "pulseTotal"],
              0,
              4,
              10,
              7,
              60,
              11,
            ],
            "circle-color": [
              "case",
              [">", ["get", "liveEvents"], 0],
              "#FF4F17",
              "#F59E0B",
            ],
            "circle-stroke-width": 1.5,
            "circle-stroke-color": isDark ? "#090A0C" : "#FFFFFF",
          },
        },
        {
          id: "fr-semantic-tier1-label",
          type: "symbol",
          maxzoom: TIER1_MAX_ZOOM + 0.8,
          layout: {
            "text-field": ["get", "label"],
            "text-font": ["Noto Sans Medium"],
            "text-size": 11.5,
            "text-offset": [0, 1.25],
            "text-anchor": "top",
            "text-allow-overlap": false,
          },
          paint: {
            "text-color": isDark ? "#F5F5F3" : "#111111",
            "text-halo-color": isDark ? "#090A0C" : "#F6F5F1",
            "text-halo-width": 1.5,
          },
        },
      ],
    },
    {
      sourceId: "fr-semantic-tier3-parking",
      data: buildParkingDecksGeoJSON(activePin),
      promoteId: "slug",
      layers: [
        {
          id: "fr-semantic-tier3-parking-circle",
          type: "circle",
          minzoom: TIER2_MAX_ZOOM - 0.8,
          paint: {
            "circle-radius": 7,
            "circle-color": isDark ? "#181B20" : "#FFFFFF",
            "circle-stroke-width": 1.5,
            "circle-stroke-color": "#F59E0B",
          },
        },
      ],
    },
  ];

  if (showWalkingRings && activePin) {
    specs.push({
      sourceId: "fr-semantic-walking-rings",
      data: buildWalkingRingsGeoJSON(activePin),
      layers: [
        {
          id: "fr-semantic-walking-rings-fill",
          type: "fill",
          minzoom: 12.5,
          paint: {
            "fill-color": "#FF4F17",
            "fill-opacity": [
              "match",
              ["get", "minutes"],
              3,
              0.09,
              5,
              0.05,
              0.025,
            ],
          },
        },
        {
          id: "fr-semantic-walking-rings-line",
          type: "line",
          minzoom: 12.5,
          paint: {
            "line-color": [
              "match",
              ["get", "minutes"],
              3,
              "#FF4F17",
              5,
              "#F59E0B",
              isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(17, 17, 17, 0.28)",
            ],
            "line-width": 1.25,
            "line-dasharray": [3, 2],
          },
        },
      ],
    });
  } else {
    specs.push({
      sourceId: "fr-semantic-walking-rings",
      data: { type: "FeatureCollection", features: [] },
      layers: [],
    });
  }

  return specs;
}
