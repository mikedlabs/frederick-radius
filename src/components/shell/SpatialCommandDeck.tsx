"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Beer,
  CalendarPlus,
  ChevronDown,
  Clock,
  Coffee,
  Compass,
  Footprints,
  Gauge,
  Palette,
  Plus,
  Route,
  Sparkles,
  Sun,
  Trees,
  Utensils,
  X,
} from "lucide-react";
import type { MapPinPlace } from "@/components/map/types";
import CategoryIcon from "@/components/place/CategoryIcon";
import FieldPulseBar from "@/components/place/FieldPulseBar";
import FloatingStatusCapsule from "@/components/shell/FloatingStatusCapsule";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { DESKTOP_COMMAND_DECK_WIDTH } from "@/hooks/useViewportPaddingSync";
import type {
  GoldenHourTelemetry,
  MunicipalRadarNotice,
  StreamGaugeTelemetry,
} from "@/lib/civic/municipalRadar";
import { haptic } from "@/lib/haptics";
import { curatedPhotoUrl, getLandmarkPhoto, getTownPhoto } from "@/lib/integrations/wikimedia";
import { CURATED_RADIUS_LOOPS, type ComputedRadiusLoop } from "@/lib/loops/radiusLoops";
import type {
  RankedTemporalPlace,
  TemporalWindowDescriptor,
} from "@/lib/now/temporalNowEngine";
import type { ElasticCorridorResult } from "@/lib/spatial/elasticRadiusFallback";

export interface SpatialTelemetryState {
  temporal: TemporalWindowDescriptor;
  goldenHour: GoldenHourTelemetry;
  nws: {
    activeCount: number;
    headline: string | null;
    hasRainOrSnowAlert: boolean;
    hasWindAdvisory: boolean;
  };
  gauges: StreamGaugeTelemetry[];
  radar: MunicipalRadarNotice[];
}

interface SpatialIntelligenceProps {
  selectedTownSlug: string | null;
  onSelectTown: (slug: string | null) => void;
  openNowOnly: boolean;
  onToggleOpenNow: () => void;
  showWalkingRings: boolean;
  onToggleWalkingRings: () => void;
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
  activeLoop: ComputedRadiusLoop | null;
  onToggleLoopStop: (slug: string) => void;
  onLoadPresetLoop: (slugs: ReadonlyArray<string>) => void;
  onClearLoop: () => void;
}

type DeckTab = "spots" | "loops" | "civic";
type VisualFilterKey = "all" | "food" | "coffee" | "drinks" | "parks" | "arts";

const VISUAL_CATEGORY_FILTERS: ReadonlyArray<{
  key: VisualFilterKey;
  label: string;
  Icon: typeof Utensils;
  match: (category: string) => boolean;
}> = [
  { key: "all", label: "All", Icon: Sparkles, match: () => true },
  {
    key: "coffee",
    label: "Coffee",
    Icon: Coffee,
    match: (c) => /(coffee|cafe|bakery|tea)/.test(c),
  },
  {
    key: "food",
    label: "Eat",
    Icon: Utensils,
    match: (c) => /(restaurant|food|dining|market|ice-cream|pizza)/.test(c),
  },
  {
    key: "drinks",
    label: "Pour",
    Icon: Beer,
    match: (c) => /(brewer|winer|distill|bar|pub|taproom)/.test(c),
  },
  {
    key: "parks",
    label: "Outdoors",
    Icon: Trees,
    match: (c) => /(park|trail|nature|outdoor|recreation|garden)/.test(c),
  },
  {
    key: "arts",
    label: "Culture",
    Icon: Palette,
    match: (c) => /(art|gallery|museum|historic|theater|music|library)/.test(c),
  },
];

function PlaceVisualThumb({
  slug,
  category,
  size = 52,
}: {
  slug: string;
  category: string;
  size?: number;
}) {
  const landmark = getLandmarkPhoto(slug);
  const src = landmark ? curatedPhotoUrl(landmark, 200) : null;

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        loading="lazy"
        width={size}
        height={size}
        className="shrink-0 rounded-[var(--app-radius-md)] border object-cover"
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderColor: "var(--app-border)",
          background: "var(--app-bg-sunken)",
        }}
      />
    );
  }

  return (
    <div
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-[var(--app-radius-md)] border"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderColor: "var(--app-border)",
        background: "var(--app-brand-tint-14)",
        color: "var(--app-link)",
      }}
    >
      <CategoryIcon slug={category} className="h-5 w-5" />
    </div>
  );
}

