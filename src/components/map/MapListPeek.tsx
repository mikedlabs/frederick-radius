"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { CalendarDays, ChevronDown, CornerUpRight, LoaderCircle } from "lucide-react";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { EventCreditLine } from "@/components/event/EventEvidence";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { formatDistance, haversineMeters, isValidCoord, type LngLat } from "@/lib/geo";
import { withMapReturnTo } from "@/lib/map-return";
import { directionsHref } from "@/lib/map/directionsHref";
import { haptic } from "@/lib/haptics";
import CategoryIcon from "@/components/place/CategoryIcon";
import CompactPlacePhoto from "@/components/place/CompactPlacePhoto";
import { PlaceCardPhotoCredit } from "@/components/place/PlaceCardPhoto";
import { placeCardPhotoPlan, recordPlaceCardPhotoResult, selectedPlaceCardPhoto,
  type PlaceCardPhotoResult, type PlaceCardPhotoState } from "@/lib/place-card-photo";
import {
  MAP_TASK_LIST_PAGE,
  mapRankedSearchHref,
  type MapTaskList,
  type MapTaskListRow,
} from "./mapListTask";
import type { SearchResult } from "@/lib/search/index";
import type { EventPin, MapPinPlace } from "./types";
import styles from "./MapListPeek.module.css";

/**
 * The ranked list peek that answers a map task. A search, a "What to see"
 * tile, or a category returns a small ranked set here instead of pins alone
 * (USER_FIRST_INTERACTION_CONTRACT, Map). It lives inside the one bottom
 * dock, shows five rows, pages with "Show more", and collapses to its title
 * so the map stays readable. Opening a place is always an explicit row tap.
 *
 * Exact owned/licensed registry photos render immediately where available;
 * other places retain their category mark. This browse surface never hydrates
 * or requests paid Google imagery. Event time plates remain unchanged.
 */

import HoursEvidence from "@/components/place/HoursEvidence";

function placeStatus(place: MapPinPlace): { text: string; tone: string } | null {
  switch (place.open_status.state) {
    case "open":
      return { text: "Open now", tone: "var(--app-positive)" };
    case "closing-soon":
      return { text: "Closing soon", tone: "var(--app-warning-press)" };
    case "closed":
      return { text: "Closed", tone: "var(--app-ink-3)" };
    default:
      return { text: "Hours not confirmed", tone: "var(--app-ink-3)" };
  }
}

const EVENT_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});

export function eventTimePlate(event: Pick<EventPin, "starts_at" | "is_all_day" | "published_time">): {
  time: string;
  period: string;
} {
  if (event.is_all_day) return { time: "All", period: "day" };
  if (event.published_time === "date") return { time: "Time", period: "TBA" };
  const date = new Date(event.starts_at);
  if (!Number.isFinite(date.getTime())) return { time: "Time", period: "TBA" };
  const [time = "", period = ""] = EVENT_CLOCK.format(date).split(/\s+/);
  return { time, period };
}

/**
 * The part of a search subtitle the row does not already print. Qualified
 * search results carry "Category · Town · Not confirmed: Wi-Fi." while the
 * location line above prints "Category · Town", so only the caveat remains.
 */
export function searchSubtitleBeyondLocation(subtitle: string | undefined, locationLine: string): string | null {
  const text = subtitle?.trim();
  if (!text || text === locationLine) return null;
  const prefix = `${locationLine} · `;
  return (text.startsWith(prefix) ? text.slice(prefix.length).trim() : text) || null;
}

