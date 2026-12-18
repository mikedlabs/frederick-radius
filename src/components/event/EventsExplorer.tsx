"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { groupShowtimes, hasShowtimes } from "@/lib/events/showtimes";
import { featuredEventSlugs } from "@/lib/events/featured";
import Link from "next/link";
import { ArrowRight, ChevronDown, LocateFixed, X } from "lucide-react";
import EventCard from "@/components/event/EventCard";
import { buildDaySchedule, type EventScheduleMark } from "@/lib/events/day-schedule";
import EventsOverview from "@/components/event/EventsOverview";
import { boardEveningStart, selectEventHighlights, eventMatchesTonight, eventMatchesHighlightWeekend } from "@/lib/events/highlights";
import EventsRestorePreview from "@/components/event/EventsRestorePreview";
import EventSheetBoundary from "@/components/event/EventSheetBoundary";
import EventsSchedule, { CalendarPanorama } from "./EventsSchedule";
import { chronoKey, SCHEDULE_PREVIEW_SIZE } from "./scheduleOrder";
import EventAgenda from "@/components/event/EventAgenda";
import { LinkedEventsMap } from "./LinkedEventsMap";
import { linkedEventReturnTo, readLinkedEventMap } from "./linkedEventLocation";
import EventsBoardDock, { type ViewKey, type EventSortKey, type EventBoardFilters } from "@/components/event/EventsBoardDock";
import SectionHeading from "@/components/ui/SectionHeading";
import { easternDayKey } from "@/lib/tz";
import { isWeekendLens, nextWeekend, pinnedWeekend, weekendDates, type WeekendLens } from "@/lib/events/weekend";
import type { TimeKey } from "./boardCaption";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { isUtilityEvent } from "@/lib/event-kind";
import { buildHorizonBounds, groupByHorizon, isRangeListing, RANGE_LISTING_STALE_AFTER_MS } from "@/lib/eventHorizon";
import {
  collapseLaterSeries,
  eventIdentity,
  type EventBrowseSummary,
} from "@/lib/events/browsePayload";
import {
  eventIntentOf,
  eventDaypart,
  isForKids,
  isRecurringEvent,
  INTENT_BY_ID,
  type IntentId,
} from "@/lib/events/intents";
import { isLgbtqEvent } from "@/lib/events/lgbtq";
import { hasDeafCommunityOrCommunicationAccess } from "@/lib/events/communication-access";
import { type Daypart } from "@/lib/daypart";
import { parseViewState, toQuery, type ViewState, type When } from "@/lib/view-state";
import type { EventWithMeta } from "@/lib/loaders/events";
import type { EventSourceHealth } from "@/lib/loaders/unifiedEvents";
import { getEventsTown, setEventsTown } from "@/lib/personalize";
import { normalizeBrowseReturnTo } from "@/lib/browse-return";
import { readResumedEventsTabView, rememberEventsTabView } from "@/lib/primary-tab-session";
import {
  getScope,
  parseScope,
  scopeToParam,
  scopeTownSlug,
  setScope,
  subscribeScopeChange,
  SCOPE_PARAM,
  type Scope,
} from "@/lib/scope";
import { isEventEnded, isEventLiveNow } from "@/lib/eventWhenLabel";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { eventCardVisual, type EventCardVisual } from "@/components/event/eventVisuals";
import {
  horizonLeadVariant,
  primaryLeadPrecedesInterestRail,
  rowShowsDate,
  splitHorizonLead,
} from "@/components/event/eventsExplorerLayout";
import { compareForRecommendation, rankRecommendations } from "@/lib/events/lead-rank";
import {
  eventsWithDecisionDistance,
} from "@/lib/events/decision-rank";
import {
  GEOLOCATION_CHANGE_EVENT,
  readCachedPosition,
  useGeolocation,
} from "@/hooks/useGeolocation";
import type { LngLat } from "@/lib/geo";
import {
  cacheEventsBrowse,
  fetchEventsBrowse,
  readCachedEventsBrowse,
  readInFlightEventsBrowse,
} from "@/lib/events/fetchBrowse";
import { HISTORY_LAYER_URL_RESTORED, replaceHistoryLayerUrl } from "@/hooks/useReversibleHistoryLayer";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

// Only a deliberate same-tab departure from the map can restore private search.
// The matching public destination still works in a fresh tab without this value.
let pendingMapReturn: { href: string; q: string } | null = null;

export type { TimeKey } from "./boardCaption";

/** A device-relative ranking must see the complete event population before it
 * can honestly say "near you." Town and category filters already trigger the
 * continuation through `anyFilter`; near-me has no town slug, so it needs an
 * explicit contract of its own. */
export function eventScopeNeedsCompleteData(scope: Scope | null): boolean {
  return scope === "nearme";
}

export function nearbyEventsWhereLabel({
  hasOrigin,
  dataComplete,
  loading,
  failed,
}: {
  hasOrigin: boolean;
  dataComplete: boolean;
  loading: boolean;
  failed: boolean;
}): string {
  if (!hasOrigin) return "Near me needs location";
  if (dataComplete) return "Ranked near you";
  if (failed) return "Nearby ranking unavailable";
  if (loading) return "Ranking nearby events…";
  return "Nearby results are partial";
}

/**
 * Passively recover once on mount whenever the initial SSR HTML arrived with
 * an empty degraded board OR a curated-only fallback from a build-time or
 * cold-timeout archive outage (`event_archive_unavailable` / `event_archive_timeout`).
 * Genuine partial archives with loaded archive records stay quiet until the
 * visitor requests a refresh.
 */
export function shouldPassivelyRecoverDegradedEvents(
  events: readonly EventWithMeta[],
  sourceHealth: EventSourceHealth,
): boolean {
  if (!sourceHealth.degraded) return false;
  if (events.length === 0) return true;
  const issues = (sourceHealth as { issues?: ReadonlyArray<{ code?: string }> }).issues;
  if (!Array.isArray(issues) || issues.length === 0) return false;
  return issues.some(
    (issue) =>
      issue.code === "event_archive_unavailable" ||
      issue.code === "event_archive_timeout",
  );
}

/** No loaded matches is not evidence of an empty calendar during recovery. */
export function eventsEmptyState({
  loading,
  dataComplete,
  hasFilters,
  hasLoadedEvents,
}: {
  loading: boolean;
  dataComplete: boolean;
  hasFilters: boolean;
  hasLoadedEvents: boolean;
}): { title: string; description: string; canRetry: boolean } {
  if (loading) {
    return {
      title: "Checking the calendar",
      description: "Your filters are still in place while the rest of the events load.",
      canRetry: false,
    };
  }
  if (!dataComplete && !hasLoadedEvents) {
    return {
      title: "Event schedule unavailable",
      description: "The schedule could not be loaded. Check again or use an official calendar.",
      canRetry: true,
    };
  }
  if (!dataComplete) {
    return {
      title: "No matches in the events loaded so far",
      description: "The calendar is incomplete. Check again before ruling out this time or place.",
      canRetry: true,
    };
  }
  return hasFilters
    ? {
        title: "Nothing fits these filters",
        description: "Remove a filter below to widen the search without starting over.",
        canRetry: false,
      }
    : {
        title: "No upcoming events are listed",
        description: "There are no upcoming events in the current calendar. Check again for newly added dates.",
        canRetry: true,
      };
}

// The eight intent ids, for the ?intent= URL codec. Mirrors IntentId in
// lib/events/intents.ts (civic included — it's tucked in the rail, not
// absent from the taxonomy, and a shared link to it must still restore).
const INTENT_IDS: IntentId[] = [
  "music", "arts", "food", "family", "sports", "outdoors", "community", "civic",
];

// Time-of-day facet — the four Eastern dayparts (shared with /today's
// reorder spine), surfaced here as a composable filter (?tod=). Single
// label per bucket so the chip reads plainly.
const DAYPARTS: Array<{ key: Daypart; label: string }> = [
  { key: "morning", label: "Morning" },
  { key: "midday", label: "Midday" },
  { key: "evening", label: "Evening" },
  { key: "late", label: "Late" },
];
const DAYPART_KEYS: Daypart[] = DAYPARTS.map((d) => d.key);

// Editorial hierarchy by TYPE, not just time: the grouped list leads
// with draws (music, food, arts, family) and tucks civic business into a
// quiet tail. The draw/utility call is the app-wide rule in
// lib/event-kind.ts (taxonomy kind + a keyword net for mistagged feeds),
// so Today / events / map can never drift on what counts as "utility."

// The view lens (List / Compact / Agenda / Map) and sort options now live
// in the masthead-dock (EventsBoardDock) — how you look at the filtered
// set, kept visually apart from the filter caption. ViewKey / EventSortKey
// are imported from there so both surfaces speak one vocabulary.

type Props = {
  initialHighlightWindows?: { tonight: boolean; weekend: boolean };
  clock?: () => number;
  /** Bounded server preview. Empty degraded snapshots may recover once. */
  events: EventWithMeta[];
  liveSlugs: string[];
  categories: { slug: string; name: string }[];
  towns: { slug: string; name: string }[];
  summary: EventBrowseSummary;
  sourceHealth: EventSourceHealth;
  /** Server-computed boundaries (avoids client TZ math + hydration drift). */
  nowISO: string;
  next24ISO: string;
  weekendStartISO: string;
  weekendEndISO: string;
};

type BrowseResponse = {
  events: EventWithMeta[];
  liveSlugs?: string[];
  generatedAt: string;
  sourceHealth?: EventSourceHealth;
};

