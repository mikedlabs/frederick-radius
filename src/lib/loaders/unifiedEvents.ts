/**
 * THE one assembly of the county's public event set — curated seeds +
 * live feeds (iCal municipal/celebrate/county + Ticketmaster music/sports
 * + Bandsintown) + extracted venue lineups, deduplicated, collapsed,
 * thumb-decorated, and classified.
 *
 * Scheduled collection and archive-refresh jobs use this provider assembly.
 * Primary Today, Events, Map, and Ask visitor reads use the bounded durable
 * archive reader in todayEventSnapshot. Some legacy visitor consumers still
 * call this assembly and need separate migration; do not copy that fan-out.
 *
 * Server-only (live fetches). Every async source is fail-soft: a hung or
 * throwing provider degrades to its empty bucket and the result still
 * assembles from curated data. Feed fetches retain their upstream HTTP cache
 * policy (next.revalidate); the archive stores the resulting shared event set.
 */
import {
  allUpcoming,
  applyOfficialPublisherUpdates,
  dedupeLiveAgainstCurated,
  dedupeCuratedClusters,
  type EventWithMeta,
} from "@/lib/loaders/events";
// Raw (uncached) getLiveEvents on purpose: this call already runs INSIDE
// cachedAssemble (unstable_cache, 840s) below, so wrapping it again would nest
// unstable_cache. The /events/[slug] fallback, which is NOT inside another
// cache, uses getCachedLiveEvents instead.
import {
  fetchLiveTicketmasterMusicResult,
  getLiveEvents,
  runPublicEventAdapter,
  type LiveEvent,
} from "@/lib/integrations/ical-live";
import {
  fetchTicketmasterSportsResult,
} from "@/lib/integrations/ticketmaster";
import { fetchBandsintownForArtistsResult } from "@/lib/integrations/bandsintown";
import { BANDSINTOWN_ARTISTS } from "@/data/bandsintown-artists";
import { fetchSeatGeekResult } from "@/lib/integrations/seatgeek";
import { fetchEventbriteResult } from "@/lib/integrations/eventbrite";
import { fetchVisitFrederickResult } from "@/lib/integrations/visitfrederick";
import { fetchFrederickKeysResult } from "@/lib/integrations/frederickKeys";
import { liveToCardEvent } from "@/lib/loaders/liveEvents";
import {
  cleanVenueName,
  collapseRecurringEvents,
  dedupeCrossSourceShows,
  isFacilityBooking,
  stripFacilityPrefix,
  titleIsJustVenue,
} from "@/lib/events/normalize";
import {
  venueEventsAsCards,
  venueEventsToCards,
  type VenueEvent,
} from "@/lib/loaders/venueEvents";
import { fetchSquarespaceVenueEventsResult } from "@/lib/integrations/squarespace-live";
import { withVenueThumbs } from "@/lib/loaders/eventThumb";
import { upgradeEventGeoms } from "@/lib/integrations/mapboxGeocode";
import { getIngestedSeries } from "@/lib/loaders/ingested";
import { ingestedSeriesToCards } from "@/lib/loaders/ingestedEvents";
import { isPublicEvent } from "@/lib/events/classify";
import { applyEventNotices } from "@/lib/events/notices";
import { hasImplausibleStartTime } from "@/lib/events/visible";
import { easternDayKey } from "@/lib/tz";
import { unstable_cache } from "next/cache";
import { createSingleFlight } from "@/lib/single-flight";
import {
  eventAdapterFailed,
  eventAdapterIsDegraded,
  type EventAdapterResult,
} from "@/lib/integrations/event-adapter-result";
import { mapEventSourcesWithConcurrency } from "@/lib/integrations/event-source-circuit";
import { createAbortDeadline } from "@/lib/promise-deadline";
import { rememberServedEvents } from "@/lib/events/served-event-snapshot";
import { isPromotedDataBuild } from "@/lib/data-release-mode";
import { cleanFeedText, formatAddress } from "@/lib/format/text";

