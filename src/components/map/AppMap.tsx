"use client";

import { reachModeHref } from "@/components/radius/reach";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Map, {
  Popup,
  Marker,
  NavigationControl,
  GeolocateControl,
  AttributionControl,
  Source,
  Layer,
  type MapRef,
  type MapMouseEvent,
} from "react-map-gl/mapbox";
// (GeolocateControl stays imported for DOCK-LESS embeds only — on /map
// browse the dock's Where pane is locate's one home.)
import type { GeoJSONSource } from "mapbox-gl";
import {
  CLUSTER_HIT_SOURCES, PLACE_HIT_LAYER_IDS, rawSelectionFromFeature,
  type MapClusterSelection,
} from "./mapClusterSelection";
import "mapbox-gl/dist/mapbox-gl.css";
import { sunTimes } from "@/lib/sun";
import { MAPBOX_TOKEN } from "@/lib/mapbox";
import { directionsHref } from "@/lib/map/directionsHref";
import type { SmartMapDefault } from "@/lib/map/smartDefaults";
import { useMode } from "@/hooks/useMode";
import { defaultsFor } from "@/lib/mode-defaults";
import { scopeClosures } from "@/lib/mode-scope";
import { ACCENTS, CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITIES } from "@/data/municipalities";
import Link from "next/link";
import dynamic from "next/dynamic";
import { municipalCivicFor, civicContacts } from "@/lib/loaders/municipalCivic";
import type { OsmPlace } from "@/lib/integrations/overpass";
import { usePlaceSheet } from "@/components/place/PlaceSheetProvider";
import CategoryIcon from "@/components/place/CategoryIcon";
import { useFollowedSlugs } from "@/hooks/useFollows";
import { useMapTabResumeQuery } from "@/hooks/useMapTabResumeQuery";
import { rememberMapTabView } from "@/lib/primary-tab-session";
import { useRouter, useSearchParams } from "next/navigation";
import type { SearchResult } from "@/lib/search/index";
import { roundCoord } from "@/lib/walkTime";
import {
  getScope,
  deviceOriginForScope,
  parseScope,
  scopeTownSlug,
  scopeToParam,
  setScope,
  subscribeScopeChange,
  SCOPE_PARAM,
  type Scope,
} from "@/lib/scope";
import { normalizeMapReturnTo } from "@/lib/map-return";
import AmenityFallbackList from "./AmenityFallbackList";
import { CountyLocatorWorkspace, type LocatorArea } from "./CountyLocator";
import recoveryLayout from "./AmenityRecovery.module.css";
import { mapFallbackResults } from "./mapFallbackResults";
import { getIntentByKey } from "@/data/intents";
import { TIME_WINDOW_LABEL } from "./dockCaption";
import {
  MAP_SEARCH_RESULT_LIMIT,
  MAP_TASK_PARAM,
  MAP_TASK_AREA_PARAM,
  parseMapTaskArea,
  mapTaskAreaParam,
  mapPointInTaskArea,
  activeMapTask,
  applyMapTaskToParams,
  applyMapIntentToParams,
  buildMapTaskList,
  isMapCommandResult,
  mapQueryRoute,
  mapQueryNeedsDeviceLocation,
  mapQueryAllowsTemporaryFallback,
  parseMapClientTask,
  placesForMapClientTask,
  placeInMapScope,
  eventInMapScope,
  type MapTaskId,
} from "./mapListTask";
// TYPE ONLY: importing the loader at runtime drags the ~12MB
// places-enrichment.json into the client bundle (a 13MB chunk) and
// the map never loads. Places arrive already decorated from the
// server page; the client only attaches a viewport distance.
import type { PlaceCardData } from "@/lib/loaders/places";
// TYPE ONLY: the amenities loader only reads the small static
// amenities.json, but to keep this component strictly loader-free
// (the rule that closed the 12MB bundle leak) the points arrive as a
// server prop and only the Amenity type is imported (erased at build).
import type { Amenity } from "@/lib/loaders/amenities";
import type { LngLat } from "@/lib/geo";
import { readCachedPosition } from "@/hooks/useGeolocation";
import { sizedImage } from "@/lib/format/img";
// THE one duplicate rule (pure, no data imports — bundle-safe). The
// map's curated-vs-OSM de-dupe now uses the exact same contract as
// the canonical loader, so "the same thing twice" is closed by one
// rule on every surface instead of a weaker map-only heuristic.
import { track } from "@/lib/track";
import { haptic } from "@/lib/haptics";
import { BRAND } from "@/lib/brand";
import { installCountySpotlight } from "./countySpotlight";
import {
  applyMapboxFieldGuideConfig,
  installMapboxFieldGuideTerrain,
  MAPBOX_FIELD_GUIDE_CONFIG,
  MAPBOX_FIELD_GUIDE_STYLE,
  MAPBOX_LABEL_FONT_MEDIUM,
  MAPBOX_LABEL_FONT_REGULAR,
} from "./mapboxFieldGuideStyle";
import {
  markMapOnLoad,
  markMapIdleOnce,
  startMapPerfSession,
} from "./mapPerf";
import { readMapLayerPrefs } from "./mapLayerPrefs";
import {
  nearestMapUtilityPoint,
  type NearbyUtilityPoint,
} from "./mapNearby";
import {
  curatedClusterColorExpression,
  curatedClusterLabelExpression,
  curatedClusterProperties,
  dominantClusterFamilyLabel,
  installCategoryMarkers,
} from "./categoryMarkers";
import { exposeMarkerChild } from "./markerA11y";
import { type SelectedStop } from "@/components/transit/StopArrivalsPopup";
import { clampLocationAccuracy } from "./mapLocationAccuracy";
import { mapPaintTransitionDuration } from "./mapVisualState";
import { curatedPlacesForMapSource } from "./mapSourceFilter";
import { collapseInitialMapAttribution } from "./mapAttribution";
import type {
  MapLayerGroup,
  MapLayerSourceHealth,
} from "./deferredBrowseLayers";
import { mapCameraDuration } from "@/lib/motion";

// The readable result face is loaded only when WebGL fails. Keeping it out of
// the healthy-map path preserves the interactive map payload while ensuring a
// graphics failure never turns the page into a generic dead-end link.
const MapListPeek = dynamic(() => import("./MapListPeek"), { ssr: false });
const MapList = dynamic(() => import("./MapList"), { ssr: false });

// Aerial archive + camera/environment helpers were extracted to focused
// siblings (#77): mapAerialArchive.ts and mapCameraHelpers.ts.
import {
  AERIAL_PHOTOS,
  AERIAL_SEASONS,
  AERIAL_SEASON_COUNTS,
  SEASON_HEX,
  type AerialPhoto,
  type AerialSeason,
} from "./mapAerialArchive";
import {
  AERIAL_GEOJSON,
  MUNI_LABELS_GEOJSON,
  activeAmenityCategorySlugs,
  buildAccuracyGeoJson,
  buildAmenityGeoJson,
  buildAmenitySelectionPoints,
  buildCemeteryGeoJson,
  buildCivicGeoJson,
  buildCuratedGeoJson,
  buildDotGeoJson,
  buildEventScrubTimes,
  buildEventsGeoJson,
  buildFilteredOsmGeoJson,
  buildPlaceDupeIndex,
  buildRingGeoJson,
  buildRouteGeoJson,
  buildSelectedGeoJson,
  buildUtilityPoints,
  makeOsmDupeCheck,
} from "./mapGeoJsonSources";
import { useLiveFoodTrucks } from "./useLiveFoodTrucks";
import { useMapLayerToggles } from "./useMapLayerToggles";
import AppMapSelectionSurfaces from "./AppMapSelectionSurfaces";
import { nearbyArrivalFitPending, useMapLocation } from "./useMapLocation";
import { useOsmPlaces } from "./useOsmPlaces";
import { useWalkRoute } from "./useWalkRoute";
import {
  readTemporaryMapboxResult,
  writeTemporaryMapboxResult,
  type TemporaryMapboxResult,
  type TemporaryMapboxResultCache,
} from "./mapboxTemporaryResultCache";
import {
  claimTemporaryMapboxRetrieve,
  expireTemporaryMapboxSuggestions,
  settleTemporaryMapboxSuggestions,
  temporaryMapboxRetrieveIsCurrent,
  type TemporaryMapboxRetrieveClaim,
} from "./mapboxTemporarySuggestionState";
import {
  SHORT_LANDSCAPE_MAX_BOUNDS,
  countyFitPadding,
  fitNearbyRadius,
  hasWebGL,
  isCountyOverview,
  prefersReducedMotion,
  scrubInstant,
  type ResultViewportMap,
} from "./mapCameraHelpers";

// Curated-place semantic zoom has two deliberately separate profiles:
// - the main dock map clusters the full county catalog until street zoom;
// - compact subject maps keep their tighter, amber cluster treatment.
// Other embedded maps remain unclustered so a small, already-scoped set never
// gets collapsed unnecessarily.
const COUNTY_CURATED_CLUSTER_RADIUS = 58;
// Downtown remains aggregated until the user reaches a true street-reading
// scale. Releasing the full county catalog earlier created a confetti field
// before individual storefronts could be understood.
const COUNTY_CURATED_CLUSTER_MAX_ZOOM = 15;
const COMPACT_CURATED_CLUSTER_RADIUS = 46;
const COMPACT_CURATED_CLUSTER_MAX_ZOOM = 12;
const CURATED_CLUSTER_PROPERTIES = curatedClusterProperties();
const CURATED_CLUSTER_COLOR = curatedClusterColorExpression();
const CURATED_CLUSTER_LABEL = curatedClusterLabelExpression();

// Mapbox Standard can keep its imported basemap animating indefinitely, so
// `idle` is not a dependable readiness boundary. Render-frame probes are a
// fallback only: keep them sparse, and stop after a bounded number of attempts
// so a valid camera with no visible Radius marks never runs a spatial query on
// every basemap frame.
const MAP_RENDER_READINESS_PROBE_INTERVAL_MS = 250;
const MAP_RENDER_READINESS_MAX_ATTEMPTS = 12;
// How long a search or selection note stays on the map chip.
const MAP_NOTE_MS = 6000;
const MAP_RENDERER_CONFIGURED = MAPBOX_TOKEN.length > 0;

// Types, constants, and popup components are kept in focused siblings so this
// file can own map state, effects, and layout.
import {
  EMPTY_FLOOD_CONTEXT_FC,
  EMPTY_LINE_FC,
  EMPTY_ROAD_WORK_ZONE_FC,
  EMPTY_SNOW_ROUTE_FC,
  type BrowseDockInfo,
  type CemeteryPin,
  type CivicPin,
  type EventPin,
  type FloodContextFC,
  type FoodTruckMapPin,
  type MapLineFC,
  type MapPinPlace,
  type MarcStationPin,
  type RoadWorkZoneFC,
  type Selected,
  type SnowRouteFC,
  type TransitStopPin,
} from "./types";
import {
  immediateMapPlaceResults,
  reconcileMapSearchResults,
} from "./mapLocalPlaceSearch";
import { mapSearchResultsForRenderer } from "./mapSearchVisibility";
import { nearbyReachBounds } from "./mapNearbyScope";
import {
  AMENITY_GROUPS,
  AMENITY_KIND_TO_CAT,
  CAM_EASE,
  FREDERICK,
  FREDERICK_COUNTY_BOUNDS,
  FREDERICK_MAX_BOUNDS,
  FREDERICK_MIN_ZOOM,
  FREDERICK_MAX_ZOOM,
  RADIUS_M,
  toFlatBounds,
  isAmenity,
  smoothFocus,
} from "./constants";
import MapOverlays, {
  overlayCollectionBounds,
  type OverlayBounds,
  type OverlayLoadState,
} from "./MapOverlays";
import CityMobilityOverlay from "./CityMobilityOverlay";
import LiveBuses, { type LiveBusLayerSnapshot } from "./LiveBuses";
import { createLiveLayerCloserRegistry, type LiveLayerGate } from "./liveLayerGate";
import LiveMarcTrains from "./LiveMarcTrains";
import WeatherRadar from "./WeatherRadar";
import LightningDensity from "./LightningDensity";
import MapboxTraffic from "./MapboxTraffic";
import { useMapRendererLifecycle } from "./useMapRendererLifecycle";
import { entryNamesMapEntity, shouldApplyInitialMapSelection } from "./mapInitialSelection";
import { mapDistanceOriginLabel } from "./distanceOrigin";
import { useInitialPlaceCameraFocus } from "./useInitialPlaceCameraFocus";
import {
  arrivalSearchFrameKey,
  intentFrameKey,
  navigatedSearchFrameKey,
  searchFramePointsFromRows,
  searchFrameRequest,
  useSearchResultFraming,
  type SearchFrameRequest,
} from "./useSearchResultFraming";
import LiveIncidents from "./LiveIncidents";
import LiveRotorcraft, {
  type RotorcraftLayerStatus,
} from "./LiveRotorcraft";
import TrafficCameras, {
  type TrafficCameraBounds,
} from "./TrafficCameras";
import RoadWorkZones from "./RoadWorkZones";
import OfficialRoadClosures, {
  type OfficialRoadClosureBounds,
} from "./OfficialRoadClosures";
import FloodContext from "./FloodContext";
import SnowRoutes from "./SnowRoutes";
import {
  parseLayersParam,
  serializeLayers,
  type OverlayKey,
} from "@/lib/overlays";
import {
  replaceMapUrl,
  replaceMapUrlSilently,
} from "@/lib/map-url-state";
import {
  EventPopup,
  OsmPopup,
  PlacePopup,
} from "./popups";
import AppMapDeck from "./AppMapDeck";
import MapDock, { type TransitAlertSnapshot } from "./MapDock";
import MapEdgeTools from "./MapEdgeTools";
import type { MapEdgeOverlayId, MapEdgeOverlayState } from "./mapEdgeToolsModel";
import MapDiscoveryOverlay from "./MapDiscoveryOverlay";
import {
  liveLayerHealth,
  type LiveLayerHealth,
} from "@/lib/live-layer-health";
import { buildMapDiscoveries, type MapDiscovery } from "./mapDiscoveries";
import {
  RADIUS_SCENE_IDS,
  parseRadiusSceneId,
  resolveRadiusScene,
  type RadiusSceneFeedSignal,
  type RadiusSceneId,
  type RadiusSceneSignals,
  type ResolvedRadiusScene,
} from "./radiusScenes";
import { parkingTone, PARKING_TONE_STYLE, type ParkingPin } from "@/lib/map/parking";
import TimeScrubber from "./TimeScrubber";
import { ArrowRight, ChevronRight, Landmark, Shrink, Truck, X } from "lucide-react";
import { withinScrubWindow } from "@/lib/map/scrubTime";
import { easternDayKey } from "@/lib/tz";
import { getOpenStatus, shouldDimForHours } from "@/lib/hours";
import { mayAssertOpenState } from "@/lib/hours-freshness";
import { groupMapEvents, type MapEventGroup } from "./mapContent";
import { resolveMapLocationSeed } from "./mapLocationSeed";
import type { LiveIncidentSignal } from "@/lib/live/incidentSnapshot";
import { countRecentPublicReports } from "@/lib/live/incidentFreshness";
import { buildMapSpotContext } from "./mapSpotContext";
import { encodePolyline } from "./polyline";
import {
  rememberMapSelectionOpener,
  restoreMapSelectionOpenerFocus,
} from "./mapSelectionFocus";
import {
  isMapSelectionHistoryState,
  markMapSelectionHistoryState,
  readMapSelectionHistorySnapshot,
} from "./mapSelectionHistory";
import {
  MAP_SELECTION_TOKEN_PARAM,
  readMapSelectionSession,
  writeMapSelectionSession,
} from "./mapSelectionSession";
import {
  mapCameraParam,
  mapResultCountAnnouncement,
  resultViewportChanged,
  type MapResultViewport,
  type MapViewportBounds,
} from "./mapViewportCommit";

type MapSpotSelection = LngLat & {
  label?: string;
  temporary?: boolean;
  attribution?: string;
};

type CivicTownSelection = {
  name: string;
  slug: string;
  lng: number;
  lat: number;
};

type MapSelectionRequest =
  | { kind: "place"; value: MapPinPlace }
  | { kind: "raw"; value: NonNullable<Selected>; contextLabel?: string }
  | { kind: "event"; value: EventPin }
  | { kind: "event-group"; value: MapEventGroup }
  | { kind: "cluster"; value: MapClusterSelection }
  | { kind: "town"; value: CivicTownSelection }
  | { kind: "transit"; value: SelectedStop }
  | { kind: "marc"; value: string }
  | { kind: "aerial"; value: AerialPhoto }
  | { kind: "cemetery"; value: CemeteryPin }
  | { kind: "parking"; value: ParkingPin }
  | { kind: "food-truck"; value: FoodTruckMapPin }
  | { kind: "discovery"; value: MapDiscovery }
  | { kind: "spot"; value: MapSpotSelection };

export type MapSceneContext = {
  outdoorSafetyHold?: {
    kind: "weather" | "air-quality";
    reason: string;
  } | null;
  conditions: "current" | "stale" | "unavailable";
};

function sceneSignalFromLayer(
  health: LiveLayerHealth,
): RadiusSceneFeedSignal {
  const status =
    health.status === "ready"
      ? "current"
      : health.status === "empty"
        ? "empty"
        : health.status === "stale"
          ? "stale"
          : "unavailable";
  return { status, count: health.count };
}

function mergeSceneFeedSignals(
  ...signals: RadiusSceneFeedSignal[]
): RadiusSceneFeedSignal {
  const current = signals.filter((signal) => signal.status === "current");
  if (current.length > 0) {
    return {
      status: "current",
      count: current.reduce((total, signal) => total + signal.count, 0),
    };
  }
  if (signals.some((signal) => signal.status === "empty")) {
    return { status: "empty", count: 0 };
  }
  const stale = signals.filter((signal) => signal.status === "stale");
  if (stale.length > 0) {
    return {
      status: "stale",
      count: stale.reduce((total, signal) => total + signal.count, 0),
    };
  }
  if (signals.some((signal) => signal.status === "loading")) {
    return { status: "loading", count: 0 };
  }
  if (signals.some((signal) => signal.status === "unloaded")) {
    return { status: "unloaded", count: 0 };
  }
  return { status: "unavailable", count: 0 };
}

function sceneSignalFromBuses(
  snapshot: LiveBusLayerSnapshot | null,
  requested: boolean,
): RadiusSceneFeedSignal {
  if (!snapshot) {
    return requested
      ? { status: "loading", count: 0 }
      : { status: "unloaded", count: 0 };
  }
  if (snapshot.status === "ready" || snapshot.status === "degraded") {
    return { status: "current", count: snapshot.count };
  }
  if (snapshot.status === "empty") {
    return { status: "empty", count: 0 };
  }
  if (snapshot.status === "stale") {
    return { status: "stale", count: snapshot.count };
  }
  return { status: "unavailable", count: 0 };
}

function sceneSignalFromOverlay(
  state: OverlayLoadState | undefined,
): RadiusSceneFeedSignal {
  if (!state) return { status: "unloaded", count: 0 };
  if (state.status === "loading") return { status: "loading", count: 0 };
  if (state.status === "error") return { status: "unavailable", count: 0 };
  if (state.status === "stale" || state.status === "partial") {
    return { status: "stale", count: state.count };
  }
  return state.count > 0
    ? { status: "current", count: state.count }
    : { status: "empty", count: 0 };
}

const SCENE_URL_LAYERS = new Set([
  "aerial",
  "cameras",
  "cemeteries",
  "civic",
  "incidents",
  "parking",
  "radar",
  "traffic",
  "trails",
  "transit",
]);

function sceneShowParam(scene: ResolvedRadiusScene): string {
  const shown = scene.activeLayers.filter((layer) => SCENE_URL_LAYERS.has(layer));
  return shown.length > 0 ? shown.join(",") : "none";
}

function sceneOverlayKeys(id: RadiusSceneId): OverlayKey[] {
  if (id === "outside-now") return ["parks", "mobility"];
  if (id === "what-changed") return ["planning"];
  return [];
}

function mergeSceneBounds(
  ...boundsList: Array<OverlayBounds | null | undefined>
): OverlayBounds | null {
  const present = boundsList.filter(
    (bounds): bounds is OverlayBounds => Boolean(bounds),
  );
  if (present.length === 0) return null;
  return [
    [
      Math.min(...present.map((bounds) => bounds[0][0])),
      Math.min(...present.map((bounds) => bounds[0][1])),
    ],
    [
      Math.max(...present.map((bounds) => bounds[1][0])),
      Math.max(...present.map((bounds) => bounds[1][1])),
    ],
  ];
}

function pointSceneBounds(
  points: ReadonlyArray<{ lng: number; lat: number }>,
): OverlayBounds | null {
  if (points.length === 0) return null;
  return [
    [
      Math.min(...points.map((point) => point.lng)),
      Math.min(...points.map((point) => point.lat)),
    ],
    [
      Math.max(...points.map((point) => point.lng)),
      Math.max(...points.map((point) => point.lat)),
    ],
  ];
}

type Props = {
  /** Pin-field records (MapPinPlace). Full PlaceCardData satisfies the type,
   *  so SavedList/radius callers pass full records; /map browse passes the
   *  slim set and the sheet hydrates the full card on tap (openPlaceSheet). */
  places: MapPinPlace[];
  height?: string;
  /** Full-bleed layout: drop the rounded border, fill the parent. The
   *  /map route uses this so the map IS the page, not a card on it. */
  fullBleed?: boolean;
  initialCenter?: [number, number];
  initialZoom?: number;
  /** Fit this extent on first paint. Used by the clean /map entry so the
   *  entire county is visible on every viewport, including narrow phones. */
  initialBounds?: [[number, number], [number, number]];
  /** Override the browse-dock-aware fit padding for a smaller embedded map. */
  initialBoundsPadding?:
    | number
    | { top: number; right: number; bottom: number; left: number };
  /** Camera constraints can be looser on the full browse surface than on
   * embedded maps, while coordinate validation remains county-tight. */
  cameraMinZoom?: number;
  cameraMaxBounds?: [[number, number], [number, number]];
  /** Single-subject county overview. Its small place set is clustered at wide
   * zoom, all resulting marks are tappable, and location furniture stays off. */
  compactSubjectMap?: boolean;
  /** Live civic points (traffic incidents, 311 reports) for the overlay. */
  civic?: CivicPin[];
  /** Server-fetched amenity points (Mapillary trash detections) merged
   *  into the amenity layer — the secret token stays server-side. */
  extraAmenities?: OsmPlace[];
  /** Curated civic amenities (restrooms, Wi-Fi, EV, bike parking,
   *  picnic, playgrounds — amenities.json, 442 pts). Server prop so
   *  this stays loader-free; always present, unlike the flaky live
   *  OSM amenity fetch. Folded into the same grouped Amenities tray. */
  amenities?: Amenity[];
  /** Server-fetched line geometry for toggleable overlays (#3). Plain
   *  GeoJSON FeatureCollections; default off, so the base map is
   *  unchanged unless the user opts in. */
  trailLines?: MapLineFC;
  scenicRoutes?: MapLineFC;
  coveredBridges?: MapLineFC;
  /** Open the Trails line layer ON at first paint (no saved pref yet) —
   *  set by the /trails surface, whose whole job is the trail network.
   *  Everywhere else it stays off so the base map is unchanged. */
  trailsLayerDefault?: boolean;
  transitLines?: MapLineFC;
  /** County GIS municipal boundary polygons, rendered as a quiet
   *  always-on outline. Server-fetched (fcGis.getMunicipalBoundaries),
   *  empty FC when the county server is unreachable. */
  municipalBoundaries?: MapLineFC;
  /** County boundary polygon — the quiet always-on county edge (6.1),
   *  drawn under the place pins. Empty FC when unavailable. */
  countyBoundary?: MapLineFC;
  /** Historic cemeteries (county GIS heritage points). Opt-in via the
   *  Layers panel, OFF by default — a niche heritage layer, never part
   *  of the clean cold open. Empty when the county feed is unreachable
   *  (the toggle simply doesn't render). */
  cemeteries?: CemeteryPin[];
  /** Downtown parking garages (static metadata + live availability). The
   *  opt-in Parking layer, OFF by default — five garage markers tinted by
   *  live occupancy, honest about missing counts. Empty when there's no
   *  garage data (embeds). */
  parking?: ParkingPin[];
  /** Upcoming events as map pins — phase 1 differentiator vs Google /
   *  Apple Maps (they don't have local event ↔ venue joins). Already
   *  geo-deduped and scoped to "happening soon" server-side. */
  events?: EventPin[];
  /** Bus-stop dots + MARC stations for the Transit layer (phase 3).
   *  Stops are location+name only (no schedule data exists for them);
   *  MARC pins carry server-computed next trains as clock times. */
  transitStops?: TransitStopPin[];
  marcStations?: MarcStationPin[];
  /** Operator-confirmed, self-expiring truck locations. */
  foodTruckPins?: FoodTruckMapPin[];
  /** Official WZDx work-zone lines, grouped with the existing Traffic view. */
  roadWorkZones?: RoadWorkZoneFC;
  /** Known County high-water context. It never asserts a live flood. */
  floodContext?: FloodContextFC;
  /** Current County SnowCommand route-operation reports. */
  snowRoutes?: SnowRouteFC;
  /** Open centered on the user's last-known location when a fresh
   *  cached fix exists (no prompt) — set when arriving via a category
   *  so the map and its list read "from where you're standing." Falls
   *  back to `initialCenter` when there's no cached fix. */
  recenterToKnownLocation?: boolean;
  /** Pinpoint-first: when true (browse mode with no server-side intent
   *  filter) the map opens CLEAN — no curated pins until the user adds a
   *  category — instead of dumping all ~1,700. The control surface lets
   *  them compose what they want to see. */
  pinpointDefault?: boolean;
  /** Amenity-tray group keys to pre-activate (e.g. a /map?amenity=restroom
   *  deep-link from /amenities or /today). Opens the tray showing that layer
   *  on first paint instead of a clean map. */
  initialAmenityGroups?: string[];
  /** Browse-view state + counts for the map dock (/map browse only).
   *  When present the dock renders and the legacy floating controls
   *  (scrubber, aerial season chips, locate homes) stand down. */
  dock?: BrowseDockInfo;
  /** The slugs of places that MATCH the active place/open/deal filter. When
   *  one is on, the curated GeoJSON source contains only these slugs so its
   *  pins and cluster counts cannot imply unrelated results. Null/undefined
   *  means no place filter is active and preserves the full curated map. */
  activeSlugs?: string[] | null;
  /** Hide the generic search deck when an embedded map already has one
   *  explicit subject. Native locate and zoom controls remain available. */
  showSearchControls?: boolean;
  /** The first usable map frame painted, or a stable fallback took over. */
  onVisualReady?: () => void;
  /** Map program phase 1: the moment-aware cold-open default from
   *  smartMapDefault (computed server-side with live signals). Layer keys
   *  seed the toggle bank as the WEAKEST voice (deep link > stored choice >
   *  smart seed); view keys (music-tonight) surface as the reason line's
   *  one-tap action instead of auto-flipping a shareable lens. */
  smartDefault?: SmartMapDefault;
  /** Shared live-condition evidence for Radius Scenes. This is kept separate
   * from smartDefault because a quiet cold-open can still have current,
   * safety-checked outdoor conditions. */
  sceneContext?: MapSceneContext;
  /** Browse-only demand signal for provider-backed layers. The map can expose
   * every tool without fetching its data until someone turns it on. */
  mapLayerSourceHealth?: Partial<
    Record<MapLayerGroup, MapLayerSourceHealth>
  >;
  onLayerDemand?: (groups: readonly MapLayerGroup[]) => void;
  onActiveLayerGroupsChange?: (groups: readonly MapLayerGroup[]) => void;
  onMapInstance?: (map: unknown) => void;
};