type ReconciledBrowseResponse = {
  events: EventWithMeta[];
  liveSlugs: string[];
  sourceHealth: EventSourceHealth;
  dataComplete: boolean;
};

/**
 * A deferred browse response is authoritative only when its source health is
 * healthy. A degraded response is still useful for adding events that did
 * arrive, but it must never erase a trustworthy server-rendered snapshot just
 * because one or more calendars timed out.
 *
 * Missing health metadata also fails closed: the endpoint contract promises
 * it, so an unlabelled response cannot honestly be treated as complete.
 */
export function reconcileBrowseResponse(
  currentEvents: EventWithMeta[],
  currentLiveSlugs: string[],
  payload: BrowseResponse,
): ReconciledBrowseResponse {
  if (!Array.isArray(payload.events)) {
    throw new Error("Events response was incomplete");
  }

  const sourceHealth = payload.sourceHealth ?? {
    degraded: true,
    unavailable: [],
  };
  const nextLiveSlugs = Array.isArray(payload.liveSlugs) ? payload.liveSlugs : [];

  if (!sourceHealth.degraded) {
    return {
      events: payload.events,
      liveSlugs: nextLiveSlugs,
      sourceHealth,
      dataComplete: true,
    };
  }

  const merged = new Map<string, EventWithMeta>();
  for (const event of currentEvents) merged.set(eventIdentity(event), event);
  // Successfully loaded rows may carry a correction, so they win on identity
  // while rows omitted by the degraded fetch remain available.
  for (const event of payload.events) merged.set(eventIdentity(event), event);

  return {
    events: [...merged.values()],
    liveSlugs: [...new Set([...currentLiveSlugs, ...nextLiveSlugs])],
    sourceHealth,
    // Keep the continuation open so a later user retry can replace this
    // merged snapshot once every calendar answers.
    dataComplete: false,
  };
}

export function eventGroupRenderState({
  summaryCount,
  loadedCount,
  dataComplete,
  anyFilter,
  sourceDegraded,
  hasLead,
  peek,
}: {
  summaryCount?: number;
  loadedCount: number;
  dataComplete: boolean;
  anyFilter: boolean;
  sourceDegraded: boolean;
  hasLead: boolean;
  peek: number;
}): { groupCount: number; totalRest: number; canExpand: boolean } {
  // A healthy bounded preview can use the server's complete summary. Once a
  // live source is degraded, that summary is no longer a defensible total:
  // use only the rows still available in memory so the horizon headings agree
  // with the masthead's partial-results count.
  const groupCount = !dataComplete && !anyFilter && !sourceDegraded
    ? Math.max(summaryCount ?? 0, loadedCount)
    : loadedCount;
  const totalRest = Math.max(0, groupCount - (hasLead ? 1 : 0));
  return {
    groupCount,
    totalRest,
    canExpand: totalRest > peek,
  };
}

export function initialBrowseIsComplete(
  loadedCount: number,
  summaryCount: number,
  sourceHealth: Pick<EventSourceHealth, "degraded">,
): boolean {
  return loadedCount >= summaryCount && !sourceHealth.degraded;
}

export function eventsMastheadCountState({
  loadedCount,
  summaryCount,
  dataComplete,
  anyFilter,
  sourceDegraded,
}: {
  loadedCount: number;
  summaryCount: number;
  dataComplete: boolean;
  anyFilter: boolean;
  sourceDegraded: boolean;
}): { eventCount: number; complete: boolean; usesCompleteSummary: boolean } {
  const usesCompleteSummary =
    !dataComplete && !anyFilter && !sourceDegraded;
  return {
    eventCount: usesCompleteSummary ? summaryCount : loadedCount,
    complete: dataComplete || usesCompleteSummary,
    usesCompleteSummary,
  };
}

export function eventsForDefaultList({
  events,
  view,
  sort,
  anyFilter,
  bounds,
}: {
  events: EventWithMeta[];
  view: ViewKey;
  sort: EventSortKey;
  anyFilter: boolean;
  bounds: Parameters<typeof collapseLaterSeries>[1];
}): EventWithMeta[] {
  if (view !== "list" || sort !== "recommended" || anyFilter) return events;
  // collapseLaterSeries picks the earliest occurrence of an explicit series,
  // then returns chronological rows. Restore the already-chosen Recommended
  // rank, including attendance, featured and consented Near Me preferences.
  const rank = new Map(events.map((event, index) => [eventIdentity(event), index]));
  return collapseLaterSeries(events, bounds).sort((a, b) =>
    (rank.get(eventIdentity(a)) ?? events.length) - (rank.get(eventIdentity(b)) ?? events.length));
}

export function eventsBrowseRequest(forceRefresh = false): {
  url: string;
  init: RequestInit;
} {
  return {
    // The explicit refresh URL has its own cache key, so it cannot receive a
    // degraded response still resident under the normal browse URL. The API
    // marks this response no-store as the second half of the contract.
    url: forceRefresh ? "/api/events/browse?refresh=1" : "/api/events/browse",
    init: {
      headers: { Accept: "application/json" },
      ...(forceRefresh ? { cache: "no-store" as const } : {}),
    },
  };
}

// Facet <-> shared ViewState. Search text is intentionally excluded: a
// lens is a structural view, not an ephemeral query, and the confirmed
// ViewState shape has no free-text field. "all" and the forward-compat
// "upcoming" both mean "no time constraint" here.
const timeToWhen = (t: TimeKey): When | undefined =>
  t === "all" || isWeekendLens(t) ? undefined : t;
const whenToTime = (w?: When): TimeKey =>
  w === "today" || w === "weekend" || w === "week" ? w : "all";

// Match the ribbon's Eastern date using the shared cached ICU formatter.
function dayKeyEastern(iso: string): string {
  return easternDayKey(new Date(iso));
}

/**
 * Time-lens membership uses event overlap, not just a future start. The old
 * `starts_at >= now` check made a 10 AM card disappear from Today/This week
 * as soon as it began. Source feeds may omit or zero out an end, so the shared
 * lifecycle rule supplies the same assumed runtime used by live badges.
 */
export function eventMatchesTimeWindow(
  event: Pick<EventWithMeta, "starts_at" | "ends_at" | "is_all_day">,
  time: Exclude<TimeKey, WeekendLens>,
  bounds: {
    now: number;
    next24: number;
    weekendStart: number;
    weekendEnd: number;
  },
): boolean {
  const nowDate = new Date(bounds.now);
  const start = Date.parse(event.starts_at);
  if (!Number.isFinite(start)) return false;
  if (isRangeListing(event)) {
    // A range is not one continuous live session. Keep its published span
    // discoverable, subject to the existing stale-range limit, without using
    // the single-session 8-hour cap or asserting today's opening hours.
    if (
      Date.parse(event.ends_at) < bounds.now ||
      bounds.now - start > RANGE_LISTING_STALE_AFTER_MS
    ) return false;
    if (time === "all") return true;
    if (dayKeyEastern(event.starts_at) < dayKeyEastern(nowDate.toISOString())) {
      return false;
    }
  } else if (isEventEnded(event, nowDate)) return false;
  if (time === "all") return true;

  const live = isEventLiveNow(event, nowDate);
  const startedToday =
    start <= bounds.now &&
    dayKeyEastern(event.starts_at) === dayKeyEastern(nowDate.toISOString());
  if (time === "today") {
    // A confirmed overnight session remains useful after Eastern midnight.
    // The range-listing and ended-event guards above still own their limits.
    return live || startedToday || (start >= bounds.now && start < bounds.next24);
  }
  if (time === "weekend") {
    const weekendIsNow =
      bounds.now >= bounds.weekendStart && bounds.now < bounds.weekendEnd;
    return (
      ((live || startedToday) && weekendIsNow) ||
      (start >= bounds.weekendStart && start < bounds.weekendEnd)
    );
  }
  return (
    live ||
    startedToday ||
    (start >= bounds.now && start < bounds.now + 7 * 86_400_000)
  );
}

function filterBoardEvents(pool: EventWithMeta[], filters: EventBoardFilters, bounds: ReturnType<typeof buildHorizonBounds>) {
  const { intent, sub, cat, lens, tod, day, town, q, freeOnly, happyOnly, kidsOnly, lgbtqOnly, communicationAccessOnly, recurringOnly } = filters;
  const term = q.trim().toLowerCase();
  const clock = new Date(bounds.now);
  const tonight = !day && lens === "today" && tod === "evening" ? boardEveningStart(clock) : null;
  // Resolve the pinned Friday once per filter change, never once per row.
  const time = day ? "all" : lens;
  const window = isWeekendLens(time) ? pinnedWeekend(time, bounds.now) : time;
  return pool.filter((e) => {
    // FINISHED events never render, on ANY path. The horizon grouping
    // already dropped them, but the flat paths — the week ribbon's ?d= day
    // view, search results, the A-Z/venue sorts — filtered by start-day
    // only, so tapping "today" at 11 PM listed the whole day's ended
    // events as if they were still worth your time. One gate here covers
    // every mode. (All-day events run to the end of their Eastern day.)
    if (typeof window !== "string") {
      if (!eventMatchesHighlightWeekend(e, window)) return false;
    } else if (!eventMatchesTimeWindow(e, window, bounds) &&
        !(window === "weekend" && eventMatchesHighlightWeekend(e, bounds))) return false;
    // Day filter wins over time-window filters when both are set.
    if (day && dayKeyEastern(e.starts_at) !== day) return false;
    if (town && e.municipality !== town) return false;
    if (freeOnly && !e.is_free) return false;
    if (tonight !== null ? !eventMatchesTonight(e, clock, tonight) : tod && eventDaypart(e) !== tod) return false;
    if (kidsOnly && !isForKids(e)) return false;
    if (lgbtqOnly && !isLgbtqEvent(e)) return false;
    if (
      communicationAccessOnly &&
      !hasDeafCommunityOrCommunicationAccess(e)
    ) return false;
    if (recurringOnly && !isRecurringEvent(e)) return false;
    if (happyOnly) {
      // Match against title + venue + description so we catch both
      // event-level happy hours ("Tuesday happy hour at X") and the
      // venue-level recurring lineups some publishers tag this way.
      const hay = `${e.title} ${e.venue_name ?? ""} ${e.description ?? ""}`;
      if (!/\bhappy\s*hour\b/i.test(hay)) return false;
    }
    if (
      term &&
      !`${e.title} ${e.venue_name ?? ""} ${e.category_name ?? ""} ${e.description ?? ""} ${e.organizer ?? ""} ${e.source}`
        .toLowerCase()
        .includes(term)
    )
      return false;
    if (intent && eventIntentOf(e) !== intent) return false;
    if (sub && e.category !== sub) return false;
    if (cat && e.category !== cat) return false;
    return true;
  });
}

