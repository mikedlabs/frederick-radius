import "server-only";

import { unstable_cache } from "next/cache";
import { decodeArchiveEnvelope, encodeArchiveEnvelope } from "./eventArchiveCacheCodec";

import { getSql } from "@/lib/db/client";
import { isPromotedDataBuild } from "@/lib/data-release-mode";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import { archivedEventFromSnapshot } from "@/lib/events/event-identity";
import { isPublicEvent } from "@/lib/events/classify";
import { FROSTY_FRIDAY, TENTH_WARD_CONCERT, type HolidayGuideStatus } from "@/data/thanksgiving-events";
import { activeEventNotices, applyEventNotices } from "@/lib/events/notices";
import { dedupeCrossSourceShows } from "@/lib/events/normalize";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import {
  allUpcoming,
  type EventWithMeta,
} from "@/lib/loaders/events";
import type {
  EventSourceHealth,
  UnifiedEvents,
} from "@/lib/loaders/unifiedEvents";
import { easternParts, easternWallToUtcISO } from "@/lib/tz";

type CancellablePromiseLike<T> = PromiseLike<T> & {
  cancel?: () => void;
};

type ArchiveCandidate = {
  canonical_slug: string;
  snapshot: unknown;
};

type ArchiveEnvelope = {
  candidates: unknown;
  archive_status: string | null;
  archive_finished_at: string | Date | null;
  archive_records_failed: number | string | null;
};

// 650ms lost the race on every cold start: a fresh Supavisor connection takes
// 300-800ms of TLS + auth before the query even runs, so the first request an
// instance served always fell back to the ~10 curated seeds while 900+ real
// events sat readable in the archive (events-outage diagnosis, 2026-08-18).
// Two seconds combined with the shared 5-minute archive cache gives cold pooled
// connections room to succeed while warm reads answer in milliseconds.
export const TODAY_EVENT_SNAPSHOT_TIMEOUT_MS = 2_000;
export const TODAY_EVENT_SNAPSHOT_MAX_AGE_MS = 5 * 60 * 60 * 1_000;
const TODAY_EVENT_HORIZON_DAYS = 9;
const TODAY_EVENT_SNAPSHOT_LIMIT = 1_000;
const WEEKEND_EVENT_SNAPSHOT_LIMIT = 250;
// Discovery can tolerate a slightly longer first read than Today's briefing.
// The archive query itself is fast, but a cold serverless connection can take
// more than 2 seconds to reach Supabase. Giving the connection 4 seconds
// prevents the Events board from collapsing to the small curated build
// fallback even while the archive and its heartbeat are healthy.
export const EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS = 4_000;
export const EVENT_BROWSE_HORIZON_DAYS = 90;
export const EVENT_BROWSE_SNAPSHOT_LIMIT = 1_500;
// Callers may deliberately allow a little more headroom for a cold pooled
// connection, but no public request can turn this bounded archive read into a
// long-running database wait.
const EVENT_ARCHIVE_MAX_TIMEOUT_MS = 5_000;
// The fixed name that stands in for the cached reader's source text in its key.
export const EVENT_ARCHIVE_CACHE_READER = "durable-event-archive-read";

type EventArchiveSnapshotOptions = {
  /** Select a calendar window without using that date to judge source freshness. */
  windowStart?: Date;
  /** Require a scheduled start at or after windowStart rather than overlapping the window. */
  startsInWindow?: boolean;
  horizonDays?: number;
  limit?: number;
  timeoutMs?: number;
  /** Share only successful raw archive reads; Today/Ask stay direct by default. */
  cache?: boolean;
};

export type EventArchivePublicReasonCode =
  | "event_archive_timeout"
  | "event_archive_unavailable"
  | "event_archive_status_unavailable"
  | "event_archive_refresh_failed"
  | "event_archive_stale"
  | "event_archive_validation";

export type EventArchivePublicIssue = {
  code: EventArchivePublicReasonCode;
  message: string;
};

export type EventArchiveSourceHealth = EventSourceHealth & {
  issues: EventArchivePublicIssue[];
};

export type EventArchiveSnapshot = Omit<UnifiedEvents, "sourceHealth"> & {
  sourceHealth: EventArchiveSourceHealth;
};

const EVENT_ARCHIVE_PUBLIC_MESSAGES: Record<
  EventArchivePublicReasonCode,
  string
> = {
  event_archive_timeout:
    "The event schedule is taking longer than expected to load.",
  event_archive_unavailable:
    "The event schedule is temporarily unavailable.",
  event_archive_status_unavailable:
    "The event schedule's freshness could not be confirmed.",
  event_archive_refresh_failed:
    "The latest event schedule refresh did not finish.",
  event_archive_stale:
    "The event schedule has not been refreshed recently.",
  event_archive_validation:
    "Some event records could not be verified.",
};