export type UnifiedEvents = {
  /** Full deduplicated set, BEFORE public/civic laning (the /events page
   *  derives its civic + reminder lanes from this). */
  unified: EventWithMeta[];
  /** isPublicEvent-filtered: what discovery surfaces may count + show. */
  publicEvents: EventWithMeta[];
  /** Honest partial-data signal. A provider timeout/rejection never takes the
   * board down, but the UI must not present that partial set as complete. */
  sourceHealth: EventSourceHealth;
};

export type EventSourceHealth = {
  degraded: boolean;
  unavailable: string[];
};

/**
 * The persistent cache stores one event array, not both `unified` and its
 * nearly identical `publicEvents` subset. Serializing both pushed the cache
 * entry above Next's 2 MB limit, so the write failed and every Today request
 * fetched every live calendar again. Public eligibility is deterministic and
 * cheap to derive after the cache read.
 */
export type UnifiedEventsCachePayload = Pick<
  UnifiedEvents,
  "unified" | "sourceHealth"
>;

export function compactUnifiedEvents(
  result: UnifiedEvents,
): UnifiedEventsCachePayload {
  return {
    unified: result.unified,
    sourceHealth: result.sourceHealth,
  };
}

export function hydrateUnifiedEvents(
  cached: UnifiedEventsCachePayload,
): UnifiedEvents {
  return {
    ...cached,
    publicEvents: cached.unified.filter(isPublicEvent),
  };
}

/**
 * Resolve to `fallback` if `p` rejects OR doesn't settle within `ms`.
 *
 * The per-feed `.catch` handles an upstream that ERRORS, but NOT one that just
 * HANGS (open connection, no response, no error) — which would leave this whole
 * Promise.all pending forever and hang the awaiting Suspense boundary on /events
 * and /today (the "infinite skeleton" launch bug). Racing every feed against a
 * timer means the worst case is a missing source, never a dead board.
 */
function withTimeout<T>(
  p: Promise<T>,
  ms: number,
  fallback: T,
  onFailure?: () => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      onFailure?.();
      resolve(fallback);
    }, ms);
  });
  const guarded = Promise.resolve(p).catch(() => {
    onFailure?.();
    return fallback;
  });
  return Promise.race([guarded, timeout]).finally(
    () => clearTimeout(timer),
  );
}

/**
 * A timeout must stop the work, not merely stop awaiting it. Without this,
 * abandoned fetches can keep a streamed route open after its fallback has
 * rendered, so the browser never reaches `DOMContentLoaded`.
 */
export function withAbortableTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
  fallback: T,
  onFailure?: () => void,
): Promise<T> {
  const controller = new AbortController();
  return withTimeout(
    Promise.resolve().then(() => work(controller.signal)),
    ms,
    fallback,
    () => {
      controller.abort();
      onFailure?.();
    },
  );
}

// A single slow/hanging events upstream can't stall the board past this.
const FEED_MS = 8000;
// The municipal calendar reads stop this long before FEED_MS, so the loader
// returns the calendars that answered before the group's fallback can win.
const MUNICIPAL_READ_HEADROOM_MS = 500;

/**
 * Read the municipal calendars and keep every one that answered.
 *
 * The group has FEED_MS in total, and each calendar had the same FEED_MS for
 * itself. One calendar that used its whole budget therefore lost the group its
 * race: the empty fallback won and every calendar that had already answered
 * was dropped with it. Stopping the remaining reads shortly before the group
 * deadline lets the loader settle with what it has. A calendar that was still
 * being read comes back as failed and is named in source health.
 */
async function readMunicipalCalendars(
  groupSignal: AbortSignal,
): ReturnType<typeof getLiveEvents> {
  const reads = createAbortDeadline(
    FEED_MS - MUNICIPAL_READ_HEADROOM_MS,
    groupSignal,
  );
  try {
    return await getLiveEvents(60, {
      includeTicketmaster: false,
      signal: reads.signal,
      readMode: "public",
    });
  } finally {
    reads.dispose();
  }
}

function readAdapter<T>(
  resultFactory: () => Promise<EventAdapterResult<T>>,
  source: string,
  unavailable: Set<string>,
  circuitKey = source,
  timeoutMs = FEED_MS,
): Promise<T[]> {
  const markUnavailable = () => unavailable.add(source);
  return withTimeout(
    runPublicEventAdapter(circuitKey, resultFactory),
    timeoutMs,
    eventAdapterFailed<T>(),
    markUnavailable,
  ).then((result) => {
    if (eventAdapterIsDegraded(result)) markUnavailable();
    return result.items;
  });
}

