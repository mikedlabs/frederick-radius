"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCurrentPins } from "@/components/map/useCurrentPins";
import type { EventPin, MapPinPlace } from "@/components/map/types";
import { FREDERICK_COUNTY_BOUNDS } from "@/components/map/constants";
import FloatingStatusCapsule from "@/components/shell/FloatingStatusCapsule";
import SpatialBottomSheet from "@/components/shell/SpatialBottomSheet";
import SpatialCommandDeck, {
  SpatialIntelligenceContent,
  civicBadge,
  matchesSpatialVisualCategory,
  type DeckTab,
  type SpatialTelemetryState,
  type VisualFilterKey,
} from "@/components/shell/SpatialCommandDeck";
import { requestFind } from "@/lib/findBridge";
import { usePlaceSheet } from "@/components/place/PlaceSheetProvider";
import { browseReturnLabel, normalizeBrowseReturnTo } from "@/lib/browse-return";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { THEN_NOW_LANDMARKS } from "@/data/then-now-landmarks";
import type { SovereignClusterPick } from "@/components/map/SovereignCountyCanvas";
import {
  computeSpatialPadding,
  useViewportPaddingSync,
  type SheetSnapPoint,
} from "@/hooks/useViewportPaddingSync";
import { getAppearance, subscribeAppearance, type Appearance } from "@/lib/appearance";
import {
  computeFrederickGoldenHour,
  getMunicipalRadarNotices,
} from "@/lib/civic/municipalRadarClient";
import { getLandmarkPhoto } from "@/lib/integrations/wikimedia";
import { buildRadiusLoop, parseLoopParam, serializeLoopParam } from "@/lib/loops/radiusLoops";
import { resolveTemporalWindow, sequencePlacesForNow } from "@/lib/now/temporalNowEngine";
import { readResumedMapTabView, rememberMapTabView } from "@/lib/primary-tab-session";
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

const DESKTOP_DECK_MEDIA = "(min-width: 1024px)";

function subscribeDesktopDeck(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia(DESKTOP_DECK_MEDIA);
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }
  mq.addListener(onChange);
  return () => mq.removeListener(onChange);
}

function getDesktopDeckSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(DESKTOP_DECK_MEDIA).matches;
}

function getDesktopDeckServerSnapshot(): boolean {
  return false;
}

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
      status: "checking",
      checkedAt: null,
      validUntil: null,
      activeCount: 0,
      headline: null,
      hasRainOrSnowAlert: false,
      hasWindAdvisory: false,
    },
    gauges: [
      {
        siteCode: "01643000",
        name: "Monocacy River at Jug Bridge",
        gageHeightFt: null,
        dischargeCfs: null,
        status: "unavailable",
        observedAt: null,
      },
      {
        siteCode: "01637500",
        name: "Catoctin Creek near Middletown",
        gageHeightFt: null,
        dischargeCfs: null,
        status: "unavailable",
        observedAt: null,
      },
    ],
    radar: getMunicipalRadarNotices(townSlug),
  };
}