const EVENT_ARCHIVE_PUBLIC_CODES = new Set<EventArchivePublicReasonCode>(
  Object.keys(EVENT_ARCHIVE_PUBLIC_MESSAGES) as EventArchivePublicReasonCode[],
);

function issueForCode(
  code: EventArchivePublicReasonCode,
): EventArchivePublicIssue {
  return { code, message: EVENT_ARCHIVE_PUBLIC_MESSAGES[code] };
}

function eventArchiveSourceHealth(
  codes: readonly EventArchivePublicReasonCode[],
): EventArchiveSourceHealth {
  const uniqueCodes = [...new Set(codes)];
  const issues = uniqueCodes.map(issueForCode);
  return {
    degraded: issues.length > 0,
    unavailable: issues.map((issue) => issue.message),
    issues,
  };
}

/**
 * The public boundary never trusts diagnostic strings carried by a loader or
 * a test double. Only allowlisted reason codes survive, and their messages are
 * rebuilt here. A degraded payload with no valid code fails closed to one
 * generic, stable reason instead of echoing its `unavailable` strings.
 */
export function publicEventArchiveSourceHealth(
  value: unknown,
): EventArchiveSourceHealth {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return eventArchiveSourceHealth(["event_archive_unavailable"]);
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.degraded === false) return eventArchiveSourceHealth([]);
  if (candidate.degraded !== true) {
    return eventArchiveSourceHealth(["event_archive_unavailable"]);
  }

  const rawIssues = Array.isArray(candidate.issues) ? candidate.issues : [];
  const codes = rawIssues.flatMap((issue) => {
    if (!issue || typeof issue !== "object" || Array.isArray(issue)) return [];
    const code = (issue as Record<string, unknown>).code;
    return typeof code === "string" &&
      EVENT_ARCHIVE_PUBLIC_CODES.has(code as EventArchivePublicReasonCode)
      ? [code as EventArchivePublicReasonCode]
      : [];
  });
  return eventArchiveSourceHealth(
    codes.length > 0 ? codes : ["event_archive_unavailable"],
  );
}

function snapshotBounds(
  now: Date,
  horizonDays: number,
): { start: Date; end: Date } {
  const today = easternParts(now);
  const horizon = easternParts(
    new Date(
      Date.UTC(
        today.year,
        today.month - 1,
        today.day + horizonDays,
        12,
      ),
    ),
  );
  return {
    start: new Date(
      easternWallToUtcISO(today.year, today.month, today.day, 0, 0),
    ),
    end: new Date(
      easternWallToUtcISO(
        horizon.year,
        horizon.month,
        horizon.day,
        0,
        0,
      ),
    ),
  };
}

type DeadlineOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; code: "event_archive_timeout" }
  | {
      ok: false;
      code: "event_archive_unavailable";
      diagnostic: Record<string, unknown>;
    };

/**
 * Keep useful database diagnostics in server logs without making an arbitrary
 * Error.message part of a public response contract. Driver errors can include
 * SQL fragments, host details, or values supplied by a provider, so even a
 * bounded string is not safe to echo through Today, Events, or the map.
 */
function readFailureDiagnostic(error: unknown): Record<string, unknown> {
  const message = error instanceof Error ? error.message : String(error);
  const flattened = message
    .replace(/\s+/gu, " ")
    // URI user-info is the common way a postgres connection string reaches a
    // driver error. Preserve the scheme and host while removing credentials.
    .replace(
      /\b([a-z][a-z0-9+.-]*:\/\/)[^@\s/]+@/giu,
      "$1[redacted]@",
    )
    // Also cover key/value fragments emitted by SDKs and connection parsers.
    .replace(
      /\b(password|passwd|pwd|token|api[_-]?key|secret)\s*[:=]\s*[^\s,;]+/giu,
      "$1=[redacted]",
    )
    .trim();
  const record =
    error && typeof error === "object" && !Array.isArray(error)
      ? (error as Record<string, unknown>)
      : null;
  return {
    name: error instanceof Error ? error.name : typeof error,
    ...(typeof record?.code === "string" ? { code: record.code } : {}),
    message: flattened ? flattened.slice(0, 500) : "Read rejected",
  };
}

export function logEventArchiveFailure(
  context: string,
  error: unknown,
): void {
  console.error(`[events] ${context}.`, readFailureDiagnostic(error));
}