function isSaneFeedEvent(e: EventWithMeta): boolean {
  return (
    !hasImplausibleStartTime(e) &&
    !titleIsJustVenue(e.title, e.venue_name) &&
    !isFacilityBooking(e.title)
  );
}

function isFcplLifecycle(event: EventWithMeta): boolean {
  return event.source === "fcpl" &&
    (event.status === "cancelled" || event.status === "postponed");
}

function fcplOccurrenceUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "frederick.librarycalendar.com" ||
        !/^\/event\/[^/]+\/?$/.test(url.pathname)) return null;
    return `${url.origin}${url.pathname.replace(/\/$/, "")}`;
  } catch { return null; }
}

/** FCPL IDs identify one dated occurrence, not a recurring series. A curated
 * mirror without that ID needs both the exact official URL and start time;
 * title/venue similarity must never cancel a different date or program. */
function sameFcplOccurrence(current: EventWithMeta, lifecycle: EventWithMeta): boolean {
  const currentId = current.source_id?.trim();
  const lifecycleId = lifecycle.source_id?.trim();
  if (current.source === "fcpl" && currentId && lifecycleId &&
      currentId === lifecycleId) return true;
  const officialUrl = fcplOccurrenceUrl(lifecycle.source_url);
  return officialUrl !== null && officialUrl === fcplOccurrenceUrl(current.source_url) &&
    Date.parse(current.starts_at) === Date.parse(lifecycle.starts_at);
}

export function mergeUnifiedEventCards(
  curatedUpcoming: EventWithMeta[],
  liveCards: EventWithMeta[],
  venueCards: EventWithMeta[],
  ingestedCards: EventWithMeta[],
): EventWithMeta[] {
  // Lifecycle records are archive inputs, not competing public cards. Keep
  // every official FCPL identity outside sanity, slug, and content dedupe.
  const lifecycle = ingestedCards.filter(isFcplLifecycle);
  const hasCurrentCancellation = (event: EventWithMeta) =>
    (!event.status || event.status === "scheduled") &&
    lifecycle.some((row) => sameFcplOccurrence(event, row));
  const currentCurated = curatedUpcoming.filter((event) => !hasCurrentCancellation(event));
  const ingestedDiscovery = dedupeLiveAgainstCurated(
    ingestedCards.filter((event) => !isFcplLifecycle(event)),
    currentCurated,
  );

  // One unified, deduplicated, time-sorted set. Curated rows lead, followed by
  // runtime feeds, reviewed venue snapshots, and finally database-ingested
  // rows, so the richer/first-party representation wins a slug collision.
  const bySlug = new Map<string, EventWithMeta>();
  for (const e of [
    ...currentCurated,
    ...liveCards.filter(isSaneFeedEvent),
    ...venueCards.filter(isSaneFeedEvent),
    ...ingestedDiscovery.filter(isSaneFeedEvent),
  ].filter((event) => !hasCurrentCancellation(event))) {
    if (!bySlug.has(e.slug)) bySlug.set(e.slug, e);
  }

  const venueCleaned = [...bySlug.values()].map((e) => {
    const v = cleanVenueName(e.venue_name) ?? "";
    const address = e.address
      ? formatAddress(cleanFeedText(e.address))
      : e.address;
    const t = stripFacilityPrefix(e.title);
    return v === e.venue_name && address === e.address && t === e.title
      ? e
      : { ...e, venue_name: v, address, title: t };
  });

  const discovery = dedupeCrossSourceShows(
    dedupeKeysHomeGames(
      dedupeCuratedClusters(
        venueCleaned.sort(
          (a, b) => +new Date(a.starts_at) - +new Date(b.starts_at),
        ),
      ),
    ),
  );
  return [...discovery, ...lifecycle].sort(
    (a, b) => +new Date(a.starts_at) - +new Date(b.starts_at),
  );
}