function PlaceRow({
  place,
  userLoc,
  onPick,
  selected,
  leading,
  searchSubtitle,
}: {
  place: MapPinPlace;
  userLoc: LngLat | null;
  onPick: (place: MapPinPlace) => void;
  selected?: boolean;
  leading?: boolean;
  searchSubtitle?: string;
}) {
  // Supply only canonical identity: automatic browse rows must not turn
  // inline Google metadata into new paid image requests.
  const registryPlan = placeCardPhotoPlan({ slug: place.slug }, 88);
  // Owned browse photos stand alone, keeping the owner's compact rows free
  // of an invisible licensed-alternative footer. Failure retains the category.
  const owned = registryPlan.sources.find((source) => source.kind === "owned");
  const plan = { ...registryPlan, sources: owned ? [owned] : registryPlan.sources.filter((source) => source.kind === "curated") };
  const creditSource = plan.sources.find((source) => source.kind === "curated" ||
    source.kind === "owned" && source.referenceContext === "appearance-unverified") ?? null;
  const currentPlan = useRef(plan.key);
  useLayoutEffect(() => { currentPlan.current = plan.key; }, [plan.key]);
  const [photoState, setPhotoState] = useState<PlaceCardPhotoState | null>(null);
  const photo = selectedPlaceCardPhoto(plan, photoState);
  const photoLoaded = photoState?.planKey === plan.key && photoState.loadedSrc === photo?.src;
  const onPhotoResult = (src: string, result: PlaceCardPhotoResult) => {
    setPhotoState((state) => currentPlan.current === plan.key
      ? recordPlaceCardPhotoResult(plan, state, src, result) : state);
  };
  const category = CATEGORY_BY_SLUG[place.category];
  const town = MUNICIPALITY_BY_SLUG[place.municipality]?.name;
  const categoryName = category?.name ?? place.category;
  const townLine = [categoryName, town].filter(Boolean).join(" · ");
  // Two same-named stores in one town carry a street line, which takes the
  // town's slot so their rows do not read identically.
  const locationLine = place.name_detail ? `${categoryName} · ${place.name_detail}` : townLine;
  const status = placeStatus(place);
  // A search subtitle still leads with "Category · Town", so that is the
  // prefix to drop even when the row prints the street.
  const subtitle = searchSubtitleBeyondLocation(searchSubtitle, townLine);
  // Distance is a promise about where the reader is. Without a real device
  // fix there is no honest origin, so the row says nothing about distance.
  const hasDestination = isValidCoord(place.geom);
  const distance = userLoc && hasDestination ? formatDistance(haversineMeters(userLoc, place.geom)) : null;

  return (
    <div
      className={styles.placeRow}
      data-map-list-place-row={place.slug}
      data-has-directions={hasDestination || undefined}
      style={{ background: selected ? "var(--app-bg-sunken)" : undefined, borderLeftColor: leading ? "var(--app-brand)" : "transparent" }}
    >
      <button
        type="button"
        className={styles.placeDetails}
        data-map-list-place={place.slug}
        data-leading={leading || undefined}
        aria-pressed={selected}
        data-decision-impression="true"
        data-decision-surface="map"
        data-decision-entity="place"
        data-decision-id={place.slug}
        data-decision-position="result"
        data-decision-action="open"
        onClick={(event) => {
          // Safari pointer clicks do not focus buttons. The selection owner
          // captures activeElement synchronously before the dock becomes inert.
          event.currentTarget.focus({ preventScroll: true });
          haptic("light");
          onPick(place);
        }}
      >
        <span
          aria-hidden
          className={styles.categoryMark}
          data-map-list-photo={place.slug}
          data-has-photo-plan={plan.sources.length > 0 || undefined}
          data-photo-state={photo ? photoLoaded ? "ready" : "pending" : "fallback"}
          data-photo-source={photo?.kind}
          // A row without a photo shows the glyph alone, with no tile.
          style={{ color: "var(--app-ink-3)" } as CSSProperties}
        >
          <CategoryIcon slug={place.category} className="h-6 w-6" strokeWidth={1.8} />
          {photo && <CompactPlacePhoto src={photo.src} size={88} onResult={onPhotoResult}
            objectPosition={photo.kind !== "google" ? photo.objectPosition : undefined} />}
        </span>
        <span className={styles.placeCopy}>
          <span data-map-list-place-name className={styles.placeName}>
            {place.name}
          </span>
          {status && <span className={styles.placeStatus} style={{ color: status.tone }}>{status.text}</span>}
          {status && <HoursEvidence place={place} />}
          <span className={styles.placeLocation}>
            {locationLine}
            {distance && (
              <>
                <span aria-hidden> · </span>
                <span className="tabular-nums">{distance} from you</span>
              </>
            )}
          </span>
          {/* Search results often lead with "Category · Town", which the
              location line above already prints. */}
          {subtitle && (
            <span className="mt-0.5 block text-[12px] leading-snug text-[var(--app-ink-2)]">{subtitle}</span>
          )}
        </span>
      </button>
      {hasDestination && (
        <a
          href={directionsHref(place.geom.lat, place.geom.lng)}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.placeDirections}
          aria-label={`Directions to ${place.name}`}
          data-map-list-directions={place.slug}
          data-decision-surface="map"
          data-decision-entity="place"
          data-decision-id={place.slug}
          data-decision-position="result"
          data-decision-action="directions"
          onClick={() => haptic("light")}
        >
          <CornerUpRight className="h-4 w-4" aria-hidden strokeWidth={2} />
          <span>Directions</span>
        </a>
      )}
      {creditSource && <div className={styles.photoCredit}>
        <PlaceCardPhotoCredit source={creditSource}
          loaded={Boolean(photoLoaded && photo?.src === creditSource.src)} touchTarget />
      </div>}
    </div>
  );
}