export default function EventsExplorer({
  events,
  initialHighlightWindows,
  clock = Date.now,
  liveSlugs,
  categories,
  towns,
  summary,
  sourceHealth,
  nowISO: renderedAt,
  next24ISO,
  weekendStartISO,
  weekendEndISO,
}: Props) {
  // Keep the full compact corpus out of React Flight. A useful preview waits
  // for browsing intent; an empty degraded preview gets one bounded recovery.
  const [observedAt, setObservedAt] = useState(() => Date.parse(renderedAt));
  useEffect(() => {
    function advance() {
      if (document.visibilityState === "hidden") return;
      const value = clock();
      setObservedAt((previous) => Math.max(previous, value));
    }
    advance();
    const timer = window.setInterval(advance, 60_000);
    document.addEventListener("visibilitychange", advance);
    window.addEventListener("pageshow", advance);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", advance);
      window.removeEventListener("pageshow", advance);
    };
  }, [clock]);
  const now = Math.max(observedAt, Date.parse(renderedAt));
  const nowISO = new Date(now).toISOString();
  const [eventPool, setEventPool] = useState(events);
  const [currentLiveSlugs, setCurrentLiveSlugs] = useState(liveSlugs);
  const [dataComplete, setDataComplete] = useState(
    initialBrowseIsComplete(events.length, summary.totalCount, sourceHealth),
  );
  const [loadingAll, setLoadingAll] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestRef = useRef<Promise<void> | null>(null);
  const eventPoolRef = useRef(events);
  const liveSlugsRef = useRef(liveSlugs);
  const passiveRecoveryPendingRef = useRef(
    shouldPassivelyRecoverDegradedEvents(events, sourceHealth),
  );

  // Server-safe defaults let this Client Component emit useful static HTML.
  // URL and device preferences are applied after hydration, then mirrored
  // without using router query hooks (which would CSR-bail the whole board).
  const [urlReady, setUrlReady] = useState(false);
  const [cat, setCat] = useState<string | null>(null);
  const [time, setTime] = useState<TimeKey>("all");
  const [town, setTown] = useState<string | null>(null);
  const [activeScope, setActiveScope] = useState<Scope | null>(null);
  const [intent, setIntent] = useState<IntentId | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [currentSourceHealth, setCurrentSourceHealth] = useState(sourceHealth);
  const [q, setQ] = useState("");
  const [view, setView] = useState<ViewKey>("list");
  const [wantedOccurrence, setWantedOccurrence] = useState<string | null>(null);
  const [boardPath, setBoardPath] = useState("/events");
  const [freeOnly, setFreeOnly] = useState(false);
  // Happy-hour-only toggle — URL-synced via ?happy=1. Predicate is a
  // title/venue regex (no formal "happy hour" category in the schema).
  // Added May 2026 in response to a competing iOS-only events app that
  // led with happy hours; this surfaces the same use case from a
  // broader product without bolting on a new event type.
  const [happyOnly, setHappyOnly] = useState(false);
  // ── Composable sub-facets (overhaul wave 3) — orthogonal to the intent
  // and to each other, each backed by a field that already exists on the
  // event and a pure predicate in lib/events/intents.ts. All URL-synced so
  // "free evening music for kids this weekend" is one shareable query.
  // Time of day (?tod=) — single Eastern daypart bucket via eventDaypart().
  const [tod, setTod] = useState<Daypart | null>(null);
  // Kid-friendly (?kids=1) — audience includes kids-0-5 / kids-6-12.
  const [kidsOnly, setKidsOnly] = useState(false);
  // LGBTQ+ community (?lgbtq=1) — isLgbtqEvent: conservative title match
  // (Pride/queer/drag-performance contexts) or a verified community venue
  // (The Frederick Center). Same composable-facet contract as the rest.
  const [lgbtqOnly, setLgbtqOnly] = useState(false);
  // Deaf-community programming and communication access (?access=1).
  // This is deliberately conservative: the shared predicate only matches
  // facts stated by the publisher (ASL, captions, assistive listening,
  // interpreter by request) or an event published by the Maryland School
  // for the Deaf. Radius never guesses that an accommodation is available.
  const [communicationAccessOnly, setCommunicationAccessOnly] = useState(false);
  // Recurring (?recurring=1) — repeats on a schedule (weekly series, etc.).
  const [recurringOnly, setRecurringOnly] = useState(false);
  // A plain visit opens the dated schedule. Near Me retains its consented
  // distance ranking. An explicit choice survives view changes and Back.
  const [order, setSort] = useState<EventSortKey | null>(null);
  const sort = order ?? (activeScope === "nearme" ? "recommended" : "time");
  const geolocation = useGeolocation();
  const [deviceOrigin, setDeviceOrigin] = useState<LngLat | null>(null);

  // Events participates in the same consented location cache as Today, Ask,
  // Search, and Map. A same-tab location change needs an explicit event; the
  // browser storage event does not fire in the tab that made the change.
  useEffect(() => {
    const refresh = () => setDeviceOrigin(readCachedPosition());
    refresh();
    window.addEventListener(GEOLOCATION_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(GEOLOCATION_CHANGE_EVENT, refresh);
  }, []);

  const applyBrowserState = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    const map = readLinkedEventMap(window.location.hash);
    setWantedOccurrence(map?.selectedId ?? null);
    setView(previous => map ? "map" : previous === "map" ? "list" : previous);
    const parsed = parseViewState(params);
    const lens = params.get("lens");
    const intentParam = params.get("intent");
    const todParam = params.get("tod");
    const sortParam = params.get("sort");
    const dayParam = params.get("d");
    const bool = (key: string) => {
      const value = params.get(key)?.toLowerCase();
      return value === "true" || value === "1";
    };

    setCat(parsed.cats?.[0] ?? null);
    setTime(
      lens === "all" || lens === "today" || lens === "weekend" || lens === "week" || isWeekendLens(lens)
        ? lens
        : lens === "next-weekend" ? nextWeekend(new Date(clock())).lens : whenToTime(parsed.when),
    );
    // Canonical ?in= wins, then legacy ?m= (upgraded on the next URL write),
    // then the shared scope. A remembered Events-only town is the final
    // backwards-compatible fallback. Crucially, explicit near-me/county
    // scopes clear the remembered town instead of silently pinning it.
    const explicitScope = parseScope(params.get(SCOPE_PARAM));
    const legacyTown = parsed.municipality && MUNICIPALITY_BY_SLUG[parsed.municipality]
      ? parsed.municipality
      : null;
    const storedScope = getScope();
    const remembered = getEventsTown();
    const resolvedScope = explicitScope
      ?? (legacyTown ? `town:${legacyTown}` as Scope : null)
      ?? storedScope
      ?? (remembered && MUNICIPALITY_BY_SLUG[remembered]
        ? `town:${remembered}` as Scope
        : null);
    setActiveScope(resolvedScope);
    setTown(scopeTownSlug(resolvedScope));
    if (explicitScope || legacyTown) setScope(resolvedScope);
    setIntent(INTENT_IDS.includes(intentParam as IntentId) ? intentParam as IntentId : null);
    setSub(params.get("sub"));
    setDay(dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null);
    setFreeOnly(bool("free"));
    setHappyOnly(bool("happy"));
    setTod(DAYPART_KEYS.includes(todParam as Daypart) ? todParam as Daypart : null);
    setKidsOnly(bool("kids"));
    setLgbtqOnly(bool("lgbtq"));
    setCommunicationAccessOnly(bool("access"));
    setRecurringOnly(bool("recurring"));
    setSort(
      sortParam === "time" || sortParam === "az" || sortParam === "venue" || sortParam === "recommended"
        ? sortParam
        : null,
    );
  }, [clock]);

  const applyBrowsePayload = useCallback((payload: BrowseResponse) => {
    const generatedAt = Date.parse(payload.generatedAt);
    if (Number.isFinite(generatedAt)) setObservedAt((previous) => Math.max(previous, generatedAt));
    const reconciled = reconcileBrowseResponse(
      eventPoolRef.current,
      liveSlugsRef.current,
      payload,
    );
    eventPoolRef.current = reconciled.events;
    liveSlugsRef.current = reconciled.liveSlugs;
    setEventPool(reconciled.events);
    setCurrentLiveSlugs(reconciled.liveSlugs);
    setCurrentSourceHealth(reconciled.sourceHealth);
    setDataComplete(reconciled.dataComplete);
  }, []);

  useIsomorphicLayoutEffect(() => {
    // Run before browser paint after hydration so tab switches never flash
    // the server-side restore preview while keeping SSR HTML deterministic.
    const resumedView = readResumedEventsTabView(
      `${window.location.pathname}${window.location.search}${window.location.hash}`,
    );
    applyBrowserState();
    const entry = window.location.pathname + window.location.search + window.location.hash;
    if (pendingMapReturn?.href === entry) setQ(pendingMapReturn.q);
    else if (resumedView) setQ(resumedView.q);
    pendingMapReturn = null;
    if (resumedView && !readLinkedEventMap(window.location.hash)) {
      setView(resumedView.view);
      setWantedOccurrence(readLinkedEventMap(resumedView.mapHash ?? "")?.selectedId ?? null);
    }
    const cachedBrowse = readCachedEventsBrowse();
    if (cachedBrowse) {
      applyBrowsePayload(cachedBrowse as BrowseResponse);
    }
    setUrlReady(true);
    window.addEventListener("popstate", applyBrowserState);
    window.addEventListener(HISTORY_LAYER_URL_RESTORED, applyBrowserState);
    const unsubscribeScope = subscribeScopeChange((nextScope) => {
      setActiveScope(nextScope);
      setTown(scopeTownSlug(nextScope));
    });
    return () => {
      window.removeEventListener("popstate", applyBrowserState);
      window.removeEventListener(HISTORY_LAYER_URL_RESTORED, applyBrowserState);
      unsubscribeScope();
    };
  }, [applyBrowsePayload, applyBrowserState]);

  const chooseTown = useCallback((nextTown: string | null) => {
    const nextScope: Scope = nextTown ? `town:${nextTown}` : "county";
    setActiveScope(nextScope);
    setTown(nextTown);
    setScope(nextScope);
  }, []);

  useEffect(() => {
    if (urlReady) setEventsTown(town);
  }, [town, urlReady]);

  const ensureAllEvents = useCallback((forceRefresh = false): Promise<void> => {
    if (dataComplete && !forceRefresh) return Promise.resolve();
    if (requestRef.current) return requestRef.current;

    if (!forceRefresh) {
      const cached = readCachedEventsBrowse();
      if (cached && !(cached as BrowseResponse).sourceHealth?.degraded) {
        applyBrowsePayload(cached as BrowseResponse);
        return Promise.resolve();
      }
    }

    setLoadingAll(true);
    setLoadError(null);
    const browseRequest = eventsBrowseRequest(forceRefresh);
    const inFlightWarm = !forceRefresh ? readInFlightEventsBrowse() : null;
    const responsePromise = inFlightWarm
      ? inFlightWarm.then((warmPayload) => warmPayload ?? fetchEventsBrowse(browseRequest))
      : fetchEventsBrowse(browseRequest);
    const request = responsePromise
      .then((response) => {
        const payload = response as BrowseResponse;
        cacheEventsBrowse(payload);
        applyBrowsePayload(payload);
      })
      .catch(() => {
        setLoadError("Couldn’t load the rest of the calendar. Try again.");
      })
      .finally(() => {
        requestRef.current = null;
        setLoadingAll(false);
      });
    requestRef.current = request;
    return request;
  }, [applyBrowsePayload, dataComplete]);

  // A bounded archive failure can leave fresh server HTML with no events even
  // when the normal runtime read is healthy. Recover that initial gap once,
  // after the browser's scope and filters have been restored. This shares the
  // existing in-flight request with deep-link continuation and never bypasses
  // the API cache; later checks stay deliberate user actions.
  useEffect(() => {
    if (!urlReady || !passiveRecoveryPendingRef.current) return;
    let active = true;
    queueMicrotask(() => {
      if (!active || !passiveRecoveryPendingRef.current) return;
      passiveRecoveryPendingRef.current = false;
      void ensureAllEvents();
    });
    return () => { active = false; };
  }, [ensureAllEvents, urlReady]);

  // Which horizon groups are expanded past their scannable peek.
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (k: string) => {
    if (!openGroups.has(k) && !dataComplete) void ensureAllEvents();
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const live = useMemo(() => new Set(currentLiveSlugs), [currentLiveSlugs]);
  const todayKey = easternDayKey(new Date(now));
  const nearMeActive = eventScopeNeedsCompleteData(activeScope);
  const hasDiscoveryFilters =
    cat !== null || intent !== null || sub !== null ||
    time !== "all" || q.trim() !== "" || freeOnly || happyOnly ||
    tod !== null || kidsOnly || lgbtqOnly || communicationAccessOnly ||
    recurringOnly || day !== null;
  const contentFilterActive = hasDiscoveryFilters || town !== null;
  const anyActiveControl = contentFilterActive || nearMeActive;

  const bounds = useMemo(() => now >= Date.parse(next24ISO) ? buildHorizonBounds(new Date(now), live) : ({
    now,
    next24: Date.parse(next24ISO),
    weekendStart: Date.parse(weekendStartISO),
    weekendEnd: Date.parse(weekendEndISO),
    live,
  }), [now, next24ISO, weekendStartISO, weekendEndISO, live]);

  const decisionEventPool = useMemo(
    () =>
      nearMeActive && deviceOrigin
        ? eventsWithDecisionDistance(eventPool, deviceOrigin)
        : eventPool,
    [deviceOrigin, eventPool, nearMeActive],
  );

  const filters = useMemo<EventBoardFilters>(() => ({
    intent, sub, cat, lens: time, tod, day, town, q, freeOnly, happyOnly, kidsOnly, lgbtqOnly, communicationAccessOnly, recurringOnly,
  }), [intent, sub, cat, time, tod, day, town, q, freeOnly, happyOnly, kidsOnly, lgbtqOnly, communicationAccessOnly, recurringOnly]);
  const previewCount = useCallback((draft: EventBoardFilters) =>
    dataComplete && !currentSourceHealth.degraded ? filterBoardEvents(decisionEventPool, draft, bounds).length : null,
    [bounds, currentSourceHealth.degraded, dataComplete, decisionEventPool]);
  const applyFilters = (next: EventBoardFilters, changeTown: boolean) => {
    setWantedOccurrence(null);
    setIntent(next.intent);
    setSub(next.sub);
    setCat(next.cat);
    setTime(next.lens);
    setTod(next.tod);
    setDay(next.day);
    setQ(next.q);
    setFreeOnly(next.freeOnly);
    setHappyOnly(next.happyOnly);
    setKidsOnly(next.kidsOnly);
    setLgbtqOnly(next.lgbtqOnly);
    setCommunicationAccessOnly(next.communicationAccessOnly);
    setRecurringOnly(next.recurringOnly);
    if (changeTown) chooseTown(next.town);
  };
  // The filtered list and the draft preview use the same matches.
  // Soonest groups by day, Recommended by time horizon. A→Z and
  // Venue are deliberate directory modes and render as flat lists below.
  // Owner-featured slugs float to the top of Recommended. Resolved once per
  // mount; the JSON is tiny and day-keyed, so a session never needs to poll.
  const featured = useMemo(() => featuredEventSlugs(new Date(nowISO)), [nowISO]);

  const filtered = useMemo(() => {
    const sortFn = (a: EventWithMeta, b: EventWithMeta): number => {
      if (sort === "recommended") {
        return compareForRecommendation(a, b, featured);
      }
      if (sort === "az")
        return (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });
      if (sort === "venue") {
        const va = (a.venue_name ?? "").toLowerCase();
        const vb = (b.venue_name ?? "").toLowerCase();
        // Within a venue, fall through to chronological so a venue
        // cluster reads top-to-bottom as a venue schedule.
        if (va !== vb) return va.localeCompare(vb);
      }
      return chronoKey(a, bounds.now) - chronoKey(b, bounds.now);
    };
    return filterBoardEvents(decisionEventPool, filters, bounds).sort(sortFn);
  }, [decisionEventPool, filters, bounds, sort, featured]);

  // A healthy server snapshot knows the complete unfiltered totals even
  // though the first React payload contains only a bounded preview. Once a
  // query narrows that preview—or a source reports degradation—the board can
  // only claim what is currently loaded. This prevents a partial 27/3 result
  // from presenting itself like a countywide total before the continuation
  // replaces it with (for example) 838/10.
  const mastheadCount = eventsMastheadCountState({
    loadedCount: filtered.length,
    summaryCount: summary.totalCount,
    dataComplete,
    anyFilter: contentFilterActive,
    sourceDegraded: currentSourceHealth.degraded,
  });
  const filteredTownCount = useMemo(
    () => new Set(filtered.map((event) => event.municipality).filter(Boolean)).size,
    [filtered],
  );

  // A recovered continuation can contain towns/categories that were absent
  // from a degraded server snapshot. Rebuild the facet vocabulary from the
  // current pool so the count and filter sheet recover together.
  const availableTowns = useMemo(() => {
    const bySlug = new Map(towns.map((item) => [item.slug, item]));
    for (const event of eventPool) {
      if (!event.municipality) continue;
      bySlug.set(event.municipality, {
        slug: event.municipality,
        name:
          MUNICIPALITY_BY_SLUG[event.municipality]?.name ??
          event.municipality_name ??
          event.municipality,
      });
    }
    return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [eventPool, towns]);
  const availableCategories = useMemo(() => {
    const bySlug = new Map(categories.map((item) => [item.slug, item]));
    for (const event of eventPool) {
      if (!event.category) continue;
      bySlug.set(event.category, {
        slug: event.category,
        name: event.category_name ?? event.category,
      });
    }
    return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [categories, eventPool]);
  const mastheadTownCount = mastheadCount.usesCompleteSummary
    ? availableTowns.length
    : filteredTownCount;

  // Keep every occurrence in the sheet and map. Group only after applying
  // the user's day, time, price and other filters, before display quotas.
  const cards = useMemo(() => groupShowtimes(filtered), [filtered]);

  // Collapse repeated series only for the untouched Recommended list. The
  // master `filtered` collection deliberately keeps every dated occurrence so
  // Calendar, day links, map, search, and explicit filters can reach them.
  const defaultListEvents = useMemo(
    () =>
      eventsForDefaultList({
        events: cards,
        view,
        sort,
        anyFilter: contentFilterActive,
        bounds,
      }),
    [contentFilterActive, cards, view, sort, bounds],
  );

  const browsingOverview = urlReady && view === "list" && sort === "recommended" &&
    !hasDiscoveryFilters && !nearMeActive;
  const showOverview = browsingOverview && filtered.length > 0;
  const highlights = useMemo(
    () => browsingOverview ? selectEventHighlights(filtered, bounds, featured) : null,
    [browsingOverview, filtered, bounds, featured],
  );
  const highlighted = useMemo(() => new Set(
    highlights ? [...highlights.tonight, ...highlights.weekend].map(eventIdentity) : [],
  ), [highlights]);
  // Once the server's pick ends, another occurrence can still be beyond the
  // preview quota. Only the full calendar can establish a newly empty window.
  const initialCountyPreview = !town && eventPool === events && initialHighlightWindows && highlights;
  const previewWindowsExpired = Boolean(initialCountyPreview && (
    now >= Date.parse(next24ISO) ||
    (initialHighlightWindows.tonight && highlights.tonight.length === 0) ||
    (initialHighlightWindows.weekend && highlights.weekend.length === 0 && !highlights.weekendIncludesTonight)
  ));
  const completeHighlights = !currentSourceHealth.degraded &&
    (dataComplete || (initialCountyPreview && !previewWindowsExpired));
  // Split the visible default-list set by TYPE so the grouped list leads with what
  // people actually come for; civic business sinks into a quiet tail
  // below (still one tap away). Only the default "list" view splits —
  // the Compact / Calendar / Map lenses keep the full set, since those
  // are deliberate "show me everything" modes.
  const crowdFiltered = useMemo(
    () => defaultListEvents.filter((e) => !isUtilityEvent(e)),
    [defaultListEvents],
  );
  const utilityFiltered = useMemo(
    () => defaultListEvents.filter((e) => isUtilityEvent(e)),
    [defaultListEvents],
  );

  // The dated preview can outlive a session even when no Recommended
  // highlights are being rendered. Read the cached continuation once when
  // expiry has left an incomplete first page. A small healthy preview alone
  // is never a reason to fetch, nor is losing an unrelated civic row.
  const scheduleView = view === "list" && sort === "time";
  const schedulePreviewExpired = urlReady && scheduleView && !order && !anyActiveControl &&
    eventPool === events && summary.totalCount > events.length &&
    crowdFiltered.length < SCHEDULE_PREVIEW_SIZE &&
    (filtered.length === 0 || (filtered.length < events.length &&
      events.filter(event => !isUtilityEvent(event)).length > crowdFiltered.length));
  const needsPreviewRecovery = previewWindowsExpired || schedulePreviewExpired;
  const checkedExpiredPreview = useRef<EventWithMeta[] | null>(null);
  useEffect(() => {
    if (!needsPreviewRecovery || dataComplete || currentSourceHealth.degraded || loadError ||
        checkedExpiredPreview.current === events) return;
    checkedExpiredPreview.current = events;
    queueMicrotask(() => void ensureAllEvents());
  }, [needsPreviewRecovery, dataComplete, currentSourceHealth.degraded, loadError, events, ensureAllEvents]);

  // Group the CROWD list into human horizons so the default view is
  // navigable at a glance instead of a 400-row chronological scroll.
  const horizonGroups = useMemo(
    () =>
      groupByHorizon(crowdFiltered, bounds).map((group) => ({
        ...group,
        events: sort === "recommended" ? rankRecommendations(group.events, { featured, limit: 6 }) : group.events,
      })),
    [crowdFiltered, bounds, sort, featured],
  );

  const selectedOccurrence = wantedOccurrence && filtered.some(event => eventIdentity(event) === wantedOccurrence)
    ? wantedOccurrence : null;
  // Keep a requested occurrence through continuation. When coverage is complete,
  // explain an older link even if the rest of the board still has current events.
  const missingLinkedOccurrence = Boolean(wantedOccurrence && dataComplete && !selectedOccurrence);

  const viewState = useMemo<ViewState>(
    () => ({
      cats: cat ? [cat] : undefined,
      when: timeToWhen(time),
    }),
    [cat, time],
  );

  // Mirror the complete shareable filter state into the URL. This uses the
  // History API directly so the page remains a static, server-rendered route;
  // browser back/forward is restored by applyBrowserState's popstate listener.
  // Only the linked map advertises its view and selected occurrence. Search stays local.
  useIsomorphicLayoutEffect(() => {
    if (!urlReady) return;
    const incoming = new URLSearchParams(window.location.search);
    const sp = view === "map" ? new URLSearchParams() : incoming;
    if (view === "map") {
      // Build new shareable map links only from accepted controls. Unknown
      // inbound fields and private free text must not travel to detail pages.
      const origin = normalizeBrowseReturnTo(incoming.get("returnTo"));
      if (origin) sp.set("returnTo", origin);
    }
    for (const key of [
      "cats", "m", SCOPE_PARAM, "when", "d", "lens", "tod", "intent", "sub",
      "free", "happy", "kids", "lgbtq", "access", "recurring", "sort",
    ]) sp.delete(key);
    const structural = new URLSearchParams(toQuery(viewState));
    for (const [k, v] of structural) sp.set(k, v);
    if (activeScope) sp.set(SCOPE_PARAM, scopeToParam(activeScope));
    if (day) sp.set("d", day);
    if (time !== "all") sp.set("lens", time);
    if (tod) sp.set("tod", tod);
    if (intent) sp.set("intent", intent);
    if (sub) sp.set("sub", sub);
    if (freeOnly) sp.set("free", "true");
    if (happyOnly) sp.set("happy", "true");
    if (kidsOnly) sp.set("kids", "true");
    if (lgbtqOnly) sp.set("lgbtq", "true");
    if (communicationAccessOnly) sp.set("access", "true");
    if (recurringOnly) sp.set("recurring", "true");
    if (order) sp.set("sort", order);
    const full = sp.toString();
    const url = full ? `${window.location.pathname}?${full}` : window.location.pathname;
    const hash = readLinkedEventMap(window.location.hash) ? "" : window.location.hash;
    const next = view === "map" ? linkedEventReturnTo(url, wantedOccurrence ?? "") : url + hash;
    if (next !== window.location.pathname + window.location.search + window.location.hash) replaceHistoryLayerUrl(next);
    setBoardPath(url);
  }, [view, wantedOccurrence, viewState, activeScope, day, time, tod, intent, sub, freeOnly, happyOnly, kidsOnly, lgbtqOnly, communicationAccessOnly, recurringOnly, order, urlReady]);

  // Capture after the URL mirror above has committed the current filters.
  // This small in-document handoff keeps private search/view state through a
  // deliberate tab switch, without adding it to URLs or persistent storage.
  // Each settled render also covers filter-only changes with unchanged q/view.
  useEffect(() => {
    if (!urlReady || window.location.pathname !== "/events") return;
    rememberEventsTabView(
      `${window.location.pathname}${window.location.search}${window.location.hash}`,
      { q, view, mapHash: view === "map" ? linkedEventReturnTo("", wantedOccurrence ?? "") : undefined },
    );
  });

  // The bounded preview is sufficient for the default list. Every operation
  // that promises a complete answer promotes the cached continuation exactly
  // once. Fetch is deduplicated by requestRef.
  useEffect(() => {
    if (!urlReady || dataComplete) return;
    if (anyActiveControl || view !== "list" || (order && order !== "recommended") || openGroups.size > 0) {
      queueMicrotask(() => void ensureAllEvents());
    }
  }, [anyActiveControl, dataComplete, ensureAllEvents, openGroups, order, urlReady, view]);

  const clear = () => {
    setWantedOccurrence(null);
    setCat(null);
    setIntent(null);
    setSub(null);
    chooseTown(null);
    setDay(null);
    setTime("all");
    setQ("");
    setFreeOnly(false);
    setHappyOnly(false);
    setTod(null);
    setKidsOnly(false);
    setLgbtqOnly(false);
    setCommunicationAccessOnly(false);
    setRecurringOnly(false);
  };

  // Active facets as one-tap "drop this" relaxations — the honest empty
  // state names exactly what's narrowing the list and lets the user widen
  // one constraint at a time instead of a blunt "Clear all". Built in the
  // order a user is most likely to want to relax (the sharpest filters
  // first). Labels resolve to the human name, not the raw slug.
  const relaxations: { key: string; label: string; drop: () => void }[] = [];
  if (q.trim()) relaxations.push({ key: "query", label: `Search: ${q.trim()}`, drop: () => setQ("") });
  if (intent) relaxations.push({ key: "intent", label: INTENT_BY_ID[intent].label, drop: () => { setIntent(null); setSub(null); } });
  if (sub) relaxations.push({ key: "sub", label: categories.find((c) => c.slug === sub)?.name ?? sub, drop: () => setSub(null) });
  if (cat) relaxations.push({ key: "cat", label: categories.find((c) => c.slug === cat)?.name ?? cat, drop: () => setCat(null) });
  if (tod) relaxations.push({ key: "tod", label: DAYPARTS.find((d) => d.key === tod)?.label ?? tod, drop: () => setTod(null) });
  if (kidsOnly) relaxations.push({ key: "kids", label: "Kid-friendly", drop: () => setKidsOnly(false) });
  if (lgbtqOnly) relaxations.push({ key: "lgbtq", label: "LGBTQ+", drop: () => setLgbtqOnly(false) });
  if (communicationAccessOnly) relaxations.push({ key: "access", label: "Deaf community & access", drop: () => setCommunicationAccessOnly(false) });
  if (recurringOnly) relaxations.push({ key: "recurring", label: "Recurring", drop: () => setRecurringOnly(false) });
  if (freeOnly) relaxations.push({ key: "free", label: "Free", drop: () => setFreeOnly(false) });
  if (happyOnly) relaxations.push({ key: "happy", label: "Happy hour", drop: () => setHappyOnly(false) });
  // Resolve the town name from the canonical municipality vocab, not just the
  // event-derived towns list — a town with zero matching events would
  // otherwise render as its raw slug ("burkittsville") in the zero state.
  if (town) relaxations.push({ key: "town", label: towns.find((t) => t.slug === town)?.name ?? MUNICIPALITY_BY_SLUG[town]?.name ?? town, drop: () => chooseTown(null) });
  if (time !== "all") relaxations.push({ key: "time", label: isWeekendLens(time) ? weekendDates(time) : time === "today" ? "Today" : time === "weekend" ? "This weekend" : "This week", drop: () => setTime("all") });
  if (day) relaxations.push({ key: "day", label: "That day", drop: () => setDay(null) });

  const emptyState = eventsEmptyState({
    loading: loadingAll,
    dataComplete,
    hasFilters: relaxations.length > 0,
    hasLoadedEvents: eventPool.length > 0,
  });
  const showOfficialCalendars = !dataComplete && eventPool.length === 0;

  const primaryHorizon = horizonGroups[0];
  const primaryLead = primaryHorizon ? splitHorizonLead(primaryHorizon.events, sort).lead : null;
  const showPrimaryLeadBeforeRail = sort === "recommended" && highlighted.size === 0 && Boolean(primaryLead) && primaryLeadPrecedesInterestRail({
    view,
    sort,
    resultCount: filtered.length,
    horizonCount: horizonGroups.length,
  });

  const groupedList = view === "list" && sort === "recommended";
  const visibleGroups = (groupedList ? horizonGroups : []).map((g, groupIdx) => {
    const isOpen = openGroups.has(g.key);
    const EXPANDED_CAP = 40;
    // Recommended promotes only usable attendance. An all-ambiguous
    // horizon remains ordinary listings with unchanged counts/access.
    // Alternate sorts retain their original first-row treatment.
    // A promoted card carries all the same starts as its schedule row.
    const remaining = g.events.filter(event => !highlighted.has(eventIdentity(event)));
    const moved = g.events.length - remaining.length;
    const { lead, rest } = splitHorizonLead(remaining, sort);
    const leadVariant = highlighted.size ? "glance" : horizonLeadVariant(groupIdx);
    const leadMovedBeforeRail =
      Boolean(lead) && groupIdx === 0 && showPrimaryLeadBeforeRail;
    const leadVisual =
      lead && leadVariant === "feature" ? eventCardVisual(lead) : null;
    const PEEK = leadVariant === "feature" ? 2 : 3;
    const { groupCount, totalRest, canExpand } = eventGroupRenderState({
      summaryCount: Math.max(0, summary.horizonCounts[g.key] - moved),
      loadedCount: remaining.length,
      dataComplete,
      anyFilter: contentFilterActive,
      sourceDegraded: currentSourceHealth.degraded,
      hasLead: Boolean(lead),
      peek: PEEK,
    });
    // When the sole event in the first horizon has already moved
    // above the interest rail, do not leave an empty "Today 1"
    // heading directly above the next horizon. That visual orphan
    // made Wednesday's first card look mislabeled as today.
    const showGroup = groupCount > 0 && !(leadMovedBeforeRail && totalRest === 0);
    const preview = rest.slice(0, PEEK);
    const expanded = isOpen ? rest.slice(PEEK, EXPANDED_CAP) : [];
    const overflow = isOpen ? Math.max(0, totalRest - EXPANDED_CAP) : 0;
    return { g, remaining, lead, leadVariant, leadMovedBeforeRail, leadVisual, groupCount, totalRest, canExpand,
      isOpen, preview, expanded, overflow, showGroup };
  });
  // Build the scale from the rows rendered at this moment. Collapsed or
  // filtered-out events cannot imply a conflict; expansion recalculates it.
  const displayedToday =
    highlights?.tonightWindow === "upcoming"
      ? []
      : (highlights?.tonight ?? []).slice(0, 1);
  const firstRows: EventWithMeta[][] = [];
  for (const group of visibleGroups) {
    if (group.g.key !== "today" && group.g.key !== "live") continue;
    const rows = [
      ...(group.lead ? [group.lead] : []),
      ...(group.showGroup ? [...group.preview, ...group.expanded] : []),
    ];
    // The promoted lead may sit above the controls, outside its own section.
    firstRows.push(group.leadMovedBeforeRail ? rows.slice(1) : rows);
    displayedToday.push(...rows);
  }
  const schedule = buildDaySchedule(displayedToday.filter(event => !hasShowtimes(event)), todayKey);
  for (const rows of firstRows) {
    const first = rows.find(event => schedule.has(event));
    if (first) schedule.get(first)!.showAxis = true;
  }

  // Sheet boundary: a plain tap on any event link below opens the
  // EventSheet in place (essentials without a page navigation; the
  // full page stays one tap away and every anchor stays real).
  // Modified clicks and unknown slugs fall through to navigation.
  return (
    <div
      data-events-interaction-ready={urlReady ? "true" : "false"}
      data-events-complete={dataComplete ? "true" : "false"}
      aria-busy={!urlReady || loadingAll}
    >
      {!urlReady ? (
        <EventsRestorePreview events={events} nowISO={nowISO} degraded={sourceHealth.degraded} />
      ) : null}
      <noscript>
        <p className="rounded-[var(--app-radius-md)] border p-4 text-[13px]" style={{ borderColor: "var(--app-border)" }}>
          Turn on JavaScript to restore local event filters and browse the interactive calendar.
        </p>
      </noscript>
      <div data-events-personalized-view hidden={!urlReady} data-dated-board={scheduleView || undefined} onClickCapture={event => {
        if (view !== "map" || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
        if (!link || (link.target && link.target !== "_self")) return;
        const destination = new URL(link.href);
        if (destination.origin !== window.location.origin) return;
        const origin = destination.searchParams.get("returnTo");
        if (!origin || origin.split("#", 1)[0] !== boardPath) return;
        const map = readLinkedEventMap(new URL(origin, window.location.origin).hash);
        if (!map) return;
        // The shared sheet captures the address bar before opening. A default
        // card's first action must carry its own occurrence there as well.
        if (map.selectedId && filtered.some(row => eventIdentity(row) === map.selectedId)) {
          replaceHistoryLayerUrl(origin);
          setWantedOccurrence(map.selectedId);
        }
        pendingMapReturn = { href: origin, q };
      }}>
      <EventSheetBoundary events={eventPool} fetchFull className="space-y-3">
      {/* The masthead-dock — the almanac nameplate, one filter doorway, the
          mono count line, and the display controls. What, When, and Where stay
          inside the filter sheet instead of occupying the results horizon.
          Every filter param and the results engine below are untouched: the
          dock is pure control chrome over this
          component's state. Saved events live on /my-radius now, so there's
          no saved rail above the first event — the board leads with events. */}
      <EventsBoardDock
        photoOverview={showOverview}
        scheduleView={scheduleView}
        nowISO={nowISO}
        dayCounts={summary.dayCounts}
        filteredCount={mastheadCount.eventCount}
        resultTownCount={mastheadTownCount}
        countComplete={mastheadCount.complete}
        categories={availableCategories}
        towns={availableTowns}
        whereLabel={
          nearMeActive
            ? nearbyEventsWhereLabel({
                hasOrigin: Boolean(deviceOrigin),
                dataComplete,
                loading: loadingAll,
                failed: Boolean(loadError),
              })
            : null
        }
        filters={filters}
        applyFilters={applyFilters}
        onOpenFilters={() => { if (!dataComplete && !currentSourceHealth.degraded) void ensureAllEvents(); }}
        previewCount={previewCount}
        anyFilter={anyActiveControl}
        clear={clear}
        view={view}
        setView={next => {
          setView(next);
          if (next !== "map") setWantedOccurrence(null);
        }}
        sort={sort}
        setSort={setSort}
      />

      {scheduleView && filtered.length > 0 && <CalendarPanorama nowMs={now} />}

      {nearMeActive && !deviceOrigin ? (
        <section
          role="status"
          aria-label="Location needed for nearby events"
          className="flex min-w-0 items-center gap-3 rounded-[var(--app-radius-md)] border px-3 py-2.5"
          style={{
            borderColor: "var(--app-border)",
            background: "var(--app-bg-elevated-solid)",
          }}
        >
          <LocateFixed
            aria-hidden
            className="h-4 w-4 shrink-0"
            strokeWidth={2.2}
            style={{ color: "var(--app-link)" }}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-semibold" style={{ color: "var(--app-ink)" }}>
              {geolocation.state.status === "denied"
                ? "Location is off."
                : geolocation.state.status === "unavailable"
                  ? "This device cannot share a location."
                  : geolocation.state.status === "error"
                    ? "Radius could not read your location."
                    : "Use your location to rank nearby events."}
            </span>
            <span className="mt-0.5 block text-[10.5px] leading-snug" style={{ color: "var(--app-ink-3)" }}>
              {geolocation.state.status === "denied"
                ? "Allow location in your browser, or choose a town under Where."
                : geolocation.state.status === "unavailable"
                  ? "Choose a town under Where to narrow the countywide board."
                  : geolocation.state.status === "error"
                    ? "Try again, or choose a town under Where."
                    : "Until then, the board stays countywide and does not claim a distance."}
            </span>
          </span>
          {geolocation.state.status !== "denied" &&
          geolocation.state.status !== "unavailable" ? (
            <button
              type="button"
              onClick={() => geolocation.request()}
              disabled={geolocation.state.status === "loading"}
              className="tap-44-y inline-flex min-h-11 shrink-0 items-center px-1 text-[11px] font-semibold disabled:opacity-55"
              style={{ color: "var(--app-link)" }}
            >
              {geolocation.state.status === "loading"
                ? "Locating…"
                : geolocation.state.status === "error"
                  ? "Try again"
                  : "Use location"}
            </button>
          ) : null}
        </section>
      ) : null}

      {showOverview && highlights && (
        <EventsOverview
          {...highlights}
          schedule={schedule}
          nowISO={nowISO}
          coverage={completeHighlights ? "complete" : loadingAll ? "loading" : "partial"}
          onSelectWindow={(window) => {
            const pinned = window === "weekend" && highlights.weekendWindow === "next";
            setTime(window === "tonight" ? "today" : pinned ? nextWeekend(new Date(now)).lens : "weekend");
            setTod(window === "tonight" && highlights.tonightWindow === "tonight" ? "evening" : null);
            setDay(null);
            document.querySelector<HTMLButtonElement>(pinned ? ".eb-filter-trigger" : `button[data-events-preset="${window}"]`)?.focus({ preventScroll: true });
          }}
        />
      )}
      {showPrimaryLeadBeforeRail && primaryLead && (
        <div data-events-primary-lead="before-interest" data-events-visual-shortlist className="max-w-[720px]">
          <PromotedEvent
            event={primaryLead}
            schedule={schedule.get(primaryLead)}
            visual={eventCardVisual(primaryLead)}
            live={live.has(primaryLead.slug)}
            priorityImage
            nowISO={nowISO}
            headingLevel={2}
          />
        </div>
      )}

      {currentSourceHealth.degraded && eventPool.length > 0 && (
        <details
          className="group rounded-[var(--app-radius-md)] border px-3 text-[12px] leading-relaxed"
          style={{
            borderColor: "color-mix(in srgb, var(--app-warning) 35%, var(--app-border))",
            background: "color-mix(in srgb, var(--app-warning) 7%, var(--app-bg-elevated))",
            color: "var(--app-ink-2)",
          }}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold">
            <span>Why these results are partial</span>
            <ChevronDown
              className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
              strokeWidth={2.2}
              aria-hidden
            />
          </summary>
          <div className="flex items-start justify-between gap-3 border-t py-3" style={{ borderColor: "var(--app-border)" }}>
            <span>
              The saved event schedule is incomplete. These are the listings available to Radius; check with each organizer before going.
            </span>
            {!dataComplete && (
              <button
                type="button"
                onClick={() => void ensureAllEvents(true)}
                className="tap-44-y inline-flex min-h-11 shrink-0 items-center font-semibold underline"
                style={{ color: "var(--app-link)" }}
              >
                Check again
              </button>
            )}
          </div>
        </details>
      )}

      {loadingAll && (
        <p
          role="status"
          className="rounded-[var(--app-radius-md)] px-3 py-2 text-center text-[12px]"
          style={{ background: "var(--app-bg-sunken)", color: "var(--app-ink-3)" }}
        >
          Loading the complete calendar…
        </p>
      )}
      {loadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[var(--app-radius-md)] border px-3 py-2 text-[12px]"
          style={{ borderColor: "var(--app-border)", color: "var(--app-ink-2)" }}
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void ensureAllEvents(true)}
            className="tap-44-y inline-flex min-h-11 shrink-0 items-center font-semibold underline"
            style={{ color: "var(--app-link)" }}
          >
            Retry
          </button>
        </div>
      )}

      {view === "map" && missingLinkedOccurrence && (
        <p role="status" className="text-sm" style={{ color: "var(--app-ink-2)" }}>
          {filtered.length ? "The linked event is no longer in these results. Other events are shown below."
            : "The linked event is no longer in these results."}
        </p>
      )}

      {/* Results */}
      <div aria-busy={loadingAll} className="space-y-3">
      {view === "calendar" && filtered.length > 0 ? (
        <EventAgenda events={cards} nowMs={now} />
      ) : view === "map" && filtered.length > 0 ? (
        <LinkedEventsMap events={filtered} nowISO={nowISO} selectedId={selectedOccurrence}
          onSelect={setWantedOccurrence} returnTo={linkedEventReturnTo(boardPath, wantedOccurrence ?? "")} />
      ) : view === "compact" && filtered.length > 0 ? (
        // Compact "Rolodex" mode — flat list of 48px rows, no horizon
        // grouping, no feature card. Capped at 200 since each row is
        // ~⅕ the height of a feature card. The user is here for
        // density, not browsing.
        <ol
          className="max-w-[720px] border-t"
          style={{ borderColor: "var(--app-border)" }}
        >
          {cards.slice(0, 200).map((e) => (
            <li key={`${e.slug}-${e.starts_at}`}>
              <EventCard event={e} variant="compact" nowISO={nowISO} />
            </li>
          ))}
          {cards.length > 200 && (
            <li
              className="px-3 py-3 text-center text-[11px]"
              style={{ color: "var(--app-ink-3)" }}
            >
              Showing the first 200. Tighten filters or switch to the calendar view for the long tail.
            </li>
          )}
        </ol>
      ) : filtered.length === 0 ? (
        // The Saved empty grammar: a left-aligned title, one sentence, then
        // the actions. No icon, tinted halo or card around a state that only
        // has to say what happened and what to do next.
        <div className="space-y-4">
          <div data-events-empty-state className="max-w-sm py-2">
            <h3
              className="font-sans text-[18px] font-semibold leading-snug"
              style={{ color: "var(--app-ink)" }}
            >
              {emptyState.title}
            </h3>
            <p
              className="mt-1.5 text-[13.5px] leading-relaxed text-pretty"
              style={{ color: "var(--app-ink-2)" }}
            >
              {emptyState.description}
            </p>
            {emptyState.canRetry ? (
              <button
                type="button"
                onClick={() => void ensureAllEvents(true)}
                className="tap-44-y mt-1 flex min-h-11 w-fit items-center text-[13px] font-semibold underline"
                style={{ color: "var(--app-link)" }}
              >
                Check the calendar again
              </button>
            ) : null}
            {showOfficialCalendars && (
              <div className="flex flex-wrap gap-x-5">
                <a
                  href="https://www.frederickcountymd.gov/calendar.aspx"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tap-44-y inline-flex min-h-11 items-center text-[13px] font-semibold underline"
                  style={{ color: "var(--app-link)" }}
                >
                  County calendar
                </a>
                <a
                  href="https://www.celebratefrederick.com/events/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tap-44-y inline-flex min-h-11 items-center text-[13px] font-semibold underline"
                  style={{ color: "var(--app-link)" }}
                >
                  Celebrate Frederick
                </a>
              </div>
            )}
          </div>

          {/* Honest relaxations: each active filter can be dropped on its own. */}
          {relaxations.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {relaxations.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => { setWantedOccurrence(null); r.drop(); }}
                  aria-label={`Remove ${r.label} filter`}
                  className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border bg-[var(--app-bg-elevated-solid)] px-4 text-[13px] font-semibold transition-colors hover:bg-[var(--app-bg-sunken)]"
                  style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink)" }}
                >
                  <span className="truncate">{r.label}</span>
                  <X className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden style={{ color: "var(--app-ink-3)" }} />
                </button>
              ))}
              {relaxations.length > 1 && (
                <button
                  type="button"
                  onClick={clear}
                  className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold underline"
                  style={{ color: "var(--app-link)" }}
                >
                  Clear all filters
                </button>
              )}
            </div>
          )}
        </div>
      ) : sort === "az" || sort === "venue" ? (
        // User-driven sort (A→Z or by venue): drop the horizon
        // grouping so the order the user chose is the order they see.
        // Capped at 100 to keep the page snappy; the rest are reachable
        // by tightening filters or switching to the calendar/map view.
        // grid-cols-1 (minmax(0,1fr)) clamps the mobile track to the container
        // — a bare `grid` leaves an auto track that a card with a wide
        // min-content (one long unbroken token) stretches past the page edge
        // (397px track in a 358px column, Jul-9 mobile audit).
        // A chosen sort or filter is a full re-rank, so the list swaps
        // directly. Animating up to 100 rows kept it shuffling for most of
        // a second after every chip tap.
        // One column up to the 720px measure: each row draws its own
        // hairline, and a second column let rows of different heights
        // stagger those rules.
        <ul data-events-sorted-list={sort} className="grid max-w-[720px] grid-cols-1">
          {cards.slice(0, 100).map((e) => (
            <li key={`${e.slug}-${e.starts_at}`}>
              <EventCard event={e} nowISO={nowISO} saveControl />
            </li>
          ))}
          {cards.length > 100 && (
            <li
              className="col-span-full pt-2 text-center text-[11px]"
              style={{ color: "var(--app-ink-3)" }}
            >
              Showing the first 100. Use filters or the calendar view to narrow further.
            </li>
          )}
        </ul>
      ) : (
        // Grouped by human time horizon — "what's on now / today / this
        // weekend / later" — so the page is navigable at a glance, not
        // a 400-row chronological scroll. Each group shows a scannable
        // peek and expands in place; nothing is hidden.
        <div className="space-y-4">
          {scheduleView && (
            <EventsSchedule
              events={crowdFiltered}
              town={town}
              nowMs={now}
              tomorrowMs={bounds.next24}
              live={live}
              expanded={openGroups.has("schedule")}
              hasContinuation={!dataComplete && !contentFilterActive && summary.totalCount > eventPool.length}
              loading={loadingAll}
              onToggle={() => toggleGroup("schedule")}
              onRetry={() => void ensureAllEvents()}
            />
          )}
          {visibleGroups.map(({ g, remaining, lead, leadVariant, leadMovedBeforeRail, leadVisual, groupCount, totalRest,
            canExpand, isOpen, preview, expanded, overflow, showGroup }) => {
            if (!showGroup) return null;
            const showDate = (event: EventWithMeta) => rowShowsDate(g.key, event, todayKey);
            return (
              <section key={g.key} className="max-w-[720px] space-y-3">
                <SectionHeading title={g.label} count={groupCount} />
                {remaining.length === 0 && !dataComplete && !canExpand && (
                  <button type="button" className="tap-44 text-sm font-semibold" onClick={() => void ensureAllEvents()}>
                    Show remaining events
                  </button>
                )}
                {lead && !leadMovedBeforeRail && leadVariant === "feature" ? (
                  <PromotedEvent
                    event={lead}
                    schedule={schedule.get(lead)}
                    visual={leadVisual}
                    live={live.has(lead.slug)}
                    priorityImage
                    nowISO={nowISO}
                    headingLevel={3}
                  />
                ) : lead && !leadMovedBeforeRail ? (
                  <EventCard
                    event={lead}
                    schedule={schedule.get(lead)}
                    variant="glance"
                    showDate={showDate(lead)}
                    live={live.has(lead.slug)}
                    nowISO={nowISO}
                    saveControl
                  />
                ) : null}
                {totalRest > 0 && (
                  <>
                    {preview.length > 0 && (
                      // One column at every width, capped by the section's
                      // 720px measure: each row draws its own hairline, so a
                      // single column keeps every rule aligned.
                      // Every sort uses the same row as the group's lead, so
                      // one group never mixes two row styles.
                      sort === "recommended" ? <ul data-events-discovery-grid className="grid min-w-0 grid-cols-1">
                        {preview.map((event) => (
                          <li key={eventIdentity(event)} className="min-w-0"><EventCard event={event} schedule={schedule.get(event)} variant="discovery" venuePhotos="free-reviewed" showDate={showDate(event)} live={live.has(event.slug)} nowISO={nowISO} saveControl /></li>
                        ))}
                      </ul> : <GroupEventList events={preview} schedule={schedule} variant="glance" showDate={showDate} live={live} nowISO={nowISO} />
                    )}
                    {expanded.length > 0 && (
                      <div className="reveal-up">
                        <GroupEventList
                          events={expanded}
                          schedule={schedule}
                          variant={sort === "recommended" ? "discovery" : "glance"}
                          showDate={showDate}
                          live={live}
                          nowISO={nowISO}
                        />
                      </div>
                    )}
                    {/* Only when the window holds MORE than the default peek —
                        otherwise the peek already shows everything. */}
                    {canExpand && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (isOpen && !dataComplete) void ensureAllEvents();
                            else toggleGroup(g.key);
                          }}
                          aria-expanded={isOpen}
                          disabled={isOpen && loadingAll}
                          className="flex min-h-11 w-fit items-center gap-1.5 rounded-[var(--app-radius-sm)] text-[13px] font-semibold underline-offset-4 hover:underline disabled:opacity-60"
                          style={{ color: "var(--app-link)" }}
                        >
                          {isOpen && !dataComplete
                            ? loadingAll
                              ? "Loading more…"
                              : "Try loading more"
                            : isOpen
                              ? "Show fewer"
                              : "Show more"}
                          <ChevronDown
                            className="h-4 w-4 transition-transform"
                            strokeWidth={2.25}
                            style={{ transform: isOpen ? "rotate(180deg)" : "none" }}
                            aria-hidden
                          />
                        </button>
                        {overflow > 0 && (
                          <div className="pt-1">
                            <Link
                              href="/events/calendar"
                              className="tap-44 inline-flex items-center gap-1.5 text-[13px] font-semibold underline-offset-4 hover:underline"
                              style={{ color: "var(--app-link)" }}
                            >
                              {dataComplete ? `${overflow} more on the calendar` : "See more on the calendar"} <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
                            </Link>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </section>
            );
          })}

          {/* ── Civic & meetings — the utility tail. Council / NAC /
              commission business, kept OUT of the main flow (it's not
              what most people come for) but one tap away for the people
              who want it. Sits just above the page's "Official calendars"
              municipal-series block, so all the civic-utility weight
              lives together at the bottom. */}
          {utilityFiltered.length > 0 && (
            <CollapsibleSection
              title="Civic & meetings"
              count={!dataComplete && !contentFilterActive ? summary.utilityCount : utilityFiltered.length}
              storageKey="fr.events.civic"
              defaultOpen={false}
              className="[&>button]:min-h-11"
            >
              <ol
                className="max-w-[720px] border-t"
                style={{ borderColor: "var(--app-border)" }}
              >
                {utilityFiltered.slice(0, 80).map((e) => (
                  <li key={`${e.slug}-${e.starts_at}`}>
                    <EventCard event={e} variant="compact" nowISO={nowISO} />
                  </li>
                ))}
                {!dataComplete && summary.utilityCount > utilityFiltered.length && (
                  <li className="p-2 text-center">
                    <button
                      type="button"
                      onClick={() => void ensureAllEvents()}
                      className="tap-44-y px-3 text-[12px] font-semibold underline"
                      style={{ color: "var(--app-link)" }}
                    >
                      Load all {summary.utilityCount} civic events
                    </button>
                  </li>
                )}
              </ol>
            </CollapsibleSection>
          )}
        </div>
      )}
      </div>
      </EventSheetBoundary>
      </div>
    </div>
  );
}

