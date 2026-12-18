"use client";

import {
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { CalendarDays } from "lucide-react";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { EventCreditLine } from "@/components/event/EventEvidence";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { haversineMeters, type LngLat } from "@/lib/geo";
import { distanceFrom, mapDistanceOriginLabel } from "./distanceOrigin";
import { haptic } from "@/lib/haptics";
import HoursEvidence from "@/components/place/HoursEvidence";
import CategoryIcon from "@/components/place/CategoryIcon";
import { usePlacePhotoData } from "@/components/place/usePlacePhoto";
import CompactPlacePhoto from "@/components/place/CompactPlacePhoto";
import { PlaceCardPhotoCredit } from "@/components/place/PlaceCardPhoto";
import { placeCardPhotoPlan, recordPlaceCardPhotoResult, selectedPlaceCardPhoto,
  type PlaceCardPhotoResult, type PlaceCardPhotoState } from "@/lib/place-card-photo";
import type { PlaceCardData } from "@/lib/loaders/places";
import type { EventPin, MapPinPlace } from "./types";
import { CountyLocatorWorkspace, type LocatorArea } from "./CountyLocator";

/**
 * MapList — the map's list face. The same currently-filtered pins, turned
 * into a scannable roll the user can read top to bottom instead of hunting
 * the canvas. Rows carry the field-guide essentials (category plate, name,
 * town, open line, distance-from-you when we hold a fix); tapping one flies
 * the map to that pin and opens its peek. Nearest-first when located; with
 * no fix, open-now leads and the pins' feature score breaks ties, so the
 * first screen is a browsable ranking rather than whatever order arrived
 * (which fronted a run of golf clubs on the whole-county view).
 *
 * Honest empty state: when a filter matches nothing, say so plainly rather
 * than showing a blank sheet.
 */

function openLine(p: MapPinPlace): { text: string; tone: string } | null {
  switch (p.open_status.state) {
    case "open":
      return { text: "Open now", tone: "var(--state-open)" };
    case "closing-soon":
      // "Closing soon" everywhere else (PlaceStatus, RightNow, PlaceIndex).
      // The map list was the one surface saying "Closes soon".
      return { text: "Closing soon", tone: "var(--state-closing)" };
    case "closed":
      return { text: "Closed", tone: "var(--app-ink-3)" };
    default:
      return { text: "Hours not confirmed", tone: "var(--app-ink-3)" };
  }
}

/** Pin payloads stay small. Only a visible row without an exact reviewed
 * source hydrates its one policy-bound Google image and individual credit. */
function MapListPlaceRow({ p, userLoc, onPick }: {
  p: MapPinPlace;
  userLoc: LngLat | null;
  onPick: (place: MapPinPlace) => void;
}) {
  const input = p as MapPinPlace & Partial<Pick<PlaceCardData, "google_photo_url" | "google_photo_attribution">>;
  const inlinePlan = placeCardPhotoPlan(input, 72);
  const { photoData, anchorRef: photoAnchorRef } = usePlacePhotoData(p.slug, inlinePlan.sources.length === 0);
  const plan = photoData ? placeCardPhotoPlan({ ...input, ...photoData }, 72) : inlinePlan;
  const currentPlan = useRef(plan.key);
  useLayoutEffect(() => { currentPlan.current = plan.key; }, [plan.key]);
  const [photoState, setPhotoState] = useState<PlaceCardPhotoState | null>(null);
  const photo = selectedPlaceCardPhoto(plan, photoState);
  const photoLoaded = photoState?.planKey === plan.key && photoState.loadedSrc === photo?.src;
  const onPhotoResult = (src: string, result: PlaceCardPhotoResult) => {
    setPhotoState((state) => currentPlan.current === plan.key
      ? recordPlaceCardPhotoResult(plan, state, src, result) : state);
  };
  const cat = CATEGORY_BY_SLUG[p.category];
  const color = cat?.color ?? "var(--app-brand)";
  const open = openLine(p);
  // Two same-named stores in one town carry a street line, which takes the
  // town's slot so their rows do not read identically.
  const locality = p.name_detail ?? MUNICIPALITY_BY_SLUG[p.municipality]?.name;
  const dist = userLoc && p.geom ? distanceFrom(haversineMeters(userLoc, p.geom), "from you") : null;
  return (
    <li>
      <div ref={photoAnchorRef}>
        {/* Picking a row IS the open: it selects the place and
            raises its peek. Position is `result` rather than
            `sheet` so the browse list and the pin tap stay
            distinguishable in the funnel — they are two
            different ways of finding the same place. */}
        <button
          type="button"
          className="map-list-row tap-44"
          data-map-place-slug={p.slug}
          data-decision-impression="true"
          data-decision-surface="map"
          data-decision-entity="place"
          data-decision-id={p.slug}
          data-decision-position="result"
          data-decision-action="open"
          onClick={() => {
            haptic("light");
            onPick(p);
          }}
        >
          <span aria-hidden className="map-list-place-visual"
            data-photo-state={photo ? photoLoaded ? "ready" : "pending" : "fallback"}
            data-photo-source={photo?.kind}
            // Every place row uses the same 56px frame whatever its photo
            // data says, before or after metadata arrives and after a photo
            // fails. A real photo fills the frame; without one the glyph sits
            // alone at its top with no tile, so no row changes height.
            style={{ "--map-list-place-color": color } as CSSProperties}>
            <CategoryIcon slug={p.category} className="h-6 w-6" strokeWidth={1.8} />
            {photo && <CompactPlacePhoto src={photo.src} size={56} onResult={onPhotoResult}
              objectPosition={photo.kind !== "google" ? photo.objectPosition : undefined} />}
          </span>
          <span className="map-list-main">
            <span className="map-list-name">{p.name}</span>
            <span className="map-list-sub">
              {/* The category hue already lives in the visual.
                  Raw category colors are not guaranteed to meet
                  text contrast on the paper background. */}
              <span className="map-list-category">
                {cat?.name ?? p.category}
              </span>
              {locality && (
                <>
                  <span aria-hidden className="map-list-mid">·</span>
                  <span>{locality}</span>
                </>
              )}
              {open && (
                <>
                  <span aria-hidden className="map-list-mid">·</span>
                  <span style={{ color: open.tone, fontWeight: 600 }}>
                    {open.text}
                  </span>
                  <HoursEvidence place={p} />
                </>
              )}
            </span>
          </span>
          {dist && <span className="map-list-dist">{dist}</span>}
        </button>
      </div>
      {photo && photoLoaded && <PlaceCardPhotoCredit source={photo} loaded touchTarget />}
    </li>
  );
}

export default function MapList({
  places,
  events,
  userLoc,
  sortOrigin,
  failureMode = false,
  locatorArea,
  searchState = "ready",
  showSearchFeedback = true,
  preserveOrder = false,
  title,
  note,
  emptyMessage,
  suppressCounts = false,
  onRetrySearch,
  onPick,
  onPickEvent,
}: {
  places: MapPinPlace[];
  events: EventPin[];
  userLoc: LngLat | null;
  /** Ranking origin when a precise user fix is unavailable. The map center
   *  keeps the list synchronized with the area the reader just panned to. */
  sortOrigin?: LngLat | null;
  /** The WebGL recovery surface is intentionally short and varied. It must
   * not turn a graphics failure into a 200-row directory. */
  failureMode?: boolean;
  locatorArea?: LocatorArea;
  /** An unfinished request is not evidence of zero matches. */
  searchState?: "pending" | "unavailable" | "ready";
  showSearchFeedback?: boolean;
  preserveOrder?: boolean;
  title?: string;
  note?: string | null;
  emptyMessage?: { title: string; copy: string };
  suppressCounts?: boolean;
  onRetrySearch?: () => void;
  onPick: (place: MapPinPlace) => void;
  onPickEvent: (event: EventPin) => void;
}) {
  const effectiveOrigin = userLoc ?? sortOrigin ?? null;
  const rows = useMemo(
    () =>
      preserveOrder ? places.slice(0, 20) : failureMode
        ? rankMapFallbackPlaces(places, effectiveOrigin)
        : rankMapListPlaces(places, effectiveOrigin),
    [places, effectiveOrigin, failureMode, preserveOrder],
  );
  const eventRows = useMemo(
    () => preserveOrder ? events.slice(0, 20) : rankMapListEvents(events, effectiveOrigin, failureMode ? 6 : 40),
    [events, effectiveOrigin, failureMode, preserveOrder],
  );
  const empty = rows.length === 0 && eventRows.length === 0;
  const searchIncomplete = empty && searchState !== "ready";

  const content = (
    <>
      {title && <h2 className="mb-1 px-2 text-[16px] font-semibold text-[var(--app-ink)]">{title}</h2>}
      {note && <p className="mb-2 px-2 text-[12px] leading-snug text-[var(--app-ink-3)]">{note}</p>}
      {searchState === "unavailable" && !empty && showSearchFeedback && <div className="mb-2 px-2 text-[13px] text-[var(--app-ink-2)]" role="status"><p>Unable to verify the full search. Available local matches are still shown.</p>{onRetrySearch && <button type="button" onClick={onRetrySearch} className="min-h-11 font-semibold text-[var(--app-link)]">Try again</button>}</div>}
      {!searchIncomplete && !suppressCounts && <div
        className="mx-auto mb-1 flex max-w-[680px] items-baseline justify-between gap-3 px-2"
        aria-live="polite"
      >
        <span className="text-[12px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
          {places.length.toLocaleString("en-US")} {places.length === 1 ? "place" : "places"}
          {events.length > 0
            ? ` · ${events.length.toLocaleString("en-US")} ${events.length === 1 ? "event" : "events"}`
            : ""}
          {failureMode ? " available" : " in this view"}
        </span>
        <span className="text-[10px]" style={{ color: "var(--app-ink-3)" }}>
          {userLoc
            ? "Nearest to you"
            : failureMode
              ? "Strongest matches"
              : "Nearest map center"}
        </span>
      </div>}
      {searchIncomplete ? showSearchFeedback ? (
        <div className="map-list-empty">
          <p role="status" className="font-sans map-list-empty-title">
            {searchState === "pending" ? "Searching Radius…" : "Search is temporarily unavailable"}
          </p>
          <p className="map-list-empty-sub">
            {searchState === "pending" ? "Results will appear when this search finishes." : "We kept your search. Try again to check for matching results."}
          </p>
          {searchState === "unavailable" && onRetrySearch && (
            <button type="button" onClick={onRetrySearch} className="mt-2 inline-flex min-h-11 items-center text-[12px] font-semibold" style={{ color: "var(--app-link)" }}>Try again</button>
          )}
        </div>
      ) : null : empty ? (
        <div className="map-list-empty">
          <p className="font-sans map-list-empty-title">
            {emptyMessage?.title ?? (failureMode ? "No fallback results are available" : "Nothing matches yet")}
          </p>
          <p className="map-list-empty-sub">
            {emptyMessage?.copy ?? (failureMode
              ? "Reload the map or use the page navigation to keep browsing."
              : "Loosen a filter in the dock, or switch back to the map to browse the whole county.")}
          </p>
        </div>
      ) : (
        <div className="map-list-results">
          {eventRows.length > 0 && (
            <section className="map-list-section" aria-labelledby="map-list-events-title">
              <h2 id="map-list-events-title" className="map-list-section-title">
                {failureMode ? "Events" : "Happening here"}
              </h2>
              <ul className="map-list-rows">
                {eventRows.map((event) => {
                  const dist = effectiveOrigin
                    ? distanceFrom(
                        haversineMeters(effectiveOrigin, { lng: event.lng, lat: event.lat }),
                        mapDistanceOriginLabel(Boolean(userLoc)),
                      )
                    : null;
                  return (
                    <li key={event.slug}>
                      <button
                        type="button"
                        className="map-list-row map-list-event tap-44"
                        data-decision-impression="true"
                        data-decision-surface="map"
                        data-decision-entity="event"
                        data-decision-id={event.slug}
                        data-decision-position="result"
                        data-decision-action="open"
                        onClick={() => {
                          haptic("light");
                          onPickEvent(event);
                        }}
                      >
                        <span aria-hidden className="map-list-event-icon">
                          <CalendarDays className="h-6 w-6" strokeWidth={1.8} />
                        </span>
                        <span className="map-list-main">
                          <span className="map-list-name">{eventDisplayTitle(event)}</span>
                          <span className="map-list-sub">
                            <span style={{ color: "var(--app-ink-2)", fontWeight: 650 }}>
                              {eventClock(event)}
                            </span>
                            <span aria-hidden className="map-list-mid">·</span>
                            <span>{event.venue_name}</span>
                          </span>
                          <EventCreditLine sourceLabel={event.source_label} checkedAt={event.verified_at} startsAt={event.starts_at} />
                        </span>
                        {dist && <span className="map-list-dist">{dist}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {rows.length > 0 && (
            <section className="map-list-section" aria-labelledby="map-list-places-title">
              <h2 id="map-list-places-title" className="map-list-section-title">
                {failureMode ? "Places" : "Places in view"}
              </h2>
              <ul className="map-list-rows">
                {rows.map((p) => {
                  return <MapListPlaceRow key={p.slug} p={p} userLoc={userLoc} onPick={onPick} />;
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
  return (
    <div
      className="map-list"
      role="region"
      aria-label={failureMode ? "Available results without the map" : "Map results, as a list"}
    >
      {locatorArea ? <CountyLocatorWorkspace area={locatorArea}>{content}</CountyLocatorWorkspace> : content}
    </div>
  );
}

function eventClock(event: EventPin): string {
  const date = new Date(event.starts_at);
  if (!Number.isFinite(date.getTime())) return "Time not listed";
  if (event.is_all_day || event.published_time === "date") {
    const day = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "America/New_York" });
    return `${day} · ${event.is_all_day ? "All day" : "Time not listed"}`;
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** Stable list ranking. A real location or the visible map center leads by
 *  distance. The legacy open/quality fallback remains for embeds that do not
 *  expose either origin. Exported so the map/list contract is testable without
 *  mounting Mapbox. */
export function rankMapListPlaces(
  places: MapPinPlace[],
  origin: LngLat | null,
  limit = 200,
): MapPinPlace[] {
  if (origin) {
    return [...places]
      .map((p) => ({ p, d: p.geom ? haversineMeters(origin, p.geom) : Infinity }))
      .sort((a, b) => a.d - b.d)
      .slice(0, limit)
      .map((x) => x.p);
  }

  const openScore = (p: MapPinPlace) =>
    p.open_status.state === "open" || p.open_status.state === "closing-soon" ? 1 : 0;
  return [...places]
    .sort(
      (a, b) =>
        openScore(b) - openScore(a) ||
        (b.feature_score ?? 0) - (a.feature_score ?? 0),
    )
    .slice(0, limit);
}

/**
 * A bounded, varied recovery list for browsers that cannot render Mapbox.
 * Start from the normal honest ranking, then prevent one broad category from
 * consuming the whole first screen. A second pass fills any remaining slots,
 * so thin result sets are never hidden just to satisfy diversity.
 */
export function rankMapFallbackPlaces(
  places: MapPinPlace[],
  origin: LngLat | null,
  limit = 12,
): MapPinPlace[] {
  const ranked = rankMapListPlaces(places, origin, places.length);
  const selected: MapPinPlace[] = [];
  const selectedSlugs = new Set<string>();
  const categoryCounts = new Map<string, number>();

  for (const place of ranked) {
    if ((categoryCounts.get(place.category) ?? 0) >= 2) continue;
    selected.push(place);
    selectedSlugs.add(place.slug);
    categoryCounts.set(place.category, (categoryCounts.get(place.category) ?? 0) + 1);
    if (selected.length >= limit) return selected;
  }
  for (const place of ranked) {
    if (selectedSlugs.has(place.slug)) continue;
    selected.push(place);
    if (selected.length >= limit) break;
  }
  return selected;
}

/** Events in the visible map area lead by start time. Distance only breaks a
 *  tie, so a later event across the street never outranks something starting
 *  now. Exported for the map/list regression contract. */
export function rankMapListEvents(
  events: EventPin[],
  origin: LngLat | null,
  limit = 40,
): EventPin[] {
  return [...events]
    .map((event) => ({
      event,
      starts: Date.parse(event.starts_at),
      distance: origin
        ? haversineMeters(origin, { lng: event.lng, lat: event.lat })
        : Infinity,
    }))
    .sort(
      (a, b) =>
        (Number.isFinite(a.starts) ? a.starts : Infinity) -
          (Number.isFinite(b.starts) ? b.starts : Infinity) ||
        a.distance - b.distance ||
        a.event.title.localeCompare(b.event.title),
    )
    .slice(0, limit)
    .map(({ event }) => event);
}
