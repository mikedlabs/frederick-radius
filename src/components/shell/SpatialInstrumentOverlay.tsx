"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import type { EventPin, MapPinPlace } from "@/components/map/types";
import { FREDERICK_COUNTY_BOUNDS } from "@/components/map/constants";
import FloatingStatusCapsule from "@/components/shell/FloatingStatusCapsule";
import SpatialBottomSheet from "@/components/shell/SpatialBottomSheet";
import SpatialCommandDeck, {
  SpatialIntelligenceContent,
  type SpatialTelemetryState,
} from "@/components/shell/SpatialCommandDeck";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import {
  computeSpatialPadding,
  useViewportPaddingSync,
  type SheetSnapPoint,
} from "@/hooks/useViewportPaddingSync";
import { getAppearance, subscribeAppearance, type Appearance } from "@/lib/appearance";
import {
  computeFrederickGoldenHour,
  getMunicipalRadarNotices,
} from "@/lib/civic/municipalRadar";
import { getLandmarkPhoto } from "@/lib/integrations/wikimedia";
import { buildRadiusLoop, parseLoopParam, serializeLoopParam } from "@/lib/loops/radiusLoops";
import { resolveTemporalWindow, sequencePlacesForNow } from "@/lib/now/temporalNowEngine";
import {
  getScope,
  parseScope,
  scopeTownSlug,
  setScope,
  subscribeScopeChange,
} from "@/lib/scope";
import { resolveWithElasticRadiusFallback } from "@/lib/spatial/elasticRadiusFallback";
import { MapAdapter, type UnderlyingGLMap } from "@/lib/spatial/MapAdapter";
import { buildSemanticLayerSpecs } from "@/lib/spatial/semanticZoomLayers";

function parseSnapParam(raw: string | null): SheetSnapPoint {
  if (raw === "half" || raw === "expanded" || raw === "peek") return raw;
  return "peek";
}

function buildInitialTelemetry(townSlug: string | null): SpatialTelemetryState {
  const now = new Date();
  return {
    temporal: resolveTemporalWindow(now),
    goldenHour: computeFrederickGoldenHour(now),
    nws: {
      activeCount: 0,
      headline: null,
      hasRainOrSnowAlert: false,
      hasWindAdvisory: false,
    },
    gauges: [
      {
        siteCode: "01643000",
        name: "Monocacy River at Jug Bridge",
        gageHeightFt: 2.84,
        dischargeCfs: 410,
        status: "normal",
        observedAt: null,
      },
      {
        siteCode: "01637500",
        name: "Catoctin Creek near Middletown",
        gageHeightFt: 1.92,
        dischargeCfs: 68,
        status: "normal",
        observedAt: null,
      },
    ],
    radar: getMunicipalRadarNotices(townSlug),
  };
}