function EventRow({
  event,
  userLoc,
  onPick,
  searchSubtitle,
}: {
  event: EventPin;
  searchSubtitle?: string;
  userLoc: LngLat | null;
  onPick: (event: EventPin) => void;
}) {
  const plate = eventTimePlate(event);
  const distance = userLoc
    ? formatDistance(haversineMeters(userLoc, { lng: event.lng, lat: event.lat }))
    : null;

  return (
    <button
      type="button"
      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[var(--app-bg-sunken)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-brand)] motion-reduce:transition-none"
      style={{ minHeight: 64 }}
      data-map-list-event={event.slug}
      data-decision-impression="true"
      data-decision-surface="map"
      data-decision-entity="event"
      data-decision-id={event.slug}
      data-decision-position="result"
      data-decision-action="open"
      onClick={(click) => {
        click.currentTarget.focus({ preventScroll: true });
        haptic("light");
        onPick(event);
      }}
    >
      <span
        aria-hidden
        className="grid h-10 w-10 shrink-0 place-content-center text-center leading-none tabular-nums"
        style={{ color: "var(--app-ink)" }}
      >
        <span className="block text-[13px] font-bold">{plate.time}</span>
        <span className="text-caption mt-0.5 block font-semibold uppercase leading-none">
          {plate.period}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold leading-snug text-[var(--app-ink)]">
          {eventDisplayTitle(event)}
        </span>
        <span className="mt-0.5 block truncate text-[13px] leading-snug text-[var(--app-ink-2)]">
          {event.venue_name}
          {distance && (
            <>
              <span aria-hidden> · </span>
              <span className="tabular-nums">{distance} from you</span>
            </>
          )}
        </span>
        {searchSubtitle && <span className="mt-0.5 block text-xs leading-snug text-[var(--app-ink-2)]">{searchSubtitle}</span>}
        <EventCreditLine sourceLabel={event.source_label ? `Listing from ${event.source_label}.` : undefined}
          checkedAt={event.verified_at} startsAt={event.starts_at} />
        <span className="mt-0.5 block text-[12px] leading-snug text-[var(--app-ink-3)]">Confirm with the organizer before you go.</span>
      </span>
    </button>
  );
}

function EventLinkRow({ result, mapReturnTo }: { result: SearchResult; mapReturnTo?: string | null }) {
  const facts = result.event;
  const date = facts && Number.isFinite(Date.parse(facts.starts_at))
    ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", ...(facts.is_all_day || facts.published_time === "date" ? {} : { hour: "numeric", minute: "2-digit" }) }).format(new Date(facts.starts_at)) : null;
  return <Link
    href={withMapReturnTo(result.href, mapReturnTo)}
    data-map-list-event-link={result.id.replace(/^event:/, "")}
    className="flex min-h-16 w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[var(--app-bg-sunken)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-brand)] motion-reduce:transition-none"
  >
    <span aria-hidden className="grid h-6 w-10 shrink-0 place-items-center text-[var(--app-ink-3)]"><CalendarDays className="h-6 w-6" strokeWidth={1.8} /></span>
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] font-semibold leading-snug text-[var(--app-ink)]">{result.title}</span>
      <span className="mt-0.5 block text-[13px] leading-snug text-[var(--app-ink-2)]">{result.subtitle}</span>
      {date && <span className="mt-0.5 block text-[12px] leading-snug text-[var(--app-ink-2)]">{date}{facts?.is_all_day ? " · All day" : facts?.published_time === "date" ? " · Time not listed" : ""}</span>}
      <EventCreditLine sourceLabel={facts?.source_label ? `Listing from ${facts.source_label}.` : undefined}
        checkedAt={facts?.verified_at} startsAt={facts?.starts_at} />
      <span className="mt-0.5 block text-[12px] leading-snug text-[var(--app-ink-3)]">Open event details. Confirm with the organizer before you go.</span>
    </span>
  </Link>;
}