async function beforeDeadline<T>(
  pending: CancellablePromiseLike<T>,
  timeoutMs: number,
  { signal, cancelOnFailure = true }: { signal?: AbortSignal; cancelOnFailure?: boolean } = {},
): Promise<DeadlineOutcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const guarded = Promise.resolve(pending).then(
    (value) => ({ status: "ok" as const, value }),
    (error: unknown) => ({ status: "failed" as const, error }),
  );
  const stopped = new Promise<{ status: "timeout" }>((resolve) => {
    timer = setTimeout(
      () => resolve({ status: "timeout" }),
      Math.max(0, timeoutMs),
    );
    if (signal) {
      onAbort = () => resolve({ status: "timeout" });
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  try {
    const result = await Promise.race([guarded, stopped]);
    if (result.status !== "ok") {
      try {
        if (result.status === "timeout" || cancelOnFailure) pending.cancel?.();
      } catch {
        // Cancellation is best-effort; the guarded promise consumes a late rejection.
      }
      return {
        ok: false,
        ...(result.status === "timeout"
          ? { code: "event_archive_timeout" as const }
          : {
              code: "event_archive_unavailable" as const,
              diagnostic: readFailureDiagnostic(result.error),
            }),
      };
    }
    return { ok: true, value: result.value };
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}

function curatedFallback(
  now: Date,
  code: EventArchivePublicReasonCode,
): EventArchiveSnapshot {
  const unified = applyEventNotices(allUpcoming(now), now);
  return {
    unified,
    publicEvents: unified.filter(isPublicEvent),
    sourceHealth: eventArchiveSourceHealth([code]),
  };
}

function candidateRows(value: unknown): ArchiveCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const row = entry as Record<string, unknown>;
    return typeof row.canonical_slug === "string"
      ? [{ canonical_slug: row.canonical_slug, snapshot: row.snapshot }]
      : [];
  });
}