export default function AppMap({
  places,
  height = "78vh",
  fullBleed = false,
  initialCenter = FREDERICK,
  initialZoom = 14,
  initialBounds,
  initialBoundsPadding,
  cameraMinZoom = FREDERICK_MIN_ZOOM,
  cameraMaxBounds = FREDERICK_MAX_BOUNDS,
  compactSubjectMap = false,
  recenterToKnownLocation = false,
  pinpointDefault = false,
  civic = [],
  extraAmenities = [],
  amenities = [],
  trailLines = EMPTY_LINE_FC,
  scenicRoutes = EMPTY_LINE_FC,
  coveredBridges = EMPTY_LINE_FC,
  trailsLayerDefault = false,
  transitLines = EMPTY_LINE_FC,
  municipalBoundaries = EMPTY_LINE_FC,
  countyBoundary = EMPTY_LINE_FC,
  cemeteries = [],
  parking = [],
  transitStops = [],
  marcStations = [],
  foodTruckPins = [],
  roadWorkZones = EMPTY_ROAD_WORK_ZONE_FC,
  floodContext = EMPTY_FLOOD_CONTEXT_FC,
  snowRoutes = EMPTY_SNOW_ROUTE_FC,
  events = [],
  initialAmenityGroups,
  dock,
  activeSlugs = null,
  showSearchControls = true,
  onVisualReady,
  smartDefault = null,
  sceneContext = { conditions: "unavailable", outdoorSafetyHold: null },
  mapLayerSourceHealth,
  onLayerDemand,
  onActiveLayerGroupsChange,
  onMapInstance,
}: Props) {
  const mapRef = useRef<MapRef>(null);
  const isBrowseMap = Boolean(dock);
  useEffect(
    () =>
      startMapPerfSession(
        isBrowseMap ? {} : { navigationStartMs: null },
      ),
    [isBrowseMap],
  );

  // ── Ambient Sun-Sync Lighting ──
  const [ambientConfig, setAmbientConfig] = useState(MAPBOX_FIELD_GUIDE_CONFIG);
  useEffect(() => {
    function updateLight() {
      const now = new Date();
      // Use Frederick's actual coordinates for sun math
      const t = sunTimes(now, 39.4143, -77.4105);
      let preset = "day";
      if (t && t.sunrise && t.sunset && t.dusk) {
        const timeMs = now.getTime();
        // Determine the lighting phase for Mapbox Standard
        if (timeMs < t.sunrise.getTime() - 1800000) preset = "night";
        else if (timeMs < t.sunrise.getTime() + 1800000) preset = "dawn";
        else if (timeMs < t.sunset.getTime() - 1800000) preset = "day";
        else if (timeMs < t.dusk.getTime()) preset = "dusk";
        else preset = "night";
      }
      
      setAmbientConfig(prev => {
        if (prev.basemap?.lightPreset === preset) return prev;
        return {
          ...prev,
          basemap: {
            ...prev.basemap,
            lightPreset: preset
          }
        };
      });
    }
    updateLight();
    const iv = setInterval(updateLight, 60000); // Check every minute
    return () => clearInterval(iv);
  }, []);
  const routeSearchParams = useSearchParams();
  const routeScopeParam = routeSearchParams.get(SCOPE_PARAM);
  const explicitSearchScope = parseScope(routeScopeParam);
  const explicitSearchTown = scopeTownSlug(explicitSearchScope);
  const [resultScope, setResultScope] = useState<Scope>(() =>
    parseScope(routeScopeParam) ?? (isBrowseMap ? getScope() : null) ?? "county",
  );
  useEffect(() => {
    setResultScope(
      parseScope(routeScopeParam) ?? (isBrowseMap ? getScope() : null) ?? "county",
    );
  }, [isBrowseMap, routeScopeParam]);
  useEffect(
    () =>
      subscribeScopeChange((nextScope) =>
        setResultScope(nextScope ?? "county"),
      ),
    [],
  );
  const attachMapRef = useCallback((instance: MapRef | null) => {
    mapRef.current = instance;
    if (instance) installCategoryMarkers(instance.getMap());
  }, []);
  // Rotation may refit an untouched county overview, but it must never yank a
  // camera the user deliberately panned, zoomed, searched, or focused.
  const cameraIntentRef = useRef(false);
  // A fresh cached fix always powers ranking and distance labels, but it only
  // moves the initial camera when the route explicitly opts in. Keeping those
  // decisions separate makes county browse local without changing its frame.
  const [locationSeed] = useState(() =>
    resolveMapLocationSeed(deviceOriginForScope(null, readCachedPosition()), recenterToKnownLocation),
  );
  const effectiveCenter: [number, number] = locationSeed.camera
    ? [locationSeed.camera.lng, locationSeed.camera.lat]
    : initialCenter;
  const searchFallbackOriginRef = useRef<LngLat>({
    lng: effectiveCenter[0],
    lat: effectiveCenter[1],
  });
  // Stable first-paint camera input. Measuring DOM here on every React render
  // caused avoidable layout reads; explicit Whole County refits still measure
  // the live dock through countyFitPadding().
  const initialCountyPadding = useMemo(
    () => initialBoundsPadding ?? countyFitPadding(false),
    [initialBoundsPadding],
  );
  const [shortLandscapeViewport, setShortLandscapeViewport] = useState(
    () => typeof window !== "undefined" && window.innerHeight < 520 && window.innerWidth > window.innerHeight,
  );
  const countyCuratedClusters = isBrowseMap && !compactSubjectMap;
  const curatedClusters = countyCuratedClusters || compactSubjectMap;
  const curatedClusterRadius = compactSubjectMap
    ? COMPACT_CURATED_CLUSTER_RADIUS
    : COUNTY_CURATED_CLUSTER_RADIUS;
  const curatedClusterMaxZoom = compactSubjectMap
    ? COMPACT_CURATED_CLUSTER_MAX_ZOOM
    : COUNTY_CURATED_CLUSTER_MAX_ZOOM;
  // Mobile already has pinch and double-tap zoom. The stock two-button zoom
  // stack put Zoom out in the exact same 44px box as the browse map's Locate
  // control. Dock-less embeds retain the stock controls; the full browse map
  // keeps them from lg upward.
  const [compactMapViewport, setCompactMapViewport] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 1024,
  );
  // Shareable / reload-safe camera: a `?c=lng,lat,zoom` param (written on
  // moveend below) reopens the map exactly where it was left. Keep it reactive
  // because Next may preserve this map while a detail route is open and reveal
  // it again for "Back to map." Malformed values fall through to the
  // mode/cached default. Mapbox clamps any out-of-region value to maxBounds,
  // so a crafted URL is harmless.
  const routeCameraParam = routeSearchParams.get("c");
  const urlCamera = useMemo(() => {
    const raw = routeCameraParam;
    if (!raw) return null;
    const [lng, lat, z] = raw.split(",").map(Number);
    if (![lng, lat, z].every((n) => Number.isFinite(n))) return null;
    return { longitude: lng, latitude: lat, zoom: z };
  }, [routeCameraParam]);
  // Latch the entry contract before camera state starts writing `?c=`. Near me
  // always needs this device's location, even when a shared or back-stack URL
  // also carries someone else's last camera.
  // A link that names a place or event is a destination: it frames that
  // entity instead, so Near me never pulls the camera away from it.
  const [autoFitNearbyScope] = useState(
    () =>
      isBrowseMap &&
      (parseScope(routeScopeParam) ?? getScope()) === "nearme" &&
      recenterToKnownLocation &&
      !entryNamesMapEntity(typeof window === "undefined" ? "" : window.location.search),
  );
  // The same arrival check, for a late location fix: while the named place or
  // event is still open and untouched, that fix re-ranks without refitting.
  const [entryNamedEntity] = useState(
    () => isBrowseMap && entryNamesMapEntity(typeof window === "undefined" ? "" : window.location.search),
  );
  // A pooled Mapbox instance can emit the camera it retained from an older
  // route before the requested `?c=` camera is restored. Do not let that
  // transient move overwrite the address bar and turn the wrong frame into
  // the new source of truth.
  const cameraUrlWriteReadyRef = useRef(!urlCamera);
  // A settled map can write its own county camera before the place card mounts.
  // Only the camera supplied on entry suppresses the initial place focus.
  const [entryHasCamera] = useState(() => Boolean(urlCamera));
  const initialPlaceCameraPendingRef = useRef<string | null>(null);
  const initialPlaceCameraGestureRef = useRef(false);
  // One submitted search frames its results once (useSearchResultFraming).
  // The gesture flag resets at each submission, so only a camera move made
  // after the search cancels its framing.
  const searchFramePendingRef = useRef<SearchFrameRequest | null>(null);
  const searchFrameGestureRef = useRef(false);
  const searchFrameArrivalCheckedRef = useRef(false);
  // Arm one frame request for a search that arrived in the URL: on mount, and
  // again when a navigation replaces the search while this map stays mounted.
  const armSearchFrame = useCallback((key: string | null) => {
    if (!isBrowseMap || !key) return;
    searchFrameGestureRef.current = false;
    searchFramePendingRef.current = searchFrameRequest(key);
  }, [isBrowseMap]);
  // `reuseMaps` keeps the GL instance warm across route changes. That is a
  // major speed win, but Mapbox can then retain the camera from the previous
  // mount and ignore the new component's `initialViewState`. Re-apply an
  // explicit share/return camera after the ref attaches so opening a saved
  // map URL, or returning from full search, restores the view it promises.
  useLayoutEffect(() => {
    cameraUrlWriteReadyRef.current = !urlCamera;
    if (!urlCamera) return;
    const map = mapRef.current?.getMap();
    if (!map) return;
    const center = map.getCenter();
    const alreadyRestored =
      Math.abs(center.lng - urlCamera.longitude) < 0.00005 &&
      Math.abs(center.lat - urlCamera.latitude) < 0.00005 &&
      Math.abs(map.getZoom() - urlCamera.zoom) < 0.005;
    if (alreadyRestored) {
      cameraUrlWriteReadyRef.current = true;
      return;
    }
    cameraIntentRef.current = true;
    map.jumpTo({
      center: [urlCamera.longitude, urlCamera.latitude],
      zoom: urlCamera.zoom,
    });
  }, [urlCamera]);
  useEffect(() => {
    const updateViewportMode = () => {
      const next = window.innerHeight < 520 && window.innerWidth > window.innerHeight;
      setShortLandscapeViewport((current) => current === next ? current : next);
      const nextCompact = window.innerWidth < 1024;
      setCompactMapViewport((current) => current === nextCompact ? current : nextCompact);
    };
    window.addEventListener("resize", updateViewportMode, { passive: true });
    window.addEventListener("orientationchange", updateViewportMode, { passive: true });
    return () => {
      window.removeEventListener("resize", updateViewportMode);
      window.removeEventListener("orientationchange", updateViewportMode);
    };
  }, []);
  const previousShortLandscape = useRef(shortLandscapeViewport);
  useEffect(() => {
    const wasShortLandscape = previousShortLandscape.current;
    previousShortLandscape.current = shortLandscapeViewport;
    const map = mapRef.current?.getMap();
    if (!map) return;

    // Keep the Mapbox imperative state in step with the reactive prop during
    // an orientation transition, then resize before calculating the fit.
    map.setMaxBounds(shortLandscapeViewport ? SHORT_LANDSCAPE_MAX_BOUNDS : cameraMaxBounds);
    map.resize();

    const viewportModeChanged = shortLandscapeViewport !== wasShortLandscape;
    const untouchedCountyView = Boolean(initialBounds) && !recenterToKnownLocation && !urlCamera;
    if (!viewportModeChanged || !untouchedCountyView || cameraIntentRef.current) return;

    requestAnimationFrame(() => {
      map.resize();
      map.fitBounds(FREDERICK_COUNTY_BOUNDS, {
        padding: countyFitPadding(),
        duration: mapCameraDuration("nudge"),
        easing: CAM_EASE,
        essential: true,
      });
    });
  }, [cameraMaxBounds, initialBounds, recenterToKnownLocation, shortLandscapeViewport, urlCamera]);
  const { openSheetBySlug } = usePlaceSheet();
  // The provider owns hydration, cancellation and its small visited-place cache.
  // The slim pin supplies immediate identity while authoritative metadata loads.
  const openPlaceSheet = (pin: MapPinPlace) => {
    // React mirrors the selected slug into the map URL, but a fast Details tap
    // can beat that effect. Commit the selection before the persistent sheet
    // captures its return path so the full page always comes back to the same
    // highlighted place rather than a visually similar, unselected map.
    try {
      if (window.location.pathname === "/map") {
        replaceMapUrlSilently((params) => {
          params.set("place", pin.slug);
          params.delete("event");
        });
      }
    } catch {
      // The sheet still opens if address-bar persistence is unavailable.
    }

    const travelOrigin = userLoc && locationFixTimestamp
      ? { ...userLoc, timestamp: locationFixTimestamp }
      : null;
    openSheetBySlug(pin.slug, { initialPlace: pin, travelOrigin });
  };
  // Mode-driven layer defaults. The map mounts client-side via
  // dynamic({ ssr:false }), so the initial mode read here is the
  // localStorage-persisted value (not the SSR fallback). When the
  // user flips the toggle later, the effect below resets the four
  // layer toggles to the new mode's defaults — predictable behavior
  // beats preserving the previous session's manual toggles.
  const { mode } = useMode();
  const initialDefaults = useMemo(() => defaultsFor(mode), [mode]);
  const [selected, setSelected] = useState<Selected>(null);
  const [rawSelectionContext, setRawSelectionContext] = useState<string | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  // A selected map highlight is drawn as a small constellation. It is
  // separate from a selected pin: one finding can connect several entities.
  const [selectedDiscovery, setSelectedDiscovery] = useState<MapDiscovery | null>(null);
  // Event eligibility changes while somebody leaves the map open. Tick only
  // the deterministic finding memo; the interval does not fetch or move the
  // camera, and it stops cleanly when this map unmounts.
  const [discoveryClockMs, setDiscoveryClockMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setDiscoveryClockMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [hover, setHover] = useState<{ lng: number; lat: number; label: string; sub?: string } | null>(null);
  // The hover preview is for a real hovering pointer (a mouse) only. On touch
  // there is no hover: a pan drag fires synthetic mousemove events, so leaving
  // it on makes preview popups flash constantly while the user is just trying
  // to move the map — the "too responsive, snaps up something while moving"
  // complaint. Cached once; `(hover: hover)` is false on phones/tablets.
  const canHoverRef = useRef<boolean | null>(null);
  // Remembered reference-layer choices (per device). Task filters such as
  // categories and amenities never restore on a clean visit; deep-links win.
  const [layerPrefs] = useState(readMapLayerPrefs);
  // Layers a deep-link asked to turn on (e.g. /map?at=...&show=transit),
  // so a search result can center AND reveal the pin. Read once; stored prefs
  // still win when present. AppMap is ssr:false, so window is available.
  const [deepLinkLayers] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    const raw = new URLSearchParams(window.location.search).get("show") ?? "";
    return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
  });
  const [activeSceneId, setActiveSceneId] = useState<RadiusSceneId | null>(() => {
    if (typeof window === "undefined") return null;
    const parsed = parseRadiusSceneId(
      new URLSearchParams(window.location.search).get("scene"),
    );
    return parsed === "within-15-minutes" ? null : parsed;
  });
  // A shared URL with an explicit `show=` contract must reproduce the sender's
  // layer state, not inherit unrelated choices from this device. `show=none`
  // is the intentional empty state used when a person shares a clean map.
  const [hasExplicitLayerView] = useState(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).has("show");
  });
  const [deepLinkedAerial] = useState<AerialPhoto | null>(() => {
    if (compactSubjectMap) return null;
    if (typeof window === "undefined") return null;
    const src = new URLSearchParams(window.location.search).get("aerial");
    return src ? AERIAL_PHOTOS.find((photo) => photo.src === src) ?? null : null;
  });
  // The internal category-chip filter (activeCats) retired with the dock:
  // "places by type" merged into the What pane's intent chips, which filter
  // through the URL (?intent/?sub) like every shareable view. Stored cats
  // prefs are ignored (and cleared on the next write) so no invisible
  // filter can survive without UI to show or clear it.
  const wantsOsmInitially = (initialAmenityGroups ?? []).length > 0;
  // Missing config, unsupported WebGL and hard renderer failures are terminal.
  // A delayed load exposes the same useful list without destroying its map.
  // Loaded still means only the load handler ran; rendered marks have their
  // own health probe below and must not inherit that weaker readiness claim.
  const {
    mapError,
    mapLoaded,
    mapUnsupported,
    failureKind: mapFailureKind,
    mountRenderer,
    markLoaded: markRendererLoaded,
    reportError: reportRendererError,
  } = useMapRendererLifecycle({
    configured: MAP_RENDERER_CONFIGURED,
    supportsWebGL: hasWebGL,
    onVisualReady,
  });
  // P0-10: a graceful note when the user denies (or we cannot get)
  // geolocation, instead of the "Near me" button silently doing nothing.
  // A locate failure stays until it is dismissed or location recovers.
  const [locateMsg, setLocateMsg] = useState<string | null>(null);
  // Search and selection notes share the chip. They are passing information,
  // so they clear themselves and uncover a locate failure still standing.
  const [mapNote, setGeoMsg] = useState<string | null>(null);
  const geoMsg = mapNote ?? locateMsg;
  useEffect(() => {
    if (!mapNote) return;
    const timer = window.setTimeout(() => setGeoMsg(null), MAP_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [mapNote]);
  // Cold open is CLEAN: no layers pre-selected (matching the empty-categories
  // decision above) so the map opens as the live town, not a wall of pins. The
  // mode toggle still applies its curated layers when the user picks a mode.
  // Cold open is normally CLEAN, but a deep-link (/map?amenity=restroom from
  // /amenities or /today) pre-activates those groups and opens the tray so the
  // requested amenity layer is on at first paint.
  const [amenityGroups, setAmenityGroups] = useState<Set<string>>(
    // Only an explicit deep-link/task may activate an amenity layer.
    () => new Set(initialAmenityGroups ?? []),
  );
  useEffect(() => {
    if (!isBrowseMap) return;
    const url = new URL(window.location.href);
    const active = [...amenityGroups].sort();
    if (active.length > 0) url.searchParams.set("amenity", active.join(","));
    else url.searchParams.delete("amenity");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [amenityGroups, isBrowseMap]);
  // Whether a dock pane is open — mirrored onto the host container so
  // CSS can hide the zoom corner furniture while the dock is expanded.
  const [dockPaneOpen, setDockPaneOpen] = useState(false);
  // Runtime health contract for the map's own place marks. The source and
  // invisible hit layer can survive while a malformed style expression drops
  // every visible dot/icon, so browser tests need a signal from the rendered
  // Mapbox style rather than a generic "map loaded" check.
  const [placeMarksHealth, setPlaceMarksHealth] = useState<
    "pending" | "ready" | "missing"
  >("pending");
  const [amenityMarksHealth, setAmenityMarksHealth] = useState<
    "off" | "pending" | "ready" | "missing"
  >(() => (amenityGroups.size > 0 ? "pending" : "off"));
  const mapRenderReadinessProbeRef = useRef({
    lastAttemptAt: Number.NEGATIVE_INFINITY,
    places: { attempts: 0, settled: false },
    amenities: { attempts: 0, settled: false },
  });
  const resetMapRenderReadinessProbe = useCallback(
    (kind?: "places" | "amenities") => {
      const probe = mapRenderReadinessProbeRef.current;
      probe.lastAttemptAt = Number.NEGATIVE_INFINITY;
      if (!kind || kind === "places") {
        probe.places = { attempts: 0, settled: false };
      }
      if (!kind || kind === "amenities") {
        probe.amenities = { attempts: 0, settled: false };
      }
    },
    [],
  );
  useEffect(() => {
    setAmenityMarksHealth(amenityGroups.size > 0 ? "pending" : "off");
    resetMapRenderReadinessProbe("amenities");
  }, [amenityGroups, resetMapRenderReadinessProbe]);
  // The outer-edge tools introduce themselves, then soften when the map is
  // quiet. Any real map/tool interaction wakes them; active layer buttons stay
  // fully visible through CSS even after the inactive chrome fades.
  const [edgeToolsAwake, setEdgeToolsAwake] = useState(true);
  const edgeToolsIdleTimerRef = useRef<number | null>(null);
  const edgeToolsLastWakeRef = useRef(0);
  const wakeMapEdgeTools = useCallback(() => {
    // Phone browse exposes only the always-visible Locate action. Pointer
    // movement should not wake parent React state and rebuild the full map
    // tree when there is no fading desktop rail to reveal.
    if (!isBrowseMap || compactMapViewport) return;
    const now = window.performance.now();
    if (
      now - edgeToolsLastWakeRef.current < 300 &&
      edgeToolsIdleTimerRef.current !== null
    ) {
      return;
    }
    edgeToolsLastWakeRef.current = now;
    setEdgeToolsAwake(true);
    if (edgeToolsIdleTimerRef.current !== null) {
      window.clearTimeout(edgeToolsIdleTimerRef.current);
    }
    edgeToolsIdleTimerRef.current = window.setTimeout(() => {
      edgeToolsIdleTimerRef.current = null;
      setEdgeToolsAwake(false);
    }, 5_000);
  }, [compactMapViewport, isBrowseMap]);
  useEffect(() => {
    wakeMapEdgeTools();
    return () => {
      if (edgeToolsIdleTimerRef.current !== null) {
        window.clearTimeout(edgeToolsIdleTimerRef.current);
      }
    };
  }, [wakeMapEdgeTools]);
  const [selectedEvent, setSelectedEvent] = useState<EventPin | null>(null);
  const [eventGroup, setEventGroup] = useState<MapEventGroup | null>(null);
  const [cluster, setCluster] = useState<MapClusterSelection | null>(null);
  const clusterRequestRef = useRef(0);
  // Camera membership and committed result membership are separate. The first
  // keeps DOM pins outside the visible canvas out of the keyboard sequence;
  // the second keeps result counts and discovery ranking stable until the
  // reader accepts a manually panned area.
  const [eventSlugsInCamera, setEventSlugsInCamera] = useState<Set<string>>(
    () => new Set(),
  );
  const [eventSlugsInView, setEventSlugsInView] = useState<Set<string>>(
    () => new Set(),
  );
  // Time scrubber (living map): null = live/off; otherwise a 0-24 Frederick
  // hour the map re-evaluates against. Pure client state — no refetch, no
  // server mode change.
  const [scrubHour, setScrubHour] = useState<number | null>(null);
  // (Mark-a-spot left the map entirely, owner call 2026-07-02: the in-map
  // mark mode built earlier the same day still read as overlay clutter on
  // the map surface. Marking lives at /report, linked from the map's report
  // entry point, and submitted reports still render via the community
  // reports layer.)
  // Search is part of the shareable map state. When a visitor follows a place
  // result and uses Back to map, restore the query along with the camera and
  // layers instead of returning them to a visually identical but blank map.
  // AppMap is mounted with `ssr: false`, so the first client render can safely
  // seed this from the exact URL carried through `returnTo`.
  const routeQuery = (routeSearchParams.get("q") ?? "").slice(0, 160);
  const tabResumeQuery = useMapTabResumeQuery(isBrowseMap);
  const clientTask = isBrowseMap ? parseMapClientTask(routeSearchParams.get(MAP_TASK_PARAM)) : null;
  // The shared URL owns deliberate result bounds. It restores the same pins
  // and ranked rows through Back without a second in-memory area overriding it.
  const routeTaskArea = routeSearchParams.get(MAP_TASK_AREA_PARAM);
  const committedTaskArea = useMemo(() => isBrowseMap ? parseMapTaskArea(routeTaskArea, resultScope) : null, [isBrowseMap, routeTaskArea, resultScope]);
  const [submittedQuery, setSubmittedQuery] = useState(() => {
    const live = typeof window === "undefined" ? routeSearchParams : new URLSearchParams(window.location.search);
    return (live.has("q") ? (live.get("q") ?? "").slice(0, 160) : tabResumeQuery ?? routeQuery).trim();
  });
  const [dockSearchPanelVisible, setDockSearchPanelVisible] = useState(false);
  const routePlaceSelection = routeSearchParams.get("place");
  const routeEventSelection = routeSearchParams.get("event");
  const routeResultSelection = routeSearchParams.get("result");
  const routeSelectionToken = routeSearchParams.get(
    MAP_SELECTION_TOKEN_PARAM,
  );
  const [q, setQ] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return (params.has("q") ? params.get("q") ?? "" : tabResumeQuery ?? "").slice(0, 160);
  });
  const searchLiveQueryRef = useRef(q);
  const searchRequestRef = useRef(0);
  const searchRetrieveInFlightRef =
    useRef<TemporaryMapboxRetrieveClaim | null>(null);
  const searchRetrieveAbortRef = useRef<AbortController | null>(null);
  const invalidateTemporaryMapboxRetrieve = useCallback(() => {
    // The input event invalidates a retrieve before React's next effect runs.
    // This closes the small window where an older response could otherwise
    // move the camera after the person had already typed a new phrase.
    searchRequestRef.current += 1;
    searchRetrieveAbortRef.current?.abort();
    searchRetrieveAbortRef.current = null;
    searchRetrieveInFlightRef.current = null;
  }, []);
  const pendingLocalQueryRef = useRef<string | null>(null);
  const setMapQuery = useCallback(
    (updater: string | ((current: string) => string)) => {
      const next =
        typeof updater === "function"
          ? updater(searchLiveQueryRef.current)
          : updater;
      if (next !== searchLiveQueryRef.current) {
        searchLiveQueryRef.current = next;
        setSubmittedQuery("");
        invalidateTemporaryMapboxRetrieve();
      }
      // MapDock serializes a trimmed query into the URL. Track that exact
      // representation so a harmless trailing space cannot leave route/back
      // synchronization blocked forever.
      pendingLocalQueryRef.current = next.trim();
      if (isBrowseMap) rememberMapTabView(`${window.location.pathname}${window.location.search}${window.location.hash}`,
        { q: next }, Date.now(), { pendingUrlWrite: true });
      setQ(next);
    },
    [invalidateTemporaryMapboxRetrieve, isBrowseMap],
  );
  useEffect(() => {
    if (!isBrowseMap) return;
    const href = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const liveQuery = new URLSearchParams(window.location.search).get("q") ?? "";
    rememberMapTabView(href, { q }, Date.now(), { pendingUrlWrite: liveQuery !== q });
  }, [isBrowseMap, q, routeQuery]);
  // Next keeps recently visited route segments in its client cache. Returning
  // from a full place page can therefore revive this map with its prior local
  // state even though the exact return URL includes a query. Treat the router
  // URL as authoritative whenever that route snapshot changes so the visible
  // search field and the shareable map state cannot drift apart.
  useEffect(() => {
    const liveRouteQuery = (
      new URLSearchParams(window.location.search).get("q") ?? ""
    ).slice(0, 160);
    const pendingLocal = pendingLocalQueryRef.current;
    const isActivelyTyping =
      typeof document !== "undefined" &&
      document.activeElement?.id === "map-search-input";
    if (pendingLocal !== null) {
      if (routeQuery === pendingLocal) {
        pendingLocalQueryRef.current = null;
        return;
      }
      if (isActivelyTyping) {
        // The visitor is actively typing and the 240ms debounced URL sync is
        // still catching up. Never overwrite in-flight keystrokes with an
        // earlier URL snapshot.
        return;
      }
      if (liveRouteQuery !== pendingLocal) {
        // The address bar moved somewhere else (Back, returnTo, or an
        // explicit map command) while the input was not focused.
        pendingLocalQueryRef.current = null;
      } else {
        return;
      }
    }
    if (liveRouteQuery !== searchLiveQueryRef.current) {
      // A navigation that replaced the search frames its results once, the
      // same as a fresh arrival, even though this reused map stayed mounted.
      armSearchFrame(navigatedSearchFrameKey(window.location.search, searchLiveQueryRef.current));
      searchLiveQueryRef.current = liveRouteQuery;
      invalidateTemporaryMapboxRetrieve();
      setQ(liveRouteQuery);
      setSubmittedQuery(liveRouteQuery.trim());
    }
  }, [armSearchFrame, invalidateTemporaryMapboxRetrieve, routeQuery]);
  // Back and Forward are browser actions, so restore their exact query from
  // the address bar immediately instead of waiting for Next's route snapshot
  // to settle. Under a busy map load that snapshot can arrive late enough for
  // the field to keep showing the destination the visitor just left.
  useEffect(() => {
    const restoreBrowserQuery = () => {
      pendingLocalQueryRef.current = null;
      const next = (
        new URLSearchParams(window.location.search).get("q") ?? ""
      ).slice(0, 160);
      setSubmittedQuery(next.trim());
      if (next === searchLiveQueryRef.current) return;
      armSearchFrame(navigatedSearchFrameKey(window.location.search, searchLiveQueryRef.current));
      searchLiveQueryRef.current = next;
      invalidateTemporaryMapboxRetrieve();
      setQ(next);
    };
    window.addEventListener("popstate", restoreBrowserQuery);
    return () => window.removeEventListener("popstate", restoreBrowserQuery);
  }, [armSearchFrame, invalidateTemporaryMapboxRetrieve]);
  const [searchMatches, setSearchMatches] = useState<SearchResult[]>([]);
  const [searchMatchesQuery, setSearchMatchesQuery] = useState("");
  const [searchSettledQuery, setSearchSettledQuery] = useState("");
  const [searchUnavailableQuery, setSearchUnavailableQuery] = useState("");
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [searchOpeningId, setSearchOpeningId] = useState<string | null>(null);
  const searchSessionRef = useRef<string | null>(null);
  const searchSessionStartedAtRef = useRef(0);
  const searchSessionSuggestCountRef = useRef(0);
  const searchRetrievedResultCacheRef = useRef<TemporaryMapboxResultCache>(
    new globalThis.Map(),
  );
  const searchRouteRef = useRef<string | null>(null);
  const resetSearchBoxSession = useCallback((expectedToken?: string) => {
    // A person can type a new phrase while an older retrieve is in flight.
    // Never let that terminal response clear the fresh session the new phrase
    // just opened.
    if (expectedToken && searchSessionRef.current !== expectedToken) return;
    searchSessionRef.current = null;
    searchSessionStartedAtRef.current = 0;
    searchSessionSuggestCountRef.current = 0;
  }, []);
  // A global Find result can hand the map both a camera point and a place slug.
  // The camera is seeded by BrowseMapClient; this slug opens the same compact
  // peek a direct pin tap would once the map style is ready.
  const initialPlaceSlug = useMemo(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("place");
  }, []);
  const initialEventSlug = useMemo(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("event");
  }, []);
  const entitySelectionUrlIntentRef = useRef({
    place: initialPlaceSlug,
    event: initialPlaceSlug ? null : initialEventSlug,
  });
  const historySelectionUrlIntentRef = useRef<string | null>(null);
  const deepLinkPlaceAppliedRef = useRef(false);
  const deepLinkEventAppliedRef = useRef(false);
  const deepLinkAmenityAppliedRef = useRef(false);
  const [selectionUrlReady, setSelectionUrlReady] = useState(false);
  useEffect(() => {
    if (!isBrowseMap || !selectionUrlReady) return;
    const intent = entitySelectionUrlIntentRef.current;
    if (
      selectedSlug !== intent.place ||
      (selectedEvent?.slug ?? null) !== intent.event
    ) {
      // A newer direct interaction has already written the URL while React is
      // still flushing the previous selection's passive effect.
      return;
    }
    replaceMapUrlSilently((params) => {
      if (selectedSlug) params.set("place", selectedSlug);
      else params.delete("place");
      if (selectedEvent) params.set("event", selectedEvent.slug);
      else params.delete("event");
    });
  }, [isBrowseMap, selectedEvent, selectedSlug, selectionUrlReady]);
  // Pin peek — the compact bottom card that rises when a curated pin is
  // tapped (photo, open state, distance, Save + Directions). Upgrades the
  // cramped popup into a real card you can act on without leaving the map.
  const [peekPlace, setPeekPlace] = useState<MapPinPlace | null>(null);
  // True once the camera has moved off the county overview. Both zoom and the
  // visible bounds matter: a pan can clip the county without changing zoom.
  // Drives the reset FAB and hides again once fitCounty() settles.
  const [offOverview, setOffOverview] = useState(false);
  const nearbyRouteCameraAppliedRef = useRef(false);
  const {
    userLoc,
    userAccuracyM,
    locationFixTimestamp,
    locationAvailability,
    showLocationIntro,
    dismissLocationIntro,
    locating,
    goNearMe,
    recenterOnLocation,
  } =
    useMapLocation({
      isBrowseMap,
      rankingSeed: locationSeed.ranking,
      autoFitNearbyScope,
      arrivalEntityOwnsCamera: () =>
        entryNamedEntity &&
        !initialPlaceCameraGestureRef.current &&
        entryNamesMapEntity(window.location.search),
      setGeoMsg: setLocateMsg,
      markCameraIntent: () => {
        cameraIntentRef.current = true;
      },
      fitNearbyCamera: (loc) => {
        const map = mapRef.current?.getMap();
        if (map) {
          fitNearbyRadius(map, loc);
          // A camera command issued before Mapbox finishes loading can be
          // superseded by its initial view. The post-load effect below retries
          // unless the loaded map accepted this move.
          if (mapLoaded) nearbyRouteCameraAppliedRef.current = true;
        }
      },
      recenterCamera: (loc) => {
        mapRef.current?.getMap().easeTo({
          center: [loc.lng, loc.lat],
          duration: mapCameraDuration("nudge"),
          essential: true,
        });
      },
      fitNearbyWithIntent: (loc) => {
        const map = mapRef.current?.getMap();
        if (map) {
          cameraIntentRef.current = true;
          fitNearbyRadius(map, loc);
        }
      },
      fitCountyCamera: () => {
        mapRef.current?.getMap().fitBounds(FREDERICK_COUNTY_BOUNDS, {
          padding: countyFitPadding(),
          duration: mapCameraDuration("reframe"),
          easing: CAM_EASE,
          essential: true,
        });
      },
      onBeforeRecenter: () => {
        nearbyRouteCameraAppliedRef.current = true;
      },
      onBeforeNearMe: () => {
        setShowResultsHere(false);
        manualViewportGestureRef.current = false;
        cameraControlGestureRef.current = false;
      },
    });
  const searchMatchesForSurface = useMemo(
    () => mapQueryNeedsDeviceLocation(q) && !userLoc ? [] : mapSearchResultsForRenderer(searchMatches, !mapError),
    [mapError, q, searchMatches, userLoc],
  );
  useEffect(() => {
    if (
      !autoFitNearbyScope ||
      !mapLoaded ||
      !userLoc ||
      nearbyRouteCameraAppliedRef.current
    ) {
      return;
    }
    const map = mapRef.current?.getMap();
    if (!map) return;
    nearbyRouteCameraAppliedRef.current = true;
    cameraIntentRef.current = true;
    fitNearbyRadius(map, userLoc);
  }, [autoFitNearbyScope, mapLoaded, userLoc]);
  // The smart default's layer keys, expanded once to the toggle bank's
  // vocabulary with stable identity ("roads-now" is the composite alias, the
  // same expansion the `roads` deep link uses). Lenses are deliberately not
  // represented as layers; the reason line offers a shareable action instead.
  const [smartNoteDismissed, setSmartNoteDismissed] = useState(false);
  const [smartLayerSeeds] = useState<
    ReadonlySet<"radar" | "parking" | "civic" | "traffic" | "incidents">
  >(() => {
    const seeds = new Set<
      "radar" | "parking" | "civic" | "traffic" | "incidents"
    >();
    for (const key of smartDefault?.layers ?? []) {
      if (key === "radar") seeds.add("radar");
      else if (key === "parking") seeds.add("parking");
      else if (key === "roads-now") {
        seeds.add("civic");
        seeds.add("traffic");
        seeds.add("incidents");
      }
    }
    return seeds;
  });
  // The eleven reference-layer switches plus their persistence and URL
  // mirror live in useMapLayerToggles; destructured back into the same
  // local names so every consumer below reads unchanged.
  const {
    showCivic, setShowCivic,
    showTrails, setShowTrails,
    showScenicRoutes, setShowScenicRoutes,
    showCoveredBridges, setShowCoveredBridges,
    showTransit, setShowTransit,
    showAerial, setShowAerial,
    showCemeteries, setShowCemeteries,
    showParking, setShowParking,
    showRadar, setShowRadar,
    showTraffic, setShowTraffic,
    showIncidents, setShowIncidents,
    showRotorcraft, setShowRotorcraft,
    showCameras, setShowCameras,
    applyReferenceLayerPlan,
    restoreReferenceLayerPlan,
  } = useMapLayerToggles({
    compactSubjectMap,
    deepLinkLayers,
    hasExplicitLayerView,
    layerPrefs,
    deepLinkedAerialPresent: Boolean(deepLinkedAerial),
    trailsLayerDefault,
    transitDefaultOn: initialDefaults.lineLayers.includes("transit"),
    isBrowseMap,
    smartLayers: smartLayerSeeds,
  });
  const [selectedAerial, setSelectedAerial] = useState<AerialPhoto | null>(deepLinkedAerial);
  const [selectedCemetery, setSelectedCemetery] = useState<CemeteryPin | null>(null);
  // Tapping a parking garage raises the parking peek; live numbers hydrate
  // from the server-fetched snapshot when the feed is configured, otherwise
  // the markers stay neutral (no fake count).
  const [parkingPeek, setParkingPeek] = useState<ParkingPin | null>(null);
  const [foodTruckPeek, setFoodTruckPeek] = useState<FoodTruckMapPin | null>(null);
  const liveFoodTruckPins = useLiveFoodTrucks(foodTruckPins, isBrowseMap);
  useEffect(() => {
    if (foodTruckPeek && !liveFoodTruckPins.some((pin) => pin.slug === foodTruckPeek.slug)) {
      setFoodTruckPeek(null);
    }
  }, [foodTruckPeek, liveFoodTruckPins]);
  // A finding may reveal the handful of support layers needed to understand
  // its constellation. These are render-only unions: the user's own choices
  // stay untouched, are the only values persisted below, and reappear exactly
  // as they were when the finding closes.
  const visibleAmenityGroups = useMemo(() => {
    const next = new Set(amenityGroups);
    for (const group of selectedDiscovery?.layers.amenityGroups ?? []) next.add(group);
    return next;
  }, [amenityGroups, selectedDiscovery]);
  const amenityLayerActive = visibleAmenityGroups.size > 0;
  const foregroundReferenceActive =
    amenityLayerActive || Boolean(activeSceneId);
  const { osmPlaces, osmLoading, osmError } = useOsmPlaces({
    wantsOsmInitially,
    activeAmenityGroupCount: visibleAmenityGroups.size,
  });
  const visibleTransit = showTransit || Boolean(selectedDiscovery?.layers.transit);
  // A selected place task owns the canvas. Keep this same predicate for the
  // business catalog and for suppressing an unrelated ambient bus preview.
  const explicitPlaceTaskActive =
    q.trim().length >= 2 ||
    Boolean(clientTask || dock?.intentKey || dock?.subKey) ||
    amenityLayerActive ||
    Boolean(selectedSlug || peekPlace || selectedDiscovery) ||
    Boolean(activeSlugs);
  // The cold map can offer its existing ambient bus preview. Once someone
  // searches or selects a task/scene, only deliberately enabled Transit (or a
  // transit discovery's support layer) keeps live vehicles in that view.
  const ambientLiveBuses =
    isBrowseMap && !compactSubjectMap && !explicitPlaceTaskActive && !activeSceneId;
  const liveBusesVisible = visibleTransit || ambientLiveBuses;
  // When someone chooses a live conditions layer, that task owns the canvas.
  // The full business catalog stays available as soon as the layer is off,
  // but it should not compete with buses, routes, weather, or road signals.
  const operationalLayerRequested =
    visibleTransit ||
    showRadar ||
    showTraffic ||
    showIncidents ||
    showCivic ||
    showRotorcraft ||
    showCameras;
  // A ready-made scene is intentionally a single-purpose map. For manually
  // toggled live layers, preserve any explicit place task so a person can
  // still compare the condition with the place they asked to see.
  const operationalLayerActive =
    amenityLayerActive ||
    Boolean(activeSceneId) ||
    (operationalLayerRequested && !explicitPlaceTaskActive);
  const visibleParking = showParking || Boolean(selectedDiscovery?.layers.parking);
  const visibleAerial = showAerial || Boolean(selectedDiscovery?.layers.aerial);
  const visibleCemeteries = showCemeteries || Boolean(selectedDiscovery?.layers.cemeteries);
  useEffect(() => {
    if (!onLayerDemand && !onActiveLayerGroupsChange) return;
    const groups = new Set<MapLayerGroup>();
    if (visibleAmenityGroups.size > 0) groups.add("amenities");
    if (showTrails || showScenicRoutes || showCoveredBridges || visibleCemeteries) groups.add("outdoors");
    if (visibleTransit) groups.add("transit");
    if (visibleParking) groups.add("parking");
    if (showCivic || showTraffic) groups.add("roads");
    if (dock?.timeModeExplicit || dock?.musicTonight) groups.add("events");
    onActiveLayerGroupsChange?.([...groups]);
    if (groups.size > 0) onLayerDemand?.([...groups]);
  }, [
    onLayerDemand,
    onActiveLayerGroupsChange,
    dock?.timeModeExplicit,
    dock?.musicTonight,
    showCivic,
    showTraffic,
    showTrails,
    showScenicRoutes,
    showCoveredBridges,
    visibleAmenityGroups,
    visibleCemeteries,
    visibleParking,
    visibleTransit,
  ]);
  // Newest radar frame's unix seconds — the honesty stamp in the tray.
  // (The radar toggle itself stamps time so nobody mistakes minutes-old
  // radar for real time.)
  const [radarFrameEpoch, setRadarFrameEpoch] = useState<number | null>(null);
  const [radarHealth, setRadarHealth] = useState<LiveLayerHealth>(() =>
    liveLayerHealth({ source: "RainViewer", disabled: true }),
  );
  const [incidentHealth, setIncidentHealth] = useState<LiveLayerHealth>(() =>
    liveLayerHealth({ source: "FrederickScanner", disabled: true }),
  );
  const [liveIncidents, setLiveIncidents] = useState<LiveIncidentSignal[]>([]);
  const [focusedIncidentId, setFocusedIncidentId] = useState<string | null>(
    null,
  );
  const [rotorcraftStatus, setRotorcraftStatus] =
    useState<RotorcraftLayerStatus | null>(null);
  const [cameraHealth, setCameraHealth] = useState<LiveLayerHealth>(() =>
    liveLayerHealth({ source: "Maryland CHART", disabled: true }),
  );
  const [roadClosureHealth, setRoadClosureHealth] =
    useState<LiveLayerHealth>(() =>
      liveLayerHealth({
        source: "Maryland SHA road closures",
        disabled: true,
      }),
    );
  const [cameraFeatureBounds, setCameraFeatureBounds] =
    useState<TrafficCameraBounds | null>(null);
  const [roadClosureBounds, setRoadClosureBounds] =
    useState<OfficialRoadClosureBounds | null>(null);
  const [liveBusSnapshot, setLiveBusSnapshot] =
    useState<LiveBusLayerSnapshot | null>(null);
  const [transitAlertSnapshot, setTransitAlertSnapshot] =
    useState<TransitAlertSnapshot | null>(null);
  const rememberLiveBusSnapshot = useCallback((next: LiveBusLayerSnapshot) => {
    setLiveBusSnapshot((current) =>
      current?.status === next.status && current.count === next.count
        ? current
        : next,
    );
  }, []);
  useEffect(() => {
    if (!liveBusesVisible) setLiveBusSnapshot(null);
  }, [liveBusesVisible]);
  useEffect(() => {
    if (!liveBusesVisible) {
      setTransitAlertSnapshot(null);
      return;
    }
    let active = true;
    let controller: AbortController | null = null;

    const load = async () => {
      if (document.visibilityState === "hidden") return;
      controller?.abort();
      controller = new AbortController();
      setTransitAlertSnapshot((current) => current ?? { status: "loading", count: 0 });
      try {
        const response = await fetch("/api/transit/alerts", {
          signal: controller.signal,
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Transit bulletins request failed");
        const body = (await response.json()) as {
          available?: boolean;
          status?: "ok" | "degraded" | "unavailable";
          alerts?: unknown[];
          countyBulletin?: string[];
        };
        if (!active) return;
        const countyBulletin = body.countyBulletin?.join(" ");
        if (body.available === false || body.status === "unavailable" || !Array.isArray(body.alerts)) {
          setTransitAlertSnapshot({ status: "error", count: 0, countyBulletin });
        } else if (body.status === "degraded") {
          setTransitAlertSnapshot({ status: "stale", count: body.alerts.length, countyBulletin });
        } else {
          setTransitAlertSnapshot({
            status: body.alerts.length > 0 ? "ready" : "empty",
            count: body.alerts.length,
            countyBulletin,
          });
        }
      } catch (error) {
        if (!active || (error as { name?: string }).name === "AbortError") return;
        setTransitAlertSnapshot({ status: "error", count: 0 });
      }
    };

    void load();
    const interval = window.setInterval(() => void load(), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [liveBusesVisible]);
  const transitRouteCount = useMemo(() => {
    const ids = new Set<string>();
    for (const feature of transitLines.features) {
      const raw = feature.properties.routeId ?? feature.properties.route_id;
      if (typeof raw === "string" && raw.trim()) ids.add(raw.trim());
    }
    return ids.size || transitLines.features.length;
  }, [transitLines.features]);
  const transitHealth = useMemo(
    () => {
      const shapeSource = transitLines.features[0]?.properties.source;
      return liveLayerHealth({
        source:
          typeof shapeSource === "string"
            ? shapeSource
            : "Frederick County TransIT",
        count: transitLines.features.length,
        unavailable: transitLines.features.length === 0,
      });
    },
    [transitLines.features],
  );
  // MARC station popup (Transit layer, phase 3). Holds the station name;
  // departures are looked up from the marcStations prop at render.
  const [marcPeek, setMarcPeek] = useState<string | null>(null);
  // Bus-stop selection uses the same arrival detail as the dedicated transit
  // map. Keeping it in a bottom drawer makes the result reachable with one
  // thumb and leaves the map visible behind it.
  const [selectedTransitStop, setSelectedTransitStop] = useState<SelectedStop | null>(null);
  // The camera and the result area are deliberately separate. Camera bounds
  // follow every settled pan so off-screen DOM pins leave the tab order. The
  // result bounds move only after a programmatic camera action or an explicit
  // "Show results here" tap, which keeps counts and recommendations from
  // shuffling under a person's finger while they explore.
  const [cameraBounds, setCameraBounds] = useState<MapViewportBounds | null>(null);
  const [cameraZoom, setCameraZoom] = useState<number | null>(null);
  const [viewBounds, setViewBounds] = useState<{
    w: number;
    e: number;
    s: number;
    n: number;
  } | null>(null);
  const isPointInView = useCallback(
    (lng: number, lat: number) =>
      !cameraBounds ||
      (lng >= cameraBounds.west &&
        lng <= cameraBounds.east &&
        lat >= cameraBounds.south &&
        lat <= cameraBounds.north),
    [cameraBounds],
  );
  const [viewCenter, setViewCenter] = useState<LngLat | null>(null);
  const viewCenterRef = useRef<LngLat | null>(null);
  useEffect(() => {
    viewCenterRef.current = viewCenter;
  }, [viewCenter]);
  const committedResultViewportRef = useRef<MapResultViewport | null>(null);
  const manualViewportGestureRef = useRef(false);
  const cameraControlGestureRef = useRef(false);
  const [showResultsHere, setShowResultsHere] = useState(false);
  const [resultAreaAnnouncement, setResultAreaAnnouncement] = useState({
    message: "",
    nonce: 0,
  });
  useEffect(() => {
    if (!cameraBounds) return;
    setEventSlugsInCamera(
      new Set(
        events
          .filter(
            (event) =>
              event.lng >= cameraBounds.west &&
              event.lng <= cameraBounds.east &&
              event.lat >= cameraBounds.south &&
              event.lat <= cameraBounds.north,
          )
          .map((event) => event.slug),
      ),
    );
  }, [cameraBounds, events]);
  useEffect(() => {
    if (!viewBounds) return;
    setEventSlugsInView(
      new Set(
        events
          .filter(
            (event) =>
              event.lng >= viewBounds.w &&
              event.lng <= viewBounds.e &&
              event.lat >= viewBounds.s &&
              event.lat <= viewBounds.n,
          )
          .map((event) => event.slug),
      ),
    );
  }, [events, viewBounds]);
  // Time machine: which season's drone shots are lit. "all" shows every
  // pin; a season fades the others out (cross-fade, not a hard cut).
  const [aerialSeason, setAerialSeason] = useState<AerialSeason>(deepLinkedAerial?.season ?? "all");
  // Mapbox paint transitions ignore the prefers-reduced-motion media
  // query, so gate the cross-fade duration ourselves to honor it.
  const aerialFade = (typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) ? 0 : 450;
  const mapPaintDuration = mapPaintTransitionDuration(prefersReducedMotion());
  // Tap-a-town: the municipality under the last empty-map tap (name +
  // tap point for the popup anchor). Null when no town sheet is open.
  const [civicTown, setCivicTown] = useState<CivicTownSelection | null>(null);
  const [spotSelection, setSpotSelection] = useState<MapSpotSelection | null>(null);

  /** Closers for the live layers that own their popup state internally
   * (buses, MARC, incidents, rotorcraft, traffic cameras, work zones, snow
   * routes, flood context). Registered through the LiveLayerGate so the one-foreground
   * promise below actually covers them; before this seam existed a bus
   * popup and a place card could sit open at once, in either order. */
  const liveLayerClosersRef = useRef(createLiveLayerCloserRegistry());

  /** The browse map has many data kinds, but only one foreground result. Keep
   * the existing domain-specific states for their specialized renderers while
   * coordinating every transition through one gate so stale cards can never
   * reappear under the next selection. */
  const clearMapSelection = useCallback(() => {
    initialPlaceCameraPendingRef.current = null;
    entitySelectionUrlIntentRef.current = { place: null, event: null };
    historySelectionUrlIntentRef.current = null;
    liveLayerClosersRef.current.closeAll();
    setSelected(null);
    setRawSelectionContext(null);
    setSelectedSlug(null);
    setSelectedEvent(null);
    setEventGroup(null);
    setCluster(null);
    clusterRequestRef.current += 1;
    setCivicTown(null);
    setSelectedTransitStop(null);
    setMarcPeek(null);
    setPeekPlace(null);
    setSelectedAerial(null);
    setSelectedCemetery(null);
    setParkingPeek(null);
    setFoodTruckPeek(null);
    setSelectedDiscovery(null);
    setSpotSelection(null);
    setHover(null);
  }, []);

  const applyMapSelection = useCallback((next: MapSelectionRequest) => {
    switch (next.kind) {
      case "place":
        setSelectedSlug(next.value.slug);
        setPeekPlace(next.value);
        break;
      case "raw":
        setSelected(next.value);
        setRawSelectionContext(next.contextLabel ?? null);
        break;
      case "event":
        setSelectedEvent(next.value);
        break;
      case "cluster":
        setCluster(next.value);
        break;
      case "event-group":
        setEventGroup(next.value);
        break;
      case "town":
        setCivicTown(next.value);
        break;
      case "transit":
        setSelectedTransitStop(next.value);
        break;
      case "marc":
        setMarcPeek(next.value);
        break;
      case "aerial":
        setSelectedAerial(next.value);
        break;
      case "cemetery":
        setSelectedCemetery(next.value);
        break;
      case "parking":
        setParkingPeek(next.value);
        break;
      case "food-truck":
        setFoodTruckPeek(next.value);
        break;
      case "discovery":
        setSelectedDiscovery(next.value);
        break;
      case "spot":
        setSpotSelection(next.value);
        break;
    }
  }, []);

  // A foreground result behaves like a native sheet: the first user selection
  // adds one closeable history entry, while switching between pins reuses it.
  // Query and camera state stay on the map URL underneath that entry.
  const selectionHistoryEntryRef = useRef(false);
  const selectionHistoryDismissRequestedRef = useRef(false);
  const preserveCurrentMapCameraInUrl = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const center = map.getCenter();
    replaceMapUrlSilently((params) => {
      params.set(
        "c",
        mapCameraParam({
          center: { lng: center.lng, lat: center.lat },
          zoom: map.getZoom(),
        }),
      );
    });
  }, []);
  const beginMapSelectionHistory = useCallback((selection?: MapSelectionRequest) => {
    if (!isBrowseMap) return;
    preserveCurrentMapCameraInUrl();
    const state = markMapSelectionHistoryState(
      window.history.state,
      selection,
    );
    if (
      selectionHistoryEntryRef.current ||
      isMapSelectionHistoryState(window.history.state)
    ) {
      // Pin-to-pin switches reuse the one closeable entry, but Forward must
      // restore the latest result rather than the first one opened there.
      window.history.replaceState(state, "", window.location.href);
      selectionHistoryEntryRef.current = true;
      return;
    }
    window.history.pushState(
      state,
      "",
      window.location.href,
    );
    selectionHistoryEntryRef.current = true;
  }, [isBrowseMap, preserveCurrentMapCameraInUrl]);

  const dismissMapSelection = useCallback(() => {
    if (selectionHistoryDismissRequestedRef.current) return;
    clusterRequestRef.current += 1;
    initialPlaceCameraPendingRef.current = null;
    // Consume initial intent before an asynchronous Back can update the URL.
    deepLinkPlaceAppliedRef.current = true;
    deepLinkEventAppliedRef.current = true;
    const shouldCloseHistory =
      selectionHistoryEntryRef.current ||
      isMapSelectionHistoryState(window.history.state);
    if (shouldCloseHistory) {
      selectionHistoryEntryRef.current = false;
      selectionHistoryDismissRequestedRef.current = true;
      window.history.back();
      return;
    }
    clearMapSelection();
    replaceMapUrlSilently((params) => {
      params.delete("place");
      params.delete("event");
      params.delete("result");
      params.delete(MAP_SELECTION_TOKEN_PARAM);
    });
    restoreMapSelectionOpenerFocus();
  }, [clearMapSelection]);

  useEffect(() => {
    if (!isBrowseMap) return;
    const syncSelectionFromHistory = (event: PopStateEvent) => {
      if (isMapSelectionHistoryState(event.state)) {
        const params = new URLSearchParams(window.location.search);
        const placeSlug = params.get("place");
        const eventSlug = params.get("event");
        const resultKind = params.get("result");
        const selectionToken = params.get(MAP_SELECTION_TOKEN_PARAM);
        const place = placeSlug
          ? places.find((candidate) => candidate.slug === placeSlug) ?? null
          : null;
        const eventPin = !place && eventSlug
          ? events.find((candidate) => candidate.slug === eventSlug) ?? null
          : null;

        selectionHistoryDismissRequestedRef.current = false;
        clearMapSelection();
        if (place) {
          entitySelectionUrlIntentRef.current = {
            place: place.slug,
            event: null,
          };
          rememberMapSelectionOpener();
          selectionHistoryEntryRef.current = true;
          setSelectedSlug(place.slug);
          setPeekPlace(place);
          return;
        }
        if (eventPin) {
          entitySelectionUrlIntentRef.current = {
            place: null,
            event: eventPin.slug,
          };
          rememberMapSelectionOpener();
          selectionHistoryEntryRef.current = true;
          setSelectedEvent(eventPin);
          return;
        }

        const historySnapshot = readMapSelectionHistorySnapshot(event.state);
        const historySelection = (historySnapshot?.kind === resultKind
          ? historySnapshot
          : readMapSelectionSession(selectionToken)) as MapSelectionRequest | null;
        if (historySelection && historySelection.kind === resultKind) {
          historySelectionUrlIntentRef.current = `${historySelection.kind}:${selectionToken ?? "history"}`;
          rememberMapSelectionOpener();
          selectionHistoryEntryRef.current = true;
          applyMapSelection(historySelection);
          return;
        }

        // A stale or provider-owned result cannot be reconstructed from this
        // history entry. Keep the browser and canvas honest instead of leaving
        // a ghost selection query with no visible result.
        selectionHistoryEntryRef.current = false;
        replaceMapUrlSilently((next) => {
          next.delete("place");
          next.delete("event");
          next.delete("result");
          next.delete(MAP_SELECTION_TOKEN_PARAM);
        });
        setGeoMsg(
          "That temporary map result is no longer available. Search for it again.",
        );
        return;
      }

      if (
        !selectionHistoryEntryRef.current &&
        !selectionHistoryDismissRequestedRef.current &&
        !entitySelectionUrlIntentRef.current.place &&
        !entitySelectionUrlIntentRef.current.event &&
        !historySelectionUrlIntentRef.current
      ) {
        return;
      }
      selectionHistoryEntryRef.current = false;
      selectionHistoryDismissRequestedRef.current = false;
      // Browser Back has restored the map entry. Keep the live camera rather
      // than letting the old URL snap the canvas away from the result area.
      preserveCurrentMapCameraInUrl();
      clearMapSelection();
      restoreMapSelectionOpenerFocus();
    };
    window.addEventListener("popstate", syncSelectionFromHistory);
    return () =>
      window.removeEventListener("popstate", syncSelectionFromHistory);
  }, [
    applyMapSelection,
    clearMapSelection,
    events,
    isBrowseMap,
    places,
    preserveCurrentMapCameraInUrl,
  ]);

  // Next's App Router can temporarily disconnect client effects while it
  // reconciles a native history traversal. Mirror the selection portion of its
  // authoritative search-param snapshot as a second, idempotent seam: Back
  // closes the sheet even if the native listener was between effect lifetimes,
  // and Forward reconstructs URL-backed entities or the validated snapshot.
  useEffect(() => {
    if (!isBrowseMap) return;

    // `replaceState` reaches the address bar before Next refreshes the
    // `useSearchParams` snapshot. Do not interpret that brief disagreement as
    // browser Back and erase a result that was just selected. The native
    // popstate listener owns the immediate traversal; this effect is only the
    // idempotent App Router seam once both views of the URL agree.
    const liveParams = new URLSearchParams(window.location.search);
    if (
      liveParams.get("place") !== routePlaceSelection ||
      liveParams.get("event") !== routeEventSelection ||
      liveParams.get("result") !== routeResultSelection ||
      liveParams.get(MAP_SELECTION_TOKEN_PARAM) !== routeSelectionToken
    ) {
      return;
    }

    const place = routePlaceSelection
      ? places.find((candidate) => candidate.slug === routePlaceSelection) ?? null
      : null;
    const eventPin = !place && routeEventSelection
      ? events.find((candidate) => candidate.slug === routeEventSelection) ?? null
      : null;

    if (place) {
      const placeAlreadyOpen =
        selectedSlug === place.slug && peekPlace?.slug === place.slug;
      // With a working renderer, the map load handler owns the initial
      // deep-link so it can coordinate the camera. In the no-renderer fallback
      // that handler never runs, so URL-backed place details must be restored
      // here instead of leaving `place=` in the address bar with no visible
      // selection.
      if (
        entitySelectionUrlIntentRef.current.place === place.slug &&
        (!mapError || placeAlreadyOpen)
      ) {
        return;
      }
      clearMapSelection();
      entitySelectionUrlIntentRef.current = { place: place.slug, event: null };
      rememberMapSelectionOpener();
      selectionHistoryEntryRef.current = isMapSelectionHistoryState(
        window.history.state,
      );
      setSelectedSlug(place.slug);
      setPeekPlace(place);
      return;
    }
    if (eventPin) {
      if (
        entitySelectionUrlIntentRef.current.event === eventPin.slug &&
        (!mapError || selectedEvent?.slug === eventPin.slug)
      ) {
        return;
      }
      clearMapSelection();
      entitySelectionUrlIntentRef.current = {
        place: null,
        event: eventPin.slug,
      };
      rememberMapSelectionOpener();
      selectionHistoryEntryRef.current = isMapSelectionHistoryState(
        window.history.state,
      );
      setSelectedEvent(eventPin);
      return;
    }

    const historySnapshot = routeResultSelection
      ? readMapSelectionHistorySnapshot(window.history.state)
      : null;
    const historySelection = routeResultSelection
      ? ((historySnapshot?.kind === routeResultSelection
          ? historySnapshot
          : readMapSelectionSession(routeSelectionToken)) as MapSelectionRequest | null)
      : null;
    if (
      historySelection &&
      historySelection.kind === routeResultSelection
    ) {
      const selectionIntent = `${historySelection.kind}:${routeSelectionToken ?? "history"}`;
      if (historySelectionUrlIntentRef.current === selectionIntent) {
        return;
      }
      clearMapSelection();
      historySelectionUrlIntentRef.current = selectionIntent;
      rememberMapSelectionOpener();
      selectionHistoryEntryRef.current = Boolean(routeSelectionToken);
      applyMapSelection(historySelection);
      return;
    }

    if (routeResultSelection) {
      // Forward can outlive the short-lived provider payload, and a copied
      // opaque token belongs to a different tab. In either case, fail closed:
      // no reconstructed card and no URL that implies Radius can still open it.
      replaceMapUrlSilently((params) => {
        params.delete("result");
        params.delete(MAP_SELECTION_TOKEN_PARAM);
      });
      setGeoMsg(
        "That temporary map result is no longer available. Search for it again.",
      );
    }

    const hadSelection = Boolean(
      entitySelectionUrlIntentRef.current.place ||
        entitySelectionUrlIntentRef.current.event ||
        historySelectionUrlIntentRef.current,
    );
    if (!hadSelection) {
      return;
    }
    selectionHistoryEntryRef.current = false;
    selectionHistoryDismissRequestedRef.current = false;
    clearMapSelection();
    restoreMapSelectionOpenerFocus();
  }, [
    applyMapSelection,
    clearMapSelection,
    events,
    isBrowseMap,
    places,
    routeEventSelection,
    routePlaceSelection,
    routeResultSelection,
    routeSelectionToken,
    mapError,
    peekPlace,
    selectedEvent,
    selectedSlug,
  ]);

  /** One stable object per mount, so layers don't re-register every render. */
  const liveLayerGate = useMemo<LiveLayerGate>(
    () => ({
      register: liveLayerClosersRef.current.register,
      onWillOpen: () => {
        rememberMapSelectionOpener();
        beginMapSelectionHistory();
        clearMapSelection();
        replaceMapUrlSilently((params) => {
          params.delete("place");
          params.delete("event");
          params.delete("result");
          params.delete(MAP_SELECTION_TOKEN_PARAM);
        });
      },
      onDidClose: dismissMapSelection,
    }),
    [beginMapSelectionHistory, clearMapSelection, dismissMapSelection],
  );

  const openMapSelection = useCallback(
    (
      next: MapSelectionRequest,
      { addHistory = true }: { addHistory?: boolean } = {},
    ) => {
      const resultKind =
        next.kind === "place" || next.kind === "event" ? null : next.kind;
      const selectionToken =
        isBrowseMap && resultKind ? writeMapSelectionSession(next) : null;
      if (isBrowseMap && resultKind && !selectionToken) {
        setGeoMsg(
          "That temporary map result could not be opened. Search for it again.",
        );
        return;
      }
      // A newer explicit pick owns selection even before React/URL settle.
      deepLinkPlaceAppliedRef.current = true;
      deepLinkEventAppliedRef.current = true;
      rememberMapSelectionOpener();
      if (addHistory) {
        // Non-entity data lives only in the bounded session store. Browser
        // history carries the opaque token in its URL, never the provider
        // label, coordinates, attribution, or full result object.
        beginMapSelectionHistory(resultKind ? undefined : next);
      }
      clearMapSelection();
      // A search result can be chosen before the heavyweight map style emits
      // its first load event. Reflect the entity synchronously so even that
      // fast path has a complete Back/Forward URL instead of waiting for the
      // later selectionUrlReady effect.
      if (isBrowseMap) {
        entitySelectionUrlIntentRef.current = {
          place: next.kind === "place" ? next.value.slug : null,
          event: next.kind === "event" ? next.value.slug : null,
        };
        historySelectionUrlIntentRef.current = resultKind
          ? `${resultKind}:${selectionToken}`
          : null;
        const selectionUrl = replaceMapUrl((params) => {
          if (next.kind === "place") params.set("place", next.value.slug);
          else params.delete("place");
          if (next.kind === "event") params.set("event", next.value.slug);
          else params.delete("event");
          if (resultKind && selectionToken) {
            params.set("result", resultKind);
            params.set(MAP_SELECTION_TOKEN_PARAM, selectionToken);
          } else {
            params.delete("result");
            params.delete(MAP_SELECTION_TOKEN_PARAM);
          }
        });
        if (addHistory) {
          // The external History write above makes this selection canonical to
          // Next, but Next deliberately replaces custom history fields while
          // it copies its router tree. Restore Radius' validated snapshot on
          // that now-current tree so Back can close the result and Forward can
          // reconstruct every non-URL selection kind.
          window.history.replaceState(
            markMapSelectionHistoryState(
              window.history.state,
              resultKind ? undefined : next,
            ),
            "",
            selectionUrl ?? window.location.href,
          );
        }
      }
      applyMapSelection(next);
    },
    [applyMapSelection, beginMapSelectionHistory, clearMapSelection, isBrowseMap],
  );

  const selectionOpen = Boolean(
    selected ||
      selectedEvent ||
      eventGroup ||
      cluster ||
      civicTown ||
      selectedTransitStop ||
      marcPeek ||
      peekPlace ||
      selectedAerial ||
      selectedCemetery ||
      parkingPeek ||
      foodTruckPeek ||
      selectedDiscovery ||
      spotSelection,
  );

  const handleDockPaneOpenChange = useCallback(
    (open: boolean) => {
      setDockPaneOpen(open);
      if (open) dismissMapSelection();
    },
    [dismissMapSelection],
  );

  useEffect(() => {
    if (!isBrowseMap) return;
    const clearForSearch = () => dismissMapSelection();
    window.addEventListener("fr:focus-map-search", clearForSearch);
    return () =>
      window.removeEventListener("fr:focus-map-search", clearForSearch);
  }, [dismissMapSelection, isBrowseMap]);

  // Aerial is the one deliberate 3D scene. The default map remains an
  // effortless north-up plan, while the archive can rise over real terrain.
  useEffect(() => {
    if (!mapLoaded) return;
    const map = mapRef.current?.getMap();
    if (!map) return;
    const apply = () => {
      try {
        if (visibleAerial && map.getSource("fr-dem")) {
          map.setTerrain({ source: "fr-dem", exaggeration: 1.35 });
          map.easeTo({ pitch: 52, duration: aerialFade === 0 ? 0 : 900 });
        } else {
          map.setTerrain(null);
          if (map.getPitch() > 0) map.easeTo({ pitch: 0, duration: aerialFade === 0 ? 0 : 600 });
        }
      } catch {
        /* terrain is a garnish; never let it break the map */
      }
    };
    if (map.isStyleLoaded()) apply();
    else {
      map.once("idle", apply);
      // If deps change (or we unmount) before `idle` fires, drop the queued
      // one-shot so a stale-closure `apply` can't run and the listener can't
      // accumulate on rapid toggling. No-op if it already fired.
      return () => { map.off("idle", apply); };
    }
  }, [visibleAerial, aerialFade, mapLoaded]);

  // (Layer-choice persistence and the shareable `show=` URL mirror live in
  // useMapLayerToggles, called above.)

  // An explicitly selected public-essential layer is the foreground task.
  // Keep its clusters/icons above the always-on place dots; otherwise the
  // dense downtown place field can visually erase restrooms or water points.
  useEffect(() => {
    if (amenityGroups.size === 0) return;
    const map = mapRef.current?.getMap();
    if (!map) return;
    const layers = [
      "amenity-clusters",
      "amenity-cluster-counts",
      "amenity-icons",
      "amenity-labels",
    ];
    const bringForward = () => {
      try {
        for (const layer of layers) {
          if (map.getLayer(layer)) map.moveLayer(layer);
        }
      } catch {
        /* Layer order is an enhancement; data remains available in Contents. */
      }
    };
    if (map.isStyleLoaded()) bringForward();
    else map.once("idle", bringForward);
    return () => {
      map.off("idle", bringForward);
    };
  }, [amenityGroups]);

  // GIS overlays (6.3/6.4): the toggleable layer set, dark by default.
  // The active set lives in the URL (?layers=art,parks) so a view is
  // shareable; MapOverlays lazy-loads and renders each active layer.
  const routeLayersParam = routeSearchParams.get("layers");
  const activeOverlays = useMemo(
    () => parseLayersParam(routeLayersParam),
    [routeLayersParam],
  );
  const [overlayFeatureStates, setOverlayFeatureStates] = useState<
    Partial<Record<OverlayKey, OverlayLoadState>>
  >({});
  const [overlayFeatureBounds, setOverlayFeatureBounds] = useState<
    Partial<Record<OverlayKey, OverlayBounds | null>>
  >({});
  const rememberOverlayFeatureState = useCallback(
    (key: OverlayKey, next: OverlayLoadState) => {
      const checkedAt = next.checkedAt ? Date.parse(next.checkedAt) : Number.NaN;
      const normalized =
        key === "planning" &&
        next.status === "ready" &&
        (!Number.isFinite(checkedAt) || Date.now() - checkedAt > 24 * 60 * 60 * 1000)
          ? { ...next, status: "stale" as const }
          : next;
      setOverlayFeatureStates((current) => {
        const previous = current[key];
        return previous?.status === normalized.status &&
          previous.count === normalized.count &&
          previous.checkedAt === normalized.checkedAt
          ? current
          : { ...current, [key]: normalized };
      });
    },
    [],
  );
  const rememberOverlayFeatureBounds = useCallback(
    (key: OverlayKey, bounds: OverlayBounds | null) => {
      setOverlayFeatureBounds((current) => {
        const previous = current[key];
        if (JSON.stringify(previous) === JSON.stringify(bounds)) return current;
        return { ...current, [key]: bounds };
      });
    },
    [],
  );
  const writeActiveOverlays = (next: OverlayKey[]) => {
    replaceMapUrl((params) => {
      const serialized = serializeLayers(next);
      if (serialized) params.set("layers", serialized);
      else params.delete("layers");
    });
  };
  const toggleOverlay = (k: OverlayKey) => {
    track("map_layer", { layer: k, on: !activeOverlays.includes(k) });
    writeActiveOverlays(
      activeOverlays.includes(k)
        ? activeOverlays.filter((key) => key !== k)
        : [...activeOverlays, k],
    );
  };

  const radiusSceneSignals = useMemo<RadiusSceneSignals>(
    () => ({
      location: locationAvailability,
      transit: {
        routeCount: transitRouteCount,
        vehicles: sceneSignalFromBuses(
          liveBusesVisible ? liveBusSnapshot : null,
          liveBusesVisible,
        ),
        serviceAlerts: transitAlertSnapshot
          ? {
              status:
                transitAlertSnapshot.status === "ready"
                  ? "current"
                  : transitAlertSnapshot.status === "empty"
                    ? "empty"
                    : transitAlertSnapshot.status === "loading"
                      ? "loading"
                      : transitAlertSnapshot.status === "stale"
                        ? "stale"
                        : "unavailable",
              count: transitAlertSnapshot.count,
            }
          : { status: "unloaded", count: 0 },
      },
      roads: {
        workZones: mergeSceneFeedSignals(
          roadWorkZones.features.length > 0
            ? {
                status: "current",
                count: roadWorkZones.features.filter(
                  (feature) => feature.properties.lifecycle !== "scheduled",
                ).length,
              }
            : { status: "unavailable", count: 0 },
          sceneSignalFromLayer(roadClosureHealth),
        ),
        incidents: sceneSignalFromLayer(incidentHealth),
        cameras: sceneSignalFromLayer(cameraHealth),
        contextCount:
          civic.length +
          floodContext.features.length +
          snowRoutes.features.length,
      },
      outdoors: {
        parks: sceneSignalFromOverlay(overlayFeatureStates.parks),
        trailCount: trailLines.features.length,
        scenicRouteCount: scenicRoutes.features.length,
        coveredBridgeCount: coveredBridges.features.length,
        amenityCount:
          overlayFeatureStates.mobility?.status === "ready"
            ? overlayFeatureStates.mobility.count
            : 0,
        conditions: sceneContext.conditions,
        safetyHold: sceneContext.outdoorSafetyHold ?? null,
      },
      changes: {
        planningProjects: sceneSignalFromOverlay(
          overlayFeatureStates.planning,
        ),
        publicHearingCount: 0,
        aerialPhotoCount: AERIAL_PHOTOS.length,
        historicRecordCount: cemeteries.length,
      },
      reachability: {
        // The dedicated reach view always has a straight-line fallback when
        // the metered street-network polygon is unavailable.
        engine: "ready",
        // The full inventory is only input to the reach calculation. Calling
        // it reachable before the isochrone runs would turn a capability into
        // a false result count.
        candidateCount: null,
      },
    }),
    [
      cameraHealth,
      cemeteries.length,
      civic.length,
      floodContext.features.length,
      incidentHealth,
      liveBusSnapshot,
      transitAlertSnapshot,
      locationAvailability,
      overlayFeatureStates.parks,
      overlayFeatureStates.mobility,
      overlayFeatureStates.planning,
      roadClosureHealth,
      roadWorkZones.features,
      sceneContext.conditions,
      sceneContext.outdoorSafetyHold,
      snowRoutes.features.length,
      trailLines.features.length,
      scenicRoutes.features.length,
      coveredBridges.features.length,
      transitRouteCount,
      liveBusesVisible,
    ],
  );
  const radiusScenes = useMemo(
    () =>
      RADIUS_SCENE_IDS.map((id) =>
        resolveRadiusScene(id, radiusSceneSignals),
      ),
    [radiusSceneSignals],
  );
  const sceneHydratedRef = useRef(false);
  const sceneCameraPendingRef = useRef<{
    id: RadiusSceneId;
    expiresAt: number;
    fallbackApplied: boolean;
  } | null>(null);
  const [sceneCameraRequest, setSceneCameraRequest] = useState(0);
  const requestSceneCamera = useCallback((id: RadiusSceneId) => {
    sceneCameraPendingRef.current = {
      id,
      // County GIS adapters allow up to 15 seconds. Keep one focus request
      // alive through that same honest deadline so a slow valid response can
      // still reframe once instead of leaving an apparently empty county map.
      expiresAt:
        Date.now() +
        (id === "outside-now" || id === "what-changed"
          ? 16_000
          : id === "buses-now"
            ? 9_000
            : 6_000),
      fallbackApplied: false,
    };
    setSceneCameraRequest((request) => request + 1);
  }, []);

  useEffect(() => {
    const syncSceneFromUrl = () => {
      const next = parseRadiusSceneId(
        new URLSearchParams(window.location.search).get("scene"),
      );
      sceneHydratedRef.current = false;
      if (next === "within-15-minutes") {
        setActiveSceneId(null);
        replaceMapUrl((params) => {
          params.delete("scene");
          params.set("mode", "radius");
          params.set("minutes", "15");
        });
        return;
      }
      setActiveSceneId(next);
    };
    window.addEventListener("popstate", syncSceneFromUrl);
    if (
      parseRadiusSceneId(
        new URLSearchParams(window.location.search).get("scene"),
      ) === "within-15-minutes"
    ) {
      syncSceneFromUrl();
    }
    return () => window.removeEventListener("popstate", syncSceneFromUrl);
  }, []);

  const applySceneLayerPlan = useCallback(
    (scene: ResolvedRadiusScene) => {
      applyReferenceLayerPlan(new Set(scene.activeLayers));
      clearMapSelection();
      deepLinkPlaceAppliedRef.current = true;
      deepLinkEventAppliedRef.current = true;
      setAmenityGroups(new Set());
      setShowSavedOnly(false);
      setFieldNotesOnly(false);
      setAerialSeason("all");
      setSelectedAerial(null);
      setSelectedCemetery(null);
      setScrubHour(null);
    },
    [applyReferenceLayerPlan, clearMapSelection],
  );

  const writeSceneUrl = useCallback((scene: ResolvedRadiusScene) => {
    replaceMapUrl((params) => {
      for (const key of [
        "intent",
        "sub",
        "open",
        "deals",
        "music",
        "t",
        "amenity",
        "q",
        "at",
        "place",
        "event",
        "aerial",
      ]) {
        params.delete(key);
      }
      params.set("scene", scene.definition.id);
      params.set("show", sceneShowParam(scene));
      const overlays = serializeLayers(sceneOverlayKeys(scene.definition.id));
      if (overlays) params.set("layers", overlays);
      else params.delete("layers");
    });
  }, []);

  // A scene URL is a complete task contract. Reproduce it even if an older
  // hand-written/shared link contains only `scene=` and omits its layers.
  useEffect(() => {
    if (!activeSceneId || sceneHydratedRef.current) return;
    const scene = radiusScenes.find(
      (candidate) => candidate.definition.id === activeSceneId,
    );
    if (!scene?.availability.canActivate) {
      setActiveSceneId(null);
      replaceMapUrlSilently((params) => params.delete("scene"));
      return;
    }
    sceneHydratedRef.current = true;
    applySceneLayerPlan(scene);
    writeSceneUrl(scene);
    requestSceneCamera(scene.definition.id);
  }, [activeSceneId, applySceneLayerPlan, radiusScenes, requestSceneCamera, writeSceneUrl]);

  const exitRadiusScene = useCallback(() => {
    restoreReferenceLayerPlan();
    setActiveSceneId(null);
    replaceMapUrlSilently((params) => params.delete("scene"));
  }, [restoreReferenceLayerPlan]);

  const activateRadiusScene = (id: RadiusSceneId) => {
    if (id === "within-15-minutes") {
      haptic("light");
      track("map_scene", { scene: id });
      window.history.pushState(null, "", reachModeHref(explicitSearchScope ?? getScope(), 15));
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }

    const scene = radiusScenes.find((candidate) => candidate.definition.id === id);
    if (!scene?.availability.canActivate) return;

    haptic("light");
    track("map_scene", {
      scene: id,
      availability: scene.availability.status,
    });
    clearMapSelection();
    setSmartNoteDismissed(true);
    applySceneLayerPlan(scene);
    setActiveSceneId(id);
    sceneHydratedRef.current = true;
    writeSceneUrl(scene);
    requestSceneCamera(id);
  };

  // Saved-only lens (continuity P2): filter the pins to the user's own
  // saved places, so the map can be read as a personal field guide.
  // useFollowedSlugs covers both the anonymous localStorage path and the
  // signed-in follows DB; the chip renders only when something is saved.
  const { slugs: followedSlugs } = useFollowedSlugs();
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  // Field-notes lens: pins narrowed to places that carry VERIFIED Field Notes
  // (happy hour / deal / parking / insider) — the moat, browsable on the map.
  // Like the saved lens, it's a deliberate selection that shows its set even
  // with no category active.
  const [fieldNotesOnly, setFieldNotesOnly] = useState(false);
  const [atlasHeight, setAtlasHeight] = useState(1);
  const [atlas3D, setAtlas3D] = useState(true);

  // On mode flip (user tapped the toggle, or geo suggestion landed):
  // reset every layer-toggle to the new mode's defaults. We deliberately
  // do NOT preserve the prior session's manual toggles — the brief calls
  // out predictability over preservation. The first-render guard uses
  // a ref so the initial useState seeding above is not double-applied.
  // Mode no longer pre-seeds MAP LAYERS — neither on open nor on switch. The
  // map opens clean (no layers selected) and the user opts into every layer;
  // a post-mount mode hydration used to re-apply the visitor defaults
  // (restroom + trails) and re-clutter the clean open. Mode still scopes the
  // events + closures (via defaultsFor in mode-scope), just not the layer set.
  // (Categories were already removed from this sync for the same reason.)
  // (The OSM enrichment fetch itself lives in useOsmPlaces, called above.)

  const filteredPlaces = useMemo(() => {
    let base = places;
    // Field-notes lens narrows the base set first, so it intersects cleanly
    // with the saved lens below. (The category-chip filter retired with the
    // dock — "places by type" is the URL-driven intent filter now, applied
    // upstream in BrowseMapClient before `places` arrives.)
    if (fieldNotesOnly) base = base.filter((p) => p.field_notes);
    if (showSavedOnly) return base.filter((p) => followedSlugs.has(p.slug));
    if (fieldNotesOnly) return base;
    // Pinpoint-first: a clean map until the user picks something (unused by
    // /map browse, which always shows the whole clustered set).
    return pinpointDefault ? [] : base;
  }, [places, pinpointDefault, showSavedOnly, followedSlugs, fieldNotesOnly]);

  // The set of pins that MATCH the active place/open/deal filter. Null means
  // no place filter is active and the full curated catalog remains available.
  // An empty Set is intentionally different: it produces an empty source.
  const matchSet = useMemo(
    () => (activeSlugs ? new Set(activeSlugs) : null),
    [activeSlugs],
  );
  // A selected finding should read immediately: its connected place pins stay
  // strong while unrelated place pins recede. This is visual emphasis only;
  // the dock's counts continue to use the user's actual What/Open filters.
  const discoveryPlaceSet = useMemo(() => {
    if (!selectedDiscovery) return null;
    const slugs = selectedDiscovery.points
      .map((point) => point.id.startsWith("place:") ? point.id.slice("place:".length) : null)
      .filter((slug): slug is string => Boolean(slug));
    return slugs.length > 0 ? new Set(slugs) : null;
  }, [selectedDiscovery]);
  const searchPlaceSet = useMemo(() => {
    if (!isBrowseMap || submittedQuery.length < 2 || submittedQuery !== q.trim()) return null;
    if (searchMatchesQuery !== submittedQuery || (mapQueryNeedsDeviceLocation(submittedQuery) && !userLoc)) return new Set<string>();
    const slugs = searchMatches
      .filter((result) => result.type === "place")
      .map((result) => result.id.replace(/^place:/, ""))
      .filter((slug) => places.some((place) => place.slug === slug));
    return new Set(slugs);
  }, [isBrowseMap, places, q, searchMatches, searchMatchesQuery, submittedQuery, userLoc]);
  const clientTaskSet = useMemo(() => clientTask
    ? new Set(placesForMapClientTask(places, clientTask, new Date(discoveryClockMs)).map((place) => place.slug))
    : null, [clientTask, discoveryClockMs, places]);
  const qualifiedSourceMatchSet = searchPlaceSet ?? clientTaskSet ?? matchSet;
  const sourceMatchSet = useMemo(() => committedTaskArea
    ? new Set(curatedPlacesForMapSource(filteredPlaces, qualifiedSourceMatchSet).filter((place) => mapPointInTaskArea(place.geom, committedTaskArea)).map((place) => place.slug))
    : qualifiedSourceMatchSet, [committedTaskArea, filteredPlaces, qualifiedSourceMatchSet]);
  // A new area action evaluates the current task before the old area cutoff.
  // Otherwise a second area would incorrectly intersect with the first one.
  const qualifiedScopedPlacesBeforeArea = useMemo(() => curatedPlacesForMapSource(filteredPlaces, qualifiedSourceMatchSet).filter((place) => !isBrowseMap || placeInMapScope(place, resultScope, userLoc)), [filteredPlaces, isBrowseMap, qualifiedSourceMatchSet, resultScope, userLoc]);
  const visualMatchSet = discoveryPlaceSet ?? sourceMatchSet;
  // What the dock counts, list, curated pins, and curated clusters all use:
  // the lens-filtered places intersected with the active URL match set.
  const visiblePlaces = useMemo(
    () => curatedPlacesForMapSource(filteredPlaces, sourceMatchSet),
    [filteredPlaces, sourceMatchSet],
  );

  // The Near me lens is the one-mile Radius drawn around the device fix. It
  // narrows both the source and the result contract, so the dock cannot claim
  // a countywide catalog while the camera is showing a walkable local frame.
  // Until a fix arrives, the existing county set stays visible and the normal
  // permission flow remains honest about what it can establish.
  const resultScopedPlaces = useMemo(
    () =>
      isBrowseMap
        ? visiblePlaces.filter((place) => placeInMapScope(place, resultScope, userLoc))
        : visiblePlaces,
    [isBrowseMap, resultScope, userLoc, visiblePlaces],
  );

  // Viewport-scoped counts for the dock's count line. O(n) point-in-box
  // per settled move over ≤1.7k pins — negligible next to the GeoJSON
  // rebuild the same states already trigger.
  const inViewPlaces = useMemo(() => {
    if (!viewBounds) return resultScopedPlaces;
    return resultScopedPlaces.filter(
      (p) =>
        p.geom &&
        p.geom.lng >= viewBounds.w &&
        p.geom.lng <= viewBounds.e &&
        p.geom.lat >= viewBounds.s &&
        p.geom.lat <= viewBounds.n,
    );
  }, [resultScopedPlaces, viewBounds]);

  // How many places carry Field Notes — drives the lens chip's count.
  const fieldNotesCount = useMemo(() => places.filter((p) => p.field_notes).length, [places]);

  const readResultViewport = (map: ResultViewportMap): MapResultViewport | null => {
    const b = map.getBounds();
    if (!b) return null;
    const c = map.getCenter();
    return {
      center: { lng: c.lng, lat: c.lat },
      zoom: map.getZoom(),
      bounds: {
        west: b.getWest(),
        east: b.getEast(),
        south: b.getSouth(),
        north: b.getNorth(),
      },
    };
  };

  // Keyboard reachability follows the camera even while the result contract
  // is waiting for a deliberate commit. A panned-off pin must never remain in
  // the tab order merely because the result count is still anchored elsewhere.
  const syncCameraViewport = (viewport: MapResultViewport) => {
    setCameraBounds(viewport.bounds);
    setCameraZoom(viewport.zoom);
    setEventSlugsInCamera(
      new Set(
        events
          .filter(
            (event) =>
              event.lng >= viewport.bounds.west &&
              event.lng <= viewport.bounds.east &&
              event.lat >= viewport.bounds.south &&
              event.lat <= viewport.bounds.north,
          )
          .map((event) => event.slug),
      ),
    );
  };

  // Commit the area used by result counts, discovery ranking, and any synced
  // list consumer. Programmatic moves commit automatically; a gesture commits
  // only through the contextual button below.
  const commitResultViewport = (
    map: ResultViewportMap,
    {
      announce = false,
      writeUrl = false,
    }: { announce?: boolean; writeUrl?: boolean } = {},
  ) => {
    const viewport = readResultViewport(map);
    if (!viewport) return 0;

    syncCameraViewport(viewport);
    committedResultViewportRef.current = viewport;
    setViewBounds({
      w: viewport.bounds.west,
      e: viewport.bounds.east,
      s: viewport.bounds.south,
      n: viewport.bounds.north,
    });
    setViewCenter(viewport.center);
    setEventSlugsInView(
      new Set(
        events
          .filter(
            (event) =>
              event.lng >= viewport.bounds.west &&
              event.lng <= viewport.bounds.east &&
              event.lat >= viewport.bounds.south &&
              event.lat <= viewport.bounds.north,
          )
          .map((event) => event.slug),
      ),
    );
    setShowResultsHere(false);
    manualViewportGestureRef.current = false;
    cameraControlGestureRef.current = false;

    const inside = qualifiedScopedPlacesBeforeArea
      .filter(
        (place) =>
          place.geom.lng >= viewport.bounds.west &&
          place.geom.lng <= viewport.bounds.east &&
          place.geom.lat >= viewport.bounds.south &&
          place.geom.lat <= viewport.bounds.north,
      );

    if (writeUrl) {
      try {
        replaceMapUrl(
          (params) => {
            params.set("c", mapCameraParam(viewport));
          },
          { preserveHistoryState: true },
        );
      } catch {
        /* Camera sharing is an enhancement; the committed results still hold. */
      }
    }

    if (announce) {
      setResultAreaAnnouncement((current) => ({
        message: mapResultCountAnnouncement(inside.length),
        nonce: current.nonce + 1,
      }));
    }

    return inside.length;
  };

  const commitCurrentResultArea = () => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const count = commitResultViewport(map, { announce: true, writeUrl: true });
    const viewport = readResultViewport(map);
    if (viewport) {
      replaceMapUrl((params) => params.set(MAP_TASK_AREA_PARAM, mapTaskAreaParam(viewport.bounds, resultScope)));
    }
    haptic("light");
    track("map_results_area_commit", { place_count: count });
  };

  // Spatial hash of curated places (as DedupeRecords) for the OSM
  // de-dupe — keyed so a ±1 neighborhood spans the shared rule radius.
  const placeDupeIndex = useMemo(() => buildPlaceDupeIndex(places), [places]);

  const osmDupesCurated = useMemo(
    () => makeOsmDupeCheck(placeDupeIndex),
    [placeDupeIndex],
  );

  const filteredOsmGeoJson = useMemo(
    () => buildFilteredOsmGeoJson(osmPlaces, sourceMatchSet !== null, osmDupesCurated),
    [sourceMatchSet, osmPlaces, osmDupesCurated],
  );

  // Which raw amenity category slugs are active, from the selected groups.
  const activeAmenityCats = useMemo(
    () => activeAmenityCategorySlugs(visibleAmenityGroups),
    [visibleAmenityGroups],
  );

  // Amenities live in their own source, rendered only past street zoom
  // (see the amenity-icons layer minzoom). Empty until the user opts in,
  // so the default map is exactly as uncluttered as before.
  const amenityGeoJson = useMemo(
    () =>
      buildAmenityGeoJson({ activeAmenityCats, amenities, osmPlaces, extraAmenities }),
    [osmPlaces, extraAmenities, amenities, activeAmenityCats],
  );

  // Every place peek can quietly answer the next practical question without
  // forcing the user to close it and rebuild an amenity filter. This joins the
  // deterministic amenity snapshot, fresh OSM/field points, and transit stops;
  // the peek helper deduplicates kinds and keeps only a short walk away.
  const utilityPoints = useMemo<NearbyUtilityPoint[]>(
    () => buildUtilityPoints({ amenities, osmPlaces, extraAmenities, transitStops }),
    [amenities, extraAmenities, osmPlaces, transitStops],
  );
  const amenitySelectionPoints = useMemo(
    () => buildAmenitySelectionPoints({ amenities, osmPlaces, extraAmenities }),
    [amenities, extraAmenities, osmPlaces],
  );

  const focusNearestAmenity = useCallback(
    (groupKey: string) => {
      if (!userLoc) return;
      const group = AMENITY_GROUPS.find((candidate) => candidate.key === groupKey);
      if (!group) return;
      const nearest = nearestMapUtilityPoint(
        userLoc,
        amenitySelectionPoints,
        new Set(group.cats),
      );
      if (!nearest) return;

      openMapSelection({
        kind: "raw",
        value: nearest.point,
        contextLabel: `Nearest mapped ${group.label.toLowerCase()}`,
      });
      setGeoMsg(null);
      setLocateMsg(null);
      const map = mapRef.current?.getMap();
      if (!map) return;
      cameraIntentRef.current = true;
      map.easeTo({
        center: [nearest.point.lng, nearest.point.lat],
        zoom: Math.max(map.getZoom(), 15.5),
        offset: [0, -110],
        duration: mapCameraDuration("focus"),
        easing: CAM_EASE,
        essential: true,
      });
    },
    [amenitySelectionPoints, openMapSelection, userLoc],
  );
  /** Curated places use semantic zoom on the county and compact subject maps:
   * clusters at broad/town zoom, then individual dots and category pucks.
   * Other embeds keep every already-scoped place individually represented. */
  const curatedGeoJson = useMemo(
    () =>
      buildCuratedGeoJson(resultScopedPlaces, {
        amenitiesActive: amenityGroups.size > 0,
        sceneFocusActive: Boolean(activeSceneId),
        visualMatchSet,
        searchPlaceSet,
      }),
    [activeSceneId, amenityGroups, resultScopedPlaces, searchPlaceSet, visualMatchSet],
  );
  useEffect(() => {
    resetMapRenderReadinessProbe("places");
  }, [curatedClusters, curatedGeoJson, resetMapRenderReadinessProbe]);
  useEffect(() => {
    resetMapRenderReadinessProbe("amenities");
  }, [amenityGeoJson, resetMapRenderReadinessProbe]);

  // ── Living-map scrub → place open/closed via feature-state ──────────────
  // Snappy by design: rather than re-serializing the GeoJSON source, flip a
  // per-pin `dim` feature-state and let the icon-opacity expression paint it
  // on the GPU. A generated hours-only artifact is lazy-loaded on first scrub
  // (the deliberately-slimmed browse payload carries no hours), then reused.
  // Reapplied whenever the source data changes (Mapbox clears feature-state on
  // setData) or the hour moves; cleared when the scrubber turns off.
  const clientHoursRef = useRef<globalThis.Map<string, { hours: PlaceCardData["hours"]; verified: boolean; checkedAt?: string }> | null>(null);
  const scrubDimStateRef = useRef(new globalThis.Map<string, boolean>());
  const scrubSourceRef = useRef<typeof curatedGeoJson | null>(null);
  useEffect(() => {
    let cancelled = false;
    async function apply() {
      const m = mapRef.current?.getMap();
      if (!m || !m.getSource("curated-places")) return;
      if (scrubHour == null) {
        m.removeFeatureState({ source: "curated-places" });
        scrubDimStateRef.current.clear();
        scrubSourceRef.current = curatedGeoJson;
        return;
      }
      if (!clientHoursRef.current) {
        const mod = await import("@/lib/loaders/places-client-hours");
        if (cancelled) return;
        clientHoursRef.current = new globalThis.Map(
          mod.clientPlaceHours().map((p) => [
            p.slug,
            { hours: p.hours, verified: p.hours_verified, checkedAt: p.hours_updated_at },
          ] as const),
        );
      }
      const hoursBySlug = clientHoursRef.current;
      if (!hoursBySlug) return;
      // setData clears Mapbox feature-state. A changed GeoJSON object therefore
      // needs one complete reapply; ordinary playback ticks only write places
      // whose open/closed result changed since the previous step.
      if (scrubSourceRef.current !== curatedGeoJson) {
        scrubDimStateRef.current.clear();
        scrubSourceRef.current = curatedGeoJson;
      }
      const at = scrubInstant(scrubHour);
      const observedNow = new Date();
      for (const p of resultScopedPlaces) {
        const h = hoursBySlug.get(p.slug);
        // Dim means PROVABLY closed at the scrubbed hour. A place without a
        // fresh schedule stays bright because it cannot be proven closed —
        // never because it is claimed open. When the whole artifact goes
        // stale (7-day window) every place lands in this fallback and the
        // loop dims nothing; TimeScrubber detects that zero-coverage state
        // and says so in the control rather than letting it read as a no-op.
        const dim = h?.hours && mayAssertOpenState(h.verified, h.checkedAt, observedNow)
          && mayAssertOpenState(h.verified, h.checkedAt, at)
          ? shouldDimForHours(getOpenStatus(h.hours, { verified: true }, at)) : false;
        if (scrubDimStateRef.current.get(p.slug) === dim) continue;
        m.setFeatureState({ source: "curated-places", id: p.slug }, { dim });
        scrubDimStateRef.current.set(p.slug, dim);
      }
    }
    const m = mapRef.current?.getMap();
    if (m && m.isSourceLoaded("curated-places")) apply();
    else if (m) m.once("idle", apply);
    return () => { cancelled = true; };
  }, [scrubHour, curatedGeoJson, resultScopedPlaces]);

  const selectedPlace = useMemo(
    () => (selectedSlug ? visiblePlaces.find((place) => place.slug === selectedSlug) ?? null : null),
    [selectedSlug, visiblePlaces],
  );
  useInitialPlaceCameraFocus({
    pending: initialPlaceCameraPendingRef,
    ready: isBrowseMap && mapLoaded && !mapError,
    selectedPlace: peekPlace?.slug === selectedSlug ? selectedPlace : null,
    getMap: () => mapRef.current?.getMap() ?? null,
    hasEntryCamera: entryHasCamera,
    hasUserCameraIntent: () =>
      initialPlaceCameraGestureRef.current || cameraIntentRef.current,
    hasOtherCameraOwner: () =>
      autoFitNearbyScope || activeSceneId !== null || Boolean(sceneCameraPendingRef.current),
    markCameraIntent: () => { cameraIntentRef.current = true; },
  });
  // A cold URL-selected place can open in the renderer fallback before its
  // scoped search resolves. Its temporary empty source is not yet a filter
  // exclusion; retain the card until that same committed query has settled.
  const committedSearchPending =
    isBrowseMap &&
    submittedQuery.length >= 2 &&
    submittedQuery === q.trim() &&
    (searchMatchesQuery !== submittedQuery || searchSettledQuery !== submittedQuery);
  useEffect(() => {
    if (selectedSlug && !selectedPlace && !committedSearchPending) dismissMapSelection();
  }, [committedSearchPending, dismissMapSelection, selectedPlace, selectedSlug]);

  // The single selected place uses the Radius brick regardless of category.
  // Category remains visible on the result card; the map itself gains one
  // predictable selection color instead of making every tap feel different.
  const selectedGeoJson = useMemo(
    () => buildSelectedGeoJson(selectedPlace),
    [selectedPlace],
  );

  // Municipality centroid labels — static data, built once in
  // mapGeoJsonSources.ts (stable identity, no memo needed).
  const muniLabelsGeoJson = MUNI_LABELS_GEOJSON;

  // Auto-fit retired. Earlier behavior fitBounds-ed the camera on every
  // category change, which on mobile reads as the map jumping around
  // for no reason the user asked for. The user owns the camera now:
  // pan/zoom only changes via their explicit gesture (or Near me).
  // The filtered set still drives which pins are visible — just not
  // the camera position.

  const clusterRows = useMemo(() => {
    if (!cluster) return [];
    const ids = new Set(cluster.ids);
    if (cluster.source === "curated-places") {
      return places.filter(({ slug }) => ids.has(slug)).map((value) => ({
        kind: "place" as const, value,
      }));
    }
    const data = cluster.source === "amenities" ? amenityGeoJson : filteredOsmGeoJson;
    return data.features.flatMap((feature) => {
      const value = rawSelectionFromFeature(feature);
      return value && ids.has(value.osm_id) ? [{ kind: "raw" as const, value }] : [];
    });
  }, [amenityGeoJson, cluster, filteredOsmGeoJson, places]);

  const onClick = (e: MapMouseEvent) => {
    // A map gesture dismisses transient panels through `fr:map-gesture`, but
    // it does not erase the person's search or shareable query. Clearing text
    // merely because someone adjusted the map made the search feel unreliable.
    const features = e.features ?? [];
    const map = mapRef.current?.getMap();
    // Nearby hit circles may overlap. Select the pin closest to the tap.
    const points = features.filter((item) =>
      item.geometry.type === "Point" && PLACE_HIT_LAYER_IDS.has(item.layer?.id ?? ""),
    );
    const pointDistance = (item: (typeof points)[number]) => {
      if (!map || item.geometry.type !== "Point") return Infinity;
      const [lng, lat] = item.geometry.coordinates;
      const projected = map.project([lng, lat]);
      return Math.hypot(projected.x - e.point.x, projected.y - e.point.y);
    };
    const feature = PLACE_HIT_LAYER_IDS.has(features[0]?.layer?.id ?? "")
      ? points.reduce<(typeof points)[number] | undefined>(
          (nearest, point) => !nearest || pointDistance(point) < pointDistance(nearest) ? point : nearest,
          undefined,
        )
      : features[0];
    if (!feature) {
      // Empty map space is for panning, orientation, and dismissing a result.
      // Do not invent a new "At this spot" task from every stray tap. The spot
      // card remains available for an explicit temporary search result.
      dismissMapSelection();
      return;
    }
    const layer = feature.layer?.id;
    if (!layer) {
      dismissMapSelection();
      return;
    }
    if (layer === "muni-label") {
      const name = String(feature.properties?.name ?? "");
      const slug = String(feature.properties?.slug ?? "");
      if (name && slug) {
        openMapSelection({
          kind: "town",
          value: { name, slug, lng: e.lngLat.lng, lat: e.lngLat.lat },
        });
        haptic("light");
      }
      return;
    }
    if (layer === "marc-station-pins" || layer === "marc-station-hit") {
      openMapSelection({
        kind: "marc",
        value: String(feature.properties?.name ?? ""),
      });
      haptic("light");
      return;
    }
    if (layer === "transit-stop-hit") {
      const props = (feature.properties ?? {}) as { id?: string; name?: string };
      if (feature.geometry.type === "Point" && props.id != null) {
        // A stop is the one active map result; openMapSelection's
        // clearMapSelection wipes every competing peek before it opens.
        const [lng, lat] = feature.geometry.coordinates as [number, number];
        openMapSelection({
          kind: "transit",
          value: {
            id: String(props.id),
            name: String(props.name ?? "Bus stop"),
            lng,
            lat,
          },
        });
        haptic("light");
      }
      return;
    }
    const clusterSource = CLUSTER_HIT_SOURCES[layer];
    if (clusterSource && map) {
      const source = map.getSource<GeoJSONSource>(clusterSource);
      const clusterId = Number(feature.properties?.cluster_id);
      const count = Number(feature.properties?.point_count);
      if (!source?.getClusterLeaves || !Number.isInteger(clusterId) || !Number.isInteger(count) || count < 1) return;
      const request = ++clusterRequestRef.current;
      const clusterCoord =
        feature.geometry.type === "Point"
          ? (feature.geometry.coordinates as [number, number])
          : null;
      if (clusterCoord && source.getClusterExpansionZoom) {
        source.getClusterExpansionZoom(clusterId, (zoomErr, expansionZoom) => {
          if (zoomErr) return;
          const currentZoom = map.getZoom();
          const targetZoom = Math.min(
            16,
            Math.max(currentZoom + 1.5, Number.isFinite(expansionZoom) ? (expansionZoom as number) : currentZoom + 1.5),
          );
          cameraIntentRef.current = true;
          map.easeTo({
            center: clusterCoord,
            zoom: targetZoom,
            duration: mapCameraDuration("nudge"),
            essential: true,
          });
        });
      }
      source.getClusterLeaves(clusterId, count, 0, (error, leaves) => {
        if (request !== clusterRequestRef.current) return;
        const property = clusterSource === "curated-places" ? "slug" : "osm_id";
        const ids = [...new Set(leaves?.flatMap(({ properties }) => {
          const id = properties?.[property];
          return typeof id === "string" && id ? [id] : [];
        }))];
        if (error || !ids.length) {
          setGeoMsg("Could not open this cluster. Tap it again to retry.");
          return;
        }
        setGeoMsg(null);
        openMapSelection({ kind: "cluster", value: { source: clusterSource, ids } });
        haptic("light");
        track("map_cluster");
      });
      return;
    }

    if (layer === "curated-hit") {
      const props = feature.properties as Record<string, string>;
      const place = placesBySlug.get(props.slug);
      setSelectedSlug(props.slug);
      haptic("light");
      // Google-Maps-style: tap a pin → full card slides up from the bottom
      // (photo, rating, hours, directions, save) instead of a cramped popup.
      // Distance must be from the USER, never a fixed city point — show it
      // only when we actually have their location, else omit it (honest).
      if (place) {
        // A quick PEEK card rises from the bottom (photo, open state,
        // distance, Save + Directions) so the user can act without leaving
        // the map; "Open page" in the peek hands off to the full sheet.
        openMapSelection({ kind: "place", value: place });
        // Lift the tapped pin above the bottom card (Google/Apple pattern):
        // shift the camera up so the pin + its selected glow stay visible
        // instead of hiding under the card that just rose over them.
        const m = mapRef.current?.getMap();
        cameraIntentRef.current = true;
        m?.easeTo({
          center: [place.geom.lng, place.geom.lat],
          offset: [0, -120],
          duration: mapCameraDuration("nudge"),
          essential: true,
        });
      }
      track("map_pin", { category: place?.category ?? "unknown" });
      return;
    }

    if (layer === "aerial-icons") {
      const idx = Number(feature.properties?.idx);
      const photo = AERIAL_PHOTOS[idx];
      if (photo) {
        haptic("light");
        openMapSelection({ kind: "aerial", value: photo });
      }
      return;
    }

    if (layer === "cemetery-icons") {
      const id = String(feature.properties?.id ?? "");
      const cem = cemeteries.find((c) => c.id === id);
      if (cem) {
        haptic("light");
        openMapSelection({ kind: "cemetery", value: cem });
      }
      return;
    }

    if (layer === "osm-hit" || layer === "amenity-hit") {
      const value = rawSelectionFromFeature(feature);
      if (value) {
        haptic("light");
        openMapSelection({ kind: "raw", value });
      }
    }
  };

  // Lightweight hover preview: name (and category) of the pin under the
  // pointer, so the map is scannable without clicking every icon.
  const onHover = (e: MapMouseEvent) => {
    if (canHoverRef.current === null) {
      canHoverRef.current =
        typeof window !== "undefined" &&
        window.matchMedia?.("(hover: hover) and (pointer: fine)").matches === true;
    }
    if (!canHoverRef.current) return; // touch device: no hover preview while panning
    const f = e.features?.[0];
    if (!f?.layer?.id || f.geometry.type !== "Point") {
      setHover((current) => current ? null : current);
      return;
    }
    const props = (f.properties ?? {}) as Record<string, string | number>;
    const [lng, lat] = f.geometry.coordinates;
    let next: { lng: number; lat: number; label: string; sub?: string } | null = null;
    const clusterSource = CLUSTER_HIT_SOURCES[f.layer.id];
    if (clusterSource) {
      const count = Number(props.point_count);
      const noun = clusterSource === "amenities" ? "amenities" : "places";
      const family = clusterSource === "curated-places"
        ? dominantClusterFamilyLabel(props)
        : null;
      next = {
        lng,
        lat,
        label: Number.isFinite(count)
          ? `${count.toLocaleString("en-US")} mapped ${noun}`
          : `A cluster of ${noun}`,
        sub: family ? `Mostly ${family.toLocaleLowerCase()}` : undefined,
      };
    } else if (f.layer.id === "curated-hit") {
      const p = placesBySlug.get(String(props.slug));
      if (p) next = { lng, lat, label: p.name, sub: CATEGORY_BY_SLUG[p.category]?.name };
    } else {
      const name = String(props.name ?? "").trim();
      if (name) next = { lng, lat, label: name, sub: CATEGORY_BY_SLUG[String(props.category)]?.name ?? undefined };
    }
    setHover((h) =>
      h && next && h.label === next.label && h.lng === next.lng ? h : next,
    );
  };

  // OSM amenities are flaky (live Overpass; empty in the sandbox). The
  // curated amenities.json is always present, so the Amenities tray is
  // gated on EITHER source having points — that is the fix for "I
  // don't see the water fountains / things we just added".
  const amenityCount = osmPlaces.filter(isAmenity).length + amenities.length;
  const amenityGroupCounts = useMemo(() => {
    const categoryCounts = new globalThis.Map<string, number>();
    const add = (category: string) => {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
    };
    for (const amenity of amenities) add(AMENITY_KIND_TO_CAT[amenity.kind]);
    for (const place of [...osmPlaces, ...extraAmenities]) {
      if (isAmenity(place)) add(place.category_slug);
    }
    return Object.fromEntries(
      AMENITY_GROUPS.map((group) => [
        group.key,
        group.cats.reduce(
          (total, category) => total + (categoryCounts.get(category) ?? 0),
          0,
        ),
      ]),
    );
  }, [amenities, extraAmenities, osmPlaces]);

  // A valid group name is not the same as available map data. Old links and
  // partially mapped field-tool categories can otherwise leave a selected
  // layer with no marks. Wait for optional OSM enrichment, then keep only
  // groups that have at least one verified point and make the URL truthful.
  useEffect(() => {
    if (!mapLoaded || mapError || osmLoading || osmError || amenityGroups.size === 0) return;
    const unavailable = [...amenityGroups].filter(
      (key) => (amenityGroupCounts[key] ?? 0) === 0,
    );
    if (unavailable.length === 0) return;

    const next = new Set(
      [...amenityGroups].filter(
        (key) => (amenityGroupCounts[key] ?? 0) > 0,
      ),
    );
    setAmenityGroups(next);

    const url = new URL(window.location.href);
    if (next.size > 0) url.searchParams.set("amenity", [...next].join(","));
    else url.searchParams.delete("amenity");
    window.history.replaceState(window.history.state, "", url.toString());

    const labels = unavailable.map(
      (key) =>
        AMENITY_GROUPS.find((group) => group.key === key)?.label ?? key,
    );
    setGeoMsg(
      `No verified map points are available yet for ${labels.join(", ")}.`,
    );
  }, [amenityGroupCounts, amenityGroups, mapLoaded, mapError, osmError, osmLoading]);
  const communityReportCount = extraAmenities.filter((point) =>
    point.category_slug.startsWith("report-"),
  ).length;

  // On-map search remains Radius-first. Only when the canonical local index
  // has no answer does the map ask Search Box for a temporary county-bounded
  // location. Real walking times refine a stable local result set when the
  // user has explicitly shared a device fix; every paid enhancement fails
  // back to the immediate Radius answer.
  const router = useRouter();
  useEffect(() => {
    const term = q.trim();
    const requestId = ++searchRequestRef.current;
    // Selecting a temporary provider row is allowed to finish only for the
    // phrase that launched it. Abort and synchronously release an older claim
    // before this phrase can display a fresh, actionable result list.
    searchRetrieveAbortRef.current?.abort();
    searchRetrieveAbortRef.current = null;
    searchRetrieveInFlightRef.current = null;
    setSearchOpeningId(null);
    if (mapError) resetSearchBoxSession();
    const origin =
      userLoc ?? viewCenterRef.current ?? searchFallbackOriginRef.current;
    // A name-only suggestion cannot establish hours, a time window, or a
    // typed location constraint. Those answers wait for canonical search.
    const immediateMatches = mapQueryAllowsTemporaryFallback(term, resultScope) ? immediateMapPlaceResults(
      explicitSearchTown ? places.filter((place) => place.municipality === explicitSearchTown) : places,
      term,
      origin,
      MAP_SEARCH_RESULT_LIMIT,
    ) : [];
    // A result from the previous phrase must never remain tappable while this
    // phrase waits for its debounce or network response. Typing only updates
    // this suggestion list; the camera remains entirely still until the
    // person selects a result or presses Enter.
    setSearchMatchesQuery(term);
    setSearchMatches(immediateMatches);
    setSearchUnavailableQuery("");
    // A retry uses the same phrase, so the prior settled marker would otherwise
    // make the empty-state copy flash before the request begins.
    if (term.length >= 2) {
      setSearchSettledQuery(immediateMatches.length > 0 ? term : "");
    }
    if (term.length < 2) {
      setSearchSettledQuery(term);
      resetSearchBoxSession();
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const params = new URLSearchParams({ q: term, limit: String(MAP_SEARCH_RESULT_LIMIT), origin: "map" });
      params.set(SCOPE_PARAM, scopeToParam(resultScope));
      // An explicit town or county overrides any device origin on the API.
      // In Near me, only a still-fresh fix can stand in for the visitor.
      const deviceOrigin = () => deviceOriginForScope(explicitSearchScope ?? getScope(), userLoc && readCachedPosition());
      const rankingOrigin = resultScope === "nearme" ? deviceOrigin() : null;
      if (rankingOrigin) {
        params.set("lat", String(rankingOrigin.lat));
        params.set("lng", String(rankingOrigin.lng));
      }
      try {
        const response = await fetch(`/api/search?${params.toString()}`, {
          signal: ctrl.signal,
        });
        if (!response.ok) {
          throw new Error(`Radius search returned HTTP ${response.status}`);
        }
        const body = (await response.json()) as { results?: SearchResult[]; meta?: { liveEventsUnavailable?: boolean } };
        if (requestId !== searchRequestRef.current) return;
        if (!Array.isArray(body.results)) {
          throw new Error("Radius search returned an invalid response");
        }
        if (body.meta?.liveEventsUnavailable) setSearchUnavailableQuery(term);
        const rendererSafeResults = mapSearchResultsForRenderer(
          body.results,
          !mapError,
        );
        const local = reconcileMapSearchResults(
          immediateMatches,
          rendererSafeResults,
          term,
          MAP_SEARCH_RESULT_LIMIT,
          true,
        );

        setSearchMatches(local);
        if (local.length > 0) {
          setSearchSettledQuery(term);
          const routedCandidates = deviceOrigin() && !mapError
            ? local
                .filter(
                  (result) =>
                    result.type === "place" &&
                    typeof result.lng === "number" &&
                    typeof result.lat === "number",
                )
                .slice(0, 6)
            : [];
          if (routedCandidates.length < 2) return;

          try {
            // Let the local results paint first and avoid a Matrix request for
            // every intermediate keystroke during normal typing.
            await new Promise<void>((resolve) => {
              const delay = window.setTimeout(resolve, 250);
              ctrl.signal.addEventListener(
                "abort",
                () => {
                  window.clearTimeout(delay);
                  resolve();
                },
                { once: true },
              );
            });
            if (ctrl.signal.aborted || requestId !== searchRequestRef.current) return;

            const walkingOrigin = deviceOrigin();
            if (!walkingOrigin) return;
            const matrixResponse = await fetch("/api/travel-matrix", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: ctrl.signal,
              body: JSON.stringify({
                profile: "walking",
                origin: walkingOrigin,
                destinations: routedCandidates.map((result) => ({
                  lng: result.lng,
                  lat: result.lat,
                })),
              }),
            });
            const matrix = (matrixResponse.ok
              ? await matrixResponse.json()
              : null) as {
                ok?: boolean;
                legs?: Array<{ destinationIndex: number; minutes: number | null }>;
              } | null;
            if (
              !matrix?.ok ||
              !Array.isArray(matrix.legs) ||
              requestId !== searchRequestRef.current
            ) {
              return;
            }
            const minutesById = new globalThis.Map<string, number>();
            for (const leg of matrix.legs) {
              const result = routedCandidates[leg.destinationIndex];
              if (result && leg.minutes != null) {
                minutesById.set(result.id, leg.minutes);
              }
            }
            setSearchMatches(
              local.map((result) => ({
                ...result,
                travel_minutes: minutesById.get(result.id),
              })),
            );
          } catch {
            // Walking time is an optional refinement. A Matrix outage must
            // never erase the valid Radius results already on screen.
          }
          return;
        }

        if (!isBrowseMap || term.length < 3 || mapError || !mapQueryAllowsTemporaryFallback(term, resultScope)) {
          setSearchSettledQuery(term);
          return;
        }
        const now = Date.now();
        const sessionExpired =
          searchSessionStartedAtRef.current > 0 &&
          now - searchSessionStartedAtRef.current > 150_000;
        const sessionAtLimit = searchSessionSuggestCountRef.current >= 45;
        if (sessionExpired || sessionAtLimit) {
          resetSearchBoxSession();
        }
        const sessionAlreadyStarted = Boolean(searchSessionRef.current);
        const sessionToken = searchSessionRef.current ?? window.crypto.randomUUID();
        searchSessionRef.current = sessionToken;
        if (!sessionAlreadyStarted) searchSessionStartedAtRef.current = now;
        searchSessionSuggestCountRef.current += 1;
        const providerCenter = (explicitSearchScope ?? getScope()) === "county"
          ? { lng: FREDERICK[0], lat: FREDERICK[1] }
          : viewCenterRef.current ?? { lng: initialCenter[0], lat: initialCenter[1] };
        const fallbackResponse = await fetch("/api/map/search-fallback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            action: "suggest",
            q: term,
            sessionToken,
            proximity: { lng: roundCoord(providerCenter.lng), lat: roundCoord(providerCenter.lat) },
            limit: 4,
            ...(deviceOrigin() && searchRouteRef.current
              ? {
                  route: searchRouteRef.current,
                  routeGeometry: "polyline6",
                  timeDeviation: 8,
                }
              : {}),
          }),
        });
        const fallback = (fallbackResponse.ok
          ? await fallbackResponse.json()
          : null) as {
            ok?: boolean;
            reason?: string;
            retryable?: boolean;
            attribution?: string;
            sessionClosed?: boolean;
            suggestions?: Array<{
              mapboxId: string;
              name: string;
              fullAddress?: string;
              placeFormatted?: string;
              distanceMeters?: number;
              addedTimeMinutes?: number;
            }>;
          } | null;
        if (requestId !== searchRequestRef.current) return;
        if (!fallbackResponse.ok || !fallback) {
          throw new Error(
            `Backup map search returned HTTP ${fallbackResponse.status}`,
          );
        }
        if (!fallback.ok) {
          if (
            fallback.reason === "session-missing" ||
            fallback.reason === "session-expired" ||
            fallback.reason === "session-closed" ||
            fallback.reason === "session-limit-reached"
          ) {
            resetSearchBoxSession();
          }
          // A disabled optional Mapbox enhancement does not invalidate the
          // already-completed Radius search. A retryable upstream failure does:
          // never translate an outage into a confident zero-result claim.
          if (fallback.retryable) {
            throw new Error("Backup map search is temporarily unavailable");
          }
          setSearchSettledQuery(term);
          return;
        }
        if (!Array.isArray(fallback.suggestions)) {
          throw new Error("Backup map search returned an invalid response");
        }
        if (fallback.sessionClosed) resetSearchBoxSession();
        setSearchMatches(
          fallback.suggestions.map((suggestion) => ({
            type: "place",
            id: `mapbox:${suggestion.mapboxId}`,
            title: suggestion.name,
            subtitle: [
              suggestion.fullAddress ?? suggestion.placeFormatted,
              suggestion.addedTimeMinutes != null
                ? `Adds ${suggestion.addedTimeMinutes} min to the route`
                : "Temporary Mapbox result",
            ]
              .filter(Boolean)
              .join(" · "),
            href: "#",
            distance_m: suggestion.distanceMeters,
            temporary: true,
            provider: "Mapbox",
            mapbox_id: suggestion.mapboxId,
            attribution: fallback.attribution,
          })),
        );
        setSearchSettledQuery(term);
      } catch (error) {
        if (
          !ctrl.signal.aborted &&
          (error as { name?: string })?.name !== "AbortError" &&
          requestId === searchRequestRef.current
        ) {
          // A delayed enrichment failure must not erase the useful known-place
          // result that was already on screen.
          setSearchMatches(immediateMatches);
          setSearchUnavailableQuery(term);
          setSearchSettledQuery(term);
        }
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
      searchRetrieveAbortRef.current?.abort();
      searchRetrieveAbortRef.current = null;
      searchRetrieveInFlightRef.current = null;
    };
  }, [explicitSearchScope, explicitSearchTown, initialCenter, isBrowseMap, mapError, places, q, resetSearchBoxSession, resultScope, searchAttempt, userLoc]);

  const placesBySlug = useMemo(() => {
    // globalThis.Map: the bare `Map` is react-map-gl's component here.
    const m = new globalThis.Map<string, MapPinPlace>();
    for (const p of places) m.set(p.slug, p);
    return m;
  }, [places]);

  const pickSearch = async (r: SearchResult) => {
    haptic("light");
    exitRadiusScene();
    clearMapSelection();
    if (
      mapError &&
      mapSearchResultsForRenderer([r], false).length === 0
    ) {
      resetSearchBoxSession();
      setSearchMatches((current) =>
        mapSearchResultsForRenderer(current, false),
      );
      setSearchOpeningId(null);
      setGeoMsg(
        "That option needs the interactive map. Search for a place or event instead.",
      );
      return;
    }
    if (r.temporary && r.provider === "Mapbox") {
      const mapboxId = r.mapbox_id ?? r.id.replace(/^mapbox:/, "");
      const providerCenter = (explicitSearchScope ?? getScope()) === "county"
        ? { lng: FREDERICK[0], lat: FREDERICK[1] }
        : viewCenter ?? { lng: initialCenter[0], lat: initialCenter[1] };
      if (!mapboxId) {
        setSearchMatches((current) =>
          expireTemporaryMapboxSuggestions(current),
        );
        setSearchSettledQuery("");
        setSearchAttempt((current) => current + 1);
        setGeoMsg("That map result expired, so Radius refreshed the search.");
        return;
      }

      const presentTemporaryResult = (result: TemporaryMapboxResult) => {
        const { lng, lat } = result.coordinates;
        openMapSelection({
          kind: "spot",
          value: {
            lng,
            lat,
            label: result.name || r.title,
            temporary: true,
            attribution: result.attribution ?? r.attribution,
          },
        });
        cameraIntentRef.current = true;
        mapRef.current?.getMap().easeTo({
          center: [lng, lat],
          zoom: 15,
          offset: [0, -100],
          duration: mapCameraDuration("focus"),
          easing: CAM_EASE,
          essential: true,
        });
      };

      // Reopening a result is a local UI action. The short-lived, bounded
      // memory cache avoids a second retrieve while the provider UUID remains
      // permanently closed after its first successful selection.
      const cached = readTemporaryMapboxResult(
        searchRetrievedResultCacheRef.current,
        mapboxId,
      );
      if (cached) {
        presentTemporaryResult(cached);
        return;
      }

      const sessionToken = searchSessionRef.current;
      if (!sessionToken) {
        // The cache and one-use provider session expired together. Do not
        // leave a row that can only fail; preserve the person's phrase and
        // rerun the Radius-first search to obtain a fresh provider session.
        setSearchMatches((current) =>
          expireTemporaryMapboxSuggestions(current),
        );
        setSearchSettledQuery("");
        setSearchAttempt((current) => current + 1);
        setGeoMsg("That map result expired, so Radius refreshed the search.");
        return;
      }

      // React state alone cannot close the same-frame window between two fast
      // taps. Claim the retrieve synchronously so one one-use provider session
      // can never launch two competing row selections.
      const retrieveClaim = { mapboxId, sessionToken };
      const claim = claimTemporaryMapboxRetrieve(
        searchRetrieveInFlightRef.current,
        retrieveClaim,
      );
      if (!claim.accepted) {
        return;
      }
      const retrieveRequestId = searchRequestRef.current;
      const retrieveController = new AbortController();
      searchRetrieveInFlightRef.current = claim.claim;
      searchRetrieveAbortRef.current = retrieveController;
      // Retrieve is terminal at the server before the upstream call begins.
      // Detach this token immediately so typing a new phrase creates a new
      // session instead of suggesting against one that is closing.
      resetSearchBoxSession(sessionToken);
      setSearchOpeningId(r.id);
      let opened = false;
      try {
        const response = await fetch("/api/map/search-fallback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: retrieveController.signal,
          body: JSON.stringify({
            action: "retrieve",
            mapboxId,
            sessionToken,
            proximity: { lng: roundCoord(providerCenter.lng), lat: roundCoord(providerCenter.lat) },
          }),
        });
        const body = (response.ok ? await response.json() : null) as {
          ok?: boolean;
          reason?: string;
          attribution?: string;
          result?: {
            name: string;
            coordinates: { lng: number; lat: number };
          };
        } | null;
        const retrieveIsCurrent = temporaryMapboxRetrieveIsCurrent(
          searchRetrieveInFlightRef.current,
          retrieveClaim,
          searchRequestRef.current,
          retrieveRequestId,
        ) && searchRetrieveAbortRef.current === retrieveController &&
          !retrieveController.signal.aborted;
        if (!retrieveIsCurrent) return;
        if (!body?.ok || !body.result) {
          setGeoMsg(
            body?.reason === "outside-county"
              ? "That result falls outside Frederick County."
              : "That map result could not be opened. Try another search.",
          );
          return;
        }
        const retrieved: TemporaryMapboxResult = {
          name: body.result.name || r.title,
          coordinates: body.result.coordinates,
          attribution: body.attribution ?? r.attribution,
        };
        writeTemporaryMapboxResult(
          searchRetrievedResultCacheRef.current,
          mapboxId,
          retrieved,
        );
        opened = true;
        // The provider session is one-use. Keep only the retrieved row, which
        // is safe to reopen from the bounded tab-memory cache; remove its
        // now-expired siblings before they can look actionable again.
        setSearchMatches((current) =>
          settleTemporaryMapboxSuggestions(current, r.id, true),
        );
        presentTemporaryResult(retrieved);
      } catch (error) {
        const retrieveIsCurrent = temporaryMapboxRetrieveIsCurrent(
          searchRetrieveInFlightRef.current,
          retrieveClaim,
          searchRequestRef.current,
          retrieveRequestId,
        ) && searchRetrieveAbortRef.current === retrieveController &&
          !retrieveController.signal.aborted;
        if (
          retrieveIsCurrent &&
          (error as { name?: string })?.name !== "AbortError"
        ) {
          setGeoMsg("That map result could not be opened. Try another search.");
        }
      } finally {
        const retrieveIsCurrent = temporaryMapboxRetrieveIsCurrent(
          searchRetrieveInFlightRef.current,
          retrieveClaim,
          searchRequestRef.current,
          retrieveRequestId,
        ) && searchRetrieveAbortRef.current === retrieveController;
        if (!opened && retrieveIsCurrent) {
          // An ambiguous response can still mean the server closed the token.
          // Remove every result owned by that terminal session rather than
          // inviting a guaranteed second failure from an expired suggestion.
          setSearchMatches((current) =>
            settleTemporaryMapboxSuggestions(current, r.id, false),
          );
        }
        if (retrieveIsCurrent) {
          searchRetrieveAbortRef.current = null;
          searchRetrieveInFlightRef.current = null;
          setSearchOpeningId((current) => (current === r.id ? null : current));
        }
      }
      return;
    }
    // A layer result toggles the overlay in place — no navigation.
    const layer = r.id.startsWith("layer:") ? (r.id.slice(6) as OverlayKey) : null;
    if (layer) {
      if (!activeOverlays.includes(layer)) {
        writeActiveOverlays([...activeOverlays, layer]);
      }
      setMapQuery("");
      return;
    }
    // Resident-shaped search commands should act on this map immediately.
    // Routing /map -> /map for a layer URL can preserve the mounted AppMap,
    // which means one-time deep-link initializers never run again. Apply the
    // requested layer state here and mirror it into the URL so the result is
    // both instant and shareable.
    if (r.type === "action" && r.id.startsWith("action:map-")) {
      const target = new URL(r.href, window.location.origin);
      const sceneParam = target.searchParams.get("scene");
      const radiusModeRequested = target.searchParams.get("mode") === "radius";
      const amenityParam = target.searchParams.get("amenity");
      const showParam = target.searchParams.get("show");
      const requestedScene = parseRadiusSceneId(sceneParam);

      // Outcome searches such as "buses now" and "what changed" should
      // change this map immediately. Navigating from /map to /map does not
      // reliably remount the one-time deep-link initializer, so invoking the
      // shared scene controller here is both faster and more predictable.
      if (requestedScene) {
        setMapQuery("");
        activateRadiusScene(requestedScene);
        return;
      }

      // The travel-reach result is a map mode rather than a Radius scene. Let
      // the existing URL-backed mode subscriber do the work without ejecting
      // the reader or layering it on top of an old query.
      if (radiusModeRequested) {
        setMapQuery("");
        window.history.pushState(null, "", `${target.pathname}${target.search}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
        return;
      }

      if (amenityParam || showParam) {
        const requestedShow = new Set(
          (showParam ?? "")
            .split(",")
            .map((key) => key.trim())
            .filter(Boolean),
        );
        const roadsRequested = requestedShow.has("roads");

        // A search command is a new task, not another hidden toggle. Replace
        // the previous task-level amenity/live state so "trash can near me"
        // cannot quietly remain combined with a restroom or radar choice from
        // an earlier visit. Deliberate archival `layers` remain independent.
        if (amenityParam) {
          const validGroups = new Set(AMENITY_GROUPS.map((group) => group.key));
          const requested = amenityParam
            .split(",")
            .map((key) => key.trim())
            .filter((key) => validGroups.has(key));
          if (requested.length > 0) {
            setAmenityGroups(new Set(requested));
          }
        } else {
          setAmenityGroups(new Set());
        }

        setShowParking(requestedShow.has("parking"));
        setShowTransit(requestedShow.has("transit"));
        setShowRadar(requestedShow.has("radar"));
        setShowTraffic(requestedShow.has("traffic") || roadsRequested);
        setShowIncidents(requestedShow.has("incidents") || roadsRequested);
        setShowRotorcraft(requestedShow.has("air"));
        setShowCameras(requestedShow.has("cameras"));
        setShowTrails(requestedShow.has("trails"));
        setShowCivic(requestedShow.has("civic") || roadsRequested);

        // Commit one final URL through Next's native-history bridge. A
        // preceding query-only update can otherwise settle after this command
        // and put the old amenity back in the address bar even though the map
        // already shows the new layer.
        replaceMapUrl((params) => {
          params.delete("q");
          if (amenityParam) params.set("amenity", amenityParam);
          else params.delete("amenity");
          if (showParam) params.set("show", showParam);
          else params.delete("show");
        });
        if (/\bnear\s+me\b/i.test(q)) {
          if (userLoc) {
            cameraIntentRef.current = true;
            mapRef.current?.getMap().flyTo({
              center: [userLoc.lng, userLoc.lat],
              zoom: 15,
              duration: mapCameraDuration("journey"),
              curve: 1.2,
              easing: CAM_EASE,
              essential: true,
            });
          } else {
            goNearMe();
          }
        }
        setMapQuery("");
        return;
      }
    }
    // Selecting a place or event dismisses the search tray, but the query
    // remains part of the exact map state carried into its detail. Reassert it
    // only after handling in-place map commands, whose final URL deliberately
    // clears the query. Keep this presentation-only: starting a Next route
    // synchronization here can settle after the selection write and erase its
    // `place`/`event` parameter from the address bar.
    if (q.trim()) {
      replaceMapUrlSilently((params) => params.set("q", q.trim()));
    }
    // A place that's on this map focuses it; anything else (events,
    // towns, categories, places outside the loaded set) navigates.
    if (r.type === "place") {
      const p = placesBySlug.get(r.id.replace(/^place:/, ""));
      if (p) {
        const map = mapRef.current?.getMap();
        if (map) {
          cameraIntentRef.current = true;
          // A named search result is an explicit destination, not a gentle
          // browse nudge. Land close enough to identify the selected place.
          smoothFocus(map, [p.geom.lng, p.geom.lat], { minZoom: 15, maxStep: 6 });
        }
        openMapSelection({ kind: "place", value: p });
        return;
      }
    }

    // A mappable event is already part of this map's event pool. Keep the
    // reader in context, land on its venue, and open the same event popup a
    // pin tap would. If this result is outside the currently loaded event
    // window, the detail route remains the honest fallback below.
    if (r.type === "event") {
      const event = events.find((candidate) => candidate.slug === r.id.replace(/^event:/, ""));
      if (event) {
        const map = mapRef.current?.getMap();
        openMapSelection({ kind: "event", value: event });
        if (map) {
          cameraIntentRef.current = true;
          smoothFocus(map, [event.lng, event.lat], { minZoom: 14.5, maxStep: 6 });
        }
        return;
      }
    }

    // "Find … a town" should not eject someone to a town landing page. Move
    // the map there, persist the town lens in the shared scope, and keep the
    // current filters/layers intact. MapDock subscribes to setScope and owns
    // the full browse-map flight; a dock-less embed receives the same flight
    // directly here.
    if (r.type === "municipality") {
      const slug = r.id.replace(/^municipality:/, "");
      const town = MUNICIPALITIES.find((candidate) => candidate.slug === slug);
      if (town) {
        setMapQuery("");
        cameraIntentRef.current = true;

        try {
          replaceMapUrl((params) => params.set(SCOPE_PARAM, town.slug));
        } catch {
          // URL persistence is an enhancement; scope + camera still update.
        }
        setScope(`town:${town.slug}`);

        if (!dock) {
          mapRef.current?.getMap().flyTo({
            center: [town.centroid.lng, town.centroid.lat],
            zoom: 13.4,
            duration: mapCameraDuration("journey"),
            curve: 1.25,
            easing: CAM_EASE,
            essential: true,
          });
        }
        return;
      }
    }
    router.push(r.href);
  };

  const startMapTask = (id: MapTaskId | null) => {
    exitRadiusScene();
    clearMapSelection();
    setMapQuery("");
    setSubmittedQuery("");
    replaceMapUrl((params) => {
      applyMapTaskToParams(params, id);
      for (const key of ["place", "event", "result", MAP_SELECTION_TOKEN_PARAM]) params.delete(key);
    });
  };
  const submitMapSearch = (query: string) => {
    const term = query.trim().slice(0, 160);
    if (term.length < 2) return;
    const route = mapQueryRoute(term);
    if (route.kind === "task") { startMapTask(route.task); return; }
    if (route.kind === "intent") {
      exitRadiusScene();
      clearMapSelection();
      setMapQuery("");
      setSubmittedQuery("");
      searchFrameGestureRef.current = false;
      searchFramePendingRef.current = searchFrameRequest(intentFrameKey(route.intentKey, route.subKey));
      replaceMapUrl((params) => {
        applyMapIntentToParams(params, route.intentKey, route.subKey);
        for (const key of ["place", "event", "result", MAP_SELECTION_TOKEN_PARAM]) params.delete(key);
      });
      return;
    }
    const matches = searchMatchesQuery === term ? searchMatchesForSurface : [];
    if (!matches.some((match) => match.type === "place" || match.type === "event") && isMapCommandResult(matches[0])) {
      void pickSearch(matches[0]);
      return;
    }
    exitRadiusScene();
    clearMapSelection();
    setSubmittedQuery(term);
    searchFrameGestureRef.current = false;
    searchFramePendingRef.current = searchFrameRequest(`q:${term}`);
    replaceMapUrl((params) => {
      applyMapTaskToParams(params, null);
      for (const key of ["place", "event", "result", MAP_SELECTION_TOKEN_PARAM]) params.delete(key);
      params.set("q", term);
    });
  };

  // Near-me reach ring plus the browser's separate accuracy halo. The first
  // answers "what is within my Radius"; the second quietly shows how exact
  // the device fix really is so the center dot never overclaims precision.
  const ringGeoJson = useMemo(() => buildRingGeoJson(userLoc), [userLoc]);
  const clampedAccuracyM = clampLocationAccuracy(userAccuracyM);
  const accuracyGeoJson = useMemo(
    () => buildAccuracyGeoJson(userLoc, clampedAccuracyM),
    [clampedAccuracyM, userLoc],
  );
  const dotGeoJson = useMemo(() => buildDotGeoJson(userLoc), [userLoc]);

  // Directions: a direct connector from you to the selected place, with
  // real distance + drive estimate and a one-tap handoff to native maps.
  // Real walking minutes for the SELECTED place only (Mapbox Directions
  // via /api/walk-time — never fetched per pin). The chip renders the
  // straight-line estimate immediately and swaps the routed figure in
  // place when it lands: same slot, no spinner, no layout shift. The
  // tilde is the honesty marker — "~4 min walk" is the estimate, "5 min
  // walk" is the routed truth. Gated on a real geolocation fix plus
  // walkable range (shouldFetchWalkTime); reselecting aborts the
  // in-flight fetch, and the slug key drops any stale late response.
  const { realWalk, routedWalkActive, routeInfo } = useWalkRoute(userLoc, selectedPlace);
  const routeGeoJson = useMemo(
    () =>
      buildRouteGeoJson({
        userLoc,
        selectedPlace,
        routedWalkActive,
        routedCoordinates: realWalk?.coordinates,
      }),
    [realWalk, routedWalkActive, selectedPlace, userLoc],
  );
  useEffect(() => {
    searchRouteRef.current =
      routedWalkActive && realWalk?.coordinates
        ? encodePolyline(realWalk.coordinates, 6)
        : null;
  }, [realWalk, routedWalkActive]);

  // Mode-aware scoping for civic pins. Visitor mode keeps only
  // major closures (Closed / Detour / Crash / Down …) and hides 311
  // resident-reported issues entirely. Resident mode shows everything
  // ongoing. The scoping is applied even when showCivic is on, so the
  // user's "civic overlay" toggle never lights up visitor-irrelevant
  // 311 dots.
  const scopedCivic = useMemo(() => {
    if (!showCivic) return [] as typeof civic;
    return scopeClosures(civic, defaultsFor(mode).closureScope);
  }, [civic, showCivic, mode]);

  // Depends on scopedCivic directly (which itself folds in civic +
  // showCivic + mode). The previous deps array `[civic, showCivic]`
  // missed `mode`, so flipping Visitor↔Resident could leave the
  // GeoJSON pointing at the previous scoping until the next civic
  // update landed.
  const civicGeoJson = useMemo(() => buildCivicGeoJson(scopedCivic), [scopedCivic]);

  // The spot reader may summarize civic context even when its overlay is off,
  // but it must use the same visitor/resident privacy scope as the visible
  // pins. Keep the pin kind so a resident 311 report is never mislabeled as a
  // road closure.
  const spotCivic = useMemo(
    () => scopeClosures(civic, defaultsFor(mode).closureScope),
    [civic, mode],
  );
  const spotContext = useMemo(
    () =>
      spotSelection
        ? buildMapSpotContext(spotSelection, {
            places: places.map((place) => ({
              slug: place.slug,
              name: place.name,
              category: place.category,
              lng: place.geom.lng,
              lat: place.geom.lat,
            })),
            parking: parking.map((garage) => ({
              name: garage.name,
              available: garage.available,
              lng: garage.lng,
              lat: garage.lat,
            })),
            transit: transitStops.map((stop) => ({
              id: stop.id,
              name: stop.name,
              lng: stop.lng,
              lat: stop.lat,
            })),
            events: events.map((event) => ({
              slug: event.slug,
              title: event.title,
              startsAt: event.starts_at,
              lng: event.lng,
              lat: event.lat,
            })),
            roads: spotCivic.map((pin) => ({
              kind: pin.kind,
              label: pin.label,
              lng: pin.lng,
              lat: pin.lat,
            })),
          })
        : null,
    [events, parking, places, spotCivic, spotSelection, transitStops],
  );

  // Aerial photo GeoJSON — static manifest, built once in
  // mapGeoJsonSources.ts (stable identity, no memo needed).
  const aerialGeoJson = AERIAL_GEOJSON;


  // Historic cemeteries GeoJSON. `name` in properties powers the generic
  // hover preview; the click handler reads the full pin back by `id`.
  const cemeteryGeoJson = useMemo(() => buildCemeteryGeoJson(cemeteries), [cemeteries]);

  // (goNearMe lives in useMapLocation, called above.)

  // Reframe the whole county. Shared by the dock's Where control and the
  // map-surface reset FAB so "get me un-lost" is one tap from either place,
  // not buried three levels into Filters. cameraIntentRef stays false: this is
  // a return to the default frame, not a user pan the leash should preserve.
  const fitCounty = () => {
    initialPlaceCameraGestureRef.current = true;
    setResultScope("county");
    if (getScope() !== "county") setScope("county");
    if (isBrowseMap) {
      replaceMapUrl((params) => { params.delete(SCOPE_PARAM); params.delete(MAP_TASK_AREA_PARAM); });
    }
    cameraIntentRef.current = false;
    setShowResultsHere(false);
    manualViewportGestureRef.current = false;
    cameraControlGestureRef.current = false;
    // The control is the user's explicit return to overview. Hide it
    // immediately instead of leaving a seemingly broken button on-screen for
    // the duration of Mapbox's camera animation.
    setOffOverview(false);
    mapRef.current?.getMap().fitBounds(FREDERICK_COUNTY_BOUNDS, {
      padding: countyFitPadding(),
      duration: mapCameraDuration("reframe"),
      easing: CAM_EASE,
      essential: true,
    });
  };

  const roadSceneBounds = useMemo(
    () =>
      mergeSceneBounds(
        overlayCollectionBounds(
          roadWorkZones as unknown as GeoJSON.FeatureCollection,
        ),
        pointSceneBounds(
          liveIncidents.map((incident) => incident.coordinate),
        ),
        cameraFeatureBounds,
        roadClosureBounds,
      ),
    [cameraFeatureBounds, liveIncidents, roadClosureBounds, roadWorkZones],
  );
  const transitNetworkBounds = useMemo(
    () =>
      overlayCollectionBounds(
        transitLines as unknown as GeoJSON.FeatureCollection,
      ),
    [transitLines],
  );
  const visibleChangeBounds = useMemo(
    () => {
      const planning = overlayFeatureStates.planning;
      if (!planning || planning.status === "loading") {
        return overlayFeatureBounds.planning ?? null;
      }
      return mergeSceneBounds(
        overlayFeatureBounds.planning,
        overlayCollectionBounds(
          aerialGeoJson as unknown as GeoJSON.FeatureCollection,
        ),
      );
    },
    [aerialGeoJson, overlayFeatureBounds.planning, overlayFeatureStates.planning],
  );

  // Scene cameras wait briefly for the evidence they just turned on. The map
  // shows the county as an immediate fallback, then reframes once if buses or
  // County records arrive. It never keeps chasing a moving feed after that.
  useEffect(() => {
    const pending = sceneCameraPendingRef.current;
    const map = mapRef.current?.getMap();
    if (!pending || !mapLoaded || !map || pending.id !== activeSceneId) return;
    const scene = radiusScenes.find(
      (candidate) => candidate.definition.id === pending.id,
    );
    if (!scene) return;

    if (pending.id === "outside-now" && userLoc) {
      cameraIntentRef.current = true;
      fitNearbyRadius(map, userLoc);
      sceneCameraPendingRef.current = null;
      return;
    }

    const evidenceBounds =
      pending.id === "buses-now"
        ? liveBusSnapshot && liveBusSnapshot.status !== "loading"
          ? liveBusSnapshot.bounds ?? transitNetworkBounds
          : null
        : pending.id === "roads-now"
          ? roadSceneBounds
          : pending.id === "outside-now"
            ? overlayFeatureBounds.parks
            : pending.id === "what-changed"
              ? visibleChangeBounds
              : null;

    if (evidenceBounds) {
      cameraIntentRef.current = true;
      map.fitBounds(evidenceBounds, {
        padding: countyFitPadding(),
        maxZoom: scene.definition.camera.maxZoom,
        duration: mapCameraDuration("reframe"),
        easing: CAM_EASE,
        essential: true,
      });
      sceneCameraPendingRef.current = null;
      return;
    }

    if (!pending.fallbackApplied) {
      pending.fallbackApplied = true;
      map.fitBounds(FREDERICK_COUNTY_BOUNDS, {
        padding: countyFitPadding(),
        duration: mapCameraDuration("reframe"),
        easing: CAM_EASE,
        essential: true,
      });
    }

    const remaining = pending.expiresAt - Date.now();
    if (remaining <= 0) {
      sceneCameraPendingRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      if (sceneCameraPendingRef.current === pending) {
        sceneCameraPendingRef.current = null;
      }
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [
    activeSceneId,
    liveBusSnapshot,
    mapLoaded,
    overlayFeatureBounds.parks,
    overlayFeatureBounds.planning,
    radiusScenes,
    roadSceneBounds,
    sceneCameraRequest,
    transitNetworkBounds,
    userLoc,
    visibleChangeBounds,
  ]);

  // Per-event Frederick hour-of-day + day key, derived once from the events
  // prop (deterministic over fixed timestamps). The scrubber filters same-day
  // events to those live/soon at the chosen hour; other-day events stay put so
  // a weekend event isn't hidden while scrubbing today.
  const eventScrubTimes = useMemo(() => buildEventScrubTimes(events), [events]);
  const scrubTodayKey = easternDayKey(new Date());
  const placesBySlugForTasks = useMemo(() => new globalThis.Map(places.map((place) => [place.slug, place])), [places]);
  const submittedEventIds = isBrowseMap && submittedQuery.length >= 2 && submittedQuery === q.trim()
    ? new Set((searchMatchesQuery === submittedQuery ? searchMatchesForSurface : []).filter((result) => result.type === "event").map((result) => result.id.replace(/^event:/, "")))
    : null;
  const scopeEvents = isBrowseMap
    ? events.filter((event) => eventInMapScope(event, resultScope, userLoc, placesBySlugForTasks) && mapPointInTaskArea({ lng: event.lng, lat: event.lat }, committedTaskArea) && (submittedEventIds === null || submittedEventIds.has(event.slug)))
    : events;
  const visibleEvents =
    scrubHour == null
      ? scopeEvents
      : scopeEvents.filter((event) => {
          const t = eventScrubTimes[events.indexOf(event)];
          if (!t || t.dayKey !== scrubTodayKey) return true;
          return withinScrubWindow(t.startH, t.endH, scrubHour);
        });
  const eventsGeoJson = useMemo(() => buildEventsGeoJson(visibleEvents), [visibleEvents]);
  const inViewEvents = useMemo(
    () => visibleEvents.filter((event) => eventSlugsInView.has(event.slug)),
    [eventSlugsInView, visibleEvents],
  );

  const activeIntentForList = getIntentByKey(dock?.intentKey);
  const activeSubForList = activeIntentForList?.subIntents?.find((sub) => sub.key === dock?.subKey);
  const placeFilterLabel = activeSubForList?.label ?? activeIntentForList?.label ??
    (dock?.openNow ? "Confirmed open now" : dock?.dealsOn ? "Deals today" : null);
  const eventListLabel = dock?.musicTonight ? "Live music tonight" : dock?.timeModeExplicit
    ? `Events · ${TIME_WINDOW_LABEL[dock.timeMode]}` : null;
  const taskTile = activeMapTask({ clientTask, ...dock });
  const taskList = isBrowseMap ? buildMapTaskList({
    scope: resultScope,
    userLoc,
    area: committedTaskArea,
    now: new Date(discoveryClockMs),
    query: (submittedQuery === q.trim() || mapError) && q.trim().length >= 2 ? {
      text: q.trim(),
      results: searchMatchesQuery === q.trim() ? searchMatchesForSurface : [],
      pending: searchSettledQuery !== q.trim(),
      unavailable: searchUnavailableQuery === q.trim(),
    } : null,
    clientTask,
    placeFilterLabel,
    places: resultScopedPlaces,
    placesBySlug: placesBySlugForTasks,
    eventListLabel,
    events: visibleEvents,
    eventSourceState: !eventListLabel ? "ready" : !mapLayerSourceHealth?.events && onLayerDemand ? "pending"
      : mapLayerSourceHealth?.events?.status === "unavailable" ? "unavailable"
      : mapLayerSourceHealth?.events?.stale || mapLayerSourceHealth?.events?.status === "partial" ? "partial" : "ready",
  }) : null;
  const rankedPlaces = taskList?.rows.flatMap((row) => row.kind === "place" ? [row.place] : []) ?? null;
  const rankedEvents = taskList?.rows.flatMap((row) => row.kind === "event" ? [row.event] : []) ?? null;

  // After a submitted category or text search, frame its leading results once
  // (November 11, 2026 hierarchy audit: the map stayed at county zoom). A
  // dock chip toggle never sets a request, so filters still leave the camera.
  const searchFrameSettledKey = !isBrowseMap
    ? null
    : submittedQuery.length >= 2 && submittedQuery === q.trim()
      ? searchSettledQuery === submittedQuery ? `q:${submittedQuery}` : null
      : dock?.intentKey ? intentFrameKey(dock.intentKey, dock.subKey) : null;
  // The list's own ranking decides the frame, so leading events count ahead
  // of lower-ranked places within the frame's result limit.
  const searchFramePoints = searchFramePointsFromRows(taskList?.rows);
  useEffect(() => {
    if (!isBrowseMap || !mapLoaded || searchFrameArrivalCheckedRef.current) return;
    searchFrameArrivalCheckedRef.current = true;
    armSearchFrame(arrivalSearchFrameKey(window.location.search));
  }, [armSearchFrame, isBrowseMap, mapLoaded]);
  useSearchResultFraming({
    pendingRef: searchFramePendingRef,
    settledKey: searchFrameSettledKey,
    points: searchFramePoints,
    ready: isBrowseMap && mapLoaded && !mapError,
    getMap: () => mapRef.current?.getMap() ?? null,
    hasUserGestureSincePending: () => searchFrameGestureRef.current,
    hasOtherCameraOwner: () =>
      nearbyArrivalFitPending({
        autoFitNearbyScope,
        fitApplied: nearbyRouteCameraAppliedRef.current,
        search: window.location.search,
        storedScope: getScope(),
      }) ||
      activeSceneId !== null ||
      Boolean(sceneCameraPendingRef.current) ||
      Boolean(initialPlaceCameraPendingRef.current) ||
      Boolean(selectedSlug) ||
      Boolean(selectedEvent),
    markCameraIntent: () => { cameraIntentRef.current = true; },
  });

  // The finding engine reads only the entities already authorized for this
  // map payload. It joins them deterministically around the current viewport
  // (or the device fix when one is available) and suppresses thin one-fact
  // results, so Highlights never becomes a second generic directory.
  const discoveries = useMemo(
    () => viewBounds && viewCenter ? buildMapDiscoveries({
      places: inViewPlaces,
      events: inViewEvents,
      amenities,
      parking,
      transitStops,
      cemeteries,
      aerialPhotos: AERIAL_PHOTOS,
      origin: viewCenter,
      bounds: {
        west: viewBounds.w,
        east: viewBounds.e,
        south: viewBounds.s,
        north: viewBounds.n,
      },
      now: new Date(discoveryClockMs),
      limit: 6,
    }) : [],
    [amenities, cemeteries, discoveryClockMs, inViewEvents, inViewPlaces, parking, transitStops, viewBounds, viewCenter],
  );
  // A camera move caused by a finding can slightly change the ranked viewport
  // set. Keep the selected card in the swipe deck until the user closes it.
  const discoveryDeck = useMemo(
    () => selectedDiscovery && !discoveries.some((item) => item.id === selectedDiscovery.id)
      ? [selectedDiscovery, ...discoveries]
      : discoveries,
    [discoveries, selectedDiscovery],
  );
  const selectedDiscoveryIndex = selectedDiscovery
    ? discoveryDeck.findIndex((item) => item.id === selectedDiscovery.id)
    : -1;

  const showDiscovery = (discovery: MapDiscovery) => {
    openMapSelection({ kind: "discovery", value: discovery });
    const map = mapRef.current?.getMap();
    if (map) {
      cameraIntentRef.current = true;
      map.easeTo({
        center: discovery.center,
        zoom: Math.max(map.getZoom(), discovery.zoom),
        duration: mapCameraDuration("journey"),
        easing: CAM_EASE,
        essential: true,
      });
    }
  };

  const showDiscoveryAt = (index: number) => {
    if (discoveryDeck.length === 0) return;
    const normalized = (index + discoveryDeck.length) % discoveryDeck.length;
    showDiscovery(discoveryDeck[normalized]);
  };

  // One honest marker per venue cell. Every occurrence remains available in
  // the chronological drawer; the map no longer grows a radial flower of
  // overlapping 44px buttons when a venue hosts several events.
  const eventGroups = useMemo(() => groupMapEvents(visibleEvents), [visibleEvents]);

  // "Closes within the hour" — the dock's living count line. open_status
  // "closing-soon" is exactly the ≤60-minute window (getOpenStatus).
  const closingSoonCount = useMemo(
    () => inViewPlaces.filter((p) => p.open_status?.state === "closing-soon").length,
    [inViewPlaces],
  );

  // Season rows for the dock's Aerial nested strip (label + count per
  // season, from the manifest).
  const aerialSeasonItems = useMemo(
    () =>
      AERIAL_SEASONS.map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        count: s.key === "all" ? AERIAL_PHOTOS.length : (AERIAL_SEASON_COUNTS[s.key] ?? 0),
      })),
    [],
  );

  const orderedLiveIncidents = useMemo(
    () =>
      [...liveIncidents].sort(
        (a, b) =>
          Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt),
      ),
    [liveIncidents],
  );
  const recentIncidentCount = useMemo(
    () =>
      countRecentPublicReports(orderedLiveIncidents, discoveryClockMs),
    [discoveryClockMs, orderedLiveIncidents],
  );
  const latestIncidentSummary = useMemo(() => {
    const incident = orderedLiveIncidents[0];
    if (!incident) return null;
    const minutesAgo = Math.max(
      0,
      Math.round(
        (discoveryClockMs - Date.parse(incident.lastReportedAt)) / 60_000,
      ),
    );
    return {
      id: incident.id,
      kind: incident.kind,
      location: incident.location,
      sourceLabel:
        incident.status === "corroborated"
          ? "Frederick Scanner + MDOT CHART"
          : "Frederick Scanner",
      ageLabel:
        minutesAgo < 1
          ? "just now"
          : minutesAgo < 60
            ? `${minutesAgo} min ago`
            : `${Math.round(minutesAgo / 60)}h ago`,
    };
  }, [discoveryClockMs, orderedLiveIncidents]);
  const edgeOverlayState: MapEdgeOverlayState = {
    incidents: showIncidents,
    aviation: showRotorcraft,
    traffic: showTraffic,
    radar: showRadar,
    parking: showParking,
    transit: showTransit,
    trails: showTrails,
    cameras: showCameras,
    aerial: showAerial,
  };
  const toggleEdgeOverlay = (
    id: MapEdgeOverlayId,
    next: boolean,
  ) => {
    exitRadiusScene();
    wakeMapEdgeTools();
    haptic("light");
    track("map_edge_tool", { tool: id, on: next });
    switch (id) {
      case "incidents":
        setShowIncidents(next);
        break;
      case "aviation":
        setShowRotorcraft(next);
        break;
      case "traffic":
        setShowTraffic(next);
        break;
      case "radar":
        setShowRadar(next);
        break;
      case "parking":
        setShowParking(next);
        break;
      case "transit":
        setShowTransit(next);
        break;
      case "trails":
        setShowTrails(next);
        break;
      case "cameras":
        setShowCameras(next);
        break;
      case "aerial":
        setShowAerial(next);
        break;
    }
  };
  const focusIncidentFromEdge = (id: string) => {
    const incident = orderedLiveIncidents.find((item) => item.id === id);
    if (!incident) return;
    setShowIncidents(true);
    setFocusedIncidentId(id);
    cameraIntentRef.current = true;
    mapRef.current?.getMap().easeTo({
      center: [incident.coordinate.lng, incident.coordinate.lat],
      zoom: 14.5,
      duration: mapCameraDuration("journey"),
      easing: CAM_EASE,
      essential: true,
    });
  };

  const smartDefaultVisible = Boolean(
    dock &&
      mapLoaded &&
      smartDefault &&
      !smartNoteDismissed &&
      !hasExplicitLayerView &&
      !selectionOpen &&
      !dockPaneOpen &&
      !showResultsHere &&
      !q.trim(),
  );
  const mapInterfaceState = !dock
    ? undefined
    : mapError
      ? "error"
      : routeInfo
        ? "route"
        : selectionOpen
          ? "selection"
          : q.trim()
            ? "search"
            : dockPaneOpen
              ? "browse"
              : showResultsHere
                ? "reframe"
                : smartDefaultVisible
                  ? "guidance"
                  : "rest";

  const recoveryPlace = peekPlace?.slug === selectedSlug ? peekPlace : selectedPlace;
  const recoveryVenue = selectedEvent?.venue_place_slug ? placesBySlug.get(selectedEvent.venue_place_slug) : null;
  const recoveryArea: LocatorArea = {
    town: scopeTownSlug(resultScope),
    point: recoveryPlace?.geom
      ? { ...recoveryPlace.geom, label: recoveryPlace.name, kind: "Selected place" }
      : recoveryVenue?.geom
        ? { ...recoveryVenue.geom, label: recoveryVenue.name, kind: "Selected event" }
        : null,
  };

  const recoveryHeading = mapError && (
    <div className={`map-error-fallback-head ${recoveryLayout.heading}`}>
      <div>
        <h2
          id="map-error-title"
          className="font-sans text-base font-semibold"
          style={{ color: "var(--app-ink)" }}
        >
          Frederick County map
        </h2>
        <p
          className="mt-1 max-w-xl text-xs leading-relaxed"
          style={{ color: "var(--app-ink-3)" }}
        >
          Street map unavailable. Browse the county locator and results.
        </p>
        {(osmLoading || osmError) && (
          <p className="mt-1 text-xs" style={{ color: "var(--app-ink-2)" }} data-map-recovery-source-status>
            {osmLoading ? "Checking for additional OpenStreetMap locations…" : "Additional OpenStreetMap locations are unavailable."}
          </p>
        )}
      </div>
      <div className="map-error-fallback-actions">
        {MAP_RENDERER_CONFIGURED && !mapUnsupported && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="tap-44 inline-flex min-h-11 items-center rounded-[var(--app-radius-md)] border px-3.5 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--app-bg-sunken)]"
            style={{
              borderColor: "var(--app-border)",
              color: "var(--app-ink-2)",
            }}
          >
            Reload map
          </button>
        )}
        <Link
          href="/places"
          className="tap-44 inline-flex min-h-11 items-center rounded-[var(--app-radius-md)] border px-3.5 py-1.5 text-[13px] font-semibold transition-colors hover:bg-[var(--app-bg-sunken)]"
          style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink)" }}
        >
          All places
        </Link>
      </div>
    </div>
  );

  return (
    <div
      className={
        fullBleed
          ? `relative h-full w-full overflow-hidden${dock ? " dock-host" : ""}`
          : "relative overflow-hidden rounded-[var(--app-radius-lg)] border"
      }
      data-dock-pane={dock ? (dockPaneOpen ? "open" : "closed") : undefined}
      data-map-peek={dock && selectionOpen ? "open" : undefined}
      data-map-error={mapError || undefined}
      data-map-failure-kind={mapFailureKind ?? undefined}
      data-map-loaded={dock && mapLoaded ? "true" : undefined}
      data-map-location-accuracy={
        dock && userLoc && clampedAccuracyM ? clampedAccuracyM : undefined
      }
      data-map-place-marks={dock ? placeMarksHealth : undefined}
      data-map-amenity-marks={dock ? amenityMarksHealth : undefined}
      data-map-interface={mapInterfaceState}
      data-map-embedded={!dock ? "true" : undefined}
      data-map-scene={dock && activeSceneId ? activeSceneId : undefined}
      data-flood-context-count={dock ? floodContext.features.length : undefined}
      style={fullBleed ? undefined : { borderColor: "var(--app-border)", height }}
      onPointerDownCapture={(event) => {
        wakeMapEdgeTools();
        const target = event.target as Element;
        if (target.closest(".mapboxgl-canvas-container, .mapboxgl-ctrl")) {
          cameraIntentRef.current = true;
        }
        if (
          target.closest(
            ".mapboxgl-ctrl-zoom-in, .mapboxgl-ctrl-zoom-out, .mapboxgl-ctrl-compass",
          )
        ) {
          cameraControlGestureRef.current = true;
        }
        if (dockPaneOpen && target.closest(".mapboxgl-canvas-container")) {
          window.dispatchEvent(new Event("fr:map-gesture"));
        }
      }}
      onPointerMoveCapture={wakeMapEdgeTools}
      onFocusCapture={wakeMapEdgeTools}
      onKeyDownCapture={(event) => {
        wakeMapEdgeTools();
        const target = event.target as Element;
        if (
          target.closest(".mapboxgl-canvas") &&
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "=", "-"].includes(
            event.key,
          )
        ) {
          cameraControlGestureRef.current = true;
        }
      }}
      onWheelCapture={() => {
        cameraIntentRef.current = true;
        cameraControlGestureRef.current = true;
        wakeMapEdgeTools();
      }}
    >
      {/* ── The search bar. On /map browse it's FOLDED INTO the dock's top
          row (MapDock) so there is one instrument and one map-search; the
          floating bar renders only on dock-less embeds (SavedList's map),
          where it also keeps its locate icon. ── */}
      {!dock && showSearchControls && (
        <AppMapDeck
          q={q}
          setQ={setQ}
          searchMatches={searchMatchesForSurface}
          pickSearch={pickSearch}
          goNearMe={goNearMe}
          locating={locating}
          userLoc={userLoc}
        />
      )}

      {/* Living-map time scrubber. On /map browse it lives INSIDE the
          dock's When pane ("The day"); the floating card remains only
          for dock-less full-bleed maps so nothing regresses there. */}
      {fullBleed && !dock && events.length > 0 && (
        <TimeScrubber floating hour={scrubHour} onChange={setScrubHour} />
      )}

        {mapError && (amenityGroups.size > 0 && !q.trim() ? (
          <div className="map-error-fallback">
            <div className={`map-list ${recoveryLayout.list}`}>
              <AmenityFallbackList
                key={`${[...amenityGroups].join(",")}:${resultScope}`}
                groups={[...amenityGroups]}
                amenities={amenities}
                osmPlaces={osmPlaces}
                extraAmenities={extraAmenities}
                origin={userLoc}
                town={scopeTownSlug(resultScope)}
                sourceStatus={osmLoading ? "Checking for additional OpenStreetMap locations…" : osmError ? "Additional OpenStreetMap locations are unavailable." : undefined}
                onRetry={MAP_RENDERER_CONFIGURED && !mapUnsupported ? () => window.location.reload() : undefined}
              />
            </div>
          </div>
        ) : (
          <section
            className="map-error-fallback"
            aria-labelledby="map-error-title"
          >
            {!taskList && recoveryHeading}
            {taskList ? <div className={`map-list ${recoveryLayout.taskResults}`} role="region" aria-label="Available results without the map">
              {recoveryHeading}
              <CountyLocatorWorkspace area={recoveryArea} resultsFirst>
              <MapListPeek
                list={taskList}
                expanded
                collapsible={false}
                onExpandedChange={() => {}}
                userLoc={userLoc}
                selectedPlaceSlug={selectedSlug}
                showSearchFeedback={!dockSearchPanelVisible}
                mapReturnTo={typeof window === "undefined" ? null : normalizeMapReturnTo(`${window.location.pathname}${window.location.search}${window.location.hash}`)}
                onRetrySearch={() => {
                  if (taskList.unit === "event" && !q.trim()) onLayerDemand?.(["events"]);
                  else { setSearchUnavailableQuery(""); setSearchSettledQuery(""); setSearchAttempt((attempt) => attempt + 1); }
                }}
                onPickPlace={(place) => void pickSearch({ id: `place:${place.slug}`, type: "place", title: place.name, href: `/places/${place.slug}` } as SearchResult)}
                onPickEvent={(event) => void pickSearch({ id: `event:${event.slug}`, type: "event", title: event.title, href: `/events/${event.slug}` } as SearchResult)}
              />
              </CountyLocatorWorkspace>
            </div> : <MapList
              locatorArea={recoveryArea}
              places={rankedPlaces ?? mapFallbackResults(inViewPlaces, searchMatchesForSurface, q, explicitSearchTown, "place")}
              events={rankedEvents ?? mapFallbackResults(visibleEvents, searchMatchesForSurface, q, explicitSearchTown, "event")}
              userLoc={userLoc}
              sortOrigin={userLoc}
              failureMode
              showSearchFeedback={!dockSearchPanelVisible}
              searchState={q.trim().length < 2 ? "ready" : searchUnavailableQuery === q.trim() ? "unavailable" : searchSettledQuery !== q.trim() ? "pending" : "ready"}
              onRetrySearch={() => {
                setSearchUnavailableQuery(""); setSearchSettledQuery(""); setSearchAttempt((attempt) => attempt + 1);
              }}
              onPick={(place) => void pickSearch({ id: `place:${place.slug}`, type: "place", title: place.name, href: `/places/${place.slug}` } as SearchResult)}
              onPickEvent={(event) => void pickSearch({ id: `event:${event.slug}`, type: "event", title: event.title, href: `/events/${event.slug}` } as SearchResult)}
            />}
          </section>
        ))}
        {/* A geolocation denial or failure has to be visible where the user
            just tapped locate. On the dock surface it anchors above the locate
            FAB (bottom-right); dock-less embeds keep the centered toast. Before,
            it was gated to the no-dock case only, so on /map browse a denial
            was silent (it lived inside the collapsed Where pane). */}
        {geoMsg && (
          <div
            className={`z-[var(--z-map-control)] flex items-center gap-1 rounded-[var(--app-radius-md)] border bg-[var(--app-bg-elevated-solid)] py-1 pl-3 pr-1 text-[13px] font-medium leading-snug ${
              dock ? "map-geo-toast" : "absolute bottom-3 left-1/2 -translate-x-1/2"
            }`}
            style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink)" }}
          >
            <span role="status" aria-live="polite">{geoMsg}</span>
            <button
              type="button"
              className="tap-44 grid h-11 w-11 shrink-0 place-items-center rounded-[var(--app-radius-sm)] transition-colors hover:bg-[var(--app-bg-sunken)]"
              onClick={() => {
                setGeoMsg(null);
                setLocateMsg(null);
              }}
              // The chip shows a search or selection note ahead of a locate
              // failure, so the action names the message actually on screen.
              aria-label={mapNote ? "Dismiss map message" : "Dismiss location message"}
              style={{ color: "var(--app-ink-3)" }}
            >
              <X className="h-4 w-4" strokeWidth={2.3} aria-hidden />
            </button>
          </div>
        )}
        {/* The smart default explains itself in one sentence (map program
            phase 1). A suggestion may include a shareable one-tap lens rather
            than pretending the lens is a layer that was already switched on. */}
        {smartDefaultVisible && smartDefault && (
          <div
            className="map-smart-note"
            data-map-top-surface="guidance"
          >
            <span role="status" className="min-w-0 flex-1 text-pretty leading-snug">
              {smartDefault.reason}
            </span>
            {smartDefault.action && (
              "href" in smartDefault.action ? (
                <Link
                  href={smartDefault.action.href}
                  className="tap-44-y shrink-0 whitespace-nowrap rounded-[var(--app-radius-sm)] px-2 py-1 font-semibold"
                  style={{ color: "var(--app-cool-text)" }}
                >
                  {smartDefault.action.label}
                </Link>
              ) : (
                <button
                  type="button"
                  className="tap-44-y shrink-0 whitespace-nowrap rounded-[var(--app-radius-sm)] px-2 py-1 font-semibold"
                  style={{ color: "var(--app-cool-text)" }}
                  onClick={() => {
                    haptic("light");
                    setShowRadar(true);
                    setSmartNoteDismissed(true);
                    track("map_smart_default_action", { action: "radar" });
                  }}
                >
                  {smartDefault.action.label}
                </button>
              )
            )}
            <button
              type="button"
              className="tap-44 grid h-11 w-11 shrink-0 place-items-center rounded-[var(--app-radius-sm)] transition-colors hover:bg-[var(--app-bg-sunken)]"
              onClick={() => {
                setSmartNoteDismissed(true);
                // Saying no is a real choice: the seeded layers turn off and
                // persist off, exactly as if each toggle had been tapped.
                if (smartLayerSeeds.has("radar")) setShowRadar(false);
                if (smartLayerSeeds.has("parking")) setShowParking(false);
                if (smartLayerSeeds.has("civic")) setShowCivic(false);
                if (smartLayerSeeds.has("traffic")) setShowTraffic(false);
                if (smartLayerSeeds.has("incidents")) setShowIncidents(false);
              }}
              aria-label="Dismiss the suggested view"
              style={{ color: "var(--app-ink-3)" }}
            >
              <X className="h-4 w-4" strokeWidth={2.3} aria-hidden />
            </button>
          </div>
        )}
        {/* Transient OSM status only — loading + error. The old steady-state
            "{N} verified OSM places" chip was a permanent floating count with
            no tap target (pure top-left noise once everything had loaded), so
            on a healthy map nothing shows here now. */}
        {!mapError && (osmLoading || osmError) && (
          <div
            className={`absolute left-3 z-[var(--z-map-control)] inline-flex items-center gap-2 rounded-full border bg-[var(--app-bg-elevated-solid)] px-2.5 py-1 text-[11px] font-medium ${
              dock ? "top-[168px]" : "top-3"
            }`}
            style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink-2)" }}
            aria-live="polite"
          >
            {osmLoading ? (
              <>
                <span className="inline-block h-2 w-2 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: "var(--app-cool)" }} />
                Loading public places from OpenStreetMap…
              </>
            ) : (
              <>
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: "var(--app-warning)" }} />
                Couldn&apos;t reach OSM; showing curated only
              </>
            )}
          </div>
        )}
        {/* Directions chip — distance + drive estimate + native handoff */}
        {routeInfo && !dock && (
          <div
            className="map-route-chip-wrap absolute inset-x-0 z-[var(--z-map-control)] flex justify-center px-3"
            data-map-top-surface="route"
          >
            <a
              href={routeInfo.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => haptic("light")}
              // Capped so a long venue name can't stretch the chip into the
              // top-right zoom controls; the name itself truncates within it.
              className="map-top-action inline-flex max-w-[calc(100%-7rem)] items-center gap-2 px-3.5 text-[12px] font-semibold"
              style={{ borderColor: "var(--app-border)", background: "var(--app-bg-elevated-solid)", color: "var(--app-ink-2)" }}
            >
              <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-link)" }} aria-hidden />
              <span className="truncate">{routeInfo.name}</span>
              <span style={{ color: "var(--app-ink-3)" }}>
                {routeInfo.dist} · {routeInfo.eta}
              </span>
              <span style={{ color: "var(--app-link)" }}>Directions ↗</span>
            </a>
          </div>
        )}

        {/* Aerial time machine — scrub the drone archive by season. With a
            dock, the seasons nest under the Aerial photos overlay chip in
            the What pane; the floating strip serves dock-less maps only. */}
        {visibleAerial && !dock && (
          <div
            className="absolute bottom-[116px] left-1/2 z-[var(--z-map-control)] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-[var(--app-radius-md)] border px-1.5 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ borderColor: "var(--app-control-border)", background: "var(--app-bg-elevated-solid)" }}
            role="group"
            aria-label="Aerial photos by season"
          >
            {AERIAL_SEASONS.map((s) => {
              const on = aerialSeason === s.key;
              const count = s.key === "all" ? AERIAL_PHOTOS.length : (AERIAL_SEASON_COUNTS[s.key] ?? 0);
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => { setAerialSeason(s.key); haptic("light"); }}
                  aria-pressed={on}
                  className="tap-44-y inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold transition active:scale-[0.96]"
                  style={{
                    background: on ? s.key === "all" ? "var(--app-media-ink)" : s.color : "transparent",
                    color: on ? s.key === "spring" || s.key === "summer" ? "var(--app-media-ink)" : "var(--app-on-brand)" : "var(--app-ink-2)",
                  }}
                >
                  <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: on ? "currentColor" : s.color }} />
                  {s.label}
                  {on && <span className="tabular-nums font-medium" style={{ opacity: 0.85 }}>{count}</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Legend retired — the floating button competed with the map
            and never carried real signal. The category color band on
            each pin + the in-view drawer's place cards are the legend
            now. */}

        <p id="frederick-map-help" className="sr-only">
          Interactive map of Frederick County. Use arrow keys to pan and plus
          or minus to zoom when the map has focus. Open Filters to find
          nearby places, current events, travel details, or local conditions.
        </p>

        {mountRenderer && (
        <div className="h-full w-full" inert={mapFailureKind === "soft"} aria-hidden={mapFailureKind === "soft" || undefined}>
        <Map
          ref={attachMapRef}
          aria-label="Interactive map of Frederick County"
          aria-describedby="frederick-map-help"
          mapboxAccessToken={MAPBOX_TOKEN}
          initialViewState={
            urlCamera ?? (locationSeed.camera
              ? {
                  bounds: nearbyReachBounds(locationSeed.camera, RADIUS_M),
                  fitBoundsOptions: {
                    padding: initialCountyPadding,
                    maxZoom: 14.5,
                  },
                }
              : initialBounds
              ? {
                  bounds: initialBounds,
                  fitBoundsOptions: { padding: initialCountyPadding },
                }
              : {
                  longitude: effectiveCenter[0],
                  latitude: effectiveCenter[1],
                  zoom: initialZoom,
                })
          }
          mapStyle={MAPBOX_FIELD_GUIDE_STYLE}
          config={ambientConfig}
          style={{ width: "100%", height: "100%" }}
          attributionControl={false}
          logoPosition="bottom-left"
          // ── Mobile-smoothness flags ──
          // This is a flat 2D county map: rotation and pitch only ever
          // happen by accident on a two-finger pan, leaving the user
          // staring at a tilted, spun map they can't easily un-tilt.
          // Locking both keeps every gesture a clean pan/zoom.
          dragRotate={false}
          pitchWithRotate={false}
          touchPitch={false}
          // Give thumbs a little forgiveness without making neighboring pins
          // ambiguous. This changes hit testing only; marker artwork stays put.
          clickTolerance={8}
          // Leash the camera to the county (+ buffer) so flings don't
          // sail off into empty tiles the user then has to scroll back
          // from — and so the place set always has context on screen.
          // A 235px-high landscape phone needs a wider camera footprint than
          // any useful local pan leash permits. The fit bounds + 6.8 floor keep
          // the county visible there; portrait/desktop retain the browse leash.
          maxBounds={shortLandscapeViewport ? undefined : toFlatBounds(cameraMaxBounds)}
          minZoom={cameraMinZoom}
          maxZoom={FREDERICK_MAX_ZOOM}
          // Don't tear down + re-create the GL context when the map
          // unmounts (mode toggle, route change) — reusing it makes the
          // map snap back instantly instead of cold-booting the renderer.
          reuseMaps
          // Snappier label transitions on pan/zoom (default is 300ms).
          fadeDuration={120}
          interactiveLayerIds={[
            ...(!operationalLayerActive
              ? [
                  "osm-cluster-hit",
                  ...(curatedClusters ? ["curated-cluster-hit"] : []),
                  "osm-hit",
                  "curated-hit",
                ]
              : []),
            "amenity-cluster-hit",
            "amenity-hit",
            "aerial-icons",
            "cemetery-icons",
            "transit-stop-hit",
            "marc-station-pins",
            "marc-station-hit",
            "muni-label",
            "ov-land-value-fill",
            "ov-land-value-extrusion",
          ]}
          onMoveStart={(e) => {
            const isUserMove =
              Boolean((e as { originalEvent?: unknown }).originalEvent) ||
              cameraControlGestureRef.current;
            // Mapbox can emit dragstart just before movestart. Preserve that
            // positive user signal when movestart itself omits originalEvent.
            if (isUserMove) {
              initialPlaceCameraGestureRef.current = true;
              searchFrameGestureRef.current = true;
              manualViewportGestureRef.current = true;
            } else if (!manualViewportGestureRef.current) {
              setShowResultsHere(false);
            }
          }}
          onDragStart={() => {
            initialPlaceCameraGestureRef.current = true;
            searchFrameGestureRef.current = true;
            manualViewportGestureRef.current = true;
          }}
          onZoomStart={(e) => {
            if (
              Boolean((e as { originalEvent?: unknown }).originalEvent) ||
              cameraControlGestureRef.current
            ) {
              initialPlaceCameraGestureRef.current = true;
              searchFrameGestureRef.current = true;
              manualViewportGestureRef.current = true;
            }
          }}
          onClick={onClick}
          onLoad={(e) => {
            // A late callback must not revive a terminal renderer or mutate
            // its removed camera. Accepted loads clear only soft fallback.
            if (!markRendererLoaded()) return;
            // `touchPitch={false}` prevents two-finger tilting, but MapLibre's
            // combined pinch handler can still rotate unless it is disabled
            // directly. Pinch zoom remains available.
            e.target.touchZoomRotate.disableRotation();
            edgeToolsLastWakeRef.current = Number.NEGATIVE_INFINITY;
            wakeMapEdgeTools();
            // MapLibre's compact control begins expanded and normally waits
            // for a drag to minimize. Start with the small accessible info
            // button so legal copy never covers the mobile map HUD.
            collapseInitialMapAttribution(e.target.getContainer());
            // `reuseMaps` can retain the camera from a prior visit even when
            // this route has an explicit return/share camera. Restore it
            // before any settled move is allowed to rewrite `?c=`.
            if (urlCamera) {
              cameraUrlWriteReadyRef.current = false;
              const center = e.target.getCenter();
              const alreadyRestored =
                Math.abs(center.lng - urlCamera.longitude) < 0.00005 &&
                Math.abs(center.lat - urlCamera.latitude) < 0.00005 &&
                Math.abs(e.target.getZoom() - urlCamera.zoom) < 0.005;
              if (!alreadyRestored) {
                cameraIntentRef.current = true;
                e.target.jumpTo({
                  center: [urlCamera.longitude, urlCamera.latitude],
                  zoom: urlCamera.zoom,
                });
              } else {
                cameraUrlWriteReadyRef.current = true;
              }
            }
            installCategoryMarkers(e.target);
            applyMapboxFieldGuideConfig(e.target);
            installMapboxFieldGuideTerrain(e.target);
            // Frame browse mode in the county too, the same veil + drawn
            // border the radius map already wears, so the two modes feel
            // like one place and not two different maps.
            installCountySpotlight(e.target);
            markMapOnLoad();
            commitResultViewport(e.target);
            onMapInstance?.(e.target);
            // `load` means Mapbox has a renderable style. Waiting for a later
            // network-idle event kept the decorative loading cover over an
            // already usable map, especially on slow live feeds. Two paint
            // frames give the canvas time to appear, while onIdle remains a
            // fallback for browsers that throttle animation frames.
            window.requestAnimationFrame(() => {
              window.requestAnimationFrame(() => onVisualReady?.());
            });
            // A restored `?c=` camera can open already zoomed in without ever
            // firing moveend, so seed the reset FAB's visibility from the
            // initial frame too.
            setOffOverview(!isCountyOverview(e.target));
            if (
              !deepLinkAmenityAppliedRef.current &&
              initialAmenityGroups?.length &&
              initialBounds &&
              !urlCamera &&
              !recenterToKnownLocation &&
              amenityGeoJson.features.length > 0
            ) {
              deepLinkAmenityAppliedRef.current = true;
              const coordinates = amenityGeoJson.features.map(
                (feature) => feature.geometry.coordinates as [number, number],
              );
              const lngs = coordinates.map(([lng]) => lng);
              const lats = coordinates.map(([, lat]) => lat);
              cameraIntentRef.current = true;
              e.target.fitBounds(
                [
                  [Math.min(...lngs), Math.min(...lats)],
                  [Math.max(...lngs), Math.max(...lats)],
                ],
                {
                  padding: countyFitPadding(),
                  maxZoom: 14,
                  duration: 0,
                },
              );
            }
            if (!deepLinkPlaceAppliedRef.current && initialPlaceSlug) {
              deepLinkPlaceAppliedRef.current = true;
              const place = shouldApplyInitialMapSelection(
                "place", initialPlaceSlug, window.location.search,
                peekPlace?.slug === selectedSlug ? selectedSlug : null,
              ) ? places.find((candidate) => candidate.slug === initialPlaceSlug) : null;
              if (place) {
                openMapSelection(
                  { kind: "place", value: place },
                  { addHistory: false },
                );
                if (isBrowseMap) initialPlaceCameraPendingRef.current = place.slug;
              }
            }
            if (
              !deepLinkEventAppliedRef.current &&
              initialEventSlug &&
              !initialPlaceSlug
            ) {
              deepLinkEventAppliedRef.current = true;
              const event = shouldApplyInitialMapSelection(
                "event", initialEventSlug, window.location.search,
                selectedEvent?.slug ?? null,
              ) ? events.find(
                (candidate) => candidate.slug === initialEventSlug,
              ) : null;
              if (event) {
                openMapSelection(
                  { kind: "event", value: event },
                  { addHistory: false },
                );
                if (!urlCamera) {
                  cameraIntentRef.current = true;
                  smoothFocus(e.target, [event.lng, event.lat], {
                    minZoom: 14,
                    maxStep: 6,
                  });
                }
              }
            }
            // Do not normalize selection params until the initial deep link
            // above has had a chance to hydrate its card or event.
            setSelectionUrlReady(true);
          }}
          onIdle={(e) => {
            onVisualReady?.();
            if (!dock) return;
            if (places.length > 0 && placeMarksHealth !== "ready") {
              try {
                const markLayers = [
                  ...(curatedClusters ? ["curated-clusters"] : []),
                  "curated-dots",
                  "curated-icons",
                ].filter((layer) => Boolean(e.target.getLayer(layer)));
                const hasLayers =
                  Boolean(e.target.getLayer("curated-dots")) &&
                  Boolean(e.target.getLayer("curated-icons")) &&
                  (!curatedClusters || Boolean(e.target.getLayer("curated-clusters")));
                const visibleMarks = hasLayers
                  ? e.target.queryRenderedFeatures({
                      layers: markLayers,
                    }).length
                  : 0;
                setPlaceMarksHealth(
                  hasLayers && visibleMarks > 0 ? "ready" : "missing",
                );
              } catch {
                setPlaceMarksHealth("missing");
              }
            }
            if (
              amenityGroups.size > 0 &&
              amenityMarksHealth !== "ready"
            ) {
              try {
                const hasLayers =
                  Boolean(e.target.getLayer("amenity-clusters")) &&
                  Boolean(e.target.getLayer("amenity-icons"));
                const visibleMarks = hasLayers
                  ? e.target.queryRenderedFeatures({
                      layers: ["amenity-clusters", "amenity-icons"],
                    }).length
                  : 0;
                setAmenityMarksHealth(
                  hasLayers && visibleMarks > 0 ? "ready" : "missing",
                );
              } catch {
                setAmenityMarksHealth("missing");
              }
            }
          }}
          // Mapbox Standard may keep animating imported basemap content and
          // never become globally idle. Confirm Radius's own visible marks and
          // an active amenity layer on bounded render-frame probes too. A
          // successful empty query settles until the camera or source changes;
          // a transient style/source race gets a small, throttled retry window.
          onRender={(e) => {
            if (!dock) return;
            const readinessProbe = mapRenderReadinessProbeRef.current;
            const shouldProbePlaces =
              places.length > 0 &&
              placeMarksHealth !== "ready" &&
              !readinessProbe.places.settled;
            const shouldProbeAmenities =
              amenityGroups.size > 0 &&
              amenityMarksHealth !== "ready" &&
              !readinessProbe.amenities.settled;
            if (!shouldProbePlaces && !shouldProbeAmenities) {
              return;
            }
            const now = window.performance.now();
            if (
              now - readinessProbe.lastAttemptAt <
              MAP_RENDER_READINESS_PROBE_INTERVAL_MS
            ) {
              return;
            }
            readinessProbe.lastAttemptAt = now;

            if (shouldProbePlaces) {
              const placeProbe = readinessProbe.places;
              placeProbe.attempts += 1;
              try {
                const requiredLayers = [
                  ...(curatedClusters ? ["curated-clusters"] : []),
                  "curated-dots",
                  "curated-icons",
                ];
                const hasLayers = requiredLayers.every((layer) =>
                  Boolean(e.target.getLayer(layer)),
                );
                const sourceReady =
                  Boolean(e.target.getSource("curated-places")) &&
                  e.target.isSourceLoaded("curated-places");
                if (hasLayers && sourceReady) {
                  const visibleMarks = e.target.queryRenderedFeatures({
                    layers: requiredLayers,
                  }).length;
                  placeProbe.settled = true;
                  setPlaceMarksHealth(visibleMarks > 0 ? "ready" : "missing");
                } else if (
                  placeProbe.attempts >= MAP_RENDER_READINESS_MAX_ATTEMPTS
                ) {
                  placeProbe.settled = true;
                  setPlaceMarksHealth("missing");
                }
              } catch {
                if (placeProbe.attempts >= MAP_RENDER_READINESS_MAX_ATTEMPTS) {
                  placeProbe.settled = true;
                  setPlaceMarksHealth("missing");
                }
              }
            }

            if (shouldProbeAmenities) {
              const amenityProbe = readinessProbe.amenities;
              amenityProbe.attempts += 1;
              try {
                const requiredLayers = ["amenity-clusters", "amenity-icons"];
                const hasLayers = requiredLayers.every((layer) =>
                  Boolean(e.target.getLayer(layer)),
                );
                const sourceReady =
                  Boolean(e.target.getSource("amenities")) &&
                  e.target.isSourceLoaded("amenities");
                if (hasLayers && sourceReady) {
                  const visibleMarks = e.target.queryRenderedFeatures({
                    layers: requiredLayers,
                  }).length;
                  amenityProbe.settled = true;
                  setAmenityMarksHealth(
                    visibleMarks > 0 ? "ready" : "missing",
                  );
                } else if (
                  amenityProbe.attempts >= MAP_RENDER_READINESS_MAX_ATTEMPTS
                ) {
                  amenityProbe.settled = true;
                  setAmenityMarksHealth("missing");
                }
              } catch {
                if (
                  amenityProbe.attempts >= MAP_RENDER_READINESS_MAX_ATTEMPTS
                ) {
                  amenityProbe.settled = true;
                  setAmenityMarksHealth("missing");
                }
              }
            }
          }}
          onMoveEnd={(e) => {
            // A previously mark-empty camera is allowed one new bounded probe
            // at the settled destination. Already-ready health remains a
            // one-way success and skips the probe in onRender.
            resetMapRenderReadinessProbe();
            if (
              placeMarksHealth !== "ready" ||
              (amenityGroups.size > 0 && amenityMarksHealth !== "ready")
            ) {
              // A reduced-motion jump may not have another animated frame.
              // Request one ordinary paint so the reset probe can inspect the
              // settled camera without adding camera motion.
              e.target.triggerRepaint();
            }
            markMapIdleOnce();
            // The reset FAB only earns its place once zoom or pan has clipped
            // the county overview (see offOverview).
            setOffOverview(!isCountyOverview(e.target));
            const c = e.target.getCenter();
            if (urlCamera && !cameraUrlWriteReadyRef.current) {
              const restored =
                Math.abs(c.lng - urlCamera.longitude) < 0.00005 &&
                Math.abs(c.lat - urlCamera.latitude) < 0.00005 &&
                Math.abs(e.target.getZoom() - urlCamera.zoom) < 0.005;
              if (!restored) return;
              cameraUrlWriteReadyRef.current = true;
            }

            const viewport = readResultViewport(e.target);
            if (!viewport) return;
            syncCameraViewport(viewport);

            if (
              dock &&
              manualViewportGestureRef.current &&
              resultViewportChanged(committedResultViewportRef.current, viewport)
            ) {
              setShowResultsHere(true);
              manualViewportGestureRef.current = false;
              cameraControlGestureRef.current = false;
              return;
            }

            // Initial/restored cameras, Locate, Whole County, search picks, and
            // selected pins all commit immediately. A tiny finger wobble that
            // stayed inside the committed result area does the same.
            commitResultViewport(e.target, { writeUrl: true });
          }}
          onError={(e) => {
            const msg = String(e?.error?.message ?? "");
            reportRendererError(msg);
          }}
          onMouseMove={onHover}
          onMouseLeave={() => setHover(null)}
        >
          {/* Required map-data credits stay available behind a compact,
              accessible info button instead of sitting across the map. */}
          <AttributionControl compact position="bottom-right" />
          {spotSelection && (
            <Marker
              longitude={spotSelection.lng}
              latitude={spotSelection.lat}
              anchor="center"
            >
              <span
                aria-hidden
                className="block h-5 w-5 rounded-full border-[3px] border-white"
                style={{
                  background: "var(--app-cool)",
                  boxShadow: "0 2px 10px rgba(34, 28, 21, 0.28)",
                }}
              />
            </Marker>
          )}
          {/* Municipality labels use semantic zoom on the full county map:
              larger communities orient the broad view, mid-sized towns join
              next, and the smallest labels wait until town zoom. Compact and
              embedded maps keep the prior all-town behavior. */}
          <Source id="muni-labels" type="geojson" data={muniLabelsGeoJson}>
            <Layer
              id="muni-label"
              type="symbol"
              minzoom={7.25}
              maxzoom={13.5}
              layout={{
                "text-field": dock
                  ? [
                      "step",
                      ["zoom"],
                      ["case", ["==", ["get", "labelPriority"], 0], ["get", "name"], ""],
                      8.6,
                      ["case", ["<=", ["get", "labelPriority"], 1], ["get", "name"], ""],
                      10,
                      ["get", "name"],
                    ]
                  : ["get", "name"],
                "text-font": MAPBOX_LABEL_FONT_MEDIUM,
                "text-size": ["interpolate", ["linear"], ["zoom"], 7.25, 9.5, 10, 11, 13, 12],
                "text-letter-spacing": 0.08,
                "text-transform": "uppercase",
                "text-anchor": "center",
                "text-allow-overlap": false,
                "text-ignore-placement": false,
                "text-padding": dock ? 6 : 2,
                "symbol-sort-key": dock ? ["get", "labelPriority"] : 0,
              }}
              paint={{
                "text-color": "#7A7975",
                "text-halo-color": "#FAFAF7",
                "text-halo-width": 1.8,
              }}
            />
          </Source>

          {/* Animated weather radar — raster frames slotted BENEATH the
              muni labels via beforeId, so precipitation drapes the basemap
              but never covers a line, pin, or label. */}
          <WeatherRadar
            show={showRadar}
            beforeId="muni-label"
            onNewestFrame={setRadarFrameEpoch}
            onHealth={setRadarHealth}
          />
          {showRadar ? (
            <LightningDensity show beforeId="muni-label" />
          ) : null}

          {/* Eight-minute congestion context returns with the premium map.
              Official Maryland feeds remain the closure authority. */}
          <MapboxTraffic show={showTraffic} />

          {/* Static high-water areas and warning infrastructure are context,
              never a live flood claim. They share the Roads view and sit
              beneath current work-zone and incident geometry. */}
          {showTraffic ? <FloodContext show data={floodContext} gate={liveLayerGate} /> : null}

          {/* SnowCommand reports route operations, not moving plows or road
              safety. Current reports share the Roads view so winter context
              never adds another primary map control. */}
          {showTraffic ? <SnowRoutes show data={snowRoutes} gate={liveLayerGate} /> : null}

          {/* Official lane-level roadwork belongs to Traffic, not another
              switch. A wide transparent hit line makes the geometry easy to
              inspect on a phone without covering congestion or incident pins. */}
          {showTraffic ? <RoadWorkZones show data={roadWorkZones} gate={liveLayerGate} /> : null}

          {/* Maryland's official active-closure point and segment layers ride
              the same Roads control. They load only when Roads is visible;
              scheduled closures stay visibly distinct from current impacts. */}
          <OfficialRoadClosures
            show={showTraffic}
            gate={liveLayerGate}
            onHealth={setRoadClosureHealth}
            onBounds={setRoadClosureBounds}
          />

          {/* Live public scanner incidents — caution pins (crashes, wires
              down, fires) that self-refresh and age out. Empty until the
              FredScanner feed is configured; polls only while its toggle is on. */}
          <LiveIncidents
            show={showIncidents}
            probe={Boolean(dock)}
            onHealth={setIncidentHealth}
            onSnapshot={setLiveIncidents}
            focusIncidentId={focusedIncidentId}
            onFocusIncidentChange={setFocusedIncidentId}
            gate={liveLayerGate}
          />

          {/* Public helicopter activity. Trooper flights are county-level
              status only; possible FMH movement pulses the fixed heliport.
              Generic observations are deliberately coarse and delayed. */}
          <LiveRotorcraft
            show={showRotorcraft}
            probe={Boolean(dock)}
            onStatus={setRotorcraftStatus}
            gate={liveLayerGate}
          />

          {/* MDOT CHART traffic cameras — pinned where they are; tap to watch
              the live feed. Fetches once when the layer turns on. */}
          <TrafficCameras
            show={showCameras}
            onHealth={setCameraHealth}
            onBounds={setCameraFeatureBounds}
            gate={liveLayerGate}
          />

          {/* #3 toggleable line overlays — rendered BEFORE the point
              layers so pins sit on top. Empty (invisible) unless the
              user opts in; base map unchanged by default. */}
          <Source id="transit-lines" type="geojson" data={(visibleTransit ? transitLines : EMPTY_LINE_FC) as unknown as GeoJSON.FeatureCollection}>
            <Layer
              id="transit-line"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": "#285D73",
                "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 3, 17, 5],
                "line-opacity": 0.75,
              }}
            />
          </Source>
          {/* Bus stops + MARC stations (phase 3) — the other half of the
              Transit layer: where you actually catch the thing. Stops are
              zoom-gated dots (names at street zoom); MARC stations always
              draw when the layer is on, and tapping one shows the next
              scheduled trains. */}
          <Source
            id="transit-stops"
            type="geojson"
            data={{
              type: "FeatureCollection",
              features: visibleTransit
                ? transitStops.map((st) => ({
                    type: "Feature" as const,
                    geometry: { type: "Point" as const, coordinates: [st.lng, st.lat] },
                    properties: { id: st.id, name: st.name },
                  }))
                : [],
            }}
          >
            <Layer
              id="transit-stop-dots"
              type="circle"
              minzoom={12.5}
              paint={{
                "circle-radius": ["interpolate", ["linear"], ["zoom"], 12.5, 2, 16, 4.5],
                "circle-color": "#285D73",
                "circle-opacity": 0.85,
                "circle-stroke-width": 1,
                "circle-stroke-color": "#F4EEE2",
              }}
            />
            <Layer
              id="transit-stop-hit"
              type="circle"
              minzoom={12.5}
              paint={{
                "circle-radius": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  12.5, 9,
                  13, 12,
                  16, 18,
                ],
                "circle-color": "#285D73",
                "circle-opacity": 0,
              }}
            />
            <Layer
              id="transit-stop-names"
              type="symbol"
              minzoom={15}
              layout={{
                "text-field": ["get", "name"],
                "text-font": MAPBOX_LABEL_FONT_REGULAR,
                "text-size": 10,
                "text-offset": [0, 1.1],
                "text-anchor": "top",
                "text-optional": true,
              }}
              paint={{ "text-color": "#285D73", "text-halo-color": "#F4EEE2", "text-halo-width": 1 }}
            />
          </Source>
          <Source
            id="marc-stations"
            type="geojson"
            data={{
              type: "FeatureCollection",
              features: visibleTransit
                ? marcStations.map((st) => ({
                    type: "Feature" as const,
                    geometry: { type: "Point" as const, coordinates: [st.lng, st.lat] },
                    properties: { name: st.name },
                  }))
                : [],
            }}
          >
            <Layer
              id="marc-station-pins"
              type="circle"
              minzoom={activeSceneId === "buses-now" ? 10 : undefined}
              paint={{
                "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 14, 8],
                "circle-color": "#5A4FCF",
                "circle-stroke-width": 2,
                "circle-stroke-color": "#F4EEE2",
              }}
            />
            <Layer
              id="marc-station-hit"
              type="circle"
              minzoom={activeSceneId === "buses-now" ? 10 : undefined}
              paint={{
                "circle-radius": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  9, 14,
                  12, 18,
                  16, 22,
                ],
                "circle-color": "#5A4FCF",
                "circle-opacity": 0,
              }}
            />
            <Layer
              id="marc-station-names"
              type="symbol"
              minzoom={10}
              layout={{
                "text-field": ["concat", "MARC · ", ["get", "name"]],
                "text-font": MAPBOX_LABEL_FONT_MEDIUM,
                "text-size": 11,
                "text-offset": [0, 1.2],
                "text-anchor": "top",
                "text-optional": true,
              }}
              paint={{ "text-color": "#3F3894", "text-halo-color": "#F4EEE2", "text-halo-width": 1.2 }}
            />
          </Source>
          {/* Live vehicles and route lines are one honest Transit layer. The
              old always-on vehicles made the dock say "No layers" while buses
              were visibly moving on the map. */}
          <LiveBuses
            show={liveBusesVisible}
            preview={!visibleTransit}
            compactOverview={Boolean(dock)}
            overviewZoom={cameraZoom}
            showInlineStatus={!dock}
            onExpandOverview={(bounds) => {
              const map = mapRef.current?.getMap();
              if (!map) return;
              cameraIntentRef.current = true;
              map.fitBounds(bounds, {
                padding: countyFitPadding(),
                maxZoom: 13,
                duration: mapCameraDuration("reframe"),
                easing: CAM_EASE,
                essential: true,
              });
            }}
            onEnterTransitMode={() => activateRadiusScene("buses-now")}
            gate={liveLayerGate}
            onHealthChange={rememberLiveBusSnapshot}
          />
          {/* MARC trains ride the SAME Transit toggle — one honest layer.
              DOM markers sit above the canvas, so a train at Point of Rocks
              never hides beneath its marc-station pin. */}
          <LiveMarcTrains show={visibleTransit} gate={liveLayerGate} />
          <Source id="trail-lines" type="geojson" data={(showTrails ? trailLines : EMPTY_LINE_FC) as unknown as GeoJSON.FeatureCollection}>
            <Layer
              id="trail-line"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                // Color by surface so the network reads at a glance: green =
                // paved (bikes, strollers, wheelchairs), ochre = unpaved dirt
                // trail, muted when the county didn't record a surface.
                "line-color": [
                  "match",
                  ["get", "paved"],
                  "paved", "#315A43",
                  "unpaved", "#B4712A",
                  "#6E6552",
                ],
                "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 14, 2.8, 17, 4.5],
                "line-opacity": 0.8,
              }}
            />
          </Source>
          <Source id="scenic-routes-source" type="geojson" data={(showScenicRoutes ? scenicRoutes : EMPTY_LINE_FC) as unknown as GeoJSON.FeatureCollection}>
            <Layer
              id="scenic-routes-at"
              type="line"
              filter={["==", ["get", "name"], "Appalachian Trail"]}
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": "#eab308",
                "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 14, 4, 17, 6],
                "line-opacity": 0.8,
                "line-dasharray": [1, 2]
              }}
            />
            <Layer
              id="scenic-routes-national"
              type="line"
              filter={["==", ["get", "name"], "Historic National Road"]}
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": "#ef4444",
                "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 14, 4, 17, 6],
                "line-opacity": 0.8
              }}
            />
            <Layer
              id="scenic-routes-other"
              type="line"
              filter={["!", ["in", ["get", "name"], "Appalachian Trail", "Historic National Road"]]}
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": "#f97316",
                "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 14, 4, 17, 6],
                "line-opacity": 0.8,
                "line-dasharray": [3, 3]
              }}
            />
          </Source>
          {/* GIS overlays (6.3/6.4): parks, farmers markets, public art.
              Self-contained (lazy fetch, own Sources/Layers, own click
              popups) so this block stays out of the main render path. */}
          <MapOverlays
            active={activeOverlays}
            onFeatureState={rememberOverlayFeatureState}
            onFeatureBounds={rememberOverlayFeatureBounds}
            atlas3D={atlas3D}
            atlasHeight={atlasHeight}
          />
          <CityMobilityOverlay
            active={activeOverlays.includes("mobility")}
            onFeatureState={rememberOverlayFeatureState}
            onFeatureBounds={rememberOverlayFeatureBounds}
          />
          {/* County boundary — the quiet always-on county edge (6.1).
              Committed static GIS polygon, drawn as an outline UNDER the
              municipal lines and pins so the map reads as a county field
              guide. Colored in Forest (brand-2 #315A43, "deep county green")
              rather than warm ink-2 (#5A5348), which read as a muddy brown line
              at low opacity over the cream ground — an intentional green
              territorial edge, not an accidental brown one. GL can't read CSS
              vars, so the token value is inlined (documented paint exception). */}
          <Source
            id="county-boundary"
            type="geojson"
            data={countyBoundary as unknown as GeoJSON.FeatureCollection}
          >
            <Layer
              id="county-boundary-line"
              type="line"
              layout={{ "line-join": "round", "line-cap": "round" }}
              paint={{
                "line-color": "#315A43",
                "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 13, 2 ],
                "line-opacity": 0.45,
              }}
            />
          </Source>
          {/* Municipal boundaries — authoritative county GIS polygons,
              rendered as a quiet always-on outline so a user can see
              which town they are panning through (replacing the old
              centroid-label-only orientation). Drawn BELOW the place
              pins, low opacity, so it orients without competing. */}
          <Source
            id="municipal-boundaries"
            type="geojson"
            data={municipalBoundaries as unknown as GeoJSON.FeatureCollection}
          >
            <Layer
              id="municipal-boundary-line"
              type="line"
              layout={{ "line-join": "round" }}
              paint={{
                "line-color": "#5C5A50",
                "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 13, 1.4],
                "line-opacity": 0.22,
                "line-dasharray": [3, 2],
              }}
            />
            {/* Tap-a-town highlight: the tapped municipality's outline
                lights up in brand cool and fades in (opacity transition)
                as the civic sheet rises. Filtered to nothing when closed. */}
            <Layer
              id="municipal-boundary-highlight"
              type="line"
              layout={{ "line-join": "round", "line-cap": "round" }}
              filter={["==", ["get", "slug"], civicTown?.slug ?? "__none__"]}
              paint={{
                "line-color": "#285D73",
                "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2, 13, 3.5],
                "line-opacity": civicTown ? 0.9 : 0,
                "line-opacity-transition": { duration: aerialFade, delay: 0 },
              }}
            />
          </Source>

          {/* Tap-a-town civic sheet — "you're in {town}", the key contacts
              (town hall, trash, ...) and a link to the town guide. Resolved
              by point-in-polygon in onClick; honest when a town has no
              civic record yet. */}
          {civicTown && (!dock || !compactMapViewport) && (() => {
            const muni =
              MUNICIPALITIES.find((municipality) => municipality.slug === civicTown.slug) ??
              null;
            const rec = muni ? municipalCivicFor(muni.slug) : null;
            const contacts = rec ? civicContacts(rec).slice(0, 2) : [];
            const title = muni?.name ?? civicTown.name;
            return (
              <Popup
                longitude={civicTown.lng}
                latitude={civicTown.lat}
                offset={14}
                closeOnClick={false}
                onClose={dismissMapSelection}
                maxWidth="250px"
              >
                <div style={{ padding: "2px 2px 4px", minWidth: 198 }}>
                  <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--app-cool, #285D73)", margin: 0 }}>
                    You&rsquo;re in
                  </p>
                  <strong className="font-serif" style={{ display: "block", fontSize: 18, lineHeight: 1.15, color: "var(--app-ink, #221C15)", marginTop: 1 }}>
                    {title}
                  </strong>
                  {contacts.length > 0 ? (
                    <div style={{ marginTop: 7, display: "flex", flexDirection: "column", gap: 5 }}>
                      {contacts.map((c) => (
                        <div key={c.label} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, fontSize: 12 }}>
                          <span style={{ color: "var(--app-ink-2, #5A5348)" }}>{c.label}</span>
                          {c.phone ? (
                            <a href={`tel:${c.phone.replace(/[^0-9]/g, "")}`} style={{ color: "var(--app-cool, #285D73)", fontWeight: 600, whiteSpace: "nowrap" }}>{c.phone}</a>
                          ) : c.website ? (
                            <a href={c.website} target="_blank" rel="noopener noreferrer" style={{ color: "var(--app-cool, #285D73)", fontWeight: 600 }}>Visit ↗</a>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p style={{ marginTop: 6, fontSize: 12, color: "var(--app-ink-3, #5C5A50)" }}>
                      Civic details are not available for {title}.
                    </p>
                  )}
                  {muni && (
                    <Link href={`/m/${muni.slug}`} style={{ display: "inline-block", marginTop: 8, fontSize: 12, fontWeight: 600, color: "var(--app-brand, #B5462B)" }}>
                      {title} guide <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
                    </Link>
                  )}
                </div>
              </Popup>
            );
          })()}

          {/* OSM businesses use quieter clusters than curated places. */}
          <Source
            id="osm-businesses"
            type="geojson"
            data={filteredOsmGeoJson}
            cluster
            clusterRadius={64}
            clusterMaxZoom={15}
          >
            {/* Soft halo — gentle depth, barely-there. */}
            <Layer
              id="cluster-glow"
              type="circle"
              filter={["has", "point_count"]}
              paint={{
                "circle-color": "#285D73",
                "circle-opacity": operationalLayerActive
                  ? 0
                  : foregroundReferenceActive && dock
                    ? 0.025
                    : 0.14,
                "circle-blur": 1,
                "circle-radius": [
                  "interpolate", ["linear"], ["get", "point_count"],
                  2, 16, 50, 22, 300, 28,
                ],
              }}
            />
            {/* OSM stays visually secondary to the curated place layer. */}
            <Layer
              id="clusters"
              type="circle"
              filter={["has", "point_count"]}
              paint={{
                "circle-color": "#285D73",
                "circle-opacity": operationalLayerActive
                  ? 0
                  : foregroundReferenceActive && dock
                    ? 0.08
                    : 0.55,
                "circle-blur": 0.25,
                "circle-radius": [
                  "interpolate", ["linear"], ["get", "point_count"],
                  2, 8, 10, 11, 50, 14, 150, 17, 400, 20,
                ],
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 1,
                "circle-stroke-opacity": operationalLayerActive
                  ? 0
                  : foregroundReferenceActive && dock
                    ? 0.08
                    : 0.32,
              }}
            />
            <Layer
              id="cluster-counts"
              type="symbol"
              filter={["has", "point_count"]}
              layout={{
                "text-field": ["get", "point_count_abbreviated"],
                "text-size": [
                  "interpolate", ["linear"], ["get", "point_count"],
                  4, 9, 50, 11, 200, 12,
                ],
                "text-font": MAPBOX_LABEL_FONT_MEDIUM,
                "text-allow-overlap": true,
                "text-ignore-placement": true,
              }}
              paint={{
                "text-color": "#FFFFFF",
                "text-halo-color": "rgba(0,0,0,0.3)",
                "text-halo-width": 1.1,
                "text-halo-blur": 0.4,
                "text-opacity": operationalLayerActive
                  ? 0
                  : foregroundReferenceActive && dock
                    ? 0.05
                    : 1,
              }}
            />
            {/* Individual unclustered points — same icon language, smaller
                and a touch softer so curated places stay primary */}
            <Layer
              id="osm-icons"
              type="symbol"
              filter={["!", ["has", "point_count"]]}
              layout={{
                "icon-image": [
                  "coalesce",
                  ["image", ["concat", "cat-", ["get", "category"]]],
                  ["image", "cat-_default"],
                ],
                "icon-size": [
                  "interpolate", ["linear"], ["zoom"],
                  12, 0.22,
                  14, 0.3,
                  16, 0.42,
                  18, 0.54,
                ],
                // Collision declutter at every zoom (no step→true): OSM
                // is secondary, so let crowded pins hide and reveal as
                // you zoom — the "dynamic" behavior other maps have.
                "icon-allow-overlap": false,
                "icon-anchor": "center",
              }}
              paint={{
                "icon-opacity": operationalLayerActive
                  ? 0
                  : foregroundReferenceActive && dock
                    ? 0.08
                    : 0.8,
              }}
            />
            <Layer id="osm-cluster-hit" type="circle" filter={["has", "point_count"]} paint={{ "circle-opacity": 0, "circle-radius": 22 }} />
            <Layer id="osm-hit" type="circle" filter={["!", ["has", "point_count"]]} paint={{ "circle-opacity": 0, "circle-radius": 22 }} />
          </Source>

          {/*
           * Micro-amenities. Clustered so the layer scales: at the
           * county view a downtown amenity cluster reads as one dot,
           * unfolding into individual restroom/trash/bench icons as
           * the user zooms in. Previously gated to minzoom 12 with no
           * clustering, which made selected groups *invisible* at the
           * default county view — the most common bug report. It now starts at
           * county zoom with cluster aggregation, so an explicit amenity link
           * is visible immediately instead of looking empty.
           */}
          <Source
            id="amenities"
            type="geojson"
            data={amenityGeoJson}
            cluster
            clusterRadius={48}
            clusterMaxZoom={13}
          >
            {/* Cluster disc — cool civic tint, with a count label */}
            <Layer
              id="amenity-clusters"
              type="circle"
              minzoom={7}
              filter={["has", "point_count"]}
              paint={{
                "circle-color": BRAND.colors.brick,
                "circle-opacity": 0.94,
                "circle-blur": 0,
                "circle-radius": [
                  "interpolate", ["linear"], ["get", "point_count"],
                  2, 13, 20, 18, 100, 24,
                ],
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 2.4,
                "circle-stroke-opacity": 0.9,
              }}
            />
            <Layer
              id="amenity-cluster-counts"
              type="symbol"
              minzoom={7}
              filter={["has", "point_count"]}
              layout={{
                "text-field": ["get", "point_count_abbreviated"],
                "text-size": 10,
                "text-font": MAPBOX_LABEL_FONT_MEDIUM,
                "text-allow-overlap": true,
                "text-ignore-placement": true,
              }}
              paint={{
                "text-color": "#FFFFFF",
                "text-halo-color": "rgba(0,0,0,0.3)",
                "text-halo-width": 1,
              }}
            />
            <Layer
              id="amenity-icons"
              type="symbol"
              // Share the county-level cluster floor. A lone amenity must remain
              // visible wherever a cluster would be visible.
              minzoom={7}
              filter={["!", ["has", "point_count"]]}
              layout={{
                "icon-image": [
                  "coalesce",
                  ["image", ["concat", "cat-", ["get", "category"]]],
                  ["image", "cat-_default"],
                ],
                "icon-size": [
                  "interpolate", ["linear"], ["zoom"],
                  7, 0.34,
                  10, 0.38,
                  11, 0.4,
                  13, 0.46,
                  15, 0.56,
                  17, 0.68,
                ],
                // This is an explicit user-selected layer. Never let quiet base
                // labels win collision priority and make it appear empty.
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
                "icon-anchor": "center",
              }}
              paint={{ "icon-opacity": 0.94 }}
            />
            {/* Labels appear only when you're really close, so a dense
                cluster of stations stays readable. */}
            <Layer
              id="amenity-labels"
              type="symbol"
              minzoom={16.5}
              layout={{
                "text-field": ["get", "name"],
                "text-size": ["interpolate", ["linear"], ["zoom"], 16.5, 9, 18, 12],
                "text-font": MAPBOX_LABEL_FONT_REGULAR,
                "text-anchor": "top",
                "text-offset": [0, 1.05],
                "text-optional": true,
                "text-allow-overlap": false,
                "text-max-width": 8,
              }}
              paint={{
                "text-color": "#4A4A48",
                "text-halo-color": "#FAFAF7",
                "text-halo-width": 1.6,
              }}
            />
            <Layer id="amenity-cluster-hit" type="circle" minzoom={7} filter={["has", "point_count"]} paint={{ "circle-opacity": 0, "circle-radius": 22 }} />
            <Layer id="amenity-hit" type="circle" minzoom={7} filter={["!", ["has", "point_count"]]} paint={{ "circle-opacity": 0, "circle-radius": 22 }} />
          </Source>

          {/* Curated-place semantic zoom. The county dock and compact subject
              maps start with counted clusters, then resolve to quiet dots and
              collision-aware category icons. Other embeds stay unclustered. */}
          <Source
            id="curated-places"
            type="geojson"
            data={curatedGeoJson}
            promoteId="slug"
            cluster={curatedClusters}
            clusterRadius={curatedClusterRadius}
            clusterMaxZoom={curatedClusterMaxZoom}
            clusterProperties={
              curatedClusters ? CURATED_CLUSTER_PROPERTIES : undefined
            }
          >
            {curatedClusters && (
              <Layer
                id="curated-cluster-halo"
                type="circle"
                filter={["has", "point_count"]}
                paint={{
                  "circle-color": compactSubjectMap
                    ? BRAND.colors.functionalAmber
                    : CURATED_CLUSTER_COLOR,
                  "circle-radius": compactSubjectMap
                    ? [
                        "interpolate", ["linear"], ["zoom"],
                        7, ["interpolate", ["linear"], ["get", "point_count"], 2, 18, 12, 25],
                        11.25, ["interpolate", ["linear"], ["get", "point_count"], 2, 18, 12, 25],
                        12, ["interpolate", ["linear"], ["get", "point_count"], 2, 13.3, 12, 18.5],
                      ]
                    : [
                        "interpolate", ["linear"], ["zoom"],
                        7, ["interpolate", ["linear"], ["get", "point_count"], 2, 10, 4, 13, 25, 21, 100, 27],
                        14.25, ["interpolate", ["linear"], ["get", "point_count"], 2, 10, 4, 13, 25, 21, 100, 27],
                        15, ["interpolate", ["linear"], ["get", "point_count"], 2, 7, 4, 9.1, 25, 14.7, 100, 18.9],
                      ],
                  "circle-opacity": operationalLayerActive
                    ? 0
                    : foregroundReferenceActive && dock
                      ? 0.04
                      : 0.18,
                  "circle-blur": 0.55,
                  "circle-radius-transition": { duration: mapPaintDuration },
                  "circle-opacity-transition": { duration: mapPaintDuration },
                }}
              />
            )}
            {curatedClusters && (
              <Layer
                id="curated-cluster-contour"
                type="circle"
                filter={["has", "point_count"]}
                paint={{
                  "circle-color": "rgba(0,0,0,0)",
                  "circle-radius": compactSubjectMap
                    ? [
                        "interpolate", ["linear"], ["zoom"],
                        7, ["interpolate", ["linear"], ["get", "point_count"], 2, 15, 12, 21],
                        11.25, ["interpolate", ["linear"], ["get", "point_count"], 2, 15, 12, 21],
                        12, ["interpolate", ["linear"], ["get", "point_count"], 2, 11.6, 12, 16],
                      ]
                    : [
                        "interpolate", ["linear"], ["zoom"],
                        7, ["interpolate", ["linear"], ["get", "point_count"], 2, 10, 4, 12, 25, 18, 100, 23],
                        14.25, ["interpolate", ["linear"], ["get", "point_count"], 2, 10, 4, 12, 25, 18, 100, 23],
                        15, ["interpolate", ["linear"], ["get", "point_count"], 2, 7.8, 4, 9.1, 25, 13.2, 100, 16.6],
                      ],
                  "circle-stroke-color": compactSubjectMap
                    ? BRAND.colors.functionalAmber
                    : CURATED_CLUSTER_COLOR,
                  "circle-stroke-width": 1.1,
                  "circle-stroke-opacity": operationalLayerActive
                    ? 0
                    : foregroundReferenceActive && dock
                      ? 0.04
                      : 0.34,
                  "circle-radius-transition": { duration: mapPaintDuration },
                  "circle-stroke-opacity-transition": { duration: mapPaintDuration },
                }}
              />
            )}
            {curatedClusters && (
              <Layer
                id="curated-clusters"
                type="circle"
                filter={["has", "point_count"]}
                paint={{
                  "circle-color": compactSubjectMap
                    ? BRAND.colors.functionalAmber
                    : CURATED_CLUSTER_COLOR,
                  "circle-radius": compactSubjectMap
                    ? [
                        "interpolate", ["linear"], ["zoom"],
                        7, ["interpolate", ["linear"], ["get", "point_count"], 2, 12, 12, 18],
                        11.25, ["interpolate", ["linear"], ["get", "point_count"], 2, 12, 12, 18],
                        12, ["interpolate", ["linear"], ["get", "point_count"], 2, 8.6, 12, 13],
                      ]
                    : [
                        "interpolate", ["linear"], ["zoom"],
                        7, ["interpolate", ["linear"], ["get", "point_count"], 2, 11, 4, 13, 25, 16, 100, 22],
                        14.25, ["interpolate", ["linear"], ["get", "point_count"], 2, 11, 4, 13, 25, 16, 100, 22],
                        15, ["interpolate", ["linear"], ["get", "point_count"], 2, 4.8, 4, 6.1, 25, 10.2, 100, 13.6],
                      ],
                  "circle-opacity": operationalLayerActive
                    ? 0
                    : foregroundReferenceActive && dock
                      ? 0.12
                      : 0.92,
                  "circle-stroke-color": compactSubjectMap
                    ? "#FAF3E2"
                    : "#F7F2E8",
                  "circle-stroke-width": compactSubjectMap ? 2 : 1.6,
                  "circle-stroke-opacity": operationalLayerActive
                    ? 0
                    : foregroundReferenceActive && dock
                      ? 0.12
                      : 1,
                  "circle-radius-transition": { duration: mapPaintDuration },
                  "circle-opacity-transition": { duration: mapPaintDuration },
                  "circle-stroke-opacity-transition": { duration: mapPaintDuration },
                }}
              />
            )}
            {curatedClusters && (
              <Layer
                id="curated-cluster-counts"
                type="symbol"
                filter={["has", "point_count"]}
                layout={{
                  "text-field": compactSubjectMap
                    ? ["get", "point_count_abbreviated"]
                    : [
                        "step",
                        ["zoom"],
                        ["get", "point_count_abbreviated"],
                        10.5,
                        [
                          "case",
                          ["all", [">=", ["get", "point_count"], 8], ["<=", ["get", "point_count"], 40]],
                          [
                            "concat",
                            ["get", "point_count_abbreviated"],
                            "\n",
                            CURATED_CLUSTER_LABEL,
                          ],
                          ["get", "point_count_abbreviated"],
                        ],
                      ],
                  "text-size": compactSubjectMap
                    ? 11
                    : [
                        "interpolate",
                        ["linear"],
                        ["zoom"],
                        7,
                        11,
                        10.49,
                        11,
                        10.5,
                        8.5,
                        14.5,
                        8.5,
                      ],
                  "text-line-height": compactSubjectMap ? 1.2 : 0.92,
                  "text-font": MAPBOX_LABEL_FONT_MEDIUM,
                  "text-allow-overlap": true,
                  "text-ignore-placement": true,
                }}
                paint={{
                  "text-color": compactSubjectMap ? "#2B2117" : "#FFFDF7",
                  "text-halo-color": compactSubjectMap
                    ? "rgba(250,243,226,0.28)"
                    : "rgba(24,48,49,0.2)",
                  "text-halo-width": compactSubjectMap ? 0.7 : 0.6,
                  "text-opacity": compactSubjectMap
                    ? [
                        "interpolate", ["linear"], ["zoom"],
                        7, operationalLayerActive ? 0 : foregroundReferenceActive && dock ? 0.12 : 1,
                        11.25, operationalLayerActive ? 0 : foregroundReferenceActive && dock ? 0.12 : 1,
                        12, operationalLayerActive ? 0 : foregroundReferenceActive && dock ? 0.02 : 0.18,
                      ]
                    : [
                        "interpolate", ["linear"], ["zoom"],
                        7, operationalLayerActive ? 0 : foregroundReferenceActive && dock ? 0.12 : 1,
                        14.25, operationalLayerActive ? 0 : foregroundReferenceActive && dock ? 0.12 : 1,
                        15, operationalLayerActive ? 0 : foregroundReferenceActive && dock ? 0.02 : 0.18,
                      ],
                  "text-opacity-transition": { duration: mapPaintDuration },
                }}
              />
            )}
            {/* A named search should land on an unmistakable point. This ring
                is reserved for the small search result set, not broad place
                filters, so it adds orientation without covering the street. */}
            <Layer
              id="curated-search-halo"
              type="circle"
              minzoom={12.5}
              filter={[
                "all",
                ["!", ["has", "point_count"]],
                ["==", ["get", "searchMatch"], true],
              ]}
              paint={{
                "circle-radius": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  12.5,
                  8,
                  15.5,
                  13,
                  18,
                  17,
                ],
                "circle-color": BRAND.colors.brick,
                "circle-opacity": 0.12,
                "circle-stroke-color": BRAND.colors.brick,
                "circle-stroke-width": 2,
                "circle-stroke-opacity": 0.92,
              }}
            />
            {/* Last call — a soft amber halo under places open now but
                closing within the hour. Calm by design (a warm glow, no
                countdown, no pulse): a glance catches what's about to
                close without the map ever shouting. */}
            <Layer
              id="curated-lastcall"
              type="circle"
              minzoom={15.8}
              filter={["all", ["!", ["has", "point_count"]], ["==", ["get", "closing"], true]]}
              paint={{
                "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 9, 15, 15, 18, 20],
                "circle-color": BRAND.colors.functionalAmber,
                "circle-opacity":
                  foregroundReferenceActive && dock ? 0.03 : 0.26,
                "circle-blur": 0.55,
              }}
            />
            {/* Dot → puck density transition. Once a cluster resolves, each
                place becomes a small category-colored dot before full pucks
                appear at street zoom. Unclustered embeds keep this same visual
                ladder without the counted overview tier. */}
            <Layer
              id="curated-dots"
              type="circle"
              filter={["!", ["has", "point_count"]]}
              paint={{
                "circle-color": compactSubjectMap
                  ? ["get", "color"]
                  : "#536A68",
                "circle-radius": compactSubjectMap
                  ? ["interpolate", ["linear"], ["zoom"], 7.5, 4, 12, 5.5, 16, 7]
                  : [
                      "interpolate", ["linear"], ["zoom"],
                      8.5, ["*", 4.5, ["case", ["==", ["get", "emph"], true], 1.6, ["==", ["get", "dimmed"], true], 0.7, 1]],
                      11, ["*", 3.5, ["case", ["==", ["get", "emph"], true], 1.6, ["==", ["get", "dimmed"], true], 0.7, 1]],
                      13.5, ["*", 2.8, ["case", ["==", ["get", "emph"], true], 1.6, ["==", ["get", "dimmed"], true], 0.7, 1]],
                      15.2, ["*", 3.5, ["case", ["==", ["get", "emph"], true], 1.6, ["==", ["get", "dimmed"], true], 0.7, 1]],
                      17, ["*", 4.1, ["case", ["==", ["get", "emph"], true], 1.6, ["==", ["get", "dimmed"], true], 0.7, 1]],
                    ],
                "circle-stroke-color": "#FAF3E2",
                // The cream collar: a slightly heavier stroke separates live
                // dots from the basemap the way a sticker edge does. Dimmed
                // (closed-at-this-hour) dots lose the collar so open places
                // read as the brighter tier at a squint.
                "circle-stroke-width": compactSubjectMap
                  ? 1.6
                  : ["case", ["==", ["get", "dimmed"], true], 0.6, 1.4],
                "circle-opacity": operationalLayerActive
                  ? 0
                  : selectedSlug && dock
                  ? 0.2
                  : foregroundReferenceActive && dock
                  ? 0.1
                  : compactSubjectMap
                  ? 0.96
                  : [
                      "case",
                      ["==", ["get", "dimmed"], true], 0.18,
                      ["==", ["get", "emph"], true], 0.96,
                      0.78,
                    ],
                "circle-stroke-opacity": operationalLayerActive
                  ? 0
                  : compactSubjectMap
                    ? 0.95
                    : 0.72,
                "circle-radius-transition": { duration: mapPaintDuration },
                "circle-opacity-transition": { duration: mapPaintDuration },
              }}
            />
            {/* A deliberate search/category/amenity task can reveal its
                strongest matches before street zoom. Collision stays on, so
                even this emphasis layer cannot recreate the old icon pile. */}
            {mapLoaded && <Layer
              id="curated-active-icons"
              type="symbol"
              minzoom={compactSubjectMap ? 9.5 : 11}
              filter={["all", ["!", ["has", "point_count"]], ["==", ["get", "emph"], true]]}
              layout={{
                "icon-image": [
                  "coalesce",
                  ["image", ["concat", "cat-", ["get", "category"]]],
                  ["image", "cat-_default"],
                ],
                "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.42, 14, 0.62, 17, 0.82],
                "icon-allow-overlap": false,
                "icon-ignore-placement": false,
                "icon-padding": 3,
                "symbol-sort-key": ["get", "pri"],
              }}
              paint={{
                "icon-opacity": operationalLayerActive
                  ? 0
                  : selectedSlug && dock
                  ? 0.2
                  : foregroundReferenceActive && dock
                    ? 0.12
                    : 1,
                "icon-opacity-transition": { duration: mapPaintDuration },
              }}
            />}
            {mapLoaded && <Layer
              id="curated-icons"
              type="symbol"
              filter={["all", ["!", ["has", "point_count"]], ["!=", ["get", "emph"], true]]}
              minzoom={15.8}
              layout={{
                "icon-image": [
                  "coalesce",
                  ["image", ["concat", "cat-", ["get", "category"]]],
                  ["image", "cat-_default"],
                ],
                // Pin scale by zoom. Tuned smaller across the entire
                // range after audit feedback that pins were eating the
                // map at every zoom level. The county view floor drops
                // to 0.26 (was 0.36 → 0.5 was too big at z9–10), and
                // even at street zoom we cap at ~0.95 instead of 1.1
                // so the user sees more before clutter kicks in.
                // A filter-contrast multiplier rides ON TOP of the zoom
                // curve (the stops themselves are unchanged): a match
                // grows to 1.22×, a non-match shrinks to 0.72×, and a
                // pin on the clean/unfiltered map stays at 1×. Paired
                // with the icon-opacity fade below, matches dominate.
                "icon-size": [
                  "interpolate", ["linear"], ["zoom"],
                  14, ["*", 0.58, ["case", ["==", ["get", "dimmed"], true], 0.72, 1]],
                  16, ["*", 0.75, ["case", ["==", ["get", "dimmed"], true], 0.72, 1]],
                  18, ["*", 0.9, ["case", ["==", ["get", "dimmed"], true], 0.72, 1]],
                  19, ["*", 0.96, ["case", ["==", ["get", "dimmed"], true], 0.72, 1]],
                ],
                // Every place remains visible as a dot. Full category pucks
                // are the close-reading tier and respect collision so streets
                // and names remain legible in dense Downtown blocks.
                "icon-allow-overlap": false,
                "icon-ignore-placement": false,
                "icon-padding": 3,
                "symbol-sort-key": ["get", "pri"],
                "icon-anchor": "center",
              }}
              paint={{
                // Two ways a pin fades, ORed together:
                //  - feature-state `dim`: closed at the scrubbed hour (set
                //    client-side by the scrub effect), and
                //  - the `dimmed` property: doesn't match the active What /
                //    Open-now filter, so it fades instead of vanishing.
                // No state + no filter = full opacity, so this stays inert
                // on the clean map. Dropped 0.28 → 0.15 so the shrunk
                // non-matches recede hard and the grown matches carry the eye.
                //
                "icon-opacity": operationalLayerActive ? 0 : selectedSlug && dock ? 0.16 : foregroundReferenceActive && dock ? 0.1 : [
                  "interpolate", ["linear"], ["zoom"],
                  15.8, 0,
                  16.2, [
                    "case",
                    [
                      "any",
                      ["boolean", ["feature-state", "dim"], false],
                      ["==", ["get", "dimmed"], true],
                    ],
                    0.15,
                    1,
                  ],
                ],
                "icon-opacity-transition": { duration: mapPaintDuration },
              }}
            />}
            {/* Invisible tap-target pad — expands each curated pin's
                hit area to a Fitts-friendly ~44px regardless of how
                tiny the rendered icon gets at street zoom. The single-
                place pins shrink under the iOS 44pt floor; this layer
                keeps the touchable region usable (radius 22 = 44px, the
                iOS minimum) without making the visual pins themselves
                bigger. Same source as curated-icons so the click handler
                can resolve back to the same slug via props.slug. */}
            {curatedClusters && (
              <Layer id="curated-cluster-hit" type="circle" filter={["has", "point_count"]} paint={{ "circle-opacity": 0, "circle-radius": 22 }} />
            )}
            <Layer
              id="curated-hit"
              type="circle"
              filter={["!", ["has", "point_count"]]}
              paint={{
                "circle-color": "#000000",
                "circle-opacity": 0,
                "circle-radius": 22,
              }}
            />
            {/* Names reveal progressively — the ONE curated label layer (the
                old duplicate curated-names was removed; the two double-drew
                names between 15.5 and 16.5). From z13 up, only standout pins
                label: text-optional + collision (allow/ignore-placement false)
                let the engine draw the highest-priority names first and drop
                the rest, so mid zoom shows a few verified names and more appear
                as you zoom. symbol-sort-key uses pri (verified = 0 = drawn
                first = wins the spot), matching curated-icons. */}
            <Layer
              id="curated-labels"
              type="symbol"
              minzoom={compactSubjectMap ? 10.5 : 13}
              filter={["!", ["has", "point_count"]]}
              layout={{
                "text-field": ["get", "name"],
                "text-size": ["interpolate", ["linear"], ["zoom"], 13, 9.5, 16, 12],
                "text-font": MAPBOX_LABEL_FONT_REGULAR,
                "text-anchor": "top",
                "text-offset": [0, 1.15],
                "text-optional": true,
                "text-allow-overlap": false,
                "text-ignore-placement": false,
                "text-max-width": 9,
                "symbol-sort-key": ["get", "pri"],
              }}
              paint={{
                "text-color": "#3A362B",
                "text-halo-color": "#FAFAF7",
                "text-halo-width": 1.1,
                "text-opacity": selectedSlug && dock
                  ? 0.14
                  : foregroundReferenceActive && dock
                    ? 0.14
                    : [
                        "case",
                        ["==", ["get", "emph"], true],
                        1,
                        ["==", ["get", "dimmed"], true],
                        0.12,
                        [
                          "interpolate", ["linear"], ["zoom"],
                          15.8, 0,
                          16.3, 0.82,
                          17, 1,
                        ],
                      ],
              }}
            />
          </Source>

          {selectedPlace && (
            <Marker
              key={`place-lock:${selectedPlace.slug}`}
              longitude={selectedPlace.geom.lng}
              latitude={selectedPlace.geom.lat}
              anchor="center"
              style={{ pointerEvents: "none" }}
            >
              <span className="map-selection-lock" data-map-selection-lock aria-hidden />
            </Marker>
          )}

          {/* Selected place glow — declared last (no sibling shift) but
              ordered beneath the icons via beforeId. */}
          <Source id="curated-selected" type="geojson" data={selectedGeoJson}>
            <Layer
              id="selected-glow"
              type="circle"
              beforeId="curated-icons"
              paint={{
                "circle-color": ["get", "color"],
                "circle-opacity": 0.16,
                "circle-radius": [
                  "interpolate", ["linear"], ["zoom"],
                  11, 16, 16, 30, 18, 42,
                ],
                "circle-stroke-color": ["get", "color"],
                "circle-stroke-opacity": 0.6,
                "circle-stroke-width": 2,
                "circle-blur": 0.3,
                "circle-opacity-transition": { duration: mapPaintDuration },
                "circle-radius-transition": { duration: mapPaintDuration },
              }}
            />
            <Layer
              id="selected-core"
              type="circle"
              paint={{
                "circle-color": ["get", "color"],
                "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 6, 14, 8, 18, 10],
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 3,
                "circle-opacity": 1,
                "circle-opacity-transition": { duration: mapPaintDuration },
                "circle-radius-transition": { duration: mapPaintDuration },
              }}
            />
          </Source>

          {/* GPS precision sits under the larger user-selected reach ring. */}
          <Source id="location-accuracy" type="geojson" data={accuracyGeoJson}>
            <Layer
              id="location-accuracy-fill"
              type="fill"
              beforeId="curated-lastcall"
              paint={{ "fill-color": "#285D73", "fill-opacity": 0.1 }}
            />
            <Layer
              id="location-accuracy-line"
              type="line"
              beforeId="curated-lastcall"
              paint={{
                "line-color": "#285D73",
                "line-width": 1.25,
                "line-opacity": 0.38,
              }}
            />
          </Source>

          {/* Near-me radius ring (under markers) + a "you are here" dot */}
          <Source id="near-ring" type="geojson" data={ringGeoJson}>
            <Layer
              id="ring-fill"
              type="fill"
              beforeId="curated-lastcall"
              paint={{ "fill-color": "#B5462B", "fill-opacity": 0.07 }}
            />
            <Layer
              id="ring-line"
              type="line"
              beforeId="curated-lastcall"
              layout={{ "line-cap": "round" }}
              paint={{
                "line-color": "#B5462B",
                "line-width": 1.8,
                "line-opacity": 0.5,
                // Round caps + near-zero dash = a fine dotted circle. Reads
                // as a gentle boundary instead of a construction perimeter.
                "line-dasharray": [0.1, 2.4],
              }}
            />
          </Source>

          {/* ACTIVE EVENTS HEATMAP */}
          <Source id="events-heatmap-source" type="geojson" data={eventsGeoJson}>
            <Layer
              id="events-heatmap-layer"
              type="heatmap"
              paint={{
                // Increase the heatmap weight based on frequency and property weight
                "heatmap-weight": [
                  "interpolate",
                  ["linear"],
                  ["get", "weight"],
                  0, 0,
                  1, 1
                ],
                // Increase the heatmap color weight weight by zoom level
                // heatmap-intensity is a multiplier on top of heatmap-weight
                "heatmap-intensity": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  0, 1,
                  9, 3
                ],
                // Color ramp for heatmap.  Domain is 0 (low) to 1 (high).
                // Begin color ramp at 0-stop with a 0-transparancy color
                // to create a blur-like effect.
                "heatmap-color": [
                  "interpolate",
                  ["linear"],
                  ["heatmap-density"],
                  0, "rgba(255, 140, 0, 0)", // palette-exempt
                  0.2, "rgba(255, 140, 0, 0.2)", // palette-exempt
                  0.4, "rgba(255, 100, 0, 0.4)", // palette-exempt
                  0.6, "rgba(255, 60, 0, 0.6)", // palette-exempt
                  0.8, "rgba(255, 20, 0, 0.8)", // palette-exempt
                  1, "rgba(255, 0, 0, 1)" // palette-exempt
                ],
                // Adjust the heatmap radius by zoom level
                "heatmap-radius": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  0, 2,
                  9, 20,
                  15, 60
                ],
                // Transition from heatmap to circle layer by zoom level
                "heatmap-opacity": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  7, 0.6,
                  15, 0.1
                ],
              }}
            />
          </Source>

          <Source id="near-dot" type="geojson" data={dotGeoJson}>
            <Layer
              id="dot-halo"
              type="circle"
              paint={{ "circle-radius": 13, "circle-color": "#285D73", "circle-opacity": 0.22 }}
            />
            <Layer
              id="dot-core"
              type="circle"
              paint={{
                "circle-radius": 5,
                "circle-color": "#285D73",
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 2,
              }}
            />
          </Source>
          {dock && userLoc && (
            <Marker
              longitude={userLoc.lng}
              latitude={userLoc.lat}
              anchor="center"
              ref={exposeMarkerChild}
            >
              <button
                type="button"
                className="map-location-essentials-trigger"
                aria-label="Open nearby essentials from my location"
                title="Nearby essentials"
                onClick={(event) => {
                  event.stopPropagation();
                  haptic("light");
                  window.dispatchEvent(new Event("fr:open-map-essentials"));
                }}
              />
            </Marker>
          )}
          {userLoc && locationFixTimestamp && (
            <Marker
              key={`location-lock:${locationFixTimestamp}`}
              longitude={userLoc.lng}
              latitude={userLoc.lat}
              anchor="center"
              className="map-marker-pass-through"
              style={{ pointerEvents: "none" }}
            >
              <span className="map-location-lock" data-map-location-lock aria-hidden />
            </Marker>
          )}
          <Source id="near-route" type="geojson" data={routeGeoJson}>
            <Layer
              id="route-line"
              type="line"
              beforeId="curated-lastcall"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": "#285D73",
                "line-width": 3.5,
                "line-opacity": 0.75,
                "line-dasharray": routedWalkActive ? [1, 0] : [0.5, 1.6],
              }}
            />
          </Source>

          {/* Live civic overlay — traffic incidents + 311 reports */}
          <Source id="civic" type="geojson" data={civicGeoJson}>
            <Layer
              id="civic-halo"
              type="circle"
              paint={{
                "circle-radius": 9,
                "circle-color": ["match", ["get", "kind"], "traffic", ACCENTS.amber, ACCENTS.slate],
                "circle-opacity": 0.22,
              }}
            />
            <Layer
              id="civic-core"
              type="circle"
              paint={{
                "circle-radius": 5,
                "circle-color": ["match", ["get", "kind"], "traffic", ACCENTS.amber, ACCENTS.slate],
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 1.8,
              }}
            />
          </Source>

          {/* Aerial photo overlay — every georeferenced drone shot
              in /public/images/seasons/ as a season-tinted pin. Tap
              one and the Popup below shows the actual photo + the
              date it was taken. No other map can show this; it's
              powered by the EXIF GPS in the user's own photo
              archive. Halo + core matches the civic-pin pattern so
              the styling reads as part of the same family. */}
          <Source
            id="aerial"
            type="geojson"
            data={(visibleAerial ? aerialGeoJson : { type: "FeatureCollection", features: [] }) as unknown as GeoJSON.FeatureCollection}
          >
            <Layer
              id="aerial-halo"
              type="circle"
              paint={{
                "circle-radius": 10,
                // Tint by season — spring sage, summer warm-gold,
                // fall brick, winter cool-slate. Reads as a year of
                // Frederick instead of a uniform pin set.
                "circle-color": [
                  "match",
                  ["get", "season"],
                  "spring", SEASON_HEX.spring,
                  "summer", SEASON_HEX.summer,
                  "fall", SEASON_HEX.fall,
                  "winter", SEASON_HEX.winter,
                  SEASON_HEX.fall,
                ],
                "circle-opacity":
                  aerialSeason === "all"
                    ? 0.22
                    : ["case", ["==", ["get", "season"], aerialSeason], 0.22, 0],
                "circle-opacity-transition": { duration: aerialFade, delay: 0 },
              }}
            />
            <Layer
              id="aerial-icons"
              type="circle"
              paint={{
                "circle-radius": 5,
                "circle-color": [
                  "match",
                  ["get", "season"],
                  "spring", SEASON_HEX.spring,
                  "summer", SEASON_HEX.summer,
                  "fall", SEASON_HEX.fall,
                  "winter", SEASON_HEX.winter,
                  SEASON_HEX.fall,
                ],
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 1.6,
                "circle-opacity":
                  aerialSeason === "all"
                    ? 1
                    : ["case", ["==", ["get", "season"], aerialSeason], 1, 0],
                "circle-opacity-transition": { duration: aerialFade, delay: 0 },
                "circle-stroke-opacity":
                  aerialSeason === "all"
                    ? 1
                    : ["case", ["==", ["get", "season"], aerialSeason], 1, 0],
                "circle-stroke-opacity-transition": { duration: aerialFade, delay: 0 },
              }}
            />
          </Source>

          {/* Aerial photo popup — fires when the user taps a pin in
              the Aerial photos overlay. Shows the photo thumbnail at
              a generous size + the season tag + the capture date.
              Designed to feel like opening a postcard from the spot
              the pin marks. */}
          {selectedAerial && (!dock || !compactMapViewport) && (
            <Popup
              longitude={selectedAerial.lng}
              latitude={selectedAerial.lat}
              anchor="bottom"
              offset={20}
              closeOnClick={false}
              onClose={dismissMapSelection}
              maxWidth="320px"
            >
              <div className="space-y-2">
                <div
                  className="relative w-full overflow-hidden rounded-[var(--app-radius-md)]"
                  style={{ aspectRatio: "16/9" }}
                >
                  {/* Plain <img> — Mapbox popup content sits outside
                      Next's <Image> component, but we can still hit the
                      optimizer endpoint directly: the source is a full
                      1920×1080 jpeg and the card is ~320px wide, so a
                      640px variant (2× DPR) is a fraction of the bytes. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={sizedImage(selectedAerial.src, 640)}
                    alt={`Aerial photo, ${selectedAerial.season}`}
                    width={320}
                    height={180}
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                </div>
                <div className="flex items-baseline justify-between gap-2 px-0.5">
                  <p
                    className="text-[11px] font-bold uppercase tracking-[0.12em]"
                    style={{
                      color: ({
                        spring: SEASON_HEX.spring,
                        summer: SEASON_HEX.summer,
                        fall: SEASON_HEX.fall,
                        winter: SEASON_HEX.winter,
                      }[selectedAerial.season]) ?? SEASON_HEX.fall,
                    }}
                  >
                    {selectedAerial.season}
                  </p>
                  {selectedAerial.takenAt && (
                    <p
                      className="text-[11px] tabular-nums"
                      style={{ color: "var(--app-ink-3)" }}
                    >
                      {new Intl.DateTimeFormat("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      }).format(new Date(selectedAerial.takenAt))}
                    </p>
                  )}
                </div>
              </div>
            </Popup>
          )}

          {/* Historic cemeteries — the opt-in heritage overlay (county
              GIS). Small muted stone-gray dots, quieter than any live
              layer: history is context, not a call to action. Tapping
              one opens the popup below with the name + locale. */}
          <Source
            id="cemeteries"
            type="geojson"
            data={(visibleCemeteries ? cemeteryGeoJson : { type: "FeatureCollection", features: [] }) as unknown as GeoJSON.FeatureCollection}
          >
            <Layer
              id="cemetery-icons"
              type="circle"
              paint={{
                "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2.5, 13, 4, 16, 5.5],
                // Muted stone gray — an ink tint, not a brand color, so
                // 250+ history dots read as texture under the live pins.
                "circle-color": "#6E6657",
                "circle-opacity": 0.85,
                "circle-stroke-color": "#FFFFFF",
                "circle-stroke-width": 1.2,
              }}
            />
          </Source>

          {/* Cemetery popup — name, the locale the county files it
              under, and an honest note when the county itself marks the
              point approximate. No established date: the county layer
              doesn't carry one, and we never invent data. */}
          {selectedCemetery && (!dock || !compactMapViewport) && (
            <Popup
              longitude={selectedCemetery.lng}
              latitude={selectedCemetery.lat}
              anchor="bottom"
              offset={12}
              closeOnClick={false}
              onClose={dismissMapSelection}
              maxWidth="240px"
            >
              <div style={{ padding: "2px 2px 4px", minWidth: 170 }}>
                <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--app-ink-3, #5C5A50)", margin: 0 }}>
                  Historic cemetery
                </p>
                <strong className="font-sans" style={{ display: "block", fontSize: 16, lineHeight: 1.2, color: "var(--app-ink, #221C15)", marginTop: 1 }}>
                  {selectedCemetery.name}
                </strong>
                {selectedCemetery.place && (
                  <p style={{ marginTop: 4, fontSize: 12, color: "var(--app-ink-2, #5A5348)" }}>
                    {selectedCemetery.place}
                  </p>
                )}
                {selectedCemetery.approximate && (
                  <p style={{ marginTop: 4, fontSize: 11, color: "var(--app-ink-3, #5C5A50)" }}>
                    This location is approximate and based on county records.
                  </p>
                )}
                <p style={{ marginTop: 7, fontSize: 10, lineHeight: 1.35, color: "var(--app-ink-3, #5C5A50)" }}>
                  <a
                    href="https://services5.arcgis.com/o8KSxSzYaulbGcFX/arcgis/rest/services/HistoricCemeteries/FeatureServer/0"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "inherit", textDecoration: "underline" }}
                  >
                    Frederick County GIS
                  </a>
                  {" · "}compiled from Jacob M. Holdcraft records
                </p>
              </div>
            </Popup>
          )}

          {/* A selected map highlight is drawn as a constellation: the
              selected facts stay strong, unrelated place pins recede, and the
              dashed connectors make the join visible without pretending to
              be a walking or driving route. */}
          <MapDiscoveryOverlay discovery={selectedDiscovery} />

          {/* One marker per venue cell. A count opens every co-located event
              in chronological order instead of fanning buttons away from the
              real location. */}
          {eventGroups.map((group) => {
            const lead = group.events[0];
            const inView = group.events.some((event) =>
              eventSlugsInCamera.has(event.slug),
            );
            const discoveryMatch = group.events.some((event) =>
              selectedDiscovery?.points.some((point) => point.id === `event:${event.slug}`),
            );
            return (
              <Marker
                key={`evg:${group.id}`}
                ref={exposeMarkerChild}
                longitude={group.lng}
                latitude={group.lat}
                anchor="bottom"
              >
                <button
                  type="button"
                  tabIndex={inView ? 0 : -1}
                  onClick={(pointerEvent) => {
                    pointerEvent.stopPropagation();
                    haptic("light");
                    if (group.events.length === 1) {
                      openMapSelection({ kind: "event", value: lead });
                    } else {
                      openMapSelection({ kind: "event-group", value: group });
                    }
                  }}
                  aria-label={
                    group.events.length === 1
                      ? `${lead.title} at ${lead.venue_name}`
                      : `${group.events.length} events at ${group.venueLabel}`
                  }
                  className="fr-event-marker"
                  data-group={group.events.length > 1 || undefined}
                  style={{
                    opacity: selectedDiscovery && !discoveryMatch ? 0.18 : 1,
                    "--event-color": lead.category_color || "var(--app-brand)",
                  } as React.CSSProperties}
                >
                  <span aria-hidden className="fr-ev-pulse" />
                  <span
                    aria-hidden
                    className="fr-event-marker-face"
                    style={{
                      background: lead.category_color || "var(--app-brand)",
                    }}
                  >
                    {group.events.length > 1 ? (
                      group.events.length
                    ) : (
                      <CategoryIcon
                        slug={lead.category}
                        className="h-4 w-4"
                        strokeWidth={2.25}
                      />
                    )}
                  </span>
                </button>
              </Marker>
            );
          })}

          {/* Food-truck availability is high-signal and scarce, so current
              operator beacons and near-term published stops appear without a
              second toggle. Only a beacon pulses or uses live language. */}
          {liveFoodTruckPins.map((pin) => (
            <Marker
              key={`food-truck:${pin.id}`}
              ref={exposeMarkerChild}
              longitude={pin.lng}
              latitude={pin.lat}
              anchor="bottom"
            >
              <button
                type="button"
                className="fr-food-truck-marker"
                data-availability={pin.availability}
                tabIndex={isPointInView(pin.lng, pin.lat) ? 0 : -1}
                aria-label={
                  pin.availability === "operator-live"
                    ? `${pin.name}, operator-confirmed live location`
                    : `${pin.name}, published stop at ${pin.venueName}`
                }
                onClick={(event) => {
                  event.stopPropagation();
                  haptic("light");
                  openMapSelection({ kind: "food-truck", value: pin });
                }}
              >
                {pin.availability === "operator-live" ? (
                  <span aria-hidden className="fr-food-truck-pulse" />
                ) : null}
                <span aria-hidden className="fr-food-truck-glyph">
                  <Truck className="h-[17px] w-[17px]" strokeWidth={2.1} />
                </span>
              </button>
            </Marker>
          ))}

          {/* Parking layer — the five downtown city garages as "P" glyph
              markers, tinted by LIVE availability (green plenty / amber
              filling / red full / ink unknown). DOM markers (not a GeoJSON
              layer) so each is a real ≥44px, keyboard-reachable button and
              the glyph stays crisp. Tapping raises the parking peek. */}
          {visibleParking &&
            parking.map((g) => {
              const tone = mapLayerSourceHealth?.parking && (mapLayerSourceHealth.parking.stale || mapLayerSourceHealth.parking.status !== "current")
                ? "neutral" : parkingTone(g);
              const { fill, ink } = PARKING_TONE_STYLE[tone];
              return (
                <Marker
                  key={`park:${g.slug}`}
                  ref={exposeMarkerChild}
                  longitude={g.lng}
                  latitude={g.lat}
                  anchor="bottom"
                >
                  <button
                    type="button"
                    tabIndex={isPointInView(g.lng, g.lat) ? 0 : -1}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      haptic("light");
                      openMapSelection({ kind: "parking", value: g });
                    }}
                    aria-label={`${g.name} parking garage${tone === "neutral" ? ", availability unverified" : g.isClosed ? ", closed" : ""}`}
                    className="fr-park-marker"
                    style={{ "--park-fill": fill, "--park-ink": ink } as React.CSSProperties}
                  >
                    <span aria-hidden className="fr-park-glyph">P</span>
                  </button>
                </Marker>
              );
            })}

          {/* Historic Covered Bridges — HTML markers for custom styling */}
          {showCoveredBridges &&
            coveredBridges.features.map((feature) => {
              const geometry = feature.geometry as { type: string; coordinates: [number, number] };
              if (geometry.type !== "Point") return null;
              const [lng, lat] = geometry.coordinates;
              const name = (feature.properties?.name as string) || "covered bridge";
              return (
                <Marker
                  key={`bridge:${lng},${lat}`}
                  ref={exposeMarkerChild}
                  longitude={lng}
                  latitude={lat}
                  anchor="bottom"
                >
                  <a
                    href={directionsHref(lat, lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Directions to ${name}`}
                    aria-label={`Directions to ${name}`}
                    tabIndex={isPointInView(lng, lat) ? 0 : -1}
                    onClick={(event) => event.stopPropagation()}
                    className="group grid h-11 w-11 place-items-center rounded-full"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--color-primary,#ef4444)] bg-white text-[var(--color-primary,#ef4444)] shadow-[0_2px_10px_rgba(34,28,21,0.28)] transition-colors group-hover:bg-[var(--color-primary,#ef4444)] group-hover:text-white">
                      <Landmark size={14} aria-hidden />
                    </span>
                  </a>
                </Marker>
              );
            })}

          {selectedEvent && (!dock || !compactMapViewport) && (
            <Popup
              longitude={selectedEvent.lng}
              latitude={selectedEvent.lat}
              anchor="bottom"
              offset={28}
              closeOnClick={false}
              onClose={dismissMapSelection}
              maxWidth="280px"
            >
              <EventPopup e={selectedEvent} mapReturnTo={isBrowseMap ? `${window.location.pathname}${window.location.search}${window.location.hash}` : null} />
            </Popup>
          )}

          {hover && !selectionOpen && (
            <Popup
              longitude={hover.lng}
              latitude={hover.lat}
              anchor="bottom"
              offset={16}
              closeButton={false}
              closeOnClick={false}
              className="fr-hover-popup"
            >
              <div style={{ pointerEvents: "none", padding: "2px 2px", maxWidth: 220 }}>
                <strong style={{ display: "block", fontSize: 13, color: "#1A1A1A", lineHeight: 1.25 }}>
                  {hover.label}
                </strong>
                {hover.sub && (
                  <span style={{ fontSize: 11, color: "#7A7975" }}>{hover.sub}</span>
                )}
              </div>
            </Popup>
          )}

          {selected && (!dock || !compactMapViewport) && (
            <Popup
              longitude={selected._kind === "place" ? selected.geom.lng : selected.lng}
              latitude={selected._kind === "place" ? selected.geom.lat : selected.lat}
              anchor="bottom"
              offset={14}
              closeOnClick={false}
              onClose={dismissMapSelection}
              maxWidth="300px"
            >
              {selected._kind === "place" ? (
                <PlacePopup p={selected} />
              ) : (
                <OsmPopup p={selected} />
              )}
            </Popup>
          )}

          {/* Desktop keeps stock zoom as camera furniture. Mobile follows the
              native-map pattern: pinch/double-tap on the canvas, one visible
              Locate action, and no permanent zoom stack competing with the
              bottom command bar. GeolocateControl stays on dock-less embeds. */}
          {(!dock || !compactMapViewport) && !dockPaneOpen && !selectionOpen && (
            <NavigationControl position="bottom-right" showCompass={false} />
          )}
          {!dock && !compactSubjectMap && (
            <GeolocateControl position="bottom-right" trackUserLocation />
          )}
        </Map>
        </div>
        )}

        <p
          key={resultAreaAnnouncement.nonce}
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-map-result-announcement
        >
          {resultAreaAnnouncement.message}
        </p>

        {dock &&
          !mapError &&
          !dockPaneOpen &&
          !selectionOpen &&
          showResultsHere && (
            <button
              type="button"
              className="map-results-here map-top-action tap-44"
              onClick={commitCurrentResultArea}
              data-map-top-surface="results"
            >
              <span className="map-results-here-dot" aria-hidden />
              Search this map area
            </button>
          )}

        {dock && !mapError && !dockPaneOpen && !selectionOpen && (
          <MapEdgeTools
            awake={edgeToolsAwake}
            onWake={wakeMapEdgeTools}
            locating={locating}
            located={Boolean(userLoc)}
            onLocate={recenterOnLocation}
            overlays={edgeOverlayState}
            onToggle={toggleEdgeOverlay}
            incidentHealth={incidentHealth}
            recentIncidentCount={recentIncidentCount}
            latestIncident={
              incidentHealth.status !== "ready"
                ? null
                : latestIncidentSummary
            }
            onFocusIncident={focusIncidentFromEdge}
            rotorcraftStatus={rotorcraftStatus}
          />
        )}

        {/* ── The dock: one instrument for the browse map. Scrim + card;
            collapsed face is the What · When · Where caption. ── */}
        {dock && (
          <div
            className="map-dock-slot"
            inert={compactMapViewport && selectionOpen}
            aria-hidden={compactMapViewport && selectionOpen}
          >
          <MapDock
            browse={dock}
            mapAvailable={!mapError}
            placeCount={inViewPlaces.length}
            eventCount={inViewEvents.length}
            closingSoonCount={closingSoonCount}
            placesInView={inViewPlaces}
            placesInViewOrigin={userLoc ?? viewCenter}
            nearbyView={mapLoaded && viewBounds && viewCenter && !showResultsHere ? {
              origin: resultScope === "nearme" && userLoc ? userLoc : viewCenter,
              userLoc: resultScope === "nearme" ? userLoc : null,
              // This place is already in view. Leave the viewport and its
              // ranked rows in place for Close and browser Back.
              onPick: (place) => openMapSelection({ kind: "place", value: place }),
            } : undefined}
            placesInViewOriginLabel={mapDistanceOriginLabel(Boolean(userLoc))}
            selectedPlaceSlug={selectedSlug}
            onPickPlaceInView={(place) => {
              const map = mapRef.current?.getMap();
              if (map) {
                cameraIntentRef.current = true;
                smoothFocus(map, [place.geom.lng, place.geom.lat], {
                  minZoom: 15,
                  maxStep: 6,
                });
              }
              openMapSelection({ kind: "place", value: place });
            }}
            q={q}
            setQ={setMapQuery}
            submitSearch={submitMapSearch}
            taskList={taskList}
            resultOpen={selectionOpen}
            activeTask={taskTile}
            onTask={startMapTask}
            onSearchPanelVisibleChange={setDockSearchPanelVisible}
            onPickTaskPlace={(place) => void pickSearch({ id: `place:${place.slug}`, type: "place", title: place.name, href: `/places/${place.slug}` } as SearchResult)}
            onPickTaskEvent={(event) => void pickSearch({ id: `event:${event.slug}`, type: "event", title: event.title, href: `/events/${event.slug}` } as SearchResult)}
            searchMatches={searchMatchesForSurface}
            searchLocationRequired={mapQueryNeedsDeviceLocation(q) && !userLoc}
            searchPending={
              !(mapQueryNeedsDeviceLocation(q) && !userLoc) && q.trim().length >= 2 &&
              searchSettledQuery !== q.trim()
            }
            searchUnavailable={!(mapQueryNeedsDeviceLocation(q) && !userLoc) && searchUnavailableQuery === q.trim()}
            retrySearch={() => {
              if (taskList?.unit === "event" && !q.trim()) { onLayerDemand?.(["events"]); return; }
              // Clear the completed-failure markers in the same interaction
              // that starts the retry. This gives immediate, truthful pending
              // feedback even before the debounced request begins.
              setSearchUnavailableQuery("");
              setSearchSettledQuery("");
              setSearchAttempt((attempt) => attempt + 1);
            }}
            searchOpeningId={searchOpeningId}
            pickSearch={pickSearch}
            searchDistanceOriginLabel={
              userLoc ? "from you" : null
            }
            openNowAvailable={dock.openNowAvailable}
            openNowUnavailableLabel={dock.openNowUnavailableLabel}
            savedCount={followedSlugs.size}
            showSavedOnly={showSavedOnly}
            setShowSavedOnly={(value) => {
              exitRadiusScene();
              setShowSavedOnly(value);
            }}
            fieldNotesCount={fieldNotesCount}
            fieldNotesOnly={fieldNotesOnly}
            setFieldNotesOnly={(value) => {
              exitRadiusScene();
              setFieldNotesOnly(value);
            }}
            amenityCount={amenityCount}
            amenityGroupCounts={amenityGroupCounts}
            communityReportCount={communityReportCount}
            amenityGroups={amenityGroups}
            setAmenityGroups={(value) => {
              exitRadiusScene();
              setAmenityGroups(value);
            }}
            focusNearestAmenity={focusNearestAmenity}
            civicAvailable={civic.length > 0}
            showCivic={showCivic}
            setShowCivic={(value) => {
              exitRadiusScene();
              setShowCivic(value);
            }}
            transitHealth={transitHealth}
            showTransit={showTransit}
            liveBusSnapshot={liveBusesVisible ? liveBusSnapshot : null}
            transitAlertSnapshot={liveBusesVisible ? transitAlertSnapshot : null}
            setShowTransit={(value) => {
              exitRadiusScene();
              setShowTransit(value);
            }}
            trailCount={trailLines.features.length}
            showTrails={showTrails}
            setShowTrails={(value) => {
              exitRadiusScene();
              setShowTrails(value);
            }}
            scenicRouteCount={scenicRoutes.features.length}
            showScenicRoutes={showScenicRoutes}
            setShowScenicRoutes={(value) => {
              exitRadiusScene();
              setShowScenicRoutes(value);
            }}
            coveredBridgeCount={coveredBridges.features.length}
            showCoveredBridges={showCoveredBridges}
            setShowCoveredBridges={(value) => {
              exitRadiusScene();
              setShowCoveredBridges(value);
            }}
            aerialCount={AERIAL_PHOTOS.length}
            showAerial={showAerial}
            setShowAerial={(value) => {
              exitRadiusScene();
              setShowAerial(value);
            }}
            aerialSeasons={aerialSeasonItems}
            aerialSeason={aerialSeason}
            onAerialSeason={(k) => {
              exitRadiusScene();
              setAerialSeason(k as AerialSeason);
              haptic("light");
            }}
            cemeteryCount={cemeteries.length}
            showCemeteries={showCemeteries}
            setShowCemeteries={(value) => {
              exitRadiusScene();
              setShowCemeteries(value);
            }}
            parkingCount={parking.length}
            providerLayersAvailable={Boolean(onLayerDemand)}
            mapLayerSourceHealth={mapLayerSourceHealth}
            retryMapLayerGroups={onLayerDemand}
            showParking={showParking}
            setShowParking={(value) => {
              exitRadiusScene();
              setShowParking(value);
            }}
            showRadar={showRadar}
            setShowRadar={(value) => {
              exitRadiusScene();
              setShowRadar(value);
            }}
            radarHealth={radarHealth}
            showTraffic={showTraffic}
            setShowTraffic={(value) => {
              exitRadiusScene();
              setShowTraffic(value);
            }}
            floodContextCount={floodContext.features.length}
            snowRouteCount={snowRoutes.features.length}
            roadsNowActive={showTraffic || showCivic || showIncidents}
            roadsNowFullyOn={showTraffic && showCivic && showIncidents}
            setShowRoadsNow={(show) => {
              exitRadiusScene();
              setShowTraffic(show);
              setShowCivic(show);
              setShowIncidents(show);
            }}
            showIncidents={showIncidents}
            setShowIncidents={(value) => {
              exitRadiusScene();
              setShowIncidents(value);
            }}
            incidentHealth={incidentHealth}
            showRotorcraft={showRotorcraft}
            setShowRotorcraft={(value) => {
              exitRadiusScene();
              setShowRotorcraft(value);
            }}
            showCameras={showCameras}
            setShowCameras={(value) => {
              exitRadiusScene();
              setShowCameras(value);
            }}
            cameraHealth={cameraHealth}
            radarFrameEpoch={radarFrameEpoch}
            activeOverlays={activeOverlays}
            toggleOverlay={(key) => {
              exitRadiusScene();
              toggleOverlay(key);
            }}
            atlasHeight={atlasHeight}
            setAtlasHeight={setAtlasHeight}
            atlas3D={atlas3D}
            setAtlas3D={setAtlas3D}
            scrubHour={scrubHour}
            setScrubHour={(hour) => {
              exitRadiusScene();
              setScrubHour(hour);
            }}
            userLoc={userLoc}
            showLocationIntro={showLocationIntro}
            dismissLocationIntro={dismissLocationIntro}
            locating={locating}
            geoMsg={geoMsg}
            goNearMe={goNearMe}
            flyTo={(center, zoom) => {
              cameraIntentRef.current = true;
              mapRef.current?.getMap().flyTo({
                center,
                zoom,
                duration: mapCameraDuration("journey"),
                curve: 1.25,
                easing: CAM_EASE,
                essential: true,
              });
            }}
            fitCounty={fitCounty}
            shareCameraParam={() => {
              const map = mapRef.current?.getMap();
              const viewport = map ? readResultViewport(map) : null;
              return viewport ? mapCameraParam(viewport) : null;
            }}
            discoveries={discoveries}
            selectedDiscoveryId={selectedDiscovery?.id ?? null}
            onSelectDiscovery={(id) => {
              exitRadiusScene();
              const discovery = discoveries.find((item) => item.id === id);
              if (discovery) showDiscovery(discovery);
            }}
            onPaneOpenChange={handleDockPaneOpenChange}
            radiusScenes={radiusScenes}
            activeRadiusSceneId={activeSceneId}
            onRadiusScene={activateRadiusScene}
            onExitRadiusScene={exitRadiusScene}
            suppressContextRail={
              selectionOpen ||
              showResultsHere ||
              smartDefaultVisible ||
              !mapLoaded
            }
            smartSeededLayerCount={
              smartNoteDismissed ? 0 : smartLayerSeeds.size
            }
          />
          </div>
        )}

        {/* "Show the whole county" reset — one tap back to the overview when a
            user has zoomed or panned in and lost the lay of the land. Getting
            un-lost used to be buried under Filters → Where → Whole county.
            Stacked just above the locate FAB; only shown once off the overview
            so the default county view stays uncluttered. */}
        {dock && !mapError && !dockPaneOpen && !selectionOpen && offOverview && (
          <button
            type="button"
            className="map-reset-fab tap-44"
            onClick={fitCounty}
            aria-label="Show the whole county"
          >
            <Shrink className="h-5 w-5" strokeWidth={2.2} aria-hidden />
          </button>
        )}

        <AppMapSelectionSurfaces
          dock={dock}
          compactMapViewport={compactMapViewport || mapError}
          selectedDiscovery={selectedDiscovery}
          selectedDiscoveryIndex={selectedDiscoveryIndex}
          discoveryDeckLength={discoveryDeck.length}
          showDiscoveryAt={showDiscoveryAt}
          selectedEvent={selectedEvent}
          nowMs={discoveryClockMs}
          selected={selected}
          rawSelectionContext={rawSelectionContext}
          civicTown={civicTown}
          selectedAerial={selectedAerial}
          selectedCemetery={selectedCemetery}
          marcPeek={marcPeek}
          marcStations={marcStations}
          spotSelection={spotSelection}
          spotContext={spotContext}
          peekPlace={peekPlace}
          parkingPeek={parkingPeek}
          parkingSourceHealth={mapLayerSourceHealth?.parking}
          foodTruckPeek={foodTruckPeek}
          selectedTransitStop={selectedTransitStop}
          eventGroup={eventGroup}
          clusterRows={cluster ? clusterRows : null}
          amenityCluster={cluster?.source === "amenities"}
          openClusterRow={(row) => {
            openMapSelection(row);
            haptic("light");
          }}
          userLoc={userLoc}
          utilityPoints={utilityPoints}
          places={places}
          events={events}
          parking={parking}
          clearMapSelection={dismissMapSelection}
          openPlaceSheet={openPlaceSheet}
          focusPlaceFromSpot={(place) => {
            openMapSelection({ kind: "place", value: place });
            const map = mapRef.current?.getMap();
            cameraIntentRef.current = true;
            if (map) {
              map.easeTo({
                center: [place.geom.lng, place.geom.lat],
                zoom: Math.max(map.getZoom(), 14),
                offset: [0, -120],
                duration: mapCameraDuration("nudge"),
                essential: true,
              });
            }
          }}
          focusEventFromGroup={(event) => {
            openMapSelection({ kind: "event", value: event });
            haptic("light");
          }}
        />



      </div>
  );
}
