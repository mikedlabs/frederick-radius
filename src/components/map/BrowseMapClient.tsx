"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppMapClient, {
  type EventPin,
  type MapLineFC,
} from "@/components/map/AppMapClient";
import type { MapSpecial } from "@/lib/today/dealAvailability";
import { useTimedPins } from "./useCurrentPins";
import { mapEventDestination } from "./mapEventDestination";
import AmenityFallbackList from "./AmenityFallbackList";
import CountyLocator from "./CountyLocator";
import type { MapPinPlace, MarcStationPin } from "@/components/map/types";
import {
  EMPTY_DEFERRED_BROWSE_LAYERS,
} from "@/components/map/deferredBrowseLayers";
import {
  AMENITY_GROUPS,
  FREDERICK_BROWSE_MAX_BOUNDS,
  FREDERICK_BROWSE_MIN_ZOOM,
  FREDERICK_COUNTY_BOUNDS,
} from "@/components/map/constants";
import { defaultTimeMode, type TimeMode } from "@/components/map/dockCaption";
import { getIntentByKey } from "@/data/intents";
import { FREDERICK_CENTER } from "@/lib/geo";
import {
  easternMoment,
  smartMapDefault,
  type SmartMapDefault,
} from "@/lib/map/smartDefaults";
import { isLiveMusicEvent } from "@/lib/events/live-music";
import { eventMatchesMapNowWindow } from "@/lib/events/map-window";
import { easternParts, easternWallToUtcISO } from "@/lib/tz";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import {
  getScope,
  parseScope,
  scopeCentroid,
  scopeTownSlug,
  subscribeScopeChange,
  SCOPE_PARAM,
  type Scope,
} from "@/lib/scope";
import MapLoadingScene from "./MapLoadingScene";
import {
  loadMapPlaces,
  MAP_PLACES_MAX_AGE_MS,
  mapPlacesTiming,
  resetMapPlacesRequest,
  withoutCurrentMapHours,
} from "./mapPlacesClient";
import { loadMapLayers } from "./mapLayersClient";
import { useMapLayerRefresh } from "./useMapLayerRefresh";
import type { MapLayerGroup } from "./deferredBrowseLayers";
import SpatialInstrumentOverlay, {
  useMapAdapterBridge,
} from "@/components/shell/SpatialInstrumentOverlay";
import {
  matchesSpatialVisualCategory,
  type VisualFilterKey,
} from "@/components/shell/SpatialCommandDeck";
import type { SovereignClusterPick } from "@/components/map/SovereignCountyCanvas";

/**
 * BrowseMapClient — the param-dependent half of /map's browse mode.
 *
 * Everything here used to run server-side in the page, which forced the
 * whole route dynamic (reading `searchParams` opts a Next 16 route out
 * of ISR). The cached map-place request is warmed from the static shell.
 * Optional civic, amenity, live, line, and event layers begin loading only
 * after that core place request succeeds, so a slow provider cannot hold the
 * first usable map behind the loading scene. This component then applies the
 * URL-driven view:
 *
 *   ?intent / ?sub  — the intent chip filters (INTENT_BY_KEY matchers
 *                     run fine against MapPinPlace records)
 *   ?open=now       — collapse to places open right now (open_status is
 *                     server-computed per ISR render, so it's at most
 *                     revalidate-seconds stale — same bound as before)
 *   ?t=             — the event time window (now/tonight/weekend/all)
 *   ?at=            — deep-link camera seed
 *   ?amenity=       — deep-link amenity tray groups
 *
 * This also makes chip taps cheaper in spirit: the URL still changes (so
 * views stay shareable), but the server always answers with the same
 * cached static payload instead of re-rendering per param combination.
 *
 * Time-sensitive event windows use a visibility-aware browser clock. A map
 * left open across an event boundary updates itself instead of keeping the
 * moment from its first mount forever.
 */