async function decorateUnifiedEvents(
  events: EventWithMeta[],
  now: Date,
  options: { upgradeGeoms: boolean },
): Promise<EventWithMeta[]> {
  // Geocoding is a runtime enrichment. The promoted-data build keeps the
  // reviewed coordinates already present in its artifacts and makes no live
  // Mapbox request.
  let positioned = events;
  if (options.upgradeGeoms) {
    try {
      positioned = await upgradeEventGeoms(events);
    } catch {
      // Geocode upgrade failed — pins stay at their pre-upgrade geom.
    }
  }

  let decorated = positioned;
  try {
    decorated = withVenueThumbs(positioned);
  } catch {
    // Photo join failed — cards render without the venue thumb.
  }

  try {
    return applyEventNotices(decorated, now);
  } catch {
    // Notice stamp failed — cards render without cancel/postpone badges.
    return decorated;
  }
}

/**
 * Deterministic event set for application compilation. It uses only the
 * hand-reviewed seeds and the promoted venue snapshot; live publishers,
 * geocoding, and the optional event database remain runtime freshness paths.
 */
export async function assemblePromotedEvents(now: Date): Promise<UnifiedEvents> {
  const unified = await decorateUnifiedEvents(
    mergeUnifiedEventCards(
      allUpcoming(now),
      [],
      venueEventsAsCards(now),
      [],
    ),
    now,
    { upgradeGeoms: false },
  );
  return {
    unified,
    publicEvents: unified.filter(isPublicEvent),
    sourceHealth: {
      degraded: true,
      unavailable: ["live event refresh (runtime only)"],
    },
  };
}