/**
 * Visual-first spatial intelligence body shared by mobile `SpatialBottomSheet`
 * and desktop `SpatialCommandDeck`. Uses a segmented 3-mode switcher
 * (`Spots · Loops · Civic`), visual photo/icon cards, and progressive disclosure
 * so there are zero overwhelming text walls.
 */
export function SpatialIntelligenceContent({
  selectedTownSlug,
  openNowOnly,
  onToggleOpenNow,
  showWalkingRings,
  onToggleWalkingRings,
  telemetry,
  elasticBannerCopy,
  usedElasticFallback,
  corridorResults,
  selectedPlace,
  onSelectPlaceSlug,
  onClearSelectedPlace,
  activeLoop,
  onToggleLoopStop,
  onLoadPresetLoop,
  onClearLoop,
}: SpatialIntelligenceProps) {
  const [tab, setTab] = useState<DeckTab>("spots");
  const [catFilter, setCatFilter] = useState<VisualFilterKey>("all");
  const [expandedRadarId, setExpandedRadarId] = useState<string | null>(null);
  const [showAllSpots, setShowAllSpots] = useState(false);

  const loopSlugSet = new Set(activeLoop?.slugs ?? []);
  const activeCatSpec =
    VISUAL_CATEGORY_FILTERS.find((f) => f.key === catFilter) ??
    VISUAL_CATEGORY_FILTERS[0]!;

  const visibleSpots = corridorResults.filter(({ item }) =>
    activeCatSpec.match(item.category.toLowerCase()),
  );
  const displayedSpots = showAllSpots ? visibleSpots.slice(0, 14) : visibleSpots.slice(0, 6);

  const townPhoto = selectedTownSlug ? getTownPhoto(selectedTownSlug) : null;
  const townBannerSrc = townPhoto ? curatedPhotoUrl(townPhoto, 480) : null;

  return (
    <div className="space-y-3.5 pb-4" data-spatial-intelligence-feed>
      {/* Segmented 3-Mode View Switcher: Spots | Loops | Civic */}
      <div
        role="tablist"
        aria-label="Spatial deck mode"
        className="grid grid-cols-3 gap-1 rounded-[var(--app-radius-md)] border p-1"
        style={{
          borderColor: "var(--app-border)",
          background: "var(--app-bg-sunken)",
        }}
      >
        {(
          [
            ["spots", "Spots", `${corridorResults.length}`],
            ["loops", "Loops", activeLoop ? `${activeLoop.stops.length}` : "2"],
            ["civic", "Civic", `${telemetry.gauges.length + telemetry.radar.length}`],
          ] as const
        ).map(([key, label, badge]) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              data-deck-mode-tab={key}
              onClick={() => {
                haptic("light");
                setTab(key);
              }}
              className="tactile-press flex min-h-[36px] items-center justify-center gap-1.5 rounded-[var(--app-radius-sm)] px-2 text-[12.5px] font-bold"
              style={{
                background: active ? "var(--app-surface-interactive)" : "transparent",
                color: active ? "var(--app-ink)" : "var(--app-ink-2)",
                boxShadow: active ? "inset 0 0 0 1px var(--app-border-strong)" : "none",
              }}
            >
              <span>{label}</span>
              <span
                className="telemetry-mono rounded px-1.5 py-0.5 text-[10.5px]"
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

      {/* Selected Venue Visual Card + 1-Tap Field Pulses (always surfaces cleanly on selection) */}
      {selectedPlace && (
        <section
          data-spatial-selected-venue={selectedPlace.slug}
          className="rounded-[var(--app-radius-lg)] border p-3.5"
          style={{
            borderColor: "var(--app-signal)",
            background: "var(--app-surface-interactive)",
          }}
        >
          <div className="flex items-start gap-3">
            <PlaceVisualThumb
              slug={selectedPlace.slug}
              category={selectedPlace.category}
              size={60}
            />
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
                  <p className="truncate text-[12.5px]" style={{ color: "var(--app-ink-2)" }}>
                    {CATEGORY_BY_SLUG[selectedPlace.category]?.name ?? selectedPlace.category}
                    {selectedPlace.open_status?.state === "open" ? " · Open now" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClearSelectedPlace}
                  aria-label="Clear selected venue"
                  className="tap-44 tactile-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--app-radius-sm)] border"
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
                <Link
                  href={`/places/${selectedPlace.slug}`}
                  className="tap-44 tactile-press inline-flex min-h-[36px] items-center gap-1 rounded-[var(--app-radius-md)] px-3 text-[12px] font-bold"
                  style={{
                    background: "var(--app-brand)",
                    color: "var(--app-on-brand)",
                  }}
                >
                  <span>Open Guide</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    haptic("light");
                    onToggleLoopStop(selectedPlace.slug);
                  }}
                  className="tap-44 tactile-press inline-flex min-h-[36px] items-center gap-1 rounded-[var(--app-radius-md)] border px-2.5 text-[12px] font-semibold"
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
        <div className="space-y-3">
          {/* Optional Town Visual Header Photo when scoped to a town */}
          {townBannerSrc && selectedTownSlug && !selectedPlace && (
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

          {/* Quick Tactile Pills: Open Right Now + Walk Rings */}
          <div className="flex items-center gap-1.5" data-spatial-quick-filters>
            <button
              type="button"
              data-filter-open-right-now
              aria-pressed={openNowOnly}
              onClick={() => {
                haptic("light");
                onToggleOpenNow();
              }}
              className="tap-44 tactile-press inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] border px-2.5 text-[12px] font-bold"
              style={{
                borderColor: openNowOnly ? "var(--app-signal)" : "var(--app-border)",
                background: openNowOnly ? "var(--app-ink)" : "var(--app-surface-interactive)",
                color: openNowOnly ? "var(--app-bg)" : "var(--app-ink)",
              }}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Open Right Now</span>
            </button>

            <button
              type="button"
              data-filter-walking-rings
              aria-pressed={showWalkingRings}
              onClick={() => {
                haptic("light");
                onToggleWalkingRings();
              }}
              className="tap-44 tactile-press inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] border px-2.5 text-[12px] font-bold"
              style={{
                borderColor: showWalkingRings ? "var(--app-signal)" : "var(--app-border)",
                background: showWalkingRings
                  ? "var(--app-ink)"
                  : "var(--app-surface-interactive)",
                color: showWalkingRings ? "var(--app-bg)" : "var(--app-ink)",
              }}
            >
              <Footprints className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>3·5·8m Walk</span>
            </button>
          </div>

          {/* 1-Word Icon Category Filter Strip */}
          <div
            className="flex gap-1.5 overflow-x-auto pb-0.5"
            role="group"
            aria-label="Filter by vibe"
          >
            {VISUAL_CATEGORY_FILTERS.map(({ key, label, Icon }) => {
              const active = catFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    setCatFilter(key);
                  }}
                  className="tactile-press inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold"
                  style={{
                    borderColor: active ? "var(--app-signal)" : "var(--app-border)",
                    background: active
                      ? "var(--app-brand-tint-14)"
                      : "var(--app-bg-sunken)",
                    color: active ? "var(--app-link)" : "var(--app-ink-2)",
                  }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{label}</span>
                </button>
              );
            })}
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

          {/* Spacious Visual Photo Cards (max 6 upfront) */}
          <ul className="space-y-2" data-temporal-venue-list>
            {displayedSpots.map(({ item, corridorBadge }) => {
              const isSelected = selectedPlace?.slug === item.slug;
              const categoryLabel =
                CATEGORY_BY_SLUG[item.category]?.name ?? item.category;
              const townLabel =
                MUNICIPALITY_BY_SLUG[item.municipality]?.name ?? item.municipality;

              return (
                <li key={item.slug}>
                  <button
                    type="button"
                    data-spatial-venue-row={item.slug}
                    onClick={() => {
                      haptic("light");
                      onSelectPlaceSlug(item.slug);
                    }}
                    className="tactile-press flex w-full items-center gap-3 rounded-[var(--app-radius-lg)] border p-2.5 text-left"
                    style={{
                      borderColor: isSelected
                        ? "var(--app-signal)"
                        : "var(--app-border)",
                      background: isSelected
                        ? "var(--app-brand-tint-14)"
                        : "var(--app-surface-interactive)",
                    }}
                  >
                    <PlaceVisualThumb
                      slug={item.slug}
                      category={item.category}
                      size={48}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-[14.5px] font-bold leading-tight"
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
                </li>
              );
            })}
          </ul>

          {visibleSpots.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllSpots((v) => !v)}
              className="tactile-press flex min-h-[38px] w-full items-center justify-center rounded-[var(--app-radius-md)] border text-[12px] font-bold"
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
        <section data-radius-loops-panel className="space-y-3">
          {activeLoop && activeLoop.stops.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold" style={{ color: "var(--app-ink)" }}>
                  Active Loop ({activeLoop.stops.length} stops)
                </span>
                <button
                  type="button"
                  onClick={onClearLoop}
                  className="telemetry-mono text-[11px] font-semibold"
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
                className="tap-44 tactile-press flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[var(--app-radius-md)] text-[13px] font-bold"
                style={{
                  background: "var(--app-brand)",
                  color: "var(--app-on-brand)",
                }}
              >
                <CalendarPlus className="h-4 w-4" aria-hidden />
                <span>Add Loop to Calendar (.ics)</span>
              </a>
            </div>
          ) : (
            <div className="space-y-2">
              {CURATED_RADIUS_LOOPS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    haptic("light");
                    onLoadPresetLoop(preset.stopSlugs);
                  }}
                  className="tactile-press flex w-full items-center gap-3 rounded-[var(--app-radius-lg)] border p-3 text-left"
                  style={{
                    borderColor: "var(--app-border)",
                    background: "var(--app-surface-interactive)",
                  }}
                >
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--app-radius-md)]"
                    style={{
                      background: "var(--app-brand-tint-14)",
                      color: "var(--app-link)",
                    }}
                  >
                    <Route className="h-5 w-5" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold" style={{ color: "var(--app-ink)" }}>
                      {preset.title}
                    </p>
                    <p className="mt-0.5 truncate text-[12px]" style={{ color: "var(--app-ink-2)" }}>
                      {preset.stopSlugs.length} stops · Tap to draw on map
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: CIVIC (2x2 Big Visual Metric Tiles + Tap-to-Expand Radar Chips) */}
      {tab === "civic" && (
        <section aria-label="Civic telemetry" className="space-y-3">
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
                <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--state-open)" }} aria-hidden />
                <span>NWS Sky</span>
              </div>
              <p className="telemetry-mono mt-1.5 text-[16px] font-extrabold" style={{ color: "var(--app-ink)" }}>
                {telemetry.nws.activeCount > 0 ? `${telemetry.nws.activeCount} Alert` : "Clear"}
              </p>
              <p className="truncate text-[11px]" style={{ color: "var(--app-ink-2)" }}>
                {telemetry.nws.headline ?? "No active warnings"}
              </p>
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
                  {gauge.gageHeightFt !== null ? `${gauge.gageHeightFt} ft` : "Normal"}
                </p>
                <p className="telemetry-mono text-[11px]" style={{ color: "var(--app-ink-2)" }}>
                  {gauge.dischargeCfs !== null ? `${gauge.dischargeCfs} cfs flow` : "USGS live"}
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
                    className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-left"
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
          telemetryBadge={
            props.telemetry.nws.headline
              ? `Alert · ${props.telemetry.nws.activeCount}`
              : props.telemetry.goldenHour.badge
          }
          hasWeatherAlert={props.telemetry.nws.activeCount > 0}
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
        className="flex shrink-0 items-center justify-between border-t px-3.5 py-2.5 text-[11.5px]"
        style={{
          borderColor: "var(--app-border)",
          color: "var(--app-ink-2)",
        }}
      >
        <Link
          href="/submit/event"
          className="font-bold"
          style={{ color: "var(--app-link)" }}
        >
          + Add Event Flyer
        </Link>
        <Link
          href="/compass"
          className="inline-flex items-center gap-1 font-semibold"
          style={{ color: "var(--app-ink)" }}
        >
          <Compass className="h-3.5 w-3.5" aria-hidden />
          <span>All Tools</span>
        </Link>
      </footer>
    </aside>
  );
}