/**
 * Decide which event-time window the map shows. Returns a predicate so
 * the pin loop stays a single pass. (Moved verbatim from the page.)
 *
 * Modes:
 *   - "now":     live right now (start ≤ now ≤ end) OR starting in the
 *                next 90 minutes
 *   - "tonight": starting between now (clamped to today 16:00 ET) and
 *                tomorrow 02:30 ET
 *   - "weekend": Friday 17:00 ET → Monday 00:00 ET (shared horizon
 *                window, clamped to the CURRENT weekend on Sat/Sun)
 *   - "all":     next 7 days, capped at 80 by the loop below
 */
function eventTimePredicate(
  mode: TimeMode,
  now: Date,
): (startsAt: string, endsAt?: string, isAllDay?: boolean) => boolean {
  const nowMs = now.getTime();
  if (mode === "now") {
    return (s, e, isAllDay) =>
      eventMatchesMapNowWindow(
        { starts_at: s, ends_at: e, is_all_day: isAllDay },
        now,
      );
  }
  if (mode === "tonight") {
    const { year, month, day } = easternParts(now);
    const start = Math.max(nowMs, Date.parse(easternWallToUtcISO(year, month, day, 16, 0)));
    const end = Date.parse(easternWallToUtcISO(year, month, day + 1, 2, 30));
    return (s) => {
      const sMs = Date.parse(s);
      return Number.isFinite(sMs) && sMs >= start && sMs <= end;
    };
  }
  if (mode === "weekend") {
    const { weekendStart, weekendEnd } = buildHorizonBounds(now);
    return (s) => {
      const sMs = Date.parse(s);
      return Number.isFinite(sMs) && sMs >= weekendStart && sMs <= weekendEnd;
    };
  }
  const horizon = nowMs + 7 * 24 * 3_600_000;
  return (s) => {
    const sMs = Date.parse(s);
    return Number.isFinite(sMs) && sMs >= nowMs && sMs <= horizon;
  };
}

function isTimeMode(s: string | undefined): s is TimeMode {
  return s === "now" || s === "tonight" || s === "weekend" || s === "all";
}

/** True when the arrival URL already chose a view (layers, windows, lenses,
 * filters, searches, targets), so the cold-open smart default stays silent.
 * `place` and `event` count only when they name an entity: an arrival from a
 * place or event page must open on it, not on a suggested scene that owns the
 * camera, while an empty `?place=` names nothing. */
export function mapArrivalCarriesExplicitView(
  sp: Pick<URLSearchParams, "has" | "get">,
): boolean {
  const explicitStateKeys = [
    "show", "t", "music", "deals", "intent", "sub", "open", "q", "at",
    "c", "in", "amenity", "aerial", "scene",
  ];
  const arrivalEntityKeys = ["place", "event"];
  return explicitStateKeys.some((key) => sp.has(key)) ||
    arrivalEntityKeys.some((key) => Boolean(sp.get(key)?.trim()));
}

export const BROWSE_MAP_LIST_DELAY_MS = 8_000;