// Exported for offline diagnostics only (tsx scripts can't call the
// unstable_cache wrapper — no Next incremental cache outside the runtime).
// App code must keep calling assembleUnifiedEvents.
export async function assembleRaw(now: Date): Promise<UnifiedEvents> {
  const curatedUpcoming = allUpcoming(now);
  const unavailable = new Set<string>();
  const markUnavailable = (source: string) => () => unavailable.add(source);

  type LiveAdapterKey =
    | "tmMusic"
    | "tmSports"
    | "bandsintown"
    | "seatgeek"
    | "eventbrite"
    | "visitFrederick"
    | "frederickKeys";
  const liveAdapterSources: Array<{
    key: LiveAdapterKey;
    label: string;
    read: () => Promise<EventAdapterResult<LiveEvent>>;
  }> = [
    {
      key: "tmMusic",
      label: "Ticketmaster music",
      read: fetchLiveTicketmasterMusicResult,
    },
    {
      key: "tmSports",
      label: "Ticketmaster sports",
      read: fetchTicketmasterSportsResult,
    },
    {
      key: "bandsintown",
      label: "Bandsintown",
      read: () => fetchBandsintownForArtistsResult(BANDSINTOWN_ARTISTS),
    },
    {
      key: "seatgeek",
      label: "SeatGeek",
      read: fetchSeatGeekResult,
    },
    {
      key: "eventbrite",
      label: "Eventbrite",
      read: fetchEventbriteResult,
    },
    {
      key: "visitFrederick",
      label: "Visit Frederick",
      read: fetchVisitFrederickResult,
    },
    {
      key: "frederickKeys",
      label: "Frederick Keys",
      read: fetchFrederickKeysResult,
    },
  ];
  type AdapterFanoutResult =
    | { key: LiveAdapterKey; items: LiveEvent[] }
    | { key: "venueCalendars"; items: VenueEvent[] };
  const adapterFanoutDeadlineMs = Date.now() + FEED_MS;
  const adapterTasks: Array<() => Promise<AdapterFanoutResult>> = [
    ...liveAdapterSources.map((adapter) => async () => {
      const remainingMs = adapterFanoutDeadlineMs - Date.now();
      if (remainingMs <= 0) {
        unavailable.add(adapter.label);
        return { key: adapter.key, items: [] };
      }
      return {
        key: adapter.key,
        items: await readAdapter(
          adapter.read,
          adapter.label,
          unavailable,
          adapter.key === "tmMusic"
            ? "ticketmaster-music"
            : adapter.label,
          remainingMs,
        ),
      };
    }),
    async () => {
      const remainingMs = adapterFanoutDeadlineMs - Date.now();
      if (remainingMs <= 0) {
        unavailable.add("venue calendars");
        return { key: "venueCalendars", items: [] };
      }
      return {
        key: "venueCalendars",
        items: await readAdapter(
          () => fetchSquarespaceVenueEventsResult(60),
          "venue calendars",
          unavailable,
          "venue calendars",
          remainingMs,
        ),
      };
    },
  ];

  const [liveResult, adapterResults, ingestedSeries] = await Promise.all([
    // The unified assembly owns Ticketmaster as a separately monitored
    // adapter below. Excluding it from this municipal-feed fanout prevents the
    // same Discovery request from running twice on every cold assembly.
    withAbortableTimeout(
      readMunicipalCalendars,
      FEED_MS,
      {
        events: [] as Awaited<ReturnType<typeof getLiveEvents>>["events"],
        sources_succeeded: [] as string[],
        sources_failed: [] as string[],
      },
      markUnavailable("municipal calendars"),
    ),
    // Keep the independent adapters under a hard fanout cap. Their individual
    // deadlines still apply; this prevents a cold board from opening every
    // ticketing, destination, sports, and venue connection simultaneously.
    mapEventSourcesWithConcurrency(
      adapterTasks,
      4,
      (read) => read(),
    ),
    // Cron-ingested PUBLIC draws (FCPL library + FCVFRA fire-company carnivals
    // /bingo) lifted into the rails so the gap-town events that have no other
    // feed read as real "what's on", not a tucked civic row. County CivicEngage
    // is excluded by the adapter (it already arrives via the live county iCal).
    withTimeout(getIngestedSeries(), FEED_MS, [], markUnavailable("ingested calendars")),
  ]);
  const liveAdapterItems = new Map<LiveAdapterKey, LiveEvent[]>();
  let squarespaceRaw: VenueEvent[] = [];
  for (const result of adapterResults) {
    if (result.key === "venueCalendars") {
      squarespaceRaw = result.items;
    } else {
      liveAdapterItems.set(result.key, result.items);
    }
  }
  const tmMusic = liveAdapterItems.get("tmMusic") ?? [];
  const tmSports = liveAdapterItems.get("tmSports") ?? [];
  const bitEvents = liveAdapterItems.get("bandsintown") ?? [];
  const sgEvents = liveAdapterItems.get("seatgeek") ?? [];
  const ebEvents = liveAdapterItems.get("eventbrite") ?? [];
  const vfEvents = liveAdapterItems.get("visitFrederick") ?? [];
  const keysEvents = liveAdapterItems.get("frederickKeys") ?? [];
  const liveEventsRaw = liveResult.events;
  for (const source of liveResult.sources_failed) unavailable.add(source);

  const collapsedLiveCards = collapseRecurringEvents(
    // Keys go immediately AFTER tmSports (load-bearing order): on a same-game
    // slug collision the bySlug map keeps the first inserted, so the richer
    // Ticketmaster row (price/tickets) wins and Keys only adds net-new games.
    [...liveEventsRaw, ...tmMusic, ...tmSports, ...keysEvents, ...bitEvents, ...sgEvents, ...ebEvents, ...vfEvents].map(liveToCardEvent),
  );
  // A first-party publisher modification timestamp may update the factual
  // core of a matching curated occurrence. Fetch time alone never may.
  const currentCurated = applyOfficialPublisherUpdates(
    curatedUpcoming,
    collapsedLiveCards,
  );

  // Live/county + music + sports feeds, curated duplicates dropped.
  const liveCards = dedupeLiveAgainstCurated(
    collapsedLiveCards,
    currentCurated,
  );

  // Extracted venue lineups folded into the same feed so a venue with a band
  // tonight reads as an event. Two sources, same EventWithMeta shape + shared
  // adapter: the committed venue-events.json snapshot, and the runtime
  // Squarespace `?format=json` lineups (The Banyan, …). The slug-keyed dedupe
  // below collapses any overlap between them.
  const venueCards = [...venueEventsAsCards(now), ...venueEventsToCards(squarespaceRaw)];

  // Preserve lifecycle identities before the shared merge separates them
  // from public-card dedupe. The archive worker consumes unified, not only
  // its publicEvents subset.
  const ingestedCards = ingestedSeriesToCards(ingestedSeries, now);

  const unified = await decorateUnifiedEvents(
    mergeUnifiedEventCards(
      currentCurated,
      liveCards,
      venueCards,
      ingestedCards,
    ),
    now,
    { upgradeGeoms: true },
  );

  return {
    unified,
    publicEvents: unified.filter(isPublicEvent),
    sourceHealth: {
      degraded: unavailable.size > 0,
      unavailable: [...unavailable],
    },
  };
}

