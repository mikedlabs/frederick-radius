"use client";

import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  Camera,
  ChevronDown,
  Clock,
  Compass,
  Footprints,
  Gauge,
  Landmark,
  Navigation,
  Plus,
  Route,
  Sparkles,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import type { MapPinPlace } from "@/components/map/types";
import { CategoryBadge, CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import FieldPulseBar from "@/components/place/FieldPulseBar";
import SaveButton from "@/components/saved/SaveButton";
import FloatingStatusCapsule from "@/components/shell/FloatingStatusCapsule";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { TOWN_OUTINGS, townOutingForScope } from "@/data/town-outings";
import type { ThenNowLandmark } from "@/data/then-now-landmarks";
import { DESKTOP_COMMAND_DECK_WIDTH } from "@/hooks/useViewportPaddingSync";
import {
  CATEGORY_FAMILIES,
  CATEGORY_FAMILY_BY_ID,
  matchesCategoryFamily,
  type CategoryFamilyId,
} from "@/lib/category-visuals";
import type {
  CivicWeather,
  GoldenHourTelemetry,
  MunicipalRadarNotice,
  StreamGaugeTelemetry,
} from "@/lib/civic/municipalRadar";
import { haptic } from "@/lib/haptics";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { directionsHref } from "@/lib/map/directionsHref";
import { curatedPhotoUrl, getTownPhoto } from "@/lib/integrations/wikimedia";
import PhotoCreditLine from "@/components/place/PhotoCreditLine";
import { SpatialPhotoGlyph, SpatialPhotoRow, useSpatialPlacePhoto } from "./SpatialPlacePhoto";
import type { ComputedRadiusLoop } from "@/lib/loops/radiusLoops";
import type {
  RankedTemporalPlace,
  TemporalWindowDescriptor,
} from "@/lib/now/temporalNowEngine";
import type { ElasticCorridorResult } from "@/lib/spatial/elasticRadiusFallback";

export interface SpatialTelemetryState {
  temporal: TemporalWindowDescriptor;
  goldenHour: GoldenHourTelemetry;
  nws: Omit<CivicWeather, "status"> & { status: CivicWeather["status"] | "checking" };
  gauges: StreamGaugeTelemetry[];
  radar: MunicipalRadarNotice[];
}

/** Header and deck must agree about whether an alert is still current. */
export function civicBadge({ nws, goldenHour }: SpatialTelemetryState) {
  const hasWeatherAlert = nws.status === "current" && nws.activeCount > 0;
  const telemetryBadge = hasWeatherAlert
    ? `Alert · ${nws.activeCount}`
    : nws.headline ? "Check NWS" : goldenHour.badge;
  return { hasWeatherAlert, telemetryBadge };
}

function weatherLabel(nws: SpatialTelemetryState["nws"]) {
  if (nws.status === "checking") return "Checking…";
  if (nws.status === "unavailable") return "Unavailable";
  if (nws.status === "stale") return "Out of date";
  if (nws.activeCount === 0) return "No active alerts";
  return `${nws.activeCount} alert${nws.activeCount === 1 ? "" : "s"}`;
}

export type SpatialClusterIndex = {
  /** Retains the original tap identity when refreshed place data rebuilds the rows. */
  pickedSlugs: readonly string[];
  townLabel: string;
  totalCount: number;
  places: MapPinPlace[];
};

interface SpatialIntelligenceProps {
  bundledPhotosOnly?: boolean;
  compactControls?: boolean;
  parkingLink?: ReactNode;
  linkedLabel?: string;
  onClearCollection?: () => void;
  selectedTownSlug: string | null;
  onSelectTown: (slug: string | null) => void;
  openNowOnly: boolean;
  onToggleOpenNow: () => void;
  showWalkingRings: boolean;
  onToggleWalkingRings: () => void;
  showHistoricLayer?: boolean;
  onToggleHistoricLayer?: () => void;
  showPhotosLayer?: boolean;
  onTogglePhotosLayer?: () => void;
  activeClusterIndex?: SpatialClusterIndex | null;
  onClearClusterIndex?: () => void;
  selectedLandmark?: ThenNowLandmark | null;
  onClearLandmark?: () => void;
  onOpenSearch: () => void;
  telemetry: SpatialTelemetryState;
  elasticBannerCopy: string | null;
  usedElasticFallback: boolean;
  corridorResults: ElasticCorridorResult<
    RankedTemporalPlace & { geom?: { lng: number; lat: number } | null }
  >[];
  selectedPlace: MapPinPlace | null;
  onSelectPlaceSlug: (slug: string) => void;
  onClearSelectedPlace: () => void;
  onOpenPlaceDetails?: (place: MapPinPlace, trigger?: HTMLElement | null) => void;
  activeLoop: ComputedRadiusLoop | null;
  onToggleLoopStop: (slug: string) => void;
  onLoadPresetLoop: (slugs: ReadonlyArray<string>) => void;
  onClearLoop: () => void;
  activeTab?: DeckTab;
  onTabChange?: (tab: DeckTab) => void;
  catFilter?: VisualFilterKey;
  onCatFilterChange?: (key: VisualFilterKey) => void;
  onResetFilters?: () => void;
  placesStatus?: "loading" | "ready" | "error";
  onRetryPlaces?: () => void;
  mapReturnHref?: string;
  returnToHref?: string | null;
  returnToLabel?: string | null;
  searchQuery?: string;
  onClearSearchQuery?: () => void;
}

export type DeckTab = "spots" | "loops" | "civic";
export type VisualFilterKey = "all" | CategoryFamilyId;

export function matchesSpatialVisualCategory(
  key: VisualFilterKey,
  category: string,
): boolean {
  if (key === "all") return true;
  return matchesCategoryFamily(category, key);
}

/**
 * Visual-first spatial intelligence body shared by mobile `SpatialBottomSheet`
 * and desktop `SpatialCommandDeck`. Uses a segmented 3-mode switcher
 * (`Spots · Loops · Civic`), visual photo/icon cards, and progressive disclosure
 * so there are zero overwhelming text walls.
 */
export function SpatialIntelligenceContent({
  bundledPhotosOnly = false,
  compactControls = false,
  parkingLink,
  linkedLabel,
  onClearCollection,
  selectedTownSlug,
  openNowOnly,
  onToggleOpenNow,
  showWalkingRings,
  onToggleWalkingRings,
  showHistoricLayer = false,
  onToggleHistoricLayer,
  showPhotosLayer = false,
  onTogglePhotosLayer,
  activeClusterIndex,
  onClearClusterIndex,
  selectedLandmark,
  onClearLandmark,
  telemetry,
  elasticBannerCopy,
  usedElasticFallback,
  corridorResults,
  selectedPlace,
  onSelectPlaceSlug,
  onClearSelectedPlace,
  onOpenPlaceDetails,
  activeLoop,
  onToggleLoopStop,
  onLoadPresetLoop,
  onClearLoop,
  activeTab,
  onTabChange,
  catFilter: controlledCatFilter,
  onCatFilterChange,
  onResetFilters,
  placesStatus = "ready",
  onRetryPlaces,
  mapReturnHref = "/map",
  returnToHref = null,
  returnToLabel = null,
  searchQuery = "",
  onClearSearchQuery,
}: SpatialIntelligenceProps) {
  const tablistUid = useId();
  const [internalTab, setInternalTab] = useState<DeckTab>("spots");
  const [internalCatFilter, setInternalCatFilter] = useState<VisualFilterKey>("all");
  const [expandedRadarId, setExpandedRadarId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showAllSpots, setShowAllSpots] = useState(false);

  const tab = activeTab ?? internalTab;
  const setTab = (next: DeckTab) => {
    setInternalTab(next);
    onTabChange?.(next);
    if (next !== "spots") {
      onClearLandmark?.();
      onClearClusterIndex?.();
    }
  };
  const catFilter = controlledCatFilter ?? internalCatFilter;
  const setCatFilter = (next: VisualFilterKey) => {
    setInternalCatFilter(next);
    onCatFilterChange?.(next);
  };
  const activeLayers = [showWalkingRings, showHistoricLayer, showPhotosLayer].filter(Boolean).length;
  const filterName = catFilter === "all" ? "Filters" : CATEGORY_FAMILY_BY_ID[catFilter].chipLabel;
  const civicItemCount =
    Math.min(2, telemetry.gauges.length) + Math.min(3, telemetry.radar.length);

  const loopSlugSet = new Set(activeLoop?.slugs ?? []);
  const featuredTownOuting = townOutingForScope(selectedTownSlug);
  const orderedOutings = [
    featuredTownOuting,
    ...TOWN_OUTINGS.filter((outing) => outing.id !== featuredTownOuting.id),
  ];
  const visibleSpots = corridorResults.filter(({ item }) =>
    matchesSpatialVisualCategory(catFilter, item.category),
  );
  const displayedSpots = showAllSpots ? visibleSpots.slice(0, 14) : visibleSpots.slice(0, 6);

  const townPhoto = selectedTownSlug ? getTownPhoto(selectedTownSlug) : null;
  const townBannerSrc = townPhoto && (!bundledPhotosOnly || townPhoto.localSrc) ? curatedPhotoUrl(townPhoto, 480) : null;
  const selectedPhoto = useSpatialPlacePhoto(selectedPlace?.slug, 720, bundledPhotosOnly);

  const feed = useRef<HTMLDivElement>(null);
  const selectedVenueCard = useRef<HTMLElement>(null);
  const pickedSlugs = activeClusterIndex?.pickedSlugs;
  const placeSlug = selectedPlace?.slug;
  const landmarkId = selectedLandmark?.id;
  useLayoutEffect(() => {
    // Reveal the newly chosen group or photograph inside the panel. Do
    // not move the page, the map or a list that is just refreshing.
    if (!pickedSlugs && !placeSlug && !landmarkId) return;
    const panel = feed.current?.closest<HTMLElement>("[data-sheet-scroll-body], [data-command-deck-scroll]");
    if (!panel) return;
    const card = selectedVenueCard.current;
    if (placeSlug && card && !pickedSlugs && !landmarkId) {
      // Return/search controls can wrap above this card on a narrow phone.
      // Reveal the card itself so its photograph and actions start inside
      // the scrollable panel, clear of the fixed navigation below.
      const inset = parseFloat(getComputedStyle(panel).paddingTop) || 0;
      panel.scrollTop += card.getBoundingClientRect().top - panel.getBoundingClientRect().top - inset;
    } else {
      panel.scrollTop = 0;
    }
  }, [pickedSlugs, placeSlug, landmarkId]);

  const walkToggle = (
    <button
      type="button"
      data-filter-walking-rings
      aria-pressed={showWalkingRings}
      aria-label="Short walks (3, 5, and 8 minute walking rings)"
      title="Show 3, 5, and 8 minute walking rings"
      onClick={() => {
        haptic("light");
        onToggleWalkingRings();
      }}
      className="tap-44 tactile-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] border px-2.5 text-[12px] font-bold"
      style={{
        borderColor: showWalkingRings ? "var(--app-signal)" : "var(--app-border)",
        background: showWalkingRings
          ? "var(--app-ink)"
          : "var(--app-surface-interactive)",
        color: showWalkingRings ? "var(--app-bg)" : "var(--app-ink)",
      }}
    >
      <Footprints className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>Short walks</span>
    </button>
  );

  return (
    <div ref={feed} className="min-w-0 max-w-full space-y-[10px] pb-4" data-spatial-intelligence-feed>
      {(returnToHref && returnToLabel) || searchQuery.trim() || linkedLabel ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {returnToHref && returnToLabel && (
            <Link
              href={returnToHref}
              className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-[12.5px] font-bold"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-surface-interactive)",
                color: "var(--app-ink)",
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{returnToLabel}</span>
            </Link>
          )}
          {linkedLabel && onClearCollection && (
            <button
              type="button"
              onClick={onClearCollection}
              aria-label={`Clear filter for ${linkedLabel}`}
              className="tap-44 inline-flex min-h-11 max-w-full items-center gap-2 text-sm font-semibold"
            >
              <span className="truncate">{linkedLabel}</span>
              <X className="h-4 w-4 shrink-0" aria-hidden />
            </button>
          )}
          {searchQuery.trim() && (
            <div
              data-spatial-active-query
              className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-[var(--app-radius-md)] border pl-3 pr-1 text-[12px] font-semibold"
              style={{
                borderColor: "var(--app-signal)",
                background: "var(--app-brand-tint-14)",
                color: "var(--app-ink)",
              }}
            >
              <span className="truncate">Matching &ldquo;{searchQuery.trim()}&rdquo;</span>
              {onClearSearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    haptic("light");
                    onClearSearchQuery();
                  }}
                  aria-label="Clear search filter"
                  className="tap-44 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--app-radius-sm)]"
                  style={{ color: "var(--app-ink)" }}
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>
          )}
        </div>
      ) : null}

      {parkingLink}
      {/* Segmented 3-Mode View Switcher: Spots | Loops | Civic */}
      <div
        role="tablist"
        aria-label="Spatial deck mode"
        className="grid grid-cols-3 gap-[4px] rounded-[var(--app-radius-md)] border p-[4px]"
        style={{
          borderColor: "var(--app-border)",
          background: "var(--app-bg-sunken)",
        }}
      >
        {(
          [
            ["spots", "Places", `${corridorResults.length}`],
            ["loops", "Outings", activeLoop ? `${activeLoop.stops.length}` : `${TOWN_OUTINGS.length}`],
            ["civic", "Civic", `${civicItemCount}`],
          ] as const
        ).map(([key, label, badge], index, list) => {
          const active = tab === key;
          const tabId = `${tablistUid}-tab-${key}`;
          const panelId = `${tablistUid}-panel-${key}`;
          return (
            <button
              key={key}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              data-deck-mode-tab={key}
              onClick={() => {
                haptic("light");
                setTab(key);
              }}
              onKeyDown={(e) => {
                let nextIdx: number | null = null;
                if (e.key === "ArrowRight") nextIdx = (index + 1) % list.length;
                else if (e.key === "ArrowLeft") nextIdx = (index - 1 + list.length) % list.length;
                else if (e.key === "Home") nextIdx = 0;
                else if (e.key === "End") nextIdx = list.length - 1;
                if (nextIdx !== null) {
                  e.preventDefault();
                  const nextKey = list[nextIdx][0];
                  setTab(nextKey);
                  document.getElementById(`${tablistUid}-tab-${nextKey}`)?.focus();
                }
              }}
              className="tap-44 tactile-press flex min-h-[44px] flex-wrap items-center justify-center gap-x-[4px] rounded-[var(--app-radius-sm)] px-[3px] text-[12.5px] font-bold"
              style={{
                background: active ? "var(--app-surface-interactive)" : "transparent",
                color: active ? "var(--app-ink)" : "var(--app-ink-2)",
                boxShadow: active ? "inset 0 0 0 1px var(--app-border-strong)" : "none",
              }}
            >
              <span>{label}</span>
              <span
                className="telemetry-mono rounded px-[4px] py-[2px] text-[10.5px]"
                style={{
                  background: active ? "var(--app-brand-tint-14)" : "transparent",
                  color: active ? "var(--app-link)" : "var(--app-ink-3)",
                }}
              >
                {badge}
              </span>
            </button>
          );
        })}
      </div>

      {/* SATNA #1: Numbered Cluster Mini-Index with Town Name Pinned at Top */}
      {activeClusterIndex && activeClusterIndex.places.length > 0 && (
        <section
          data-satna-cluster-index
          aria-label={`Cluster index in ${activeClusterIndex.townLabel}`}
          className="rounded-[var(--app-radius-lg)] border p-3"
          style={{
            borderColor: "var(--app-signal)",
            background: "var(--app-surface-interactive)",
          }}
        >
          <div className="mb-2 flex items-center justify-between gap-2 border-b pb-2" style={{ borderColor: "var(--app-border)" }}>
            <div className="min-w-0">
              <p className="telemetry-mono text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--app-link)" }}>
                {activeClusterIndex.townLabel}
              </p>
              <p className="editorial-heading text-[14px] font-extrabold" style={{ color: "var(--app-ink)" }}>
                {activeClusterIndex.totalCount} places in this area
              </p>
            </div>
            {onClearClusterIndex && (
              <button
                type="button"
                onClick={onClearClusterIndex}
                aria-label="Close cluster index"
                className="tap-44 tactile-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--app-radius-sm)] border"
                style={{
                  borderColor: "var(--app-border)",
                  background: "var(--app-bg-sunken)",
                  color: "var(--app-ink-2)",
                }}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
          <ol className="divide-y" style={{ borderColor: "var(--app-border)" }}>
            {activeClusterIndex.places.map((place, idx) => {
              const catName = CATEGORY_BY_SLUG[place.category]?.name ?? place.category;
              const statusFact =
                place.open_status?.state === "open"
                  ? "Open now"
                  : place.open_status?.state === "closing-soon"
                    ? "Closing soon"
                    : place.open_status?.state === "closed"
                      ? "Closed"
                      : "Hours unverified";
              return (
                <SpatialPhotoRow key={place.slug} slug={place.slug} name={place.name} category={place.category} cluster>
                  {(thumbnail) => (
                    <button
                      type="button"
                      onClick={() => {
                        haptic("light");
                        onSelectPlaceSlug(place.slug);
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 py-2 text-left transition hover:opacity-90"
                    >
                      <span
                        className="telemetry-mono flex h-6 w-6 shrink-0 items-center justify-center rounded text-[11px] font-bold"
                        style={{ background: "var(--app-bg-sunken)", color: "var(--app-link)" }}
                      >
                        {idx + 1}
                      </span>
                      {thumbnail}
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" style={{ color: "var(--app-ink)" }}>
                        {place.name.replace(/\s*—\s*/g, " - ")}
                        <span className="font-normal" style={{ color: "var(--app-ink-2)" }}>
                          {" · "}
                          {catName}
                          {" · "}
                          {statusFact}
                        </span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--app-ink-3)" }} aria-hidden />
                    </button>
                  )}
                </SpatialPhotoRow>
              );
            })}
          </ol>
        </section>
      )}

      {/* Opt-in Then & Now Landmark Card */}
      {selectedLandmark && (
        <section
          data-then-now-landmark={selectedLandmark.id}
          className="overflow-hidden rounded-[var(--app-radius-lg)] border"
          style={{
            borderColor: "var(--app-amber)",
            background: "var(--app-surface-interactive)",
          }}
        >
          <div className="relative h-32 w-full overflow-hidden" style={{ background: "var(--app-bg-sunken)" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={selectedLandmark.photoSrc}
              alt={selectedLandmark.photoAlt}
              className="h-full w-full object-cover"
            />
            {onClearLandmark && (
              <button
                type="button"
                onClick={onClearLandmark}
                aria-label="Close historic landmark"
                className="tap-44 absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-[var(--app-radius-sm)] border"
                style={{
                  borderColor: "var(--app-border-strong)",
                  background: "var(--app-bg-elevated-solid)",
                  color: "var(--app-ink)",
                }}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
          <div className="space-y-1.5 p-3">
            <p className="telemetry-mono text-[10.5px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--app-live-text)" }}>
              {selectedLandmark.year} · {MUNICIPALITY_BY_SLUG[selectedLandmark.municipality]?.name ?? selectedLandmark.municipality}
            </p>
            <h3 className="editorial-heading text-[15px] font-extrabold" style={{ color: "var(--app-ink)" }}>
              {selectedLandmark.title}
            </h3>
            <p className="text-[12.5px] leading-snug" style={{ color: "var(--app-ink-2)" }}>
              <strong style={{ color: "var(--app-ink)" }}>Then:</strong> {selectedLandmark.thenNote}
            </p>
            <p className="text-[12.5px] leading-snug" style={{ color: "var(--app-ink-2)" }}>
              <strong style={{ color: "var(--app-ink)" }}>Now:</strong> {selectedLandmark.nowNote}
            </p>
            <div className="flex items-center justify-between pt-1 text-[11px]" style={{ color: "var(--app-ink-3)" }}>
              <span>Photo credit: {selectedLandmark.credit}</span>
              <Link href={selectedLandmark.historyHref} className="font-bold" style={{ color: "var(--app-link)" }}>
                Read more
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Selected Venue Visual Card + 1-Tap Field Pulses (always surfaces cleanly on selection) */}
      {selectedPlace && (
        <section
          ref={selectedVenueCard}
          data-spatial-selected-venue={selectedPlace.slug}
          className="overflow-hidden rounded-[var(--app-radius-lg)] border p-3.5"
          style={{
            borderColor: "var(--app-signal)",
            background: "var(--app-surface-interactive)",
          }}
        >
          {selectedPhoto && (
            <div className="mb-3 space-y-1">
              <div
                data-spatial-selected-photo
                className="relative h-32 w-full overflow-hidden rounded-[var(--app-radius-md)] border"
                style={{
                  borderColor: "var(--app-border)",
                  background: "var(--app-bg-sunken)",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={selectedPhoto.src}
                  src={selectedPhoto.src}
                  alt={selectedPhoto.alt}
                  onLoad={selectedPhoto.onLoad}
                  onError={selectedPhoto.onError}
                  data-spatial-photo-source={selectedPhoto.kind}
                  data-spatial-photo-state={selectedPhoto.loaded ? "ready" : "loading"}
                  className="h-full w-full object-cover"
                  style={{ objectPosition: selectedPhoto.objectPosition }}
                />
              </div>
              {selectedPhoto.loaded && selectedPhoto.kind === "owned" && selectedPhoto.referenceContext && (
                <span data-place-photo-reference-context className="block text-xs text-[var(--app-ink-3)]">
                  Reference photo · Appearance unverified
                </span>
              )}
              {selectedPhoto.loaded && selectedPhoto.credit && (
                <div data-spatial-photo-credit className="text-[var(--app-ink-3)]">
                  <PhotoCreditLine credit={selectedPhoto.credit} />
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-3">
            {!selectedPhoto && (
              <SpatialPhotoGlyph
                category={selectedPlace.category}
                size={56}
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className="telemetry-mono inline-block text-[10px] font-bold uppercase tracking-[0.1em]"
                    style={{ color: "var(--app-link)" }}
                  >
                    {MUNICIPALITY_BY_SLUG[selectedPlace.municipality]?.name ??
                      selectedPlace.municipality}
                  </span>
                  <h3
                    className="editorial-heading truncate text-[17px] font-extrabold leading-snug"
                    style={{ color: "var(--app-ink)" }}
                  >
                    {selectedPlace.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]" style={{ color: "var(--app-ink-2)" }}>
                    <CategoryBadge
                      slug={selectedPlace.category}
                      label={CATEGORY_BY_SLUG[selectedPlace.category]?.name ?? selectedPlace.category}
                      size="sm"
                    />
                    {selectedPlace.open_status?.state === "open" && (
                      <span className="font-semibold" style={{ color: "var(--state-open)" }}>
                        · Open now
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearSelectedPlace}
                  aria-label="Clear selected venue"
                  className="tap-44 tactile-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--app-radius-sm)] border"
                  style={{
                    borderColor: "var(--app-border)",
                    background: "var(--app-bg-sunken)",
                    color: "var(--app-ink-2)",
                  }}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {onOpenPlaceDetails && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.focus({ preventScroll: true });
                      haptic("light");
                      onOpenPlaceDetails(selectedPlace, e.currentTarget);
                    }}
                    className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-md)] px-3.5 text-[12.5px] font-bold"
                    style={{
                      background: "var(--app-brand-press)",
                      color: "var(--app-on-brand)",
                    }}
                  >
                    <span>Details</span>
                  </button>
                )}
                <Link
                  href={withBrowseReturnTo(`/places/${selectedPlace.slug}`, mapReturnHref)}
                  prefetch={false}
                  className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-md)] border px-3 text-[12.5px] font-bold"
                  style={{
                    borderColor: "var(--app-border)",
                    background: onOpenPlaceDetails
                      ? "var(--app-bg-elevated-solid)"
                      : "var(--app-brand-press)",
                    color: onOpenPlaceDetails
                      ? "var(--app-ink)"
                      : "var(--app-on-brand)",
                  }}
                >
                  <span>Open Guide</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
                <a
                  href={directionsHref(selectedPlace.geom.lat, selectedPlace.geom.lng, "driving")}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Directions to ${selectedPlace.name}`}
                  className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-md)] border px-3 text-[12.5px] font-semibold"
                  style={{
                    borderColor: "var(--app-border)",
                    background: "var(--app-bg-elevated-solid)",
                    color: "var(--app-ink)",
                  }}
                >
                  <Navigation className="h-3.5 w-3.5" aria-hidden />
                  <span>Directions</span>
                </a>
                <span className="inline-flex p-1">
                  <SaveButton
                    refType="place"
                    refId={selectedPlace.slug}
                    label={`Save ${selectedPlace.name}`}
                  />
                </span>
                <button
                  type="button"
                  onClick={() => {
                    haptic("light");
                    onToggleLoopStop(selectedPlace.slug);
                  }}
                  className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-md)] border px-3 text-[12.5px] font-semibold"
                  style={{
                    borderColor: "var(--app-border)",
                    background: "var(--app-bg-elevated-solid)",
                    color: "var(--app-ink)",
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  <span>{loopSlugSet.has(selectedPlace.slug) ? "In Loop" : "Loop"}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-3">
            <FieldPulseBar
              entityKind="place"
              entitySlug={selectedPlace.slug}
              municipality={selectedPlace.municipality}
            />
          </div>
        </section>
      )}

      {/* TAB 1: SPOTS (Visual Category Chips + Photo Discovery Cards) */}
      {tab === "spots" && (
        <div
          role="tabpanel"
          id={`${tablistUid}-panel-spots`}
          aria-labelledby={`${tablistUid}-tab-spots`}
          className="space-y-[8px]"
        >
          {/* Optional Town Visual Header Photo when scoped to a town */}
          {!compactControls && townBannerSrc && selectedTownSlug && !selectedPlace && (
            <div
              className="relative h-20 overflow-hidden rounded-[var(--app-radius-lg)] border"
              style={{ borderColor: "var(--app-border)" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={townBannerSrc}
                alt=""
                className="h-full w-full object-cover opacity-80"
              />
              <div
                className="absolute inset-0 flex items-end p-2.5"
                style={{
                  background:
                    "linear-gradient(to top, color-mix(in srgb, var(--app-media-ink) 82%, transparent), transparent)",
                }}
              >
                <span
                  className="editorial-heading text-[15px] font-extrabold"
                  style={{ color: "var(--app-ink-inverse)" }}
                >
                  {MUNICIPALITY_BY_SLUG[selectedTownSlug]?.name}
                </span>
              </div>
            </div>
          )}

          {/* Keep results above the fold when the map shares a phone screen. */}
          <div className="flex items-center gap-[6px]" data-spatial-quick-filters>
            <button
              type="button"
              data-filter-open-right-now
              aria-pressed={openNowOnly}
              onClick={() => {
                haptic("light");
                onToggleOpenNow();
              }}
              className="tap-44 tactile-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-[6px] rounded-[var(--app-radius-md)] border px-[8px] text-[12px] font-bold"
              style={{
                borderColor: openNowOnly ? "var(--app-signal)" : "var(--app-border)",
                background: openNowOnly ? "var(--app-ink)" : "var(--app-surface-interactive)",
                color: openNowOnly ? "var(--app-bg)" : "var(--app-ink)",
              }}
            >
              <Clock className="h-[16px] w-[16px] shrink-0" aria-hidden />
              <span>Open now</span>
            </button>
            {compactControls ? (
              <button
                type="button"
                data-spatial-filters
                aria-controls={`${tablistUid}-filters`}
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen(value => !value)}
                className="tactile-press inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-[6px] rounded-[var(--app-radius-md)] border px-[8px] text-[12px] font-semibold"
                style={{ color: "var(--app-ink)", borderColor: "var(--app-border)", background: "var(--app-surface-interactive)" }}
              >
                <SlidersHorizontal className="h-[16px] w-[16px] shrink-0" aria-hidden />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {catFilter !== "all" && <span className="sr-only">Filters, </span>}
                  {filterName}{activeLayers > 0 && ` +${activeLayers}`}
                </span>
                <ChevronDown aria-hidden className={`h-[16px] w-[16px] shrink-0 ${filtersOpen ? "rotate-180" : ""}`} />
              </button>
            ) : walkToggle}
          </div>

          <div id={`${tablistUid}-filters`} className="space-y-3" hidden={compactControls && !filtersOpen}>
            {compactControls && <div className="flex">{walkToggle}</div>}
            {/* Opt-in Historic & Local Photo Layers (OFF by default on cold /map load) */}
            {(onToggleHistoricLayer || onTogglePhotosLayer) && (
              <div className="flex items-center gap-[6px]" data-opt-in-map-layers>
                {onToggleHistoricLayer && (
                  <button
                    type="button"
                    data-layer-toggle="historic"
                    aria-pressed={showHistoricLayer}
                    onClick={() => {
                      haptic("light");
                      onToggleHistoricLayer();
                    }}
                    className="tap-44 tactile-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-[6px] rounded-[var(--app-radius-md)] border px-[8px] text-[12px] font-semibold"
                    style={{
                      borderColor: showHistoricLayer ? "var(--app-amber)" : "var(--app-border)",
                      background: showHistoricLayer ? "var(--app-ink)" : "var(--app-bg-sunken)",
                      color: showHistoricLayer ? "var(--app-bg)" : "var(--app-ink-2)",
                    }}
                  >
                    <Landmark className="h-[16px] w-[16px] shrink-0" aria-hidden />
                    <span>Historic (12)</span>
                  </button>
                )}
                {onTogglePhotosLayer && (
                  <button
                    type="button"
                    data-layer-toggle="photos"
                    aria-pressed={showPhotosLayer}
                    onClick={() => {
                      haptic("light");
                      onTogglePhotosLayer();
                    }}
                    className="tap-44 tactile-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-[6px] rounded-[var(--app-radius-md)] border px-[8px] text-[12px] font-semibold"
                    style={{
                      borderColor: showPhotosLayer ? "var(--app-amber)" : "var(--app-border)",
                      background: showPhotosLayer ? "var(--app-ink)" : "var(--app-bg-sunken)",
                      color: showPhotosLayer ? "var(--app-bg)" : "var(--app-ink-2)",
                    }}
                  >
                    <Camera className="h-[16px] w-[16px] shrink-0" aria-hidden />
                    <span>Then &amp; Now</span>
                  </button>
                )}
              </div>
            )}

            {/* Unified 7-Family Color + Shape + Icon Filter Strip & Map Key */}
            <div className="space-y-2" data-map-category-legend>
              <div
                className="flex flex-wrap gap-[6px]"
                role="group"
                aria-label="Filter spots by category"
              >
                <button
                  type="button"
                  aria-pressed={catFilter === "all"}
                  onClick={() => {
                    haptic("light");
                    setCatFilter("all");
                  }}
                  className="tap-44 tactile-press inline-flex min-h-[44px] shrink-0 items-center gap-[6px] rounded-full border px-3 text-[12px] font-semibold"
                  style={{
                    borderColor: catFilter === "all" ? "var(--app-ink)" : "var(--app-border)",
                    background: catFilter === "all" ? "var(--app-ink)" : "var(--app-bg-sunken)",
                    color: catFilter === "all" ? "var(--app-bg)" : "var(--app-ink-2)",
                  }}
                >
                  <Sparkles className="h-[16px] w-[16px] shrink-0" aria-hidden />
                  <span>All</span>
                </button>
                {CATEGORY_FAMILIES.map((family) => {
                  const active = catFilter === family.id;
                  return (
                    <button
                      key={family.id}
                      type="button"
                      data-category-filter={family.id}
                      aria-pressed={active}
                      title={`${family.label} (${family.shape})`}
                      onClick={() => {
                        haptic("light");
                        setCatFilter(active ? "all" : family.id);
                      }}
                      className="tap-44 tactile-press inline-flex min-h-[44px] shrink-0 items-center gap-[6px] rounded-full border px-[8px] text-[12px] font-semibold"
                      style={{
                        borderColor: active ? family.fillVar : "var(--app-border)",
                        background: active ? family.tintVar : "var(--app-bg-sunken)",
                        color: active ? family.textVar : "var(--app-ink-2)",
                      }}
                    >
                      <CategoryShapeGlyph familyId={family.id} size="sm" />
                      <span>{family.chipLabel}</span>
                    </button>
                  );
                })}
              </div>
              <p className="flex items-center gap-[6px] text-[11px]" style={{ color: "var(--app-ink-3)" }}>
                <span
                  aria-hidden
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-2"
                  style={{ borderColor: "var(--state-open)", background: "transparent" }}
                />
                <span>Map pins match each category shape and color. Green outline marks verified open now.</span>
              </p>
            </div>
          </div>

          {/* Compact Elastic Corridor Pill (when smaller town expands to 10-min drive) */}
          {usedElasticFallback && elasticBannerCopy && (
            <div
              data-elastic-fallback-banner
              role="status"
              className="flex items-center gap-2 rounded-[var(--app-radius-md)] border px-3 py-2 text-[12px]"
              style={{
                borderColor: "var(--app-signal)",
                background: "var(--app-brand-tint-14)",
                color: "var(--app-ink)",
              }}
            >
              <Sparkles
                className="h-4 w-4 shrink-0"
                style={{ color: "var(--app-link)" }}
                aria-hidden
              />
              <span className="font-semibold leading-snug">{elasticBannerCopy}</span>
            </div>
          )}

          {/* Spacious Visual Photo Cards (max 6 upfront) or honest loading/error/empty state */}
          {placesStatus === "error" && displayedSpots.length === 0 ? (
            <div
              data-spatial-spots-error
              role="alert"
              className="rounded-[var(--app-radius-lg)] border p-4 text-left"
              style={{
                borderColor: "var(--app-border-strong)",
                background: "var(--app-surface-interactive)",
              }}
            >
              <p className="text-[14px] font-bold" style={{ color: "var(--app-ink)" }}>
                Unable to load Frederick County places right now
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
                The place index took too long to respond. Retry to load local spots without losing your area selection.
              </p>
              {onRetryPlaces && (
                <button
                  type="button"
                  onClick={() => {
                    haptic("light");
                    onRetryPlaces();
                  }}
                  className="tap-44 tactile-press mt-3 inline-flex min-h-11 items-center justify-center rounded-[var(--app-radius-md)] px-4 text-[13px] font-bold"
                  style={{
                    background: "var(--app-brand-press)",
                    color: "var(--app-on-brand)",
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          ) : placesStatus === "loading" && displayedSpots.length === 0 ? (
            <div
              data-spatial-spots-loading
              role="status"
              className="rounded-[var(--app-radius-lg)] border p-4 text-left"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-surface-interactive)",
              }}
            >
              <p className="text-[13.5px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
                Frederick County places are loading.
              </p>
            </div>
          ) : displayedSpots.length === 0 ? (
            <div
              data-spatial-spots-empty
              role="status"
              className="rounded-[var(--app-radius-lg)] border p-4 text-left"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-surface-interactive)",
              }}
            >
              <p className="text-[14px] font-bold" style={{ color: "var(--app-ink)" }}>
                No matching spots right now
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
                {openNowOnly
                  ? "No places in this category have confirmed open hours right now in this area."
                  : "Try another category or widen to Whole county to see more local stops."}
              </p>
              <button
                type="button"
                onClick={() => {
                  haptic("light");
                  setCatFilter("all");
                  onResetFilters?.();
                }}
                className="tap-44 tactile-press mt-3 inline-flex min-h-11 items-center justify-center rounded-[var(--app-radius-md)] border px-3.5 text-[12.5px] font-bold"
                style={{
                  borderColor: "var(--app-control-border)",
                  background: "var(--app-bg-elevated-solid)",
                  color: "var(--app-ink)",
                }}
              >
                Reset filters
              </button>
            </div>
          ) : (
            <ul className="space-y-2" data-temporal-venue-list>
            {displayedSpots.map(({ item, corridorBadge }) => {
              const isSelected = selectedPlace?.slug === item.slug;
              const categoryLabel =
                CATEGORY_BY_SLUG[item.category]?.name ?? item.category;
              const townLabel =
                MUNICIPALITY_BY_SLUG[item.municipality]?.name ?? item.municipality;

              return (
                <SpatialPhotoRow key={item.slug} slug={item.slug} name={item.name} category={item.category} bundledOnly={bundledPhotosOnly}>
                  {(thumbnail) => (
                    <button
                      type="button"
                      data-spatial-venue-row={item.slug}
                      onClick={() => {
                        haptic("light");
                        onSelectPlaceSlug(item.slug);
                      }}
                      className="tactile-press flex w-full items-center gap-[12px] rounded-[var(--app-radius-lg)] border px-[10px] py-[6px] text-left"
                      style={{
                        borderColor: isSelected
                          ? "var(--app-signal)"
                          : "var(--app-border)",
                        background: isSelected
                          ? "var(--app-brand-tint-14)"
                          : "var(--app-surface-interactive)",
                      }}
                    >
                      {thumbnail}
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-[14.5px] font-bold leading-tight [overflow-wrap:anywhere]"
                          style={{ color: "var(--app-ink)" }}
                        >
                          {item.name}
                        </p>
                        <p
                          className="mt-1 truncate text-[12px]"
                          style={{ color: "var(--app-ink-2)" }}
                        >
                          {categoryLabel} · {townLabel}
                        </p>
                      </div>
                      {(corridorBadge || item.closingBadge || item.openRightNow) && (
                        <span
                          className="telemetry-mono shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold"
                          style={{
                            borderColor: "var(--app-border)",
                            background: "var(--app-bg-sunken)",
                            color: corridorBadge
                              ? "var(--app-live-text)"
                              : item.closingBadge
                                ? "var(--state-closing)"
                                : "var(--state-open)",
                          }}
                        >
                          {corridorBadge
                            ? corridorBadge.split(" (")[0]
                            : item.closingBadge ?? "Open"}
                        </span>
                      )}
                    </button>
                  )}
                </SpatialPhotoRow>
              );
            })}
          </ul>
          )}

          {visibleSpots.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllSpots((v) => !v)}
              className="tap-44 tactile-press flex min-h-11 w-full items-center justify-center rounded-[var(--app-radius-md)] border text-[12.5px] font-bold"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-bg-sunken)",
                color: "var(--app-ink-2)",
              }}
            >
              {showAllSpots
                ? "Show fewer spots"
                : `Show ${Math.min(8, visibleSpots.length - 6)} more spots`}
            </button>
          )}
        </div>
      )}

      {/* TAB 2: LOOPS (Visual Multi-Stop Route Cards + 1-Tap .ics Export) */}
      {tab === "loops" && (
        <section
          role="tabpanel"
          id={`${tablistUid}-panel-loops`}
          aria-labelledby={`${tablistUid}-tab-loops`}
          data-radius-loops-panel
          className="space-y-3"
        >
          {activeLoop && activeLoop.stops.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold" style={{ color: "var(--app-ink)" }}>
                  Active Loop ({activeLoop.stops.length} {activeLoop.stops.length === 1 ? "stop" : "stops"})
                </span>
                <button
                  type="button"
                  onClick={onClearLoop}
                  className="tap-44 telemetry-mono inline-flex min-h-11 items-center px-2 text-[11.5px] font-semibold"
                  style={{ color: "var(--app-ink-2)" }}
                >
                  Reset
                </button>
              </div>
              <ol className="space-y-2">
                {activeLoop.stops.map((stop, idx) => (
                  <li
                    key={stop.slug}
                    className="flex items-center gap-3 rounded-[var(--app-radius-lg)] border p-2.5"
                    style={{
                      borderColor: "var(--app-border)",
                      background: "var(--app-surface-interactive)",
                    }}
                  >
                    <span
                      className="telemetry-mono flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold"
                      style={{
                        background: "var(--app-brand)",
                        color: "var(--app-on-brand)",
                      }}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-bold" style={{ color: "var(--app-ink)" }}>
                        {stop.name}
                      </p>
                      {activeLoop.legs[idx] && (
                        <p className="telemetry-mono text-[11px]" style={{ color: "var(--app-live-text)" }}>
                          Next leg: {activeLoop.legs[idx].modeLabel}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              <a
                href={`/api/loops/ics?loop=${encodeURIComponent(activeLoop.shareParam)}&title=${encodeURIComponent(activeLoop.title)}`}
                className="tap-44 tactile-press flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--app-radius-md)] text-[13px] font-bold"
                style={{
                  background: "var(--app-brand-press)",
                  color: "var(--app-on-brand)",
                }}
              >
                <CalendarPlus className="h-4 w-4" aria-hidden />
                <span>Add Loop to Calendar (.ics)</span>
              </a>
            </div>
          ) : (
            <div className="space-y-2" data-town-outings-list>
              {orderedOutings.map((outing, idx) => {
                const muniName = MUNICIPALITY_BY_SLUG[outing.municipality]?.name ?? outing.municipality;
                return (
                  <button
                    key={outing.id}
                    type="button"
                    onClick={() => {
                      haptic("light");
                      onLoadPresetLoop(outing.stopSlugs);
                    }}
                    className="tactile-press flex w-full items-start gap-3 rounded-[var(--app-radius-lg)] border p-3 text-left"
                    style={{
                      borderColor: idx === 0 ? "var(--app-signal)" : "var(--app-border)",
                      background: "var(--app-surface-interactive)",
                    }}
                  >
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--app-radius-md)]"
                      style={{
                        background: "var(--app-brand-tint-14)",
                        color: "var(--app-link)",
                      }}
                    >
                      <Route className="h-5 w-5" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="telemetry-mono text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--app-link)" }}>
                        {muniName} · {outing.durationLabel}
                      </p>
                      <p className="truncate text-[14px] font-bold" style={{ color: "var(--app-ink)" }}>
                        {outing.title}
                      </p>
                      <p className="mt-0.5 truncate text-[12px]" style={{ color: "var(--app-ink-2)" }}>
                        Start: {outing.startPoint} · Main stop: {outing.mainStop}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: CIVIC (2x2 Big Visual Metric Tiles + Tap-to-Expand Radar Chips) */}
      {tab === "civic" && (
        <section
          role="tabpanel"
          id={`${tablistUid}-panel-civic`}
          aria-labelledby={`${tablistUid}-tab-civic`}
          aria-label="Civic telemetry"
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-2">
            <div
              className="rounded-[var(--app-radius-lg)] border p-3"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-surface-interactive)",
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
                <Sun className="h-3.5 w-3.5" style={{ color: "var(--app-live-text)" }} aria-hidden />
                <span>Solar</span>
              </div>
              <p className="telemetry-mono mt-1.5 text-[16px] font-extrabold" style={{ color: "var(--app-ink)" }}>
                {telemetry.goldenHour.sunsetLabel}
              </p>
              <p className="text-[11px]" style={{ color: "var(--app-ink-2)" }}>
                Sunset today
              </p>
            </div>

            <div
              className="rounded-[var(--app-radius-lg)] border p-3"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-surface-interactive)",
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                <span>NWS alerts</span>
              </div>
              <p role="status" className="mt-1.5 text-[15px] font-bold leading-tight" style={{ color: "var(--app-ink)" }}>
                {weatherLabel(telemetry.nws)}
              </p>
              {telemetry.nws.headline && (
                <p className="mt-1 break-words text-[12px]" style={{ color: "var(--app-ink-2)" }}>
                  {telemetry.nws.status !== "current" && "Last report · "}
                  {telemetry.nws.headline}
                </p>
              )}
            </div>

            {telemetry.gauges.slice(0, 2).map((gauge) => (
              <div
                key={gauge.siteCode}
                className="rounded-[var(--app-radius-lg)] border p-3"
                style={{
                  borderColor: "var(--app-border)",
                  background: "var(--app-surface-interactive)",
                }}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
                  <Gauge className="h-3.5 w-3.5" style={{ color: "var(--app-link)" }} aria-hidden />
                  <span className="truncate">{gauge.name.split(" at ")[0]?.split(" near ")[0]}</span>
                </div>
                <p className="telemetry-mono mt-1.5 text-[16px] font-extrabold" style={{ color: "var(--app-ink)" }}>
                  {gauge.gageHeightFt !== null ? `${gauge.gageHeightFt} ft` : "Unavailable"}
                </p>
                <p className="telemetry-mono text-[11px]" style={{ color: "var(--app-ink-2)" }}>
                  {gauge.dischargeCfs !== null ? `${gauge.dischargeCfs} cfs flow` : "USGS gauge check"}
                </p>
              </div>
            ))}
          </div>

          {/* Progressive-Disclosure Municipal Radar (1-line cards; tap to reveal details) */}
          <div className="space-y-1.5">
            {telemetry.radar.slice(0, 3).map((notice) => {
              const open = expandedRadarId === notice.id;
              return (
                <div
                  key={notice.id}
                  className="rounded-[var(--app-radius-md)] border"
                  style={{
                    borderColor: "var(--app-border)",
                    background: "var(--app-surface-interactive)",
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setExpandedRadarId(open ? null : notice.id)}
                    className="tap-44 flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left"
                  >
                    <span className="truncate text-[13px] font-bold" style={{ color: "var(--app-ink)" }}>
                      {notice.headline}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span
                        className="telemetry-mono rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                        style={{
                          background: "var(--app-bg-sunken)",
                          color: "var(--app-link)",
                        }}
                      >
                        {notice.municipalityName}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
                        style={{ color: "var(--app-ink-2)" }}
                        aria-hidden
                      />
                    </span>
                  </button>
                  {open && (
                    <p
                      className="border-t px-3 py-2.5 text-[12.5px] leading-relaxed"
                      style={{
                        borderColor: "var(--app-border)",
                        color: "var(--app-ink-2)",
                      }}
                    >
                      {notice.twoSentenceSummary}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Desktop (`>= 1024px` / `lg`) 420px Left Editorial Command Deck.
 */
export default function SpatialCommandDeck(props: SpatialIntelligenceProps) {
  return (
    <aside
      aria-label="Frederick Radius Command Deck"
      data-spatial-command-deck
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute inset-y-0 left-0 hidden flex-col border-r lg:flex"
      style={{
        width: `${DESKTOP_COMMAND_DECK_WIDTH}px`,
        zIndex: "var(--z-map-drawer)",
        borderColor: "var(--app-border)",
        background: "var(--app-bg-elevated-solid)",
      }}
    >
      <div
        className="shrink-0 border-b p-3"
        style={{ borderColor: "var(--app-border)" }}
      >
        <FloatingStatusCapsule
          compact
          selectedTownSlug={props.selectedTownSlug}
          onSelectTown={props.onSelectTown}
          {...civicBadge(props.telemetry)}
          onOpenSearch={props.onOpenSearch}
        />
      </div>

      <div
        data-command-deck-scroll
        className="min-h-0 flex-1 px-3.5 py-3"
        style={{
          overflowY: "auto",
          overscrollBehavior: "contain",
        }}
      >
        <SpatialIntelligenceContent {...props} />
      </div>

      <footer
        className="flex shrink-0 items-center justify-between border-t px-3.5 py-1 text-[12px]"
        style={{
          borderColor: "var(--app-border)",
          color: "var(--app-ink-2)",
        }}
      >
        <Link
          href="/submit/event"
          className="tap-44 inline-flex min-h-11 items-center font-bold"
          style={{ color: "var(--app-link)" }}
        >
          + Add Event Flyer
        </Link>
        <Link
          href="/compass"
          className="tap-44 inline-flex min-h-11 items-center gap-1 font-semibold"
          style={{ color: "var(--app-ink)" }}
        >
          <Compass className="h-3.5 w-3.5" aria-hidden />
          <span>All Tools</span>
        </Link>
      </footer>
    </aside>
  );
}