export default function BrowseMapClient({
  specialsToday,
  countyBoundary,
  marcStations,
}: {
  /** Server-reviewed specials bounded by the offer end, source check and Eastern midnight. */
  specialsToday: MapSpecial[];
  /** The committed county edge is the only server-provided geometry. */
  countyBoundary: MapLineFC;
  marcStations: MarcStationPin[];
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { adapter, mapReadyVersion, handleMapInstance } = useMapAdapterBridge();
  const [canvasPickedSlug, setCanvasPickedSlug] = useState<string | null>(null);
  const [canvasPickedCluster, setCanvasPickedCluster] = useState<SovereignClusterPick | null>(null);
  const [canvasPickedLandmark, setCanvasPickedLandmark] = useState<string | null>(null);
  const [showHistoricLayer, setShowHistoricLayer] = useState(false);
  const [showPhotosLayer, setShowPhotosLayer] = useState(false);
  const [canvasState, setCanvasState] = useState<"waiting" | "slow" | "loaded" | "unavailable" | "failed">("waiting");
  const [spatialFilter, setSpatialFilter] = useState<{
    openNowOnly: boolean;
    catFilter: VisualFilterKey;
  }>({ openNowOnly: false, catFilter: "all" });
  const handleSpatialFilterChange = useCallback(
    (next: { openNowOnly: boolean; catFilter: VisualFilterKey }) => {
      setSpatialFilter((prev) =>
        prev.openNowOnly === next.openNowOnly && prev.catFilter === next.catFilter
          ? prev
          : next,
      );
    },
    [],
  );
  // A URL-carried scope (?in= or ?town=) wins. Otherwise honor the browsing
  // lens the person already chose in Ask, Today, Events, or the location chip.
  const townParam = sp.get("town")?.trim().toLowerCase();
  const explicitScope =
    parseScope(sp.get(SCOPE_PARAM)) ??
    (townParam ? parseScope(`town:${townParam}`) : null);
  const [scope] = useState<Scope>(() => explicitScope ?? getScope() ?? "county");
  const tParam = sp.get("t") ?? undefined;
  const musicTonight = sp.get("music") === "tonight";
  const timeModeExplicit = isTimeMode(tParam);
  // The county overview includes upcoming events. Explicit map tasks keep
  // their own layers, and panning or opening a marker keeps the overview data.
  const activeScope = useSyncExternalStore(subscribeScopeChange, getScope, () => null);
  const defaultEventPins = (explicitScope ?? activeScope ?? "county") === "county" &&
    !timeModeExplicit && !musicTonight &&
    !["show", "scene", "aerial", "amenity", "q", "intent", "sub", "open", "deals"].some((key) => sp.has(key));
  const [placeAttempt, setPlaceAttempt] = useState(0);
  const [placeLoad, setPlaceLoad] = useState<
    | { status: "loading"; places: MapPinPlace[] }
    | { status: "ready"; places: MapPinPlace[] }
    | { status: "error"; places: MapPinPlace[] }
  >({ status: "loading", places: [] });
  // One clock includes the place snapshot and deferred canvas chunk. The
  // place loader still owns its own error UI. A slow canvas can recover.
  const waitingForCanvas = canvasState === "waiting" && placeLoad.status !== "error";
  useEffect(() => {
    if (!waitingForCanvas) return;
    const timer = window.setTimeout(() => {
      setCanvasState(state => state === "waiting" ? "slow" : state);
    }, BROWSE_MAP_LIST_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [waitingForCanvas]);
  const onCanvasLoaded = useCallback(() => {
    setCanvasState(state => state === "unavailable" || state === "failed" ? state : "loaded");
  }, []);

  const [deferredLayers, setDeferredLayers] = useState(
    EMPTY_DEFERRED_BROWSE_LAYERS,
  );
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    let refreshAt = 0;
    let refreshing = false;
    let rows: MapPinPlace[] | null = null;
    let current = false;
    let staleResponse = false;

    function checkPlaces() {
      window.clearTimeout(timer);
      if (!alive || refreshing || document.visibilityState !== "visible") return;
      const remaining = refreshAt - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(checkPlaces, remaining);
        return;
      }
      // Keep pins, filters and selection mounted through a slow or failed refresh.
      if (rows && current) {
        rows = withoutCurrentMapHours(rows);
        current = false;
        setPlaceLoad({ status: "ready", places: rows });
      }
      refreshing = true;
      void loadMapPlaces().then((payload) => {
        if (!alive) return;
        const timing = mapPlacesTiming(payload.generatedAt);
        // Give ISR one minute to regenerate. Back off if it still serves old data.
        refreshAt = staleResponse && !timing.current ? Date.now() + MAP_PLACES_MAX_AGE_MS : timing.refreshAt;
        staleResponse = !timing.current;
        current = timing.current;
        rows = payload.places;
        setPlaceLoad({ status: "ready", places: rows });
      }).catch(() => {
        if (!alive) return;
        if (!rows) setPlaceLoad({ status: "error", places: [] });
        refreshAt = Date.now() + MAP_PLACES_MAX_AGE_MS;
      }).finally(() => {
        refreshing = false;
        if (alive && rows) checkPlaces();
      });
    }

    const resume = () => {
      if (rows || refreshAt === 0) checkPlaces();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    checkPlaces();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [placeAttempt]);
  const needsOpeningSuggestion = !mapArrivalCarriesExplicitView(sp);
  useEffect(() => {
    if (placeLoad.status !== "ready") return;
    let alive = true;

    // Start secondary civic/event layer fetches non-blockingly right after the
    // committed place map resolves so initial places render first and live layers follow.
    // The opening suggestion is latched once. Explicit destinations never
    // use it. The visible Civic deck has its own checked telemetry.
    const groups: MapLayerGroup[] = ["context"];
    if (needsOpeningSuggestion) groups.push("signals");
    if (defaultEventPins) groups.push("events");
    for (const group of groups) {
      void loadMapLayers([group])
        .then((payload) => {
          if (alive) setDeferredLayers(payload);
        })
        .catch(() => {
          // Optional layers fail soft; committed places and basemap remain live.
        });
    }
    return () => {
      alive = false;
    };
  }, [defaultEventPins, needsOpeningSuggestion, placeLoad.status]);
  const [activeLayerGroups, setActiveLayerGroups] = useState<readonly MapLayerGroup[]>([]);
  const updateActiveLayerGroups = useCallback((groups: readonly MapLayerGroup[]) => {
    setActiveLayerGroups((prior) => prior.join(",") === groups.join(",") ? prior : groups);
  }, []);
  const show = useMemo(() => new Set(
    (sp.get("show") ?? "").split(",").map((value) => value.trim()).filter(Boolean),
  ), [sp]);
  // The county canvas has no layer toggle. A parking link owns this layer
  // while its URL is active, including when the renderer falls back to a list.
  const showParking = show.has("parking") || sp.get("intent") === "parking";
  useMapLayerRefresh(
    [
      ...(defaultEventPins ? ["events" as const] : []),
      ...(showParking ? ["parking" as const] : []),
      ...activeLayerGroups,
    ],
    setDeferredLayers,
    placeLoad.status === "ready",
  );
  // Expire evidence before deriving either collection. Otherwise the canvas
  // can retain an expired marker after the deck drops its open-only row.
  const { places: allPlaces, stamp: mapClock } = useTimedPins(placeLoad.places);
  const {
    civic,
    extraAmenities,
    amenities,
    trailLines,
    transitLines,
    municipalBoundaries,
    cemeteries,
    parking,
    weekEvents,
    foodTruckPins,
    roadWorkZones,
    floodContext,
    snowRoutes,
    scenicRoutes,
    coveredBridges,
    smartSignals,
    sourceHealth,
  } = deferredLayers;
  const intentParam = sp.get("intent") ?? undefined;
  const subParam = sp.get("sub") ?? undefined;
  const atParam = sp.get("at") ?? undefined;
  const amenityParam = sp.get("amenity") ?? undefined;

  const requestLayerGroups = useCallback((groups: readonly MapLayerGroup[]) => {
    void loadMapLayers(groups)
      .then(setDeferredLayers)
      .catch(() => {
        // The active tool remains selected and can be retried on a later tap.
      });
  }, []);

  useEffect(() => {
    if (placeLoad.status !== "ready") return;
    const requested = new Set<MapLayerGroup>();
    if (timeModeExplicit || musicTonight) {
      requested.add("events");
    }
    if (amenityParam) requested.add("amenities");
    if (show.has("trails") || show.has("cemeteries")) requested.add("outdoors");
    if (show.has("transit")) requested.add("transit");
    if (show.has("civic") || show.has("traffic") || show.has("incidents")) {
      requested.add("roads");
    }
    const requestedScope = parseScope(sp.get(SCOPE_PARAM));
    if (requestedScope && requestedScope !== "county") requested.add("boundaries");
    const scene = sp.get("scene");
    if (scene === "buses-now") requested.add("transit");
    if (scene === "roads-now") requested.add("roads");
    if (scene === "outside-now") {
      requested.add("outdoors");
      requested.add("amenities");
    }
    if (scene === "what-changed") requested.add("boundaries");
    if (requested.size > 0) requestLayerGroups([...requested]);
  }, [amenityParam, musicTonight, placeLoad.status, requestLayerGroups, show, sp, timeModeExplicit]);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number | null = null;

    const scheduleMinute = () => {
      if (timer !== null) window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      const delay = 60_000 - (Date.now() % 60_000) + 100;
      timer = window.setTimeout(() => {
        setNow(new Date());
        scheduleMinute();
      }, delay);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        setNow(new Date());
        scheduleMinute();
      } else if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    scheduleMinute();
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  // A town scope resolves to a fixed centroid; nearme/county don't.
  const scopeCenter = scopeCentroid(scope);

  // Deep-link a specific amenity layer on (/map?amenity=restroom,water).
  // Validate against the real tray group keys so a junk param can't
  // activate a nonexistent layer; undefined → clean map as before.
  const validAmenityGroups = new Set(AMENITY_GROUPS.map((g) => g.key));
  const initialAmenityGroups = amenityParam
    ? amenityParam.split(",").map((s) => s.trim()).filter((k) => validAmenityGroups.has(k))
    : undefined;

  // Where the map opens. Priority:
  //   1. an explicit deep-link camera — /map?at=lat,lng (sanity-bound to the
  //      county; a bad coord falls through),
  //   2. a TOWN scope — open on that town's centroid (this is the static
  //      initial view, so there's no jarring flyTo),
  //   3. otherwise the whole-county default. A "near me" scope
  //      carries no fixed point, so it falls here and is handled by
  //      recenterToKnownLocation below (fly to the device fix after mount).
  // Returns [lng, lat] for Mapbox; the ?at= row emits lat,lng.
  const parsedAt = ((): [number, number] | null => {
    if (atParam) {
      const m = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(atParam.trim());
      if (m) {
        const lat = +m[1];
        const lng = +m[2];
        if (lat >= 38.8 && lat <= 39.9 && lng >= -77.9 && lng <= -76.9) return [lng, lat];
      }
    }
    return null;
  })();
  // Parking dots appear at zoom 13.2. An unqualified garage link should
  // land on downtown, while coordinates and a named town retain priority.
  const parkingOverview = showParking && !parsedAt && !scopeTownSlug(explicitScope);
  const initialCenter = ((): [number, number] => {
    if (parsedAt) return parsedAt;
    if (parkingOverview) return [FREDERICK_CENTER.lng, FREDERICK_CENTER.lat];
    if (scopeCenter) return [scopeCenter.lng, scopeCenter.lat];
    return [-77.41, 39.46];
  })();
  const initialZoom = parsedAt || parkingOverview ? 14 : scopeCenter ? 13.4 : scope === "nearme" ? 14 : 9.6;
  // Near-me links still need a truthful whole-county fallback when no fresh,
  // in-county cached fix exists. AppMap lets a valid cached fix outrank these
  // bounds without auto-prompting for location.
  const initialBounds = !parsedAt && !parkingOverview && (scope === "county" || scope === "nearme")
    ? FREDERICK_COUNTY_BOUNDS
    : undefined;

  const dealsOn = sp.get("deals") === "today";
  const dealTime = dealsOn ? now.getTime() : null;
  // Match both the pins and the list against one collection. The full index
  // remains available for selected places and multi-stop plans outside it.
  const { linkedPlaces, linkedLabel, hasIntent } = useMemo(() => {
    const intent = getIntentByKey(intentParam);
    if (!intent && !dealsOn) return { linkedPlaces: allPlaces, linkedLabel: "", hasIntent: false };
    const sub = intent?.subIntents?.find(s => s.key === subParam);
    const offers = dealTime === null ? null : new Set(specialsToday
      .filter(offer => offer.admittedAt <= dealTime && dealTime < offer.expiresAt)
      .map(offer => offer.slug));
    return {
      hasIntent: Boolean(intent),
      linkedLabel: [sub?.label ?? intent?.label, dealsOn && "Today’s deals"].filter(Boolean).join(" · "),
      linkedPlaces: allPlaces.filter(place =>
        (!intent || intent.match(place)) && (!sub || sub.match(place)) &&
        (!offers || offers.has(place.slug))),
    };
  }, [allPlaces, intentParam, subParam, dealsOn, dealTime, specialsToday]);

  // Events as map pins, scoped to the active temporal window (?t=).
  // Per-mode counts drive the time-aware default-window pick
  // (dockCaption.defaultTimeMode) so the map never opens with zero event
  // pins when there are events one window over — and so the dock's When
  // word can name the window the map is genuinely showing. (Counts run
  // over the MAPPABLE week set — events without coordinates were never
  // drawn, so they don't influence the default pick.)
  const counts: Partial<Record<TimeMode, number>> = {};
  for (const mode of ["now", "tonight", "weekend", "all"] as const) {
    const pred = eventTimePredicate(mode, now);
    counts[mode] = weekEvents.filter((e) =>
      pred(e.starts_at, e.ends_at, e.is_all_day),
    ).length;
  }
  // ?music=tonight — the live-music lens: the event layer collapses to
  // tonight's confirmed shows (isLiveMusicEvent over the pin's own
  // category/venue/title — the same filter /live-music uses, so the map
  // and the radar can never disagree). Forces the tonight window.
  const timeMode: TimeMode = musicTonight
    ? "tonight"
    : timeModeExplicit
      ? tParam
      : defaultTimeMode(counts);

  const matchTime = eventTimePredicate(timeMode, now);
  const eventCells = new Set<string>();
  const events: EventPin[] = [];
  if (defaultEventPins || timeModeExplicit || musicTonight) {
    for (const e of weekEvents) {
      if (!matchTime(e.starts_at, e.ends_at, e.is_all_day)) continue;
      if (
        musicTonight &&
        !isLiveMusicEvent({ category: e.category, venue_place_slug: e.venue_place_slug, title: e.title })
      )
        continue;
      // Keep every occurrence at an accepted venue cell. AppMap groups these
      // into one count marker and a chronological drawer, so co-located events
      // are no longer silently discarded. Cap distinct cells (not events) to
      // keep the DOM marker budget bounded.
      const cell = `${e.lat.toFixed(4)}:${e.lng.toFixed(4)}`;
      if (!eventCells.has(cell)) {
        if (eventCells.size >= 80) continue;
        eventCells.add(cell);
      }
      events.push(e);
    }
  }

  // Count for the dock's Live-music chip: tonight's confirmed shows,
  // regardless of the active window (offered before you commit).
  const tonightPred = eventTimePredicate("tonight", now);
  const musicTonightCount = weekEvents.filter(
    (e) =>
      tonightPred(e.starts_at, e.ends_at, e.is_all_day) &&
      isLiveMusicEvent({ category: e.category, venue_place_slug: e.venue_place_slug, title: e.title }),
  ).length;

  // Map program phase 1: the moment-aware cold-open default. It may speak
  // ONLY on a truly clean arrival — any URL-carried view (layers, windows,
  // lenses, filters, searches, targets) means the visitor or a shared link
  // already chose, and the smart default stays silent. Latched once per
  // mount: the visibility-refresh `now` must not flip suggestions under a
  // person mid-session.
  const smartDefaultResolved = useRef(false);
  const [smartDefault, setSmartDefault] = useState<SmartMapDefault | null>(null);
  useEffect(() => {
    if (smartDefaultResolved.current || !smartSignals) return;
    smartDefaultResolved.current = true;
    if (mapArrivalCarriesExplicitView(sp)) return;
    const timer = window.setTimeout(() => {
      setSmartDefault(
        smartMapDefault(easternMoment(now), {
          ...smartSignals,
          musicTonightCount,
          parkingCount: parking.length,
        }),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [musicTonightCount, now, parking.length, smartSignals, sp]);

  const canvasPlaces = useMemo(() => {
    if (!spatialFilter.openNowOnly && spatialFilter.catFilter === "all") {
      return linkedPlaces;
    }
    return linkedPlaces.filter((place) => {
      if (
        spatialFilter.openNowOnly &&
        place.open_status?.state !== "open" &&
        place.open_status?.state !== "closing-soon"
      ) {
        return false;
      }
      if (
        spatialFilter.catFilter !== "all" &&
        !matchesSpatialVisualCategory(spatialFilter.catFilter, place.category)
      ) {
        return false;
      }
      return true;
    });
  }, [linkedPlaces, spatialFilter.catFilter, spatialFilter.openNowOnly]);

  if (placeLoad.status === "loading") {
    return (
      <MapLoadingScene
        height="100%"
        status="Loading Frederick County places."
      />
    );
  }

  if (placeLoad.status === "error") {
    const retryPlaces = () => {
      resetMapPlacesRequest();
      setCanvasState("waiting");
      setPlaceLoad({ status: "loading", places: [] });
      setPlaceAttempt((attempt) => attempt + 1);
    };
    if (initialAmenityGroups?.length) {
      return (
        <div className="h-full overflow-y-auto bg-[var(--app-bg)] pb-24">
          <AmenityFallbackList
            groups={initialAmenityGroups}
            amenities={amenities}
            extraAmenities={extraAmenities}
            town={scopeTownSlug(explicitScope ?? activeScope)}
            onRetry={retryPlaces}
          />
        </div>
      );
    }
    return (
      <div
        className="h-full overflow-y-auto px-4 py-4"
        style={{ background: "var(--app-bg-sunken)" }}
      >
        <div className="mx-auto max-w-lg">
          <CountyLocator town={scopeTownSlug(explicitScope ?? activeScope)} />
          <p role="alert"
            className="font-serif text-lg font-semibold"
            style={{ color: "var(--app-ink)" }}
          >
            The place layer did not load.
          </p>
          <p className="mt-1 text-sm" style={{ color: "var(--app-ink-2)" }}>
            The map kept your view. Try the place layer again.
          </p>
          <button
            type="button"
            className="tap-44 mt-4 min-h-11 rounded-[var(--app-radius-md)] border px-4 text-sm font-semibold"
            style={{
              borderColor: "var(--app-control-border)",
              background: "var(--app-bg-elevated-solid)",
              color: "var(--app-ink)",
            }}
            onClick={retryPlaces}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <AppMapClient
      places={canvasPlaces}
      civic={civic}
      extraAmenities={extraAmenities}
      amenities={amenities}
      trailLines={trailLines}
      scenicRoutes={scenicRoutes}
      coveredBridges={coveredBridges}
      transitLines={transitLines}
      municipalBoundaries={municipalBoundaries}
      countyBoundary={countyBoundary}
      cemeteries={cemeteries}
      parking={parking}
      events={events}
      marcStations={marcStations}
      foodTruckPins={foodTruckPins}
      roadWorkZones={roadWorkZones}
      floodContext={floodContext}
      snowRoutes={snowRoutes}
      smartDefault={smartDefault}
      sceneContext={{
        outdoorSafetyHold: smartSignals?.outdoorSafetyHold ?? null,
        conditions: smartSignals?.conditionsStatus ?? "unavailable",
      }}
      mapLayerSourceHealth={sourceHealth}
      onLayerDemand={requestLayerGroups}
      onActiveLayerGroupsChange={updateActiveLayerGroups}
      onMapInstance={handleMapInstance}
      onPickPlaceSlug={(slug) => {
        setCanvasPickedCluster(null);
        setCanvasPickedLandmark(null);
        setCanvasPickedSlug(slug);
      }}
      onPickCluster={(cluster) => {
        setCanvasPickedLandmark(null);
        setCanvasPickedCluster(cluster);
      }}
      onPickLandmark={(landmarkId) => {
        setCanvasPickedCluster(null);
        setCanvasPickedLandmark(landmarkId);
      }}
      onWebglUnavailable={() => setCanvasState("unavailable")}
      onCanvasLoaded={onCanvasLoaded}
      onCanvasFailure={() => setCanvasState("failed")}
      canvasDelayed={canvasState === "slow"}
      showHistoricLayer={showHistoricLayer}
      showPhotosLayer={showPhotosLayer}
      fullBleed
      // Center on the user's known location and measure from there when
      // arriving via a category tile (?intent=…) OR under a "near me" scope
      // (which carries no fixed centroid — the device fix IS its center).
      // A TOWN scope wins over the intent-recenter, though: the user picked
      // that lens deliberately, so its centroid (initialCenter) holds.
      recenterToKnownLocation={
        !parsedAt &&
        scope !== "county" &&
        (hasIntent || scope === "nearme") &&
        !scopeCenter
      }
      // Show the county by default — never an empty map. The curated
      // places ride a CLUSTERED source, so "all ~1,700" reads as tidy
      // numbered bubbles; the dock REFINES rather than gates.
      pinpointDefault={false}
      initialCenter={initialCenter}
      initialZoom={initialZoom}
      initialBounds={initialBounds}
      cameraMinZoom={FREDERICK_BROWSE_MIN_ZOOM}
      cameraMaxBounds={FREDERICK_BROWSE_MAX_BOUNDS}
      fallbackTown={scopeTownSlug(explicitScope ?? activeScope)}
      initialAmenityGroups={initialAmenityGroups}
      onPickEventSlug={(slug, startsAt) => {
        const occurrence = events.find(e => e.slug === slug && e.starts_at === startsAt);
        if (!occurrence) return;
        const href = mapEventDestination(occurrence, explicitScope ?? activeScope);
        if (href) router.push(href);
      }}
    >
      <SpatialInstrumentOverlay
        mapClock={mapClock}
        places={allPlaces}
        linkedPlaces={linkedPlaces}
        linkedLabel={linkedLabel}
        placesStatus={placeLoad.status}
        showParking={showParking}
        webglUnavailable={canvasState === "unavailable"}
        canvasFailed={canvasState === "failed"}
        canvasDelayed={canvasState === "slow"}
        onRetryPlaces={() => {
          setCanvasState("waiting");
          setPlaceLoad({ status: "loading", places: [] });
          setPlaceAttempt((n) => n + 1);
        }}
        events={events}
        adapter={adapter}
        mapReadyVersion={mapReadyVersion}
        externalSelectedSlug={canvasPickedSlug}
        onPlacePickConsumed={() => setCanvasPickedSlug(null)}
        externalClusterPick={canvasPickedCluster}
        onClearClusterPick={() => setCanvasPickedCluster(null)}
        externalLandmarkId={canvasPickedLandmark}
        onClearLandmark={() => setCanvasPickedLandmark(null)}
        showHistoricLayer={showHistoricLayer}
        onToggleHistoricLayer={() => setShowHistoricLayer((v) => !v)}
        showPhotosLayer={showPhotosLayer}
        onTogglePhotosLayer={() => setShowPhotosLayer((v) => !v)}
        onSpatialFilterChange={handleSpatialFilterChange}
      />
    </AppMapClient>
  );
}
