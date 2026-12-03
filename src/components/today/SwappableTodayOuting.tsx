"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Bookmark,
  Check,
  MapPin,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
} from "lucide-react";
import RouteTimeStrip from "./RouteTimeStrip";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import type { TodayGuidePhotos } from "./TodayGeographicDoorway";
import type {
  OutingStopOption,
  SwappableOutingCatalog,
  SwappableOutingPreset,
} from "@/lib/today/swappable-outings";
import { haptic } from "@/lib/haptics";
import styles from "./TodayLayout.module.css";

const CUSTOM_OUTING_KEY = "fr:today-outing-custom:v1";
const SAVED_OUTING_META_KEY = "fr:saved-outing-meta:v1";
const SAVED_OUTING_META_EVENT = "fr:saved-outing-meta";

type SavedCustomState = {
  outingId: string;
  stops: OutingStopOption[];
};

/**
 * Interactive swappable Today outing hero.
 * Starts on "Two Hours Downtown" (or the visitor's active town outing) and lets
 * visitors switch to any of the 13 Frederick County outings, swap individual
 * stops for real local alternatives, open the route on /map, or save it.
 */
export default function SwappableTodayOuting({
  catalog,
  defaultGuide,
  defaultHref,
  defaultScope,
  activeTownSlug,
}: {
  catalog: SwappableOutingCatalog;
  defaultGuide: TodayGuidePhotos;
  defaultHref: string;
  defaultScope: string;
  activeTownSlug: string | null;
}) {
  const defaultOuting: SwappableOutingPreset =
    (activeTownSlug
      ? catalog.outings.find((o) => o.municipality === activeTownSlug)
      : undefined) ??
    catalog.outings[0];

  const [selectedOutingId, setSelectedOutingId] = useState<string | null>(null);
  const [customStops, setCustomStops] = useState<OutingStopOption[] | null>(null);
  const [panel, setPanel] = useState<"closed" | "pick-outing" | "edit-stops">("closed");
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);

  // Hydrate saved customization once on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_OUTING_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SavedCustomState;
      if (
        typeof parsed.outingId === "string" &&
        catalog.outings.some((o) => o.id === parsed.outingId) &&
        Array.isArray(parsed.stops) &&
        parsed.stops.length > 0
      ) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount hydration of local outing customization
        setSelectedOutingId(parsed.outingId);
        setCustomStops(parsed.stops);
      }
    } catch {
      // Ignore storage errors
    }
  }, [catalog.outings]);

  const activeOuting =
    (selectedOutingId
      ? catalog.outings.find((o) => o.id === selectedOutingId)
      : undefined) ?? defaultOuting;
  const stops = customStops ?? activeOuting.stops;
  const isDefaultDowntown =
    activeOuting.id === "downtown-frederick-2h" && customStops === null;
  const isCustomized =
    selectedOutingId !== null || customStops !== null;

  const persistCustomization = (outingId: string, nextStops: OutingStopOption[]) => {
    try {
      window.localStorage.setItem(
        CUSTOM_OUTING_KEY,
        JSON.stringify({ outingId, stops: nextStops } satisfies SavedCustomState),
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const selectOuting = (preset: SwappableOutingPreset) => {
    haptic("light");
    setSelectedOutingId(preset.id);
    setCustomStops(null);
    setSwappingIndex(null);
    setSavedNotice(false);
    persistCustomization(preset.id, preset.stops);
  };

  const cycleNextOuting = () => {
    const idx = catalog.outings.findIndex((o) => o.id === activeOuting.id);
    const next = catalog.outings[(idx + 1) % catalog.outings.length];
    selectOuting(next);
  };

  const swapStop = (index: number, replacement: OutingStopOption) => {
    haptic("light");
    const nextStops = stops.map((item, i) => (i === index ? replacement : item));
    setCustomStops(nextStops);
    setSwappingIndex(null);
    setSavedNotice(false);
    persistCustomization(activeOuting.id, nextStops);
  };

  const resetOuting = () => {
    haptic("light");
    setSelectedOutingId(null);
    setCustomStops(null);
    setSwappingIndex(null);
    setSavedNotice(false);
    try {
      window.localStorage.removeItem(CUSTOM_OUTING_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const saveOutingToMyRadius = () => {
    haptic("light");
    try {
      window.localStorage.setItem(
        SAVED_OUTING_META_KEY,
        JSON.stringify({
          title: activeOuting.title,
          startLabel: stops[0]?.name ?? activeOuting.title,
          mainLabel: stops[1]?.name ?? stops[0]?.name ?? activeOuting.townName,
          loopSlugs: stops.map((s) => s.slug),
        }),
      );
      window.dispatchEvent(new Event(SAVED_OUTING_META_EVENT));
      setSavedNotice(true);
    } catch {
      // Ignore storage errors
    }
  };

  const getAlternativesForStop = (stop: OutingStopOption): OutingStopOption[] => {
    const currentSlugs = new Set(stops.map((s) => s.slug));
    const townPool =
      catalog.alternativesByKey[`${activeOuting.municipality}:${stop.family}`] ?? [];
    const countyPool = catalog.alternativesByKey[`county:${stop.family}`] ?? [];
    const merged: OutingStopOption[] = [];
    for (const candidate of [...townPool, ...countyPool]) {
      if (currentSlugs.has(candidate.slug)) continue;
      if (merged.some((m) => m.slug === candidate.slug)) continue;
      merged.push(candidate);
      if (merged.length >= 4) break;
    }
    return merged;
  };

  const mapRouteHref = `/map?in=${encodeURIComponent(activeOuting.municipality)}&town=${encodeURIComponent(activeOuting.municipality)}&loop=${encodeURIComponent(stops.map((s) => s.slug).join(","))}`;
  const cardHref = isDefaultDowntown ? defaultHref : mapRouteHref;
  const heroTitle = isDefaultDowntown ? defaultGuide.downtownTitle : activeOuting.title;
  const heroScope = isDefaultDowntown
    ? defaultScope
    : `${activeOuting.townName} · ${activeOuting.durationLabel}`;
  const heroPhotoSrc = isDefaultDowntown
    ? defaultGuide.downtown
    : activeOuting.photoSrc ?? defaultGuide.downtown;
  const heroPhotoAlt = isDefaultDowntown
    ? defaultGuide.downtownPhotoAlt ??
      activeOuting.photoAlt ??
      "Carroll Creek between the bridges and brick buildings in downtown Frederick."
    : activeOuting.photoAlt ?? `${activeOuting.townName} local outing scene`;
  const heroPhotoCredit = isDefaultDowntown
    ? defaultGuide.downtownPhotoCredit ??
      activeOuting.photoCredit ??
      "Carroll Creek · Frederick Radius"
    : activeOuting.photoCredit ?? `${activeOuting.townName} · Frederick Radius`;
  const showPhoto = Boolean(heroPhotoSrc) && failedPhoto !== heroPhotoSrc;

  return (
    <div data-swappable-today-outing={activeOuting.id} className="min-w-0 max-w-full space-y-[6px]">
      <Link
        href={cardHref}
        prefetch={false}
        className={styles.featuredWalk}
        data-featured=""
        aria-label={`${heroTitle}, ${heroScope}. ${isDefaultDowntown ? "See the walk" : "Open route on map"}`}
      >
        {showPhoto && (
          <span className={styles.outingPhoto} data-today-feature-photo data-today-photo-lead>
            <Image
              src={heroPhotoSrc}
              alt={heroPhotoAlt}
              fill
              sizes="(max-width: 640px) 140vw, (max-width: 980px) 80vw, 760px"
              loading="eager"
              fetchPriority="high"
              onError={() => setFailedPhoto(heroPhotoSrc)}
            />
            <span className={styles.outingCredit}>{heroPhotoCredit}</span>
          </span>
        )}
        <div
          className={styles.featuredCopy}
          data-time-preview={isDefaultDowntown && defaultGuide.routePreview ? "" : undefined}
        >
          {!(isDefaultDowntown && defaultGuide.routePreview) && (
            <small className={styles.featuredScope}>{heroScope}</small>
          )}
          <h3 className={styles.featuredTitle}>{heroTitle}</h3>
          {isDefaultDowntown && defaultGuide.routePreview ? (
            <div className={styles.walkTimes}>
              <div className={styles.walkContext}>
                <small>{heroScope}</small>
                <span>Suggested times</span>
              </div>
              <RouteTimeStrip preview={defaultGuide.routePreview} />
            </div>
          ) : (
            <span className={styles.outingReason}>
              {customStops
                ? stops.map((s) => s.name).join(" -> ")
                : activeOuting.subtitle}
            </span>
          )}
          <span className={styles.outingAction}>
            {isDefaultDowntown ? "See the walk" : "Open route on map"}{" "}
            <ArrowRight aria-hidden size={20} />
          </span>
        </div>
      </Link>

      {/* Compact single-row swap bar (keeps both local guides above the fold on 390px) */}
      <div
        data-outing-swap-toolbar
        className="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-[4px]"
      >
        <button
          type="button"
          data-action="toggle-pick-outing"
          aria-expanded={panel === "pick-outing"}
          onClick={() => {
            haptic("light");
            setPanel((cur) => (cur === "pick-outing" ? "closed" : "pick-outing"));
          }}
          className="tap-44 tactile-press inline-flex min-h-[44px] items-center gap-[6px] text-[13px] font-semibold underline-offset-4 hover:underline"
          style={{
            color: panel === "pick-outing" ? "var(--app-link)" : "var(--app-ink-2)",
          }}
        >
          <Shuffle className="h-[14px] w-[14px] shrink-0" aria-hidden />
          <span>Swap outing</span>
        </button>

        <button
          type="button"
          data-action="toggle-edit-stops"
          aria-expanded={panel === "edit-stops"}
          onClick={() => {
            haptic("light");
            setPanel((cur) => (cur === "edit-stops" ? "closed" : "edit-stops"));
            setSwappingIndex(null);
          }}
          className="tap-44 tactile-press inline-flex min-h-[44px] items-center gap-[6px] text-[13px] font-semibold underline-offset-4 hover:underline"
          style={{
            color: panel === "edit-stops" ? "var(--app-link)" : "var(--app-ink-2)",
          }}
        >
          <SlidersHorizontal className="h-[14px] w-[14px] shrink-0" aria-hidden />
          <span>Swap stops ({stops.length})</span>
        </button>

        {isCustomized && (
          <button
            type="button"
            data-action="reset-outing"
            onClick={resetOuting}
            className="tap-44 inline-flex min-h-[44px] items-center gap-[4px] text-[12.5px] font-semibold"
            style={{ color: "var(--app-ink-3)" }}
          >
            <RotateCcw className="h-[14px] w-[14px] shrink-0" aria-hidden />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Panel 1: Pick any of the 13 Frederick County town outings */}
      {panel === "pick-outing" && (
        <div
          data-outing-picker-panel
          className="min-w-0 space-y-[10px] border-b pb-[14px]"
          style={{ borderColor: "var(--app-border)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <p className="telemetry-mono text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--app-ink-3)" }}>
              Choose a Frederick County outing ({catalog.outings.length})
            </p>
            <div className="flex flex-wrap items-center gap-[8px]">
              <button
                type="button"
                data-action="next-outing"
                onClick={cycleNextOuting}
                className="tap-44 tactile-press inline-flex min-h-[44px] items-center gap-[6px] rounded-[var(--app-radius-md)] border px-[10px] text-[12.5px] font-semibold"
                style={{
                  borderColor: "var(--app-border-strong)",
                  background: "var(--app-bg-sunken)",
                  color: "var(--app-ink-2)",
                }}
              >
                <RefreshCw className="h-[14px] w-[14px] shrink-0" aria-hidden />
                <span>Try another</span>
              </button>
              <button
                type="button"
                data-action="save-outing"
                onClick={saveOutingToMyRadius}
                className="tap-44 tactile-press inline-flex min-h-[44px] items-center gap-[6px] rounded-[var(--app-radius-md)] border px-[10px] text-[12.5px] font-semibold"
                style={{
                  borderColor: savedNotice ? "var(--state-open)" : "var(--app-border-strong)",
                  background: "var(--app-bg-sunken)",
                  color: savedNotice ? "var(--state-open)" : "var(--app-ink-2)",
                }}
              >
                {savedNotice ? (
                  <>
                    <Check className="h-[14px] w-[14px] shrink-0" aria-hidden />
                    <span>Saved to outing</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-[14px] w-[14px] shrink-0" aria-hidden />
                    <span>Save outing</span>
                  </>
                )}
              </button>
              <Link
                href={mapRouteHref}
                prefetch={false}
                className="tap-44 tactile-press inline-flex min-h-[44px] items-center gap-[6px] rounded-[var(--app-radius-md)] border px-[10px] text-[12.5px] font-semibold"
                style={{
                  borderColor: "var(--app-border-strong)",
                  background: "var(--app-bg-sunken)",
                  color: "var(--app-ink)",
                }}
              >
                <MapPin className="h-[14px] w-[14px] shrink-0" style={{ color: "var(--app-link)" }} aria-hidden />
                <span>Map route</span>
              </Link>
            </div>
          </div>
          <div className="grid gap-[6px] sm:grid-cols-2">
            {catalog.outings.map((preset) => {
              const selected = preset.id === activeOuting.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-outing-option={preset.id}
                  aria-pressed={selected}
                  onClick={() => selectOuting(preset)}
                  className="tap-44 tactile-press flex min-h-11 flex-col items-start justify-center rounded-[var(--app-radius-md)] border px-3 py-2 text-left"
                  style={{
                    borderColor: selected ? "var(--app-signal)" : "var(--app-border)",
                    background: selected ? "var(--app-brand-tint-14)" : "var(--app-bg-elevated-solid)",
                  }}
                >
                  <span className="text-[13.5px] font-bold leading-snug" style={{ color: "var(--app-ink)" }}>
                    {preset.title}
                  </span>
                  <span className="mt-0.5 text-[12px]" style={{ color: "var(--app-ink-2)" }}>
                    {preset.townName} · {preset.durationLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Panel 2: Swap individual stops for real local places */}
      {panel === "edit-stops" && (
        <div
          data-outing-stops-panel
          className="space-y-2 border-b pb-4"
          style={{ borderColor: "var(--app-border)" }}
        >
          <p className="telemetry-mono text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--app-ink-3)" }}>
            Stops in {activeOuting.title}
          </p>
          <ol className="divide-y border-y" style={{ borderColor: "var(--app-border)" }}>
            {stops.map((stop, idx) => {
              const isSwapping = swappingIndex === idx;
              const alternatives = isSwapping ? getAlternativesForStop(stop) : [];
              return (
                <li key={`${idx}-${stop.slug}`} className="py-2.5">
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="telemetry-mono flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                        style={{
                          background: "var(--app-surface-interactive)",
                          color: "var(--app-ink)",
                        }}
                      >
                        {idx + 1}
                      </span>
                      <CategoryShapeGlyph familyId={stop.family} size="sm" />
                      <div className="min-w-0">
                        <Link
                          href={`/places/${stop.slug}`}
                          prefetch={false}
                          className="block truncate text-[14px] font-semibold underline-offset-2 hover:underline"
                          style={{ color: "var(--app-ink)" }}
                        >
                          {stop.name}
                        </Link>
                        <p className="truncate text-[12px]" style={{ color: "var(--app-ink-3)" }}>
                          {stop.categoryLabel} · {stop.townName}
                          {stop.openNow ? " · Open now" : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-swap-stop-btn={idx}
                      aria-expanded={isSwapping}
                      onClick={() => {
                        haptic("light");
                        setSwappingIndex((cur) => (cur === idx ? null : idx));
                      }}
                      className="tap-44 tactile-press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-[var(--app-radius-md)] border px-3 text-[12px] font-semibold"
                      style={{
                        borderColor: isSwapping ? "var(--app-signal)" : "var(--app-control-border)",
                        background: isSwapping ? "var(--app-brand-tint-14)" : "var(--app-bg-elevated-solid)",
                        color: isSwapping ? "var(--app-link)" : "var(--app-ink)",
                      }}
                    >
                      <Shuffle className="h-3 w-3 shrink-0" aria-hidden />
                      <span>{isSwapping ? "Close" : "Swap"}</span>
                    </button>
                  </div>

                  {isSwapping && (
                    <div className="mt-2 pl-8">
                      {alternatives.length > 0 ? (
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {alternatives.map((alt) => (
                            <button
                              key={alt.slug}
                              type="button"
                              data-swap-candidate={alt.slug}
                              onClick={() => swapStop(idx, alt)}
                              className="tap-44 tactile-press flex min-h-11 items-center gap-2 rounded-[var(--app-radius-md)] border px-2.5 py-1.5 text-left"
                              style={{
                                borderColor: "var(--app-border)",
                                background: "var(--app-bg-sunken)",
                              }}
                            >
                              <CategoryShapeGlyph familyId={alt.family} size="sm" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-semibold" style={{ color: "var(--app-ink)" }}>
                                  {alt.name}
                                </span>
                                <span className="block truncate text-[11.5px]" style={{ color: "var(--app-ink-3)" }}>
                                  {alt.townName}
                                  {alt.openNow ? " · Open now" : ""}
                                </span>
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[12.5px]" style={{ color: "var(--app-ink-3)" }}>
                          No alternate local stops in this category right now.
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