/**
 * Collapse a Frederick Keys home game that arrived from BOTH Ticketmaster and
 * the statsapi feed into one card. The two sources title the same game
 * differently ("Frederick Keys vs. Hudson Valley" vs "…Renegades", or TM's
 * "<Opponent> at Frederick Keys"), so the clean-slug dedupe can miss them. The
 * reliable key is the Eastern calendar DAY: there is at most one Keys home game
 * on a given day in normal play. We prefer the NON-"frederick-keys" row, since
 * Ticketmaster carries price + ticket links; the statsapi feed exists to fill
 * the days Ticketmaster missed. (Caveat: a rare doubleheader collapses to one
 * card — acceptable, and what a ticket gate usually shows anyway; far better
 * than the title-variant double-count this prevents.)
 */
function dedupeKeysHomeGames(events: EventWithMeta[]): EventWithMeta[] {
  const KEYS = /frederick keys/i;
  const seenIdx = new Map<string, number>();
  const out: EventWithMeta[] = [];
  for (const e of events) {
    const isKeysHome = e.category === "sports" && e.municipality === "frederick" && KEYS.test(e.title);
    if (!isKeysHome) {
      out.push(e);
      continue;
    }
    const key = `keys-home-${easternDayKey(new Date(e.starts_at))}`;
    const prevIdx = seenIdx.get(key);
    if (prevIdx === undefined) {
      seenIdx.set(key, out.length);
      out.push(e);
    } else if (out[prevIdx].source === "frederick-keys" && e.source !== "frederick-keys") {
      out[prevIdx] = e; // upgrade to the richer Ticketmaster row
    }
  }
  return out;
}

// Cache the compact current assembly under one stable key so /today + /events
// stop paying the multi-feed fetch (~8s on a cold/uncached render) on EVERY
// request. The
// cached value carries the unified EventWithMeta set only; `publicEvents` is a
// deterministic subset rebuilt after the cache read. Keeping both arrays in
// the cache duplicated almost the entire corpus and crossed Next's 2 MB item
// ceiling. A time bucket must NOT be an unstable_cache argument: arguments are
// part of its key, which created a brand-new cold entry every five minutes and
// defeated stale-while-revalidate. The stable entry can now return its last
// good value while Next refreshes it after 840 seconds. The pages still window
// the set against their real `now`, so "tonight/weekend" stay exact.
// Keep this expensive source cache stable across ordinary deploys so a release
// does not hand the first visitor an eight-second cold fetch. Any output-shape
// change MUST bump the explicit vNN key below; ingest paths can also invalidate
// the shared "events" tag when fresh data lands.
const assembleOnce = createSingleFlight<number, UnifiedEventsCachePayload>();