function GroupEventList({
  events,
  schedule,
  variant,
  showDate,
  live,
  nowISO,
}: {
  events: EventWithMeta[];
  schedule: ReadonlyMap<EventWithMeta, EventScheduleMark>;
  /** Recommended discovery rows use free reviewed media; other sorts use the
   * glance row. Both are the same EventRow, so a group reads as one list. */
  variant: "discovery" | "glance";
  showDate: (event: EventWithMeta) => boolean;
  live: ReadonlySet<string>;
  nowISO: string;
}) {
  if (events.length === 0) return null;
  // Rows on the white ground, each carrying its own bottom hairline. The
  // section heading or the row above supplies the rule on top.
  return (
    <ol className="grid min-w-0 grid-cols-1">
      {events.map((event) => (
        <li key={`${event.slug}-${event.starts_at}`} className="min-w-0">
          <EventCard
            event={event}
            variant={variant}
            schedule={schedule.get(event)}
            venuePhotos={variant === "discovery" ? "free-reviewed" : undefined}
            showDate={showDate(event)}
            live={live.has(event.slug)}
            nowISO={nowISO}
            saveControl
          />
        </li>
      ))}
    </ol>
  );
}

function PromotedEvent({
  event,
  schedule,
  visual,
  priorityImage,
  live,
  nowISO,
  headingLevel,
}: {
  event: EventWithMeta;
  schedule?: EventScheduleMark;
  visual: EventCardVisual | null;
  priorityImage: boolean;
  live: boolean;
  nowISO: string;
  /** 2 above the interest rail, 3 inside a group under the group's h2. */
  headingLevel: 2 | 3;
}) {
  // A plain wrapper, so the lead is server-rendered visible instead of
  // waiting for hydration to fade in. It keeps the poster and its photo
  // credit together as one child of the horizon section.
  return (
    <div>
      <EventCard
        event={event}
        schedule={schedule}
        variant="feature"
        live={live}
        nowISO={nowISO}
        priorityImage={priorityImage}
        visual={visual ?? undefined}
        headingLevel={headingLevel}
        saveControl
      />
    </div>
  );
}