function rowKey(row: MapTaskListRow): string {
  return row.kind === "place" ? `place:${row.place.slug}` : row.kind === "event" ? `event:${row.event.slug}` : row.result.id;
}

export type MapListPeekProps = {
  list: MapTaskList;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  userLoc: LngLat | null;
  onPickPlace: (place: MapPinPlace) => void;
  onPickEvent: (event: EventPin) => void;
  /** After the last row of a query list, leave for every Radius listing. */
  pageSize?: number;
  onRetrySearch?: () => void;
  selectedPlaceSlug?: string | null;
  mapReturnTo?: string | null;
  showSearchFeedback?: boolean;
  collapsible?: boolean;
};

export default function MapListPeek({
  list,
  expanded,
  onExpandedChange,
  userLoc,
  onPickPlace,
  onPickEvent,
  pageSize = MAP_TASK_LIST_PAGE,
  onRetrySearch,
  selectedPlaceSlug,
  mapReturnTo,
  showSearchFeedback = true,
  collapsible = true,
}: MapListPeekProps) {
  const Header = collapsible ? "button" : "div";
  const titleId = useId();
  const listId = useId();
  // Paging belongs to one task. A new task (or a re-run area) starts again at
  // the first page without an effect that would flash the old length.
  const [paging, setPaging] = useState({ key: list.key, count: pageSize });
  const visibleCount = paging.key === list.key ? paging.count : pageSize;
  const visibleRows = list.rows.slice(0, visibleCount);
  const remaining = Math.max(0, list.rows.length - visibleRows.length);
  const nextCount = Math.min(pageSize, remaining);
  const noun = (count: number) =>
    `${list.unit}${count === 1 ? "" : "s"}`;
  const summary = list.pending
    ? "Searching Radius…"
    : list.locationRequired ? "Location not shared"
    : list.unavailable ? "Search could not be updated"
    : `${list.rows.length.toLocaleString("en-US")} ${noun(list.rows.length)}`;

  return (
    <section
      className="overflow-hidden rounded-[var(--app-radius-lg)] border border-[var(--app-border)] bg-[var(--app-bg-elevated-solid)] shadow-[var(--app-shadow-3)]"
      aria-labelledby={titleId}
      data-map-list-peek
      data-expanded={expanded ? "true" : "false"}
    >
      <Header
        {...(collapsible ? { type: "button" as const } : {})}
        className="flex w-full items-center gap-3 px-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-brand)]"
        style={{ minHeight: 52 }}
        aria-expanded={collapsible ? expanded : undefined}
        aria-controls={collapsible ? listId : undefined}
        onClick={collapsible ? () => {
          haptic("light");
          onExpandedChange(!expanded);
        } : undefined}
      >
        <span className="min-w-0 flex-1">
          <strong
            id={titleId}
            className="block truncate text-[16px] font-semibold leading-tight text-[var(--app-ink)]"
          >
            {list.title}
          </strong>
          <span className="mt-0.5 block text-[12px] leading-tight text-[var(--app-ink-3)]">
            {summary}
          </span>
        </span>
        {collapsible && <span className="sr-only">{expanded ? "Hide the list" : "Show the list"}</span>}
        {collapsible && <ChevronDown
          aria-hidden
          className={`h-4 w-4 shrink-0 text-[var(--app-ink-3)] transition-transform motion-reduce:transition-none ${
            expanded ? "" : "rotate-180"
          }`}
          strokeWidth={2.2}
        />}
      </Header>

      <div
        id={listId}
        data-map-list-body
        hidden={!expanded}
        className={`${styles.body} max-h-[min(46dvh,380px)] overflow-y-auto overscroll-contain border-t border-[var(--app-border)]`}
      >
        {list.note && (
          <p className="px-3 pb-1 pt-2 text-[12px] leading-snug text-[var(--app-ink-3)]">
            {list.note}
          </p>
        )}
        {list.unavailable && !list.pending && showSearchFeedback && (
          <div className="px-3 py-3 text-[13px] leading-snug text-[var(--app-ink-2)]" role="status">
            <p>{list.unit === "event" ? "Unable to verify event listings. Available events are still shown; check the organizer before you go." : "Unable to verify the full search. Available local matches are still shown."}</p>
            {onRetrySearch && <button type="button" onClick={onRetrySearch} className="mt-1 min-h-11 font-semibold text-[var(--app-link)]">Try again</button>}
          </div>
        )}
        {list.pending ? showSearchFeedback ? (
          <p
            className="flex items-center gap-2 px-3 py-4 text-[13px] text-[var(--app-ink-2)]"
            role="status"
            aria-live="polite"
          >
            <LoaderCircle
              aria-hidden
              className="h-4 w-4 animate-spin motion-reduce:animate-none"
            />
            Searching Radius…
          </p>
        ) : null : list.rows.length === 0 && !list.unavailable ? (
          <div className="px-3 py-4" role="status" aria-live="polite">
            <p className="text-[14px] font-semibold leading-snug text-[var(--app-ink)]">
              {list.empty.title}
            </p>
            <p className="mt-1 text-[13px] leading-snug text-[var(--app-ink-2)]">
              {list.empty.copy}
            </p>
            {list.askQuery && (
              <Link
                href={mapRankedSearchHref(list.askQuery, list.scope, mapReturnTo)}
                className="mt-2 inline-flex min-h-11 items-center text-[14px] font-semibold text-[var(--app-link)] underline-offset-2 hover:underline"
              >
                Search all of Radius
              </Link>
            )}
          </div>
        ) : (
          <>
            <ul
              aria-label={list.title}
              className="m-0 list-none divide-y divide-[var(--app-border)] p-0"
            >
              {visibleRows.map((row) => (
                <li key={rowKey(row)}>
                  {row.kind === "place" ? (
                    <PlaceRow place={row.place} userLoc={userLoc} onPick={onPickPlace} selected={selectedPlaceSlug === row.place.slug} leading={row === visibleRows[0]} searchSubtitle={row.searchSubtitle} />
                  ) : row.kind === "event" ? (
                    <EventRow event={row.event} userLoc={userLoc} onPick={onPickEvent} searchSubtitle={row.searchSubtitle} />
                  ) : <EventLinkRow result={row.result} mapReturnTo={mapReturnTo} /> }
                </li>
              ))}
            </ul>
            {remaining > 0 && (
              <button
                type="button"
                className="flex w-full items-center justify-center border-t border-[var(--app-border)] px-3 text-[14px] font-semibold text-[var(--app-link)] transition-colors hover:bg-[var(--app-bg-sunken)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-brand)] motion-reduce:transition-none"
                style={{ minHeight: 44 }}
                aria-controls={listId}
                onClick={() => {
                  haptic("light");
                  setPaging({ key: list.key, count: visibleCount + pageSize });
                }}
              >
                Show {nextCount} more {noun(nextCount)}
              </button>
            )}
            {remaining === 0 && list.askQuery && (
              // Only once the map's own list is exhausted: the map answers
              // first, and every Radius listing is the next step after it.
              <Link
                href={mapRankedSearchHref(list.askQuery, list.scope, mapReturnTo)}
                className="flex w-full items-center justify-center border-t border-[var(--app-border)] px-3 text-[14px] font-semibold text-[var(--app-ink-2)] transition-colors hover:bg-[var(--app-bg-sunken)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-brand)] motion-reduce:transition-none"
                style={{ minHeight: 44 }}
              >
                Search all of Radius
              </Link>
            )}
            {list.rows.length > 0 && <p className="sr-only" role="status" aria-live="polite">
              {`The list shows ${visibleRows.length} of ${list.rows.length} ${noun(list.rows.length)}.`}
            </p>}
          </>
        )}
      </div>
    </section>
  );
}