const cachedAssemble = unstable_cache(
  () => {
    const bucket = Math.floor(Date.now() / 300_000);
    return assembleOnce(bucket, async () =>
      compactUnifiedEvents(await assembleRaw(new Date(bucket * 300_000))),
    );
  },
  // v28: live events now carry inferred audience tags, iCal CATEGORIES
  // join the category inference, and a published per-event GEO earns the
  // geocoded placement — cached rows' audience/category/geom/placement
  // change in place.
  // v27: the ticketed adapters (Ticketmaster/SeatGeek/Eventbrite/
  // Bandsintown) now emit real descriptions (promoter blurbs, logistics
  // notes, support lineups) instead of "" — cached rows' description
  // field and the description-weighted dedupe survivor choice change.
  // v19: titles now drop trailing embedded weekday/date/time fragments and
  // de-shout ALL-CAPS ("REBEKAH FOSTER … Thursday 7/9/26 6:30PM"), and the
  // new same-day cross-source fuzzy dedupe collapses duplicate rows of one
  // show — cached titles, slugs, and set membership all change.
  // v18: venue-feed events with clearly non-music titles (yoga/trivia/
  // bingo/paint/run club) no longer get the blanket "music" category —
  // the cached rows' category/category_name change.
  // v25: source adapters now retain events for their real/assumed runtime
  // instead of dropping them as soon as starts_at passes; set membership
  // changes at every in-progress boundary.
  // v24: cache one event array under a stable invocation key instead of
  // serializing both `unified` and its `publicEvents` subset in a new entry
  // every five minutes. This keeps the item below Next's 2 MB cache limit and
  // lets stale-while-revalidate work.
  // v26: extracted venue events now carry a stable venue + occurrence
  // identity instead of the old empty-slug fallback. The persistent cache is
  // shared across deployments, so this version change is required for the
  // archive worker to receive the corrected source IDs immediately.
  // v29: reconcile same-clock recurring-series rows even when a last-minute
  // performer substitution changes the title and a feed varies the venue
  // wording. This removes the stale/current double card immediately.
  // v30: recurring-series reconciliation now keeps editor-verified publisher
  // corrections ahead of later fetch timestamps from stale live feeds.
  // v31: DFP rows retain WordPress's publisher modification timestamp and a
  // newer structured record can correct the matching curated occurrence.
  // v33: stage-credit classification and themed-title duplicate reconciliation.
  // v34: FCPL occurrence cancellations survive series collapse for archive
  // updates, while public discovery advances to the next scheduled sibling.
  // v35: lifecycle bypasses all discovery-only filters and deduplication.
  // v36: shared text normalization repairs facility/locality boundaries and
  // possessive suffixes before cached event copy reaches any surface.
  // v37: source/account-bound Squarespace publisher artwork precedes the
  // venue-photo fallback. Cached hero_image identities now change, so old
  // tuples must not retain Google venue photos or omit eligible event art.
  // v38: venue occurrence routes and exact official same-day performances
  // survive slug and approximate-title dedupe. Old cached membership is invalid.
  // v39: closure notices leave every event lane, and a venue-type category
  // (bar, brewery, winery) needs strong evidence: the event's title, the
  // publisher's own iCal CATEGORIES, or a feed whose default category is that
  // venue type. A description word alone no longer sets one. Cached category
  // and set membership change.
  // v40: Frederick Community College rows are read as UTC (they showed five
  // hours late), an 11:59 PM or 12:59 AM placeholder end is no end, county
  // and campus rows take title-only categories, and standing-program
  // publishers rank as programs. Cached times, categories and order change.
  // v41: county and Mount Airy rows that named only a street address carry
  // their reviewed venue name, and library programs are free unless their
  // own text states a price. Cached venue names and free flags change.
  // v42: refresh the substituted published hours for two holiday sessions.
  ["unified-events-v42"],
  // Tagged "events" (isr-1) so the daily ingest crons can revalidateTag the
  // assembled /today + /events pages on demand the moment fresh rows land,
  // instead of fresh data waiting out the cache TTL + a cold-miss request.
  // Keep the lifetime one minute below the fifteen-minute warm cron. An exact
  // 900/900 match can miss its boundary because a cache timestamp is written
  // after the upstream fetch completes, silently stretching refreshes to 30m.
  // The previous five-minute lifetime expired twice between warm runs, so
  // ordinary Today regenerations repeatedly paid the full multi-feed assembly
  // and geocode pass in the foreground/background function invocation.
  { revalidate: 840, tags: ["events"] },
);

export async function assembleUnifiedEvents(now: Date): Promise<UnifiedEvents> {
  if (isPromotedDataBuild()) return assemblePromotedEvents(now);

  // The app always requests a current feed snapshot, while diagnostics may
  // deliberately assemble a historical/future instant. Preserve that explicit
  // behavior without fragmenting the hot user-facing cache by timestamp.
  const isCurrent = Math.abs(now.getTime() - Date.now()) <= 300_000;
  if (!isCurrent) return assembleRaw(now);

  const result = hydrateUnifiedEvents(await cachedAssemble());
  rememberServedEvents(result.publicEvents);
  return result;
}