export default function SpatialInstrumentOverlay({
  places,
  events,
  adapter,
  mapReadyVersion,
  externalSelectedSlug,
}: {
  places: MapPinPlace[];
  events: EventPin[];
  adapter: MapAdapter;
  mapReadyVersion: number;
  externalSelectedSlug?: string | null;
}) {
  const sp = useSearchParams();
  const appearance = useSyncExternalStore<Appearance>(
    subscribeAppearance,
    getAppearance,
    () => "dark",
  );
  const activeScope = useSyncExternalStore(subscribeScopeChange, getScope, () => null);

  const initialTown = useMemo(() => {
    const fromTownParam = sp.get("town")?.trim().toLowerCase();
    if (fromTownParam && MUNICIPALITY_BY_SLUG[fromTownParam]) return fromTownParam;
    const fromInParam = scopeTownSlug(parseScope(sp.get("in")));
    if (fromInParam && MUNICIPALITY_BY_SLUG[fromInParam]) return fromInParam;
    return scopeTownSlug(activeScope);
  }, [activeScope, sp]);

  const [selectedTownSlug, setSelectedTownSlug] = useState<string | null>(initialTown);
  const [snap, setSnap] = useState<SheetSnapPoint>(() =>
    parseSnapParam(sp.get("snap")),
  );
  const [measuredSheetPx, setMeasuredSheetPx] = useState<number | undefined>(undefined);
  const [openNowOnly, setOpenNowOnly] = useState<boolean>(
    () => sp.get("open") === "now" || sp.get("open") === "true",
  );
  const [showWalkingRings, setShowWalkingRings] = useState<boolean>(
    () => sp.get("rings") === "1" || Boolean(sp.get("pin") || sp.get("place")),
  );
  const [selectedPlaceSlug, setSelectedPlaceSlug] = useState<string | null>(
    () => sp.get("pin")?.trim() || sp.get("place")?.trim() || null,
  );
  const [loopSlugs, setLoopSlugs] = useState<string[]>(() =>
    parseLoopParam(sp.get("loop")),
  );
  const [telemetry, setTelemetry] = useState<SpatialTelemetryState>(() =>
    buildInitialTelemetry(initialTown),
  );
  const didInitialUrlFlyRef = useRef(false);

  // Keep camera padding synchronized with live mobile sheet height & desktop 420px deck
  useViewportPaddingSync({
    adapter,
    snap,
    measuredSheetPx,
    enabled: true,
  });

  // Shallow URL state synchronization (?in=&town=&pin=&snap=&loop=&open=now)
  const syncShallowUrl = useCallback(
    (patch: {
      town?: string | null;
      pin?: string | null;
      snap?: SheetSnapPoint;
      loop?: string[];
      openNow?: boolean;
    }) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if ("town" in patch) {
        if (patch.town) {
          url.searchParams.set("in", patch.town);
          url.searchParams.set("town", patch.town);
        } else {
          url.searchParams.delete("in");
          url.searchParams.delete("town");
        }
      }
      if ("pin" in patch) {
        if (patch.pin) url.searchParams.set("pin", patch.pin);
        else url.searchParams.delete("pin");
      }
      if ("snap" in patch && patch.snap) {
        if (patch.snap === "peek") url.searchParams.delete("snap");
        else url.searchParams.set("snap", patch.snap);
      }
      if ("loop" in patch && patch.loop) {
        if (patch.loop.length > 0) {
          url.searchParams.set("loop", serializeLoopParam(patch.loop));
        } else {
          url.searchParams.delete("loop");
        }
      }
      if ("openNow" in patch) {
        if (patch.openNow) url.searchParams.set("open", "now");
        else url.searchParams.delete("open");
      }
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    },
    [],
  );

  // Fetch cached server civic telemetry (NWS alerts, USGS gauges, Golden Hour, Municipal Radar)
  useEffect(() => {
    let alive = true;
    const qs = selectedTownSlug ? `?town=${encodeURIComponent(selectedTownSlug)}` : "";
    fetch(`/api/civic/telemetry${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: (SpatialTelemetryState & { ok?: boolean }) | null) => {
        if (!alive || !json?.ok) return;
        setTelemetry({
          temporal: json.temporal,
          goldenHour: json.goldenHour,
          nws: json.nws,
          gauges: json.gauges,
          radar: json.radar,
        });
      })
      .catch(() => {
        if (alive) {
          setTelemetry((prev) => ({
            ...prev,
            radar: getMunicipalRadarNotices(selectedTownSlug),
          }));
        }
      });
    return () => {
      alive = false;
    };
  }, [selectedTownSlug]);

  const placeBySlug = useMemo(
    () => new Map(places.map((p) => [p.slug, p])),
    [places],
  );

  const selectedPlace = useMemo(
    () => (selectedPlaceSlug ? placeBySlug.get(selectedPlaceSlug) ?? null : null),
    [placeBySlug, selectedPlaceSlug],
  );

  // Compute Temporal Now ranking + Anti-Ghost-Town Elastic Radius Fallback
  const { elasticEnvelope } = useMemo(() => {
    const candidates = places.map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      subcategories: p.subcategories,
      municipality: p.municipality,
      geom: p.geom,
      is_verified: p.is_verified,
      feature_score: p.feature_score,
      hasCuratedPhoto: Boolean(getLandmarkPhoto(p.slug)),
      openStatusState: p.open_status?.state,
    }));

    // Honor precomputed open_status on MapPinPlace alongside hours
    const filteredByOpen = openNowOnly
      ? candidates.filter((c) => {
          const raw = placeBySlug.get(c.slug);
          return (
            raw?.open_status?.state === "open" ||
            raw?.open_status?.state === "closing-soon"
          );
        })
      : candidates;

    const sequenced = sequencePlacesForNow(filteredByOpen, {
      weather: {
        hasRainOrSnowAlert: telemetry.nws.hasRainOrSnowAlert,
        hasWindAdvisory: telemetry.nws.hasWindAdvisory,
        conditionSummary: telemetry.nws.headline ?? undefined,
      },
      openRightNowOnly: false, // already filtered above using MapPinPlace.open_status
      limit: 200,
    });

    const decorated = sequenced.items.map((item) => {
      const raw = placeBySlug.get(item.slug);
      const isPlaceOpen =
        raw?.open_status?.state === "open" ||
        raw?.open_status?.state === "closing-soon" ||
        item.openRightNow;
      return {
        ...item,
        openRightNow: isPlaceOpen,
        geom: raw?.geom ?? null,
      };
    });

    const elastic = resolveWithElasticRadiusFallback(decorated, selectedTownSlug, {
      maxCorridorDriveMinutes: 12,
      limit: 24,
    });

    return { elasticEnvelope: elastic };
  }, [openNowOnly, placeBySlug, places, selectedTownSlug, telemetry.nws]);

  // Compute active multi-stop Radius Loop
  const activeLoop = useMemo(() => {
    if (loopSlugs.length === 0) return null;
    const stops = loopSlugs
      .map((slug) => placeBySlug.get(slug))
      .filter((p): p is MapPinPlace => Boolean(p?.geom))
      .map((p) => ({
        slug: p.slug,
        name: p.name,
        category: p.category,
        municipality: p.municipality,
        geom: p.geom,
      }));
    if (stops.length === 0) return null;
    return buildRadiusLoop(stops);
  }, [loopSlugs, placeBySlug]);

  // Municipality live pulse counts for Tier 1 GPU GeoJSON polygons/centroids
  const countsBySlug = useMemo(() => {
    const acc: Record<string, { activePlaces: number; liveEvents: number }> = {};
    for (const p of places) {
      const entry = (acc[p.municipality] ??= { activePlaces: 0, liveEvents: 0 });
      if (p.open_status?.state === "open" || p.open_status?.state === "closing-soon") {
        entry.activePlaces += 1;
      }
    }
    for (const ev of events) {
      const town = ev.municipality ?? "frederick";
      const entry = (acc[town] ??= { activePlaces: 0, liveEvents: 0 });
      entry.liveEvents += 1;
    }
    return acc;
  }, [events, places]);

  // Sync Obsidian Dark / Editorial Daylight + 3-Tier GPU GeoJSON layers + Loop Polyline
  useEffect(() => {
    if (!adapter.isAttached()) return;
    adapter.setThemeStyle(appearance);

    const ringOrigin =
      selectedPlace?.geom ??
      (showWalkingRings ? { lng: -77.4105, lat: 39.4143 } : null);

    const specs = buildSemanticLayerSpecs({
      countsBySlug,
      activePin: ringOrigin,
      showWalkingRings: Boolean(ringOrigin && (showWalkingRings || selectedPlace)),
      appearance,
    });

    for (const spec of specs) {
      adapter.syncGeoJSONLayer(spec);
    }

    adapter.syncGeoJSONLayer({
      sourceId: "fr-radius-loop-route",
      data: activeLoop?.routeGeoJSON ?? { type: "FeatureCollection", features: [] },
      layers: [
        {
          id: "fr-radius-loop-line",
          type: "line",
          paint: {
            "line-color": "#FF4F17",
            "line-width": 3,
            "line-dasharray": [2, 1.5],
          },
        },
      ],
    });
  }, [
    activeLoop,
    adapter,
    appearance,
    countsBySlug,
    mapReadyVersion,
    selectedPlace,
    showWalkingRings,
  ]);

  // Handle initial deep-link URL (?town=... or ?pin=...) once map attaches
  useEffect(() => {
    if (didInitialUrlFlyRef.current || !adapter.isAttached()) return;
    didInitialUrlFlyRef.current = true;
    if (selectedPlace?.geom) {
      const nextSnap: SheetSnapPoint = snap === "peek" ? "half" : snap;
      const isDesktop = typeof window !== "undefined" && window.innerWidth >= 1024;
      const pad = computeSpatialPadding({
        isDesktop,
        snap: nextSnap,
        viewportHeight: typeof window !== "undefined" ? window.innerHeight : 844,
      });
      adapter.setViewportPadding(pad, false);
      adapter.flyTo({
        center: [selectedPlace.geom.lng, selectedPlace.geom.lat],
        zoom: 15.2,
        duration: 450,
      });
    } else if (selectedTownSlug && MUNICIPALITY_BY_SLUG[selectedTownSlug]) {
      const town = MUNICIPALITY_BY_SLUG[selectedTownSlug]!;
      adapter.flyTo({
        center: [town.centroid.lng, town.centroid.lat],
        zoom: 13.5,
        duration: 500,
      });
    }
  }, [adapter, mapReadyVersion, selectedPlace, selectedTownSlug, snap]);

  const handleSelectTown = useCallback(
    (slug: string | null) => {
      setSelectedTownSlug(slug);
      setScope(slug ? (`town:${slug}` as const) : "county");
      syncShallowUrl({ town: slug });
      if (slug && MUNICIPALITY_BY_SLUG[slug]) {
        const town = MUNICIPALITY_BY_SLUG[slug]!;
        adapter.flyTo({
          center: [town.centroid.lng, town.centroid.lat],
          zoom: 13.5,
        });
      } else {
        adapter.fitBounds({ bounds: FREDERICK_COUNTY_BOUNDS, maxZoom: 11 });
      }
    },
    [adapter, syncShallowUrl],
  );

  const handleSelectPlaceSlug = useCallback(
    (slug: string) => {
      setSelectedPlaceSlug(slug);
      setShowWalkingRings(true);
      const target = placeBySlug.get(slug);
      const nextSnap: SheetSnapPoint = snap === "peek" ? "half" : snap;
      if (nextSnap !== snap) {
        setSnap(nextSnap);
      }
      syncShallowUrl({ pin: slug, snap: nextSnap });

      if (target?.geom && typeof window !== "undefined") {
        const isDesktop = window.innerWidth >= 1024;
        const pad = computeSpatialPadding({
          isDesktop,
          snap: nextSnap,
          viewportHeight: window.innerHeight,
        });
        adapter.setViewportPadding(pad, false);
        adapter.flyTo({
          center: [target.geom.lng, target.geom.lat],
          zoom: 15.2,
        });
      }
    },
    [adapter, placeBySlug, snap, syncShallowUrl],
  );

  const handleClearSelectedPlace = useCallback(() => {
    setSelectedPlaceSlug(null);
    syncShallowUrl({ pin: null });
  }, [syncShallowUrl]);

  useEffect(() => {
    if (externalSelectedSlug) {
      handleSelectPlaceSlug(externalSelectedSlug);
    }
  }, [externalSelectedSlug, handleSelectPlaceSlug]);

  const handleSnapChange = useCallback(
    (next: SheetSnapPoint) => {
      setSnap(next);
      syncShallowUrl({ snap: next });
    },
    [syncShallowUrl],
  );

  const handleToggleOpenNow = useCallback(() => {
    setOpenNowOnly((prev) => {
      const next = !prev;
      syncShallowUrl({ openNow: next });
      return next;
    });
  }, [syncShallowUrl]);

  const handleToggleLoopStop = useCallback(
    (slug: string) => {
      setLoopSlugs((prev) => {
        const exists = prev.includes(slug);
        const next = exists ? prev.filter((s) => s !== slug) : [...prev, slug].slice(0, 6);
        syncShallowUrl({ loop: next });
        return next;
      });
    },
    [syncShallowUrl],
  );

  const handleLoadPresetLoop = useCallback(
    (presetSlugs: ReadonlyArray<string>) => {
      const available = presetSlugs.filter((s) => placeBySlug.has(s));
      const fallback =
        available.length >= 2
          ? available
          : elasticEnvelope.results.slice(0, 3).map((r) => r.item.slug);
      setLoopSlugs([...fallback]);
      syncShallowUrl({ loop: [...fallback] });
    },
    [elasticEnvelope.results, placeBySlug, syncShallowUrl],
  );

  const handleClearLoop = useCallback(() => {
    setLoopSlugs([]);
    syncShallowUrl({ loop: [] });
  }, [syncShallowUrl]);

  const openUnifiedSearch = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fr:open-search"));
    }
  }, []);

  const sharedProps = {
    selectedTownSlug,
    onSelectTown: handleSelectTown,
    openNowOnly,
    onToggleOpenNow: handleToggleOpenNow,
    showWalkingRings,
    onToggleWalkingRings: () => setShowWalkingRings((v) => !v),
    onOpenSearch: openUnifiedSearch,
    telemetry,
    elasticBannerCopy: elasticEnvelope.bannerCopy,
    usedElasticFallback: elasticEnvelope.usedElasticFallback,
    corridorResults: elasticEnvelope.results,
    selectedPlace,
    onSelectPlaceSlug: handleSelectPlaceSlug,
    onClearSelectedPlace: handleClearSelectedPlace,
    activeLoop,
    onToggleLoopStop: handleToggleLoopStop,
    onLoadPresetLoop: handleLoadPresetLoop,
    onClearLoop: handleClearLoop,
  };

  const scopeTitle = selectedTownSlug
    ? MUNICIPALITY_BY_SLUG[selectedTownSlug]?.name ?? "Frederick County"
    : "Frederick County";

  return (
    <div
      data-spatial-viewport-lock="true"
      data-spatial-instrument="active"
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: "var(--z-map-drawer)" }}
    >
      {/* Mobile (< lg) Floating Top Status Capsule */}
      <div
        className="pointer-events-none absolute inset-x-2.5 top-2.5 lg:hidden"
        style={{ zIndex: "var(--z-sticky)" }}
      >
        <FloatingStatusCapsule
          selectedTownSlug={selectedTownSlug}
          onSelectTown={handleSelectTown}
          telemetryBadge={
            telemetry.nws.headline
              ? `Alert · ${telemetry.nws.activeCount}`
              : telemetry.goldenHour.badge
          }
          hasWeatherAlert={telemetry.nws.activeCount > 0}
          onOpenSearch={openUnifiedSearch}
        />
      </div>

      {/* Desktop (>= lg) 420px Left Editorial Command Deck */}
      <SpatialCommandDeck {...sharedProps} />

      {/* Mobile (< lg) 3-Snap Tactile Physics Bottom Sheet */}
      <SpatialBottomSheet
        snap={snap}
        onSnapChange={handleSnapChange}
        onMeasuredHeight={setMeasuredSheetPx}
        headerSummary={
          <div>
            <p
              className="telemetry-mono truncate text-[10px] font-bold uppercase tracking-[0.1em]"
              style={{ color: "var(--app-live-text)" }}
            >
              {telemetry.temporal.headline} · {telemetry.goldenHour.badge}
            </p>
            <p
              className="editorial-heading truncate text-[14px] font-extrabold"
              style={{ color: "var(--app-ink)" }}
            >
              {selectedPlace
                ? selectedPlace.name
                : `${scopeTitle} · ${elasticEnvelope.results.length} active`}
            </p>
          </div>
        }
      >
        <SpatialIntelligenceContent {...sharedProps} />
      </SpatialBottomSheet>
    </div>
  );
}

export function useMapAdapterBridge() {
  const [adapter] = useState(() => new MapAdapter(null, "mapbox"));
  const [mapReadyVersion, setMapReadyVersion] = useState(0);

  const handleMapInstance = useCallback(
    (map: UnderlyingGLMap) => {
      adapter.attach(map);
      setMapReadyVersion((v) => v + 1);
    },
    [adapter],
  );

  return { adapter, mapReadyVersion, handleMapInstance };
}