export default function SpatialInstrumentOverlay({
  places: allPins,
  linkedPlaces: linkedPins,
  linkedLabel,
  placesStatus = "ready",
  showParking = false,
  webglUnavailable = false,
  canvasDelayed = false,
  canvasFailed = false,
  onRetryPlaces,
  events,
  adapter,
  mapReadyVersion,
  externalSelectedSlug,
  onPlacePickConsumed,
  externalClusterPick,
  onClearClusterPick,
  externalLandmarkId,
  onClearLandmark,
  showHistoricLayer = false,
  onToggleHistoricLayer,
  showPhotosLayer = false,
  onTogglePhotosLayer,
  onSpatialFilterChange,
}: {
  places: MapPinPlace[];
  linkedPlaces?: MapPinPlace[];
  linkedLabel?: string;
  placesStatus?: "loading" | "ready" | "error";
  showParking?: boolean;
  webglUnavailable?: boolean;
  canvasDelayed?: boolean;
  canvasFailed?: boolean;
  onRetryPlaces?: () => void;
  events: EventPin[];
  adapter: MapAdapter;
  mapReadyVersion: number;
  externalSelectedSlug?: string | null;
  onPlacePickConsumed?: () => void;
  externalClusterPick?: SovereignClusterPick | null;
  onClearClusterPick?: () => void;
  externalLandmarkId?: string | null;
  onClearLandmark?: () => void;
  showHistoricLayer?: boolean;
  onToggleHistoricLayer?: () => void;
  showPhotosLayer?: boolean;
  onTogglePhotosLayer?: () => void;
  onSpatialFilterChange?: (filter: {
    openNowOnly: boolean;
    catFilter: VisualFilterKey;
  }) => void;
}) {
  const places = useCurrentPins(allPins);
  const linkedPlaces = useCurrentPins(linkedPins ?? places);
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
  const [searchQuery, setSearchQuery] = useState<string>(() => sp.get("q")?.trim() ?? "");
  const [snap, setSnap] = useState<SheetSnapPoint>(() => {
    const explicitSnap = sp.get("snap");
    if (explicitSnap) return parseSnapParam(explicitSnap);
    return sp.get("pin")?.trim() || sp.get("place")?.trim() || sp.get("q")?.trim()
      ? "half"
      : "peek";
  });
  const [userAdjustedSnap, setUserAdjustedSnap] = useState(false);
  const isDesktopDeck = useSyncExternalStore(
    subscribeDesktopDeck,
    getDesktopDeckSnapshot,
    getDesktopDeckServerSnapshot,
  );
  // Only lift an untouched phone peek. Never change the URL, a shared
  // height or a deliberate snap, even when the canvas finishes late.
  const [readingList, setReadingList] = useState(false);
  const requestedSnap = sp.get("snap");
  const sharedHeight = requestedSnap === "peek" || requestedSnap === "half" || requestedSnap === "expanded";
  const automatic = !userAdjustedSnap && !sharedHeight && !isDesktopDeck;
  const showDelayedList = automatic && (canvasDelayed || readingList) && snap === "peek";
  const keepListOpen = (event: React.SyntheticEvent) => {
    if (showDelayedList && !readingList && event.target instanceof Element &&
      event.target.closest("[data-sheet-scroll-body]")) setReadingList(true);
  };
  const effectiveSnap: SheetSnapPoint =
    showDelayedList || (automatic && (webglUnavailable || canvasFailed)) ? "expanded" : snap;
  const [measuredSheetPx, setMeasuredSheetPx] = useState<number | undefined>(undefined);
  const [openNowOnly, setOpenNowOnly] = useState<boolean>(
    () => sp.get("open") === "now" || sp.get("open") === "true",
  );
  const [showWalkingRings, setShowWalkingRings] = useState<boolean>(
    () => sp.get("rings") === "1" || Boolean(sp.get("pin") || sp.get("place")),
  );
  const [selectedPlaceSlug, setSelectedPlaceSlug] = useState<string | null>(
    () => sp.get("place")?.trim() || sp.get("pin")?.trim() || null,
  );
  const { openSheetBySlug } = usePlaceSheet();
  const returnToHref = useMemo(
    () => normalizeBrowseReturnTo(sp.get("returnTo")),
    [sp],
  );
  const returnToLabel = useMemo(
    () => browseReturnLabel(returnToHref),
    [returnToHref],
  );
  const [loopSlugs, setLoopSlugs] = useState<string[]>(() =>
    parseLoopParam(sp.get("loop")),
  );
  const [activeTab, setActiveTab] = useState<DeckTab>(() =>
    parseLoopParam(sp.get("loop")).length > 0 ? "loops" : "spots",
  );
  const [catFilter, setCatFilter] = useState<VisualFilterKey>("all");
  const [telemetry, setTelemetry] = useState<SpatialTelemetryState>(() =>
    buildInitialTelemetry(initialTown),
  );
  const didInitialUrlFlyRef = useRef(false);
  const lastSyncedScopeTownRef = useRef<string | null>(scopeTownSlug(activeScope));

  // Notify BrowseMapClient whenever Open Right Now or category filter changes so
  // live WebGL map pins/clusters filter in lockstep with the command deck.
  useEffect(() => {
    onSpatialFilterChange?.({ openNowOnly, catFilter });
  }, [catFilter, onSpatialFilterChange, openNowOnly]);

  // Keep map lens synchronized when SideRail or TopBar switches town scope.
  useEffect(() => {
    const scopeTown = scopeTownSlug(activeScope);
    if (scopeTown === lastSyncedScopeTownRef.current) return;
    lastSyncedScopeTownRef.current = scopeTown;
    setSelectedTownSlug(scopeTown);
    if (!adapter.isAttached()) return;
    if (scopeTown && MUNICIPALITY_BY_SLUG[scopeTown]) {
      const town = MUNICIPALITY_BY_SLUG[scopeTown]!;
      adapter.flyTo({
        center: [town.centroid.lng, town.centroid.lat],
        zoom: 13.5,
      });
    } else {
      adapter.fitBounds({ bounds: FREDERICK_COUNTY_BOUNDS, maxZoom: 11 });
    }
  }, [activeScope, adapter]);

  // Keep camera padding synchronized with live mobile sheet height & desktop 420px deck
  useViewportPaddingSync({
    adapter,
    snap: effectiveSnap,
    measuredSheetPx,
    enabled: true,
  });

  // Shallow URL state synchronization (?in=&town=&place=&q=&snap=&loop=&open=now)
  const syncShallowUrl = useCallback(
    (
      patch: {
        town?: string | null;
        pin?: string | null;
        query?: string | null;
        snap?: SheetSnapPoint;
        loop?: string[];
        openNow?: boolean;
        clearCollection?: boolean;
      },
      options: { push?: boolean } = {},
    ) => {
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
        url.searchParams.delete("pin");
        if (patch.pin) url.searchParams.set("place", patch.pin);
        else url.searchParams.delete("place");
      }
      if ("query" in patch) {
        if (patch.query?.trim()) url.searchParams.set("q", patch.query.trim());
        else url.searchParams.delete("q");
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
      if (patch.clearCollection) {
        if (url.searchParams.get("intent") !== "parking") url.searchParams.delete("intent");
        url.searchParams.delete("sub");
        url.searchParams.delete("deals");
      }
      if ("openNow" in patch) {
        if (patch.openNow) url.searchParams.set("open", "now");
        else url.searchParams.delete("open");
      }
      const nextHref = `${url.pathname}${url.search}${url.hash}`;
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (patch.clearCollection) {
        // The parent reads the linked collection via useSearchParams. Let
        // Next sync it instead of passing through a router-owned state object.
        window.history.replaceState(null, "", nextHref);
      } else if (options.push && nextHref !== currentHref) {
        window.history.pushState(window.history.state, "", nextHref);
      } else {
        window.history.replaceState(window.history.state, "", nextHref);
      }
      rememberMapTabView(nextHref, { q: url.searchParams.get("q") ?? "" });
    },
    [],
  );

  // Sync browser Back/Forward selection changes cleanly with URL ?place= / ?q=.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      setSelectedPlaceSlug(params.get("place")?.trim() || params.get("pin")?.trim() || null);
      setSearchQuery(params.get("q")?.trim() ?? "");
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Honor private in-memory query handoff when returning via the primary Map tab,
  // while letting any explicit URL ?q= (including empty ?q=) win unconditionally.
  // Runs BEFORE rememberMapTabView writes so mount does not overwrite a pending handoff.
  const tabResumeCheckedRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!tabResumeCheckedRef.current) {
      tabResumeCheckedRef.current = true;
      if (!url.searchParams.has("q")) {
        const rawHref = `${url.pathname}${url.search}${url.hash}`;
        const resumed = readResumedMapTabView(rawHref);
        if (resumed?.q.trim()) {
          const restored = resumed.q.trim();
          url.searchParams.set("q", restored);
          window.history.replaceState(
            window.history.state,
            "",
            `${url.pathname}${url.search}${url.hash}`,
          );
          queueMicrotask(() => setSearchQuery(restored));
          rememberMapTabView(`${url.pathname}${url.search}${url.hash}`, { q: restored });
          return;
        }
      }
    }
    const href = `${url.pathname}${url.search}${url.hash}`;
    rememberMapTabView(href, { q: url.searchParams.get("q") ?? "" });
  }, [selectedTownSlug, selectedPlaceSlug, openNowOnly, loopSlugs, searchQuery]);

  // Fetch cached server civic telemetry (NWS alerts, USGS gauges, Golden Hour, Municipal Radar)
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const qs = selectedTownSlug ? `?town=${encodeURIComponent(selectedTownSlug)}` : "";
    const unavailable = () => {
      if (!alive) return;
      setTelemetry((prev) => ({
        ...prev,
        nws: { ...prev.nws, status: "unavailable" },
        radar: getMunicipalRadarNotices(selectedTownSlug),
      }));
    };
    const timeout = window.setTimeout(() => {
      unavailable();
      alive = false;
      controller.abort();
    }, 10_000);
    fetch(`/api/civic/telemetry${qs}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: (SpatialTelemetryState & { ok?: boolean }) | null) => {
        if (!alive) return;
        if (json?.ok !== true || typeof json.temporal?.headline !== "string" ||
            typeof json.goldenHour?.badge !== "string" ||
            !Array.isArray(json.gauges) || !Array.isArray(json.radar)) {
          unavailable();
          return;
        }
        const { nws } = json;
        // A legacy response lacks verification, including when it reports zero.
        const valid = (nws?.status === "current" || nws?.status === "stale") &&
          Number.isInteger(nws.activeCount) && nws.activeCount >= 0 &&
          (nws.activeCount ? typeof nws.headline === "string" : nws.headline === null);
        const current = valid && nws.status === "current" &&
          Number.isFinite(Date.parse(nws.checkedAt ?? "")) && Date.parse(nws.validUntil ?? "") > Date.now();
        setTelemetry((prev) => ({
          temporal: json.temporal,
          goldenHour: json.goldenHour,
          nws: !valid ? { ...prev.nws, status: "unavailable" }
            : current ? nws : { ...nws, status: "stale" },
          gauges: json.gauges,
          radar: json.radar,
        }));
      })
      .catch(unavailable)
      .finally(() => window.clearTimeout(timeout));
    return () => {
      alive = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [selectedTownSlug]);

  // Expire the label and ranking together, without polling for new reports.
  useEffect(() => {
    const { nws } = telemetry;
    if (nws.status !== "current" || !nws.validUntil) return;
    const until = Date.parse(nws.validUntil);
    const expire = () => {
      if (Date.now() < until) return;
      setTelemetry((prev) => prev.nws === nws
        ? { ...prev, nws: { ...nws, status: "stale" } }
        : prev);
    };
    const timer = window.setTimeout(expire, Math.max(0, until - Date.now()));
    document.addEventListener("visibilitychange", expire);
    window.addEventListener("pageshow", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
      window.removeEventListener("pageshow", expire);
    };
  }, [telemetry]);

  const placeBySlug = useMemo(
    () => new Map(places.map((p) => [p.slug, p])),
    [places],
  );

  const selectedPlace = useMemo(
    () => (selectedPlaceSlug ? placeBySlug.get(selectedPlaceSlug) ?? null : null),
    [placeBySlug, selectedPlaceSlug],
  );

  const activeClusterIndex = useMemo(() => {
    if (!externalClusterPick || externalClusterPick.slugs.length === 0) return null;
    const items = externalClusterPick.slugs
      .map((slug) => placeBySlug.get(slug))
      .filter((p): p is MapPinPlace => Boolean(p));
    if (items.length === 0) return null;
    return {
      pickedSlugs: externalClusterPick.slugs,
      townLabel: externalClusterPick.townLabel,
      totalCount: externalClusterPick.count,
      places: items,
    };
  }, [externalClusterPick, placeBySlug]);

  const selectedLandmark = useMemo(
    () =>
      externalLandmarkId
        ? THEN_NOW_LANDMARKS.find((item) => item.id === externalLandmarkId) ?? null
        : null,
    [externalLandmarkId],
  );

  // Compute Temporal Now ranking + Anti-Ghost-Town Elastic Radius Fallback
  const { elasticEnvelope } = useMemo(() => {
    const candidates = linkedPlaces.map((p) => ({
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
      hours_verified: p.hours_verified,
      hours_updated_at: p.hours_updated_at,
    }));

    // Honor precomputed open_status on MapPinPlace alongside active category family
    const filteredByOpen = openNowOnly
      ? candidates.filter((c) => {
          const raw = placeBySlug.get(c.slug);
          return (
            raw?.open_status?.state === "open" ||
            raw?.open_status?.state === "closing-soon"
          );
        })
      : candidates;

    const filteredByCat =
      catFilter === "all"
        ? filteredByOpen
        : filteredByOpen.filter((c) =>
            matchesSpatialVisualCategory(catFilter, c.category),
          );

    const normalizedQuery = searchQuery.trim().toLowerCase();
    const queryTokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];
    const filteredCandidates =
      queryTokens.length === 0
        ? filteredByCat
        : filteredByCat.filter((c) => {
            const raw = placeBySlug.get(c.slug);
            const haystack = [
              c.name,
              c.slug,
              c.category,
              ...(c.subcategories ?? []),
              c.municipality,
              raw?.short_blurb ?? "",
              raw?.primary_type ?? "",
              raw?.field_notes ?? "",
            ]
              .join(" ")
              .toLowerCase();
            return queryTokens.every((token) => haystack.includes(token));
          });

    const sequenced = sequencePlacesForNow(filteredCandidates, {
      weather: telemetry.nws.status === "current" ? {
        hasRainOrSnowAlert: telemetry.nws.hasRainOrSnowAlert,
        hasWindAdvisory: telemetry.nws.hasWindAdvisory,
        conditionSummary: telemetry.nws.headline ?? undefined,
      } : undefined,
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

    // When an explicit search query + town filter already has local town matches,
    // keep those exact town matches without widening into neighboring municipalities.
    if (queryTokens.length > 0 && selectedTownSlug) {
      const localMatches = decorated.filter((item) => item.municipality === selectedTownSlug);
      if (localMatches.length > 0) {
        return {
          elasticEnvelope: {
            results: localMatches.slice(0, 24).map((item) => ({
              item,
              inSelectedTown: true,
              distanceMiles: 0,
              driveMinutes: 0,
              corridorBadge: null,
            })),
            usedElasticFallback: false,
            bannerCopy: null,
          },
        };
      }
    }

    const elastic = resolveWithElasticRadiusFallback(decorated, selectedTownSlug, {
      maxCorridorDriveMinutes: 12,
      limit: 24,
    });

    return { elasticEnvelope: elastic };
  }, [catFilter, openNowOnly, placeBySlug, linkedPlaces, searchQuery, selectedTownSlug, telemetry.nws]);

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

  const fitLoopOnMap = useCallback(
    (slugs: ReadonlyArray<string>) => {
      if (!adapter.isAttached() || slugs.length === 0) return;
      const points = slugs
        .map((slug) => placeBySlug.get(slug)?.geom)
        .filter((g): g is { lng: number; lat: number } => Boolean(g));
      if (points.length === 0) return;
      if (points.length === 1) {
        adapter.flyTo({
          center: [points[0]!.lng, points[0]!.lat],
          zoom: 14.8,
          duration: 520,
        });
        return;
      }
      let west = points[0]!.lng;
      let east = points[0]!.lng;
      let south = points[0]!.lat;
      let north = points[0]!.lat;
      for (const pt of points) {
        if (pt.lng < west) west = pt.lng;
        if (pt.lng > east) east = pt.lng;
        if (pt.lat < south) south = pt.lat;
        if (pt.lat > north) north = pt.lat;
      }
      const padLng = Math.max(0.004, (east - west) * 0.2);
      const padLat = Math.max(0.003, (north - south) * 0.2);
      adapter.fitBounds({
        bounds: [
          [west - padLng, south - padLat],
          [east + padLng, north + padLat],
        ],
        maxZoom: 15,
        duration: 560,
      });
    },
    [adapter, placeBySlug],
  );

  // Handle initial deep-link URL (?town=..., ?pin=..., or ?loop=...) once map attaches
  useEffect(() => {
    if (didInitialUrlFlyRef.current || !adapter.isAttached()) return;
    if (loopSlugs.length > 0 && places.length === 0) return;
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
    } else if (loopSlugs.length > 0) {
      setActiveTab("loops");
      fitLoopOnMap(loopSlugs);
    } else if (selectedTownSlug && MUNICIPALITY_BY_SLUG[selectedTownSlug]) {
      const town = MUNICIPALITY_BY_SLUG[selectedTownSlug]!;
      adapter.flyTo({
        center: [town.centroid.lng, town.centroid.lat],
        zoom: 13.5,
        duration: 500,
      });
    }
  }, [adapter, fitLoopOnMap, loopSlugs, mapReadyVersion, places.length, selectedPlace, selectedTownSlug, snap]);

  const handleSelectTown = useCallback(
    (slug: string | null) => {
      lastSyncedScopeTownRef.current = slug;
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
      onClearClusterPick?.();
      setSelectedPlaceSlug(slug);
      setShowWalkingRings(true);
      const target = placeBySlug.get(slug);
      const nextSnap: SheetSnapPoint = effectiveSnap === "peek" ? "half" : effectiveSnap;
      if (nextSnap !== snap) {
        setSnap(nextSnap);
      }
      syncShallowUrl({ pin: slug, snap: nextSnap }, { push: true });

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
          minZoom: 15.2,
        });
      }
    },
    [adapter, effectiveSnap, onClearClusterPick, placeBySlug, snap, syncShallowUrl],
  );

  const handleClearSelectedPlace = useCallback(() => {
    setSelectedPlaceSlug(null);
    syncShallowUrl({ pin: null });
  }, [syncShallowUrl]);

  const handleClearSearchQuery = useCallback(() => {
    setSearchQuery("");
    syncShallowUrl({ query: null });
  }, [syncShallowUrl]);

  const handleOpenPlaceDetails = useCallback(
    (place: MapPinPlace, trigger?: HTMLElement | null) => {
      syncShallowUrl({ pin: place.slug });
      openSheetBySlug(place.slug, {
        initialPlace: place,
        returnFocus: trigger ?? undefined,
      });
    },
    [openSheetBySlug, syncShallowUrl],
  );

  useEffect(() => {
    if (externalSelectedSlug) {
      // This is a tap, not a persistent selection override. A later group
      // or a change in sheet height must not replay this fly-to.
      handleSelectPlaceSlug(externalSelectedSlug);
      onPlacePickConsumed?.();
    }
  }, [externalSelectedSlug, handleSelectPlaceSlug, onPlacePickConsumed]);

  const handleSnapChange = useCallback(
    (next: SheetSnapPoint) => {
      setUserAdjustedSnap(true);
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
      setActiveTab("loops");
      onClearClusterPick?.();
      onClearLandmark?.();
      syncShallowUrl({ loop: [...fallback] });
      fitLoopOnMap(fallback);
    },
    [
      elasticEnvelope.results,
      fitLoopOnMap,
      onClearClusterPick,
      onClearLandmark,
      placeBySlug,
      syncShallowUrl,
    ],
  );

  const handleClearLoop = useCallback(() => {
    setLoopSlugs([]);
    syncShallowUrl({ loop: [] });
  }, [syncShallowUrl]);

  const handleResetFilters = useCallback(() => {
    setOpenNowOnly(false);
    setCatFilter("all");
    syncShallowUrl({ openNow: false, clearCollection: Boolean(linkedLabel) });
  }, [syncShallowUrl, linkedLabel]);

  useEffect(() => {
    if (externalClusterPick && snap === "peek") {
      setSnap("half");
    }
  }, [externalClusterPick, snap]);

  useEffect(() => {
    if (externalLandmarkId && snap === "peek") {
      setSnap("half");
    }
  }, [externalLandmarkId, snap]);

  const openUnifiedSearch = useCallback(() => {
    requestFind("global");
  }, []);

  const mapReturnHref = useMemo(() => {
    const params = new URLSearchParams(sp.toString());
    params.delete("pin");
    if (selectedTownSlug) {
      params.set("in", selectedTownSlug);
      params.set("town", selectedTownSlug);
    } else {
      params.delete("town");
    }
    if (selectedPlaceSlug) params.set("place", selectedPlaceSlug);
    else params.delete("place");
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    else params.delete("q");
    if (openNowOnly) params.set("open", "now");
    else params.delete("open");
    if (loopSlugs.length > 0) params.set("loop", serializeLoopParam(loopSlugs));
    else params.delete("loop");
    const qs = params.toString();
    return qs ? `/map?${qs}` : "/map";
  }, [loopSlugs, openNowOnly, searchQuery, selectedPlaceSlug, selectedTownSlug, sp]);

  const parkingLink = showParking ? (
    <Link
      href="/parking"
      prefetch={false}
      onPointerDown={(event) => event.stopPropagation()}
      className="tap-44 tactile-press inline-flex min-h-11 items-center text-sm font-bold leading-tight underline underline-offset-4"
      style={{ color: "var(--app-link)" }}
    >
      Compare downtown garages
    </Link>
  ) : null;

  const sharedProps = {
    parkingLink,
    linkedLabel,
    onClearCollection: () => syncShallowUrl({ clearCollection: true }),
    selectedTownSlug,
    onSelectTown: handleSelectTown,
    openNowOnly,
    onToggleOpenNow: handleToggleOpenNow,
    showWalkingRings,
    onToggleWalkingRings: () => setShowWalkingRings((v) => !v),
    showHistoricLayer,
    onToggleHistoricLayer,
    showPhotosLayer,
    onTogglePhotosLayer,
    activeClusterIndex,
    onClearClusterIndex: onClearClusterPick,
    selectedLandmark,
    onClearLandmark,
    onOpenSearch: openUnifiedSearch,
    telemetry,
    elasticBannerCopy: elasticEnvelope.bannerCopy,
    usedElasticFallback: elasticEnvelope.usedElasticFallback,
    corridorResults: elasticEnvelope.results,
    selectedPlace: activeClusterIndex ? null : selectedPlace,
    onSelectPlaceSlug: handleSelectPlaceSlug,
    onClearSelectedPlace: handleClearSelectedPlace,
    onOpenPlaceDetails: handleOpenPlaceDetails,
    activeLoop,
    onToggleLoopStop: handleToggleLoopStop,
    onLoadPresetLoop: handleLoadPresetLoop,
    onClearLoop: handleClearLoop,
    activeTab,
    onTabChange: setActiveTab,
    catFilter,
    onCatFilterChange: setCatFilter,
    onResetFilters: handleResetFilters,
    placesStatus,
    onRetryPlaces,
    mapReturnHref,
    returnToHref,
    returnToLabel,
    searchQuery,
    onClearSearchQuery: handleClearSearchQuery,
  };

  const placeCount = elasticEnvelope.results.length;

  return (
    <div
      data-spatial-viewport-lock="true"
      data-spatial-instrument="active"
      onFocusCapture={keepListOpen}
      onScrollCapture={keepListOpen}
      onPointerDownCapture={keepListOpen}
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: "var(--z-map-drawer)" }}
    >
      {/* Mobile (< lg) Floating Top Status Capsule */}
      <div
        className="pointer-events-none absolute inset-x-[10px] top-[10px] lg:hidden"
        style={{ zIndex: "var(--z-sticky)" }}
      >
        <FloatingStatusCapsule
          selectedTownSlug={selectedTownSlug}
          onSelectTown={handleSelectTown}
          {...civicBadge(telemetry)}
          onOpenSearch={openUnifiedSearch}
        />
      </div>

      {/* Desktop (>= lg) 420px Left Editorial Command Deck */}
      {isDesktopDeck ? <SpatialCommandDeck {...sharedProps} /> : null}

      {/* Mobile (< lg) 3-Snap Tactile Physics Bottom Sheet */}
      <SpatialBottomSheet
        snap={effectiveSnap}
        onSnapChange={handleSnapChange}
        onMeasuredHeight={setMeasuredSheetPx}
        headerSummary={effectiveSnap === "peek" && parkingLink ? parkingLink :
          <div>
            <p
              className="telemetry-mono truncate text-[10px] font-bold uppercase tracking-[0.1em]"
              style={{ color: "var(--app-live-text)" }}
            >
              {showDelayedList && canvasDelayed
                ? <span role="status">Map is still loading</span>
                : linkedLabel || (canvasFailed ? "Map unavailable" : webglUnavailable ? "List view" : telemetry.temporal.headline)}
            </p>
            <p
              className="editorial-heading truncate text-[14px] font-extrabold"
              style={{ color: "var(--app-ink)" }}
            >
              {activeClusterIndex
                ? `${activeClusterIndex.totalCount} places · ${activeClusterIndex.townLabel}`
                : selectedLandmark?.title ?? selectedPlace?.name
                  ?? (placesStatus === "loading" ? "Finding places" : `${placeCount} ${placeCount === 1 ? "place" : "places"}`)}
            </p>
          </div>
        }
      >
        <SpatialIntelligenceContent
          {...sharedProps}
          compactControls
          bundledPhotosOnly={showDelayedList || (canvasFailed && !userAdjustedSnap)}
        />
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