const VENUE_NAME_PREFIX_TO_SLUG: ReadonlyArray<readonly [RegExp, string]> = [
  [/^middletown\s+(?:public|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "middletown-public-library-middletown"],
  [/^walkersville\s+(?:public|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "walkersville-public-library-walkersville"],
  [/^brunswick\s+(?:public|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "brunswick-branch-library-brunswick"],
  [/^emmitsburg\s+(?:public|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "emmitsburg-branch-library-emmitsburg"],
  [/^myersville\s+(?:public|community|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "myersville-community-library-myersville"],
  [/^thurmont\s+(?:public|regional|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "thurmont-regional-library-thurmont"],
  [/^urbana\s+(?:public|regional|branch)\s+library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "urbana-regional-library-new-market"],
  [/^c\.?\s*burr\s+artz\s+(?:public\s+)?library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "c-burr-artz-public-library-frederick"],
  [/^(?:edward\s+f\.?\s*fry\s+memorial|point\s+of\s+rocks)\s+.*library(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "edward-f-fry-memorial-library-at-point-of-rocks-brunswick"],
  [/^knott\s+arena(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "knott-athletic-recreation-convocation-complex-emmitsburg"],
  [/^(?:knott\s+)?arcc(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "knott-athletic-recreation-convocation-complex-emmitsburg"],
  [/^(?:patriot\s+dining\s+hall|phillips\s+library|john\s+paul\s+plaza)(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "mount-st-marys-university-emmitsburg"],
  [/(?:^|(?:\bat\s+|@\s*))maryland\s+ensemble\s+theatre(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "maryland-ensemble-theatre"],
];

const MOUNT_ST_MARYS_VENUE_TO_SLUG: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:knott\s+)?arcc(?:'s)?(?![\p{L}\p{N}\p{M}'’\p{Pd}])|\bgroup\s+exercise\s+studio(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "knott-athletic-recreation-convocation-complex-emmitsburg"],
  [/\b16[36]30\s+grotto\s+rd(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "national-shrine-grotto-of-our-lady-of-lourdes-emmitsburg"],
  [/\b(?:patriot\s+(?:dining\s+)?hall|phillips\s+library|john\s+paul\s+plaza|mcgowan(?:\s+\d+)?|makers\s+house|(?:the\s+)?pac|coad(?:\s+\d+)?|ac\s+room\s+\d+|donovan\s+room|campus\s+ministry|frassati\s+room|ic\s+chapel|kane\s+chapel|mount\s+cafe)(?![\p{L}\p{N}\p{M}'’\p{Pd}])/iu, "mount-st-marys-university-emmitsburg"],
];

function resolveVenuePlaceSlugByName(
  venueName: string | undefined,
  source?: string,
): string | undefined {
  const clean = venueName?.trim();
  if (!clean) return undefined;
  const primary = clean.split(",")[0]?.trim() ?? clean;
  for (const [pattern, slug] of VENUE_NAME_PREFIX_TO_SLUG) {
    if (pattern.test(primary) || pattern.test(clean)) return slug;
  }
  if (source === "mount-st-marys") {
    for (const [pattern, slug] of MOUNT_ST_MARYS_VENUE_TO_SLUG) {
      if (pattern.test(primary) || pattern.test(clean)) return slug;
    }
  }
  return undefined;
}

function formatPlaceStreetAddress(place: {
  address?: string;
  city?: string;
  state?: string;
  postal_code?: string;
}): string | undefined {
  const street = place.address?.trim();
  if (!street) return undefined;
  if (/\bMD\b/i.test(street) || (place.postal_code && street.includes(place.postal_code))) {
    return street;
  }
  const cityStateZip = [place.city, place.state, place.postal_code].filter(Boolean).join(" ");
  return cityStateZip ? `${street}, ${cityStateZip}` : street;
}

function hydrateArchiveEvent(
  event: EventWithMeta,
  now: Date,
): EventWithMeta {
  const storedPlace = event.venue_place_slug
    ? clientPlaceBySlug(event.venue_place_slug, now)
    : undefined;
  const matchedSlug = storedPlace
    ? event.venue_place_slug
    : resolveVenuePlaceSlugByName(event.venue_name, event.source);
  if (!matchedSlug) return event;
  const place = storedPlace ?? clientPlaceBySlug(matchedSlug, now);
  if (!place) return event;
  const needsAddress = !event.address?.trim();
  const needsSlug = event.venue_place_slug !== matchedSlug;
  if (!needsAddress && !needsSlug) return event;
  const address = needsAddress ? formatPlaceStreetAddress(place) : event.address;
  return {
    ...event,
    ...(needsSlug ? { venue_place_slug: matchedSlug } : {}),
    ...(address ? { address } : {}),
  };
}

export function hydrateTodayEventSnapshot(
  envelope: ArchiveEnvelope,
  now: Date,
): EventArchiveSnapshot {
  const curated = allUpcoming(now);
  const bySlug = new Map<string, EventWithMeta>(
    curated.map((event) => [event.slug, event]),
  );
  let invalidSnapshots = 0;
  for (const row of candidateRows(envelope.candidates)) {
    const event = archivedEventFromSnapshot(
      row.snapshot,
      row.canonical_slug,
    );
    if (!event) {
      invalidSnapshots += 1;
      continue;
    }
    // Suppress archived DFP Vibemap 1 AM-4:59 AM Eastern timezone-corrupted rows.
    if (event.source === "dfp" && !event.is_all_day) {
      const startHour = easternParts(new Date(event.starts_at)).hour;
      if (startHour >= 1 && startHour <= 4) continue;
    }
    // Backfill missing street address (and room-suffixed county venue slugs)
    // from the matched place record.
    const hydrated = hydrateArchiveEvent(event, now);
    if (!bySlug.has(hydrated.slug)) bySlug.set(hydrated.slug, hydrated);
  }

  const finishedAt = envelope.archive_finished_at
    ? new Date(envelope.archive_finished_at).getTime()
    : Number.NaN;
  const issues: EventArchivePublicReasonCode[] = [];
  // The old gate rejected the archive whenever the last run was not "ok" or
  // ANY record failed — but the collector aggregates ~28 upstream sources and
  // marks itself "partial" if one of them hiccuped, which is the steady
  // state: 830 consecutive runs, never once "ok". So a fresh archive holding
  // 900+ real events was flagged unusable over 1 failed record, and readers
  // treated ten curated seeds as the better answer. The reader's question is
  // narrower than the collector's: was the archive WRITTEN successfully, and
  // recently? Collection gaps are upstream news, already carried per-source
  // by feed health; the rows that made it into the archive are real either
  // way (events-outage diagnosis, 2026-08-18).
  // These two are NOT the same failure and must never share a label again.
  //
  // `archive_status` comes from `ingest_runs`, which the reader must be able to
  // SELECT. When that read is denied — RLS on with no policy, a role without a
  // grant — Postgres returns zero rows rather than an error, so the status
  // arrives as null and the collector looks guilty. It is not: it can be
  // writing perfectly while the reader is locked out. Reporting that as "last
  // run failed" sent the 2026-08-18 events-outage diagnosis at the collector
  // and produced a PR (#1576) that fixed real defects and could not have fixed
  // this one, because the reader never receives rows no matter how patient or
  // tolerant it is. Issue #1581 found the actual cause a day later.
  //
  // A null status means the archive's own ledger was unreadable. Say that.
  if (envelope.archive_status == null) {
    issues.push("event_archive_status_unavailable");
  } else if (envelope.archive_status === "error") {
    issues.push("event_archive_refresh_failed");
  } else if (
    !Number.isFinite(finishedAt) ||
    now.getTime() - finishedAt > TODAY_EVENT_SNAPSHOT_MAX_AGE_MS ||
    now.getTime() < finishedAt - 5 * 60_000
  ) {
    issues.push("event_archive_stale");
  }
  if (invalidSnapshots > 0) issues.push("event_archive_validation");

  const unified = applyEventNotices(
    dedupeCrossSourceShows([...bySlug.values()]).sort(
      (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
    ),
    now,
  );
  return {
    unified,
    publicEvents: unified.filter(isPublicEvent),
    sourceHealth: eventArchiveSourceHealth(issues),
  };
}

/**
 * Bounded, durable event read for the Today briefing.
 *
 * The two-hour archive job owns the expensive live-feed fan-out. A visitor
 * reads that last-known-good snapshot through one cancellable database query;
 * a missing, slow, partial, or stale archive keeps curated rows and exposes an
 * honest degraded signal. This deliberately never calls a live provider.
 */
export async function loadTodayEventSnapshot(
  now = new Date(),
): Promise<EventArchiveSnapshot> {
  return loadEventArchiveSnapshot(now, {
    horizonDays: TODAY_EVENT_HORIZON_DAYS,
    limit: TODAY_EVENT_SNAPSHOT_LIMIT,
    timeoutMs: TODAY_EVENT_SNAPSHOT_TIMEOUT_MS,
    cache: true,
  });
}

type HolidayArchiveStatus = {
  url: string;
  withdrawn: boolean | null;
  recent: boolean | null;
  slugs: string[] | null;
};

/**
 * Read both editorial occurrences independently of the board's scheduled-only,
 * Friday-evening window. Keep withdrawn rows, old aliases and owner notices.
 * The evergreen festival URL is scoped to this season.
 */
export async function loadHolidayGuideStatus(now: Date): Promise<HolidayGuideStatus> {
  const at = now.getTime();
  if (at < Date.parse("2026-11-23T05:00:00Z") || at >= Date.parse(TENTH_WARD_CONCERT.endsAt)) return {};
  const picks = [FROSTY_FRIDAY, TENTH_WARD_CONCERT];
  let rows: HolidayArchiveStatus[] = [];
  try {
    const sql = isPromotedDataBuild() ? null : getSql();
    if (sql) {
      const pending = sql<HolidayArchiveStatus[]>`
        with picks (slug, url, syndicated, starts_at) as (values
          (${FROSTY_FRIDAY.slug}::text, ${FROSTY_FRIDAY.url}::text, null::text, ${FROSTY_FRIDAY.startsAt}::timestamptz),
          (${TENTH_WARD_CONCERT.slug}::text, ${TENTH_WARD_CONCERT.url}::text, ${TENTH_WARD_CONCERT.syndicatedUrl}::text, ${TENTH_WARD_CONCERT.startsAt}::timestamptz)
        )
        select p.url, array_agg(distinct c.canonical_slug) filter (where c.id is not null) as slugs,
          bool_or(c.event_status in ('cancelled','postponed') or t.reason = 'cancelled'
            or (t.canonical_event_id is null and c.starts_at <> p.starts_at)) as withdrawn,
          bool_or(c.event_status = 'scheduled' and t.canonical_event_id is null and c.starts_at = p.starts_at
            and c.last_seen_at between ${new Date(at - TODAY_EVENT_SNAPSHOT_MAX_AGE_MS).toISOString()}::timestamptz
            and ${now.toISOString()}::timestamptz) as recent
        from picks p
        left join public.event_slug_aliases a on a.slug = p.slug
        left join public.event_canonical_records c on c.id = a.canonical_event_id or c.canonical_slug = p.slug
          or (c.source_url in (p.url, p.syndicated)
              and c.starts_at >= '2026-11-01'::date and c.starts_at < '2026-12-01'::date)
          or (p.slug = ${FROSTY_FRIDAY.slug} and c.starts_at = p.starts_at
              and c.snapshot->>'source' in ('dfp', 'visit-frederick')
              and lower(trim(c.snapshot->>'title')) = ${FROSTY_FRIDAY.title.toLowerCase()})
        left join public.event_tombstones t on t.canonical_event_id = c.id
        group by p.url
      `;
      const result = await beforeDeadline(pending, TODAY_EVENT_SNAPSHOT_TIMEOUT_MS);
      if (result.ok) rows = result.value;
    }
  } catch {
    // Direct organizer links and dated editorial evidence remain usable.
  }

  const notices = activeEventNotices(now).filter((notice) => notice.status !== "advisory");
  const status: HolidayGuideStatus = {};
  for (const pick of picks) {
    const row = rows.find((item) => item.url === pick.url);
    const notice = notices.some((item) => item.slug === pick.slug || row?.slugs?.includes(item.slug)
      || item.source_url === pick.url
      || (pick.url === TENTH_WARD_CONCERT.url && item.source_url === TENTH_WARD_CONCERT.syndicatedUrl));
    status[pick.url] = notice || row?.withdrawn ? "withdrawn" : row?.recent ? "scheduled" : "unconfirmed";
  }
  return status;
}

/** The weekend guide features scheduled occurrences beginning Friday evening through Sunday. */
export function loadWeekendEventSnapshot(now = new Date()): Promise<EventArchiveSnapshot> {
  const { weekendStart } = buildHorizonBounds(now);
  return loadEventArchiveSnapshot(now, {
    windowStart: new Date(weekendStart),
    horizonDays: 3,
    startsInWindow: true,
    limit: WEEKEND_EVENT_SNAPSHOT_LIMIT,
    cache: true,
  });
}

/**
 * Bounded durable read for discovery surfaces that need a wider horizon.
 *
 * A visitor reads the archive written by the background source worker. This
 * function never contacts a publisher, geocoder, or ticketing provider. The
 * limits are clamped so a malformed caller cannot turn one page view into an
 * unbounded database response.
 */
class ArchiveSnapshotReadError extends Error {
  constructor(readonly code: EventArchivePublicReasonCode) {
    super(code);
    this.name = "ArchiveSnapshotReadError";
  }
}

/** Validate transport shape without hydrating date-relative event decisions. */
function isArchiveEnvelope(value: unknown): value is ArchiveEnvelope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const envelope = value as Partial<ArchiveEnvelope>;
  return Array.isArray(envelope.candidates) && envelope.candidates.every((row) =>
    row && typeof row === "object" && !Array.isArray(row) &&
    typeof row.canonical_slug === "string" && row.canonical_slug.length > 0 &&
    // The transport owns row shape; hydration owns individual record validity.
    // A bad snapshot must not withhold verified events beside it.
    Object.hasOwn(row, "snapshot")) &&
    (typeof envelope.archive_status === "string" || envelope.archive_status === null) &&
    (typeof envelope.archive_finished_at === "string" || envelope.archive_finished_at instanceof Date || envelope.archive_finished_at === null) &&
    (typeof envelope.archive_records_failed === "number" || typeof envelope.archive_records_failed === "string" || envelope.archive_records_failed === null);
}

function boundedInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(Number.isFinite(value) ? value! : fallback)));
}

type ArchiveReadFlight = {
  pending: Promise<ArchiveEnvelope>;
  controller: AbortController;
  readers: number;
  settled: boolean;
};
const archiveReadFlights = new Map<string, ArchiveReadFlight>();

type ArchiveWindow = { start: Date; end: Date; startsInWindow: boolean };

/**
 * Next coalesces revalidation inside one request, not between requests. A
 * stale-entry burst otherwise queues identical reads on our max:1 pool and
 * spends the read budget waiting behind itself. Share only in-flight SQL,
 * never a fallback or a hydrated result. Each waiter retains its own deadline;
 * abort SQL only when its last waiter leaves or its database budget expires.
 */
async function shareArchiveRead(
  window: ArchiveWindow, limit: number, timeoutMs: number,
  remainingMs: number, signal: AbortSignal,
): Promise<ArchiveEnvelope> {
  const { start, end, startsInWindow } = window;
  const key = JSON.stringify([start.toISOString(), end.toISOString(), startsInWindow, limit, timeoutMs]);
  let flight = archiveReadFlights.get(key);
  if (!flight) {
    const controller = new AbortController();
    flight = {
      pending: readArchiveEnvelope(window, limit, timeoutMs, controller.signal),
      controller, readers: 0, settled: false,
    };
    archiveReadFlights.set(key, flight);
    const current = flight;
    const settled = () => {
      current.settled = true;
      if (archiveReadFlights.get(key) === current) archiveReadFlights.delete(key);
    };
    void current.pending.then(settled, settled);
  }
  flight.readers += 1;
  try {
    // Preserve the shared operation's typed rejection through the waiter's
    // separate deadline instead of turning an archive timeout into unavailable.
    const result = await beforeDeadline(flight.pending.then(
      value => ({ ok: true as const, value }),
      error => ({ ok: false as const, error }),
    ), remainingMs, { signal });
    if (!result.ok) throw new ArchiveSnapshotReadError(result.code);
    if (!result.value.ok) throw result.value.error;
    return result.value.value;
  } finally {
    flight.readers -= 1;
    if (flight.readers === 0 && !flight.settled) {
      if (archiveReadFlights.get(key) === flight) archiveReadFlights.delete(key);
      flight.controller.abort();
    }
  }
}

async function readArchiveEnvelope(window: ArchiveWindow, limit: number, timeoutMs: number, signal?: AbortSignal): Promise<ArchiveEnvelope> {
  // A cache transport may resolve after its caller has already timed out.
  if (signal?.aborted) throw new ArchiveSnapshotReadError("event_archive_timeout");
  // Storage/build state can change between the caller guard and a cache miss.
  if (isPromotedDataBuild()) throw new ArchiveSnapshotReadError("event_archive_unavailable");
  const sql = getSql();
  if (!sql) throw new ArchiveSnapshotReadError("event_archive_unavailable");
  const { start, end, startsInWindow } = window;
  // Bounds cross the wire as ISO text with an explicit cast, never as Date
  // objects.
  //
  // Production answered every archive read with:
  //
  //   The "string" argument must be of type string or an instance of Buffer
  //   or ArrayBuffer. Received an instance of Date
  //
  // That is the driver failing to serialise the parameter, not Postgres
  // refusing the query, and it is why /today and /events served the compiled
  // curated seeds instead of a full archive from 2026-08-19 onward.
  //
  // It never reproduced locally or in CI because those use a direct
  // connection, where postgres-js can infer the parameter type and apply its
  // Date serialiser. Production connects through the Supavisor pooler, where
  // db/client.ts sets `prepare: false` (it must), the inference round trip
  // does not happen, and the raw Date reaches the string writer.
  //
  // ISO text plus `::timestamptz` is correct under either mode, and it is
  // what the WRITE path in event-identity.ts has always done - which is
  // exactly why the collector kept working while every reader failed.
  const pending = sql<ArchiveEnvelope[]>`
    with latest_archive as (
      select status,
             coalesce(ended_at, started_at) as finished_at,
             records_failed
      from public.ingest_runs
      where source_slug = 'event-archive'
      order by started_at desc
      limit 1
    ),
    candidates as (
      select canonical.id,
             canonical.canonical_slug,
             canonical.snapshot,
             canonical.starts_at
      from public.event_canonical_records as canonical
      left join public.event_tombstones as tombstone
        on tombstone.canonical_event_id = canonical.id
      where canonical.event_status = 'scheduled'
        and tombstone.canonical_event_id is null
        and canonical.starts_at < ${end.toISOString()}::timestamptz
        and canonical.starts_at >= ${startsInWindow ? start.toISOString() : "-infinity"}::timestamptz
        and coalesce(canonical.ends_at, canonical.starts_at) >= ${start.toISOString()}::timestamptz
      order by canonical.starts_at asc, canonical.id
      limit ${limit}
    )
    select coalesce(
             (
               select jsonb_agg(
                 jsonb_build_object(
                   'canonical_slug', canonical_slug,
                   'snapshot', snapshot
                 )
                 order by starts_at, id
               )
               from candidates
             ),
             '[]'::jsonb
           ) as candidates,
           latest_archive.status as archive_status,
           latest_archive.finished_at as archive_finished_at,
           latest_archive.records_failed as archive_records_failed
    from (values (1)) as anchor(value)
    left join latest_archive on true
  `;
  const outcome = await beforeDeadline(pending, timeoutMs, { signal });
  if (!outcome.ok) {
    if ("diagnostic" in outcome) console.error("[events] Archive read rejected.", outcome.diagnostic);
    throw new ArchiveSnapshotReadError(outcome.code);
  }
  const envelope = outcome.value?.[0];
  // The anchored SQL always returns one row, even for a truly empty archive.
  if (!envelope) throw new ArchiveSnapshotReadError("event_archive_unavailable");
  if (!isArchiveEnvelope(envelope)) throw new ArchiveSnapshotReadError("event_archive_unavailable");
  return envelope;
}

export async function loadEventArchiveSnapshot(
  now = new Date(),
  options: EventArchiveSnapshotOptions = {},
): Promise<EventArchiveSnapshot> {
  const horizonDays = boundedInteger(options.horizonDays, EVENT_BROWSE_HORIZON_DAYS, 1, 120);
  const limit = boundedInteger(options.limit, EVENT_BROWSE_SNAPSHOT_LIMIT, 1, 2_000);
  const timeoutMs = boundedInteger(options.timeoutMs, EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS, 100, EVENT_ARCHIVE_MAX_TIMEOUT_MS);
  // Never teach a shared cache that a promoted/no-storage build has no events.
  if (isPromotedDataBuild() || !getSql()) return curatedFallback(now, "event_archive_unavailable");
  const windowStart = options.windowStart && Number.isFinite(options.windowStart.getTime())
    ? options.windowStart : now;
  const calendar = snapshotBounds(windowStart, horizonDays);
  const startsInWindow = options.startsInWindow === true;
  const start = startsInWindow ? windowStart : calendar.start;
  const end = calendar.end;
  const window = { start, end, startsInWindow };
  if (!options.cache) {
    try {
      return hydrateTodayEventSnapshot(await readArchiveEnvelope(window, limit, timeoutMs), now);
    } catch (error) {
      return curatedFallback(now, error instanceof ArchiveSnapshotReadError ? error.code : "event_archive_unavailable");
    }
  }

  const controller = new AbortController();
  const deadlineAt = performance.now() + timeoutMs;
  // Next must have time to retain/decode a prior entry after a failed refresh.
  // This shortens SQL's budget; it never extends the public caller's deadline.
  const settleReserveMs = Math.min(50, Math.floor(timeoutMs / 4));
  let freshUncachedEnvelope: ArchiveEnvelope | null = null;
  const pipeline = (async (): Promise<EventArchiveSnapshot> => {
    try {
      const readEnvelope = async () => {
        const remainingMs = Math.floor(deadlineAt - performance.now() - settleReserveMs);
        if (controller.signal.aborted || remainingMs <= 0) {
          throw new ArchiveSnapshotReadError("event_archive_timeout");
        }
        const envelope = await shareArchiveRead(window, limit, timeoutMs, remainingMs, controller.signal);
        try {
          return await encodeArchiveEnvelope(envelope);
        } catch (error) {
          // An over-budget successful read is still useful to this caller. Reject
          // inside the cache so it cannot replace the last good persisted value.
          freshUncachedEnvelope = envelope;
          throw error;
        }
      };
      // Next starts the cache key with this callback's source text. Minified,
      // that text differs between the page bundle and the route-handler bundle
      // and can change with a release. The warm job and /api/events/browse
      // therefore filled one entry while every page read another. A fixed text
      // leaves the key parts below as the whole identity, so all readers share
      // one entry. Change "-v1" whenever the stored envelope changes shape.
      readEnvelope.toString = () => EVENT_ARCHIVE_CACHE_READER;
      const cachedRead = unstable_cache(readEnvelope, [
        "durable-event-archive-envelope-gzip-v1",
        start.toISOString(), end.toISOString(), String(limit), String(timeoutMs),
        ...(startsInWindow ? ["starts-in-window"] : []),
      ], { revalidate: 300, tags: ["events", "durable-event-archive"] });
      let encoded: Awaited<ReturnType<typeof cachedRead>>;
      try {
        encoded = await cachedRead();
      } catch (cacheError) {
        if (
          cacheError instanceof Error &&
          cacheError.message.includes("incrementalCache missing")
        ) {
          return hydrateTodayEventSnapshot(
            await readArchiveEnvelope(window, limit, timeoutMs, controller.signal),
            now,
          );
        }
        throw cacheError;
      }
      if (freshUncachedEnvelope) return hydrateTodayEventSnapshot(freshUncachedEnvelope, now);
      const envelope = await decodeArchiveEnvelope(encoded);
      if (!isArchiveEnvelope(envelope)) throw new ArchiveSnapshotReadError("event_archive_unavailable");
      // Never cache the clock-dependent hydrated result or advance source dates.
      return hydrateTodayEventSnapshot(envelope, now);
    } catch (error) {
      if (freshUncachedEnvelope) return hydrateTodayEventSnapshot(freshUncachedEnvelope, now);
      return curatedFallback(now, error instanceof ArchiveSnapshotReadError ? error.code : "event_archive_unavailable");
    }
  })();
  const outcome = await beforeDeadline(Object.assign(pipeline, {
    cancel: () => controller.abort(),
  }), Math.max(0, Math.floor(deadlineAt - performance.now())), { cancelOnFailure: false });
  // Success must not abort Next's legitimate background stale revalidation.
  return outcome.ok ? outcome.value : curatedFallback(now, outcome.code);
}
