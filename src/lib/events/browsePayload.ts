import type { EventWithMeta } from "@/lib/loaders/events";
import {
  groupByHorizon,
  horizonOf,
  type Horizon,
  type HorizonBounds,
} from "@/lib/eventHorizon";
import { countByIntent, type IntentId } from "@/lib/events/intents";
import { isUtilityEvent } from "@/lib/event-kind";
import { easternDayKey } from "@/lib/tz";
import { groupShowtimes, hasShowtimes } from "./showtimes";
import { rankRecommendations } from "@/lib/events/lead-rank";

/** Number of immediately useful cards sent for each human time horizon. */
export const INITIAL_EVENTS_PER_HORIZON = 6;
const INITIAL_UTILITY_EVENTS = 12;

export type EventBrowseSummary = {
  /** Raw occurrence count for preview completeness, filters and maps. */
  totalCount: number;
  /** Grouped cards before Recommended folds recurring series. */
  horizonCounts: Record<Horizon, number>;
  utilityCount: number;
  intentCounts: Record<IntentId, number>;
  dayCounts: Record<string, number>;
};

/**
 * Keep only fields used by the events board before data crosses the RSC or
 * JSON boundary. Event detail pages load their own complete record.
 *
 * This intentionally returns EventWithMeta for compatibility with the shared
 * cards and predicates. Long-form and detail-only fields are omitted. Direct
 * attendance URLs and the address remain because shared attendance inference
 * must reach the same answer before and after this projection.
 */
/**
 * Trim a browse-card description cleanly at a word boundary with an ellipsis
 * instead of slicing mid-word. Falls back to an exact-length cut + ellipsis
 * when there is no whitespace in the trailing window.
 */
export function clampBrowseDescription(raw: string, maxLen = 160): string {
  const clean = (raw ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const head = clean.slice(0, maxLen - 1);
  const lastSpace = head.lastIndexOf(" ");
  if (lastSpace >= Math.floor(maxLen * 0.65)) {
    const trimmed = head.slice(0, lastSpace).replace(/[\s,;:\-\u2013\u2014]+$/, "");
    if (trimmed.length > 0) return `${trimmed}…`;
  }
  return `${head}…`;
}

/**
 * Normalize any parseable event timestamp (PostgreSQL space-separated UTC,
 * local offset, or ISO-8601) into canonical UTC ISO-8601 (`...Z`) so browse
 * responses and client identities never mix timestamp formats.
 */
export function canonicalEventIso(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  let normalizedInput = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}${/[zZ]$|[+-]\d{2}(?::?\d{2})?$/.test(trimmed) ? "" : "Z"}`
    : trimmed;
  if (/[+-]\d{2}$/.test(normalizedInput)) {
    normalizedInput += ":00";
  }
  const parsed = Date.parse(normalizedInput);
  if (!Number.isFinite(parsed)) return raw;
  return new Date(parsed).toISOString();
}

export function slimEventForBrowse(e: EventWithMeta): EventWithMeta {
  const startsAt = canonicalEventIso(e.starts_at) ?? e.starts_at;
  const endsAt = canonicalEventIso(e.ends_at);
  return {
    slug: e.slug,
    title: e.title,
    ...(typeof e.presenter === "string" && e.presenter.trim() ? { presenter: e.presenter } : {}),
    description: clampBrowseDescription(e.description, 160),
    starts_at: startsAt,
    ...(endsAt !== undefined ? { ends_at: endsAt } : {}),
    is_all_day: e.is_all_day,
    is_recurring: e.is_recurring,
    recurrence_text: e.recurrence_text,
    venue_place_slug: e.venue_place_slug,
    venue_name: e.venue_name,
    address: e.address,
    geom: e.geom,
    municipality: e.municipality,
    category: e.category,
    audience: e.audience,
    is_free: e.is_free,
    price_text: e.price_text,
    attendance_mode: e.attendance_mode,
    online_url: e.online_url,
    rsvp_url: e.rsvp_url,
    ticket_url: e.ticket_url,
    ...(e.ticket_status ? { ticket_status: e.ticket_status } : {}),
    source_url: e.source_url,
    source: e.source,
    ...(e.source === "venue-extract" && e.organizer ? { organizer: e.organizer } : {}),
    confidence: e.confidence,
    last_verified_at: e.last_verified_at,
    is_verified: e.is_verified,
    hero_image: e.hero_image,
    ...(e.published_time ? { published_time: e.published_time } : {}),
    ...(e.hero_image_record ? { hero_image_record: e.hero_image_record } : {}),
    hero_image_attribution: e.hero_image_attribution,
    status: e.status,
    geo_confidence: e.geo_confidence,
    distance_m: e.distance_m,
    category_name: e.category_name,
    municipality_name: e.municipality_name,
  } as EventWithMeta;
}

/**
 * Collapse an explicitly recurring series to its next useful occurrence on
 * the whole board. Unmarked repetitions remain distinct nearby and collapse
 * only in the long-tail `later` horizon, preserving exact near-term dates.
 */
export function collapseLaterSeries(
  events: EventWithMeta[],
  bounds: HorizonBounds,
): EventWithMeta[] {
  const out: EventWithMeta[] = [];
  const representatives = new Map<string, EventWithMeta>();
  const counts = new Map<string, number>();
  const sorted = [...events].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );

  for (const event of sorted) {
    const horizon = horizonOf(event, bounds);
    // Do not serialize already-ended rows merely for the client to discard.
    if (!horizon) continue;
    // A full house for one performance says nothing about the rest of the run.
    if (hasShowtimes(event) || event.ticket_status === "sold_out" || (horizon !== "later" && !event.is_recurring)) {
      out.push(event);
      continue;
    }
    const key = seriesKey(event);
    if (!representatives.has(key)) {
      representatives.set(key, event);
      counts.set(key, 1);
      out.push(event);
    } else {
      counts.set(key, (counts.get(key) ?? 1) + 1);
    }
  }

  return out.map((event) => {
    const key = seriesKey(event);
    const count = counts.get(key) ?? 1;
    if (count <= 1 || representatives.get(key) !== event) return event;
    return {
      ...event,
      is_recurring: true,
      recurrence_text: recurrenceContext(event.recurrence_text, count),
    };
  });
}

function normalizedSeriesPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Publishers often append the weekly act after a pipe or middle dot. Those
 * changing act names must not turn one recurring series into twenty cards.
 * This stem is used only when the source explicitly marks the rows recurring.
 */
function recurringTitleStem(title: string): string {
  const [candidate] = title.split(/\s+(?:\||·)\s+/u);
  return candidate
    .replace(/:\s*(?:opening night|season finale)$/i, "")
    .trim();
}

function seriesKey(
  event: Pick<
    EventWithMeta,
    "title" | "venue_name" | "municipality" | "is_recurring" | "recurrence_text"
  >,
): string {
  const title = event.is_recurring
    ? recurringTitleStem(event.title)
    : event.title;
  return [
    normalizedSeriesPart(title),
    normalizedSeriesPart(event.venue_name),
    normalizedSeriesPart(event.municipality),
    event.is_recurring ? normalizedSeriesPart(event.recurrence_text ?? "") : "",
  ].join("@@");
}

function recurrenceContext(current: string | undefined, count: number): string {
  const text = current?.trim();
  const countText = `${count} upcoming dates`;
  if (!text) return countText;
  if (/\b(?:upcoming\s+dates?|runs?\s+most\s+days)\b/i.test(text)) return text;
  return `${text} · ${countText}`;
}

/**
 * Complete, compact occurrence collection used by the deferred API and every
 * date-aware view. Keep each dated occurrence here: collapsing at this layer
 * made later dates disappear from the Calendar and day filters. The default
 * editorial list applies `collapseLaterSeries` only when it chooses rows to
 * render.
 */
export function prepareEventsForBrowse(
  events: EventWithMeta[],
  bounds: HorizonBounds,
): EventWithMeta[] {
  return events
    .map(slimEventForBrowse)
    .filter((event) => horizonOf(event, bounds) !== null);
}

/**
 * Select the useful first paint for the discovery-first Recommended order:
 * six strong candidates from each non-empty time horizon, plus a small utility
 * preview. The returned collection stays in source order; the client applies
 * the selected ordering inside each horizon.
 */
export function initialEventsForBrowse(
  events: EventWithMeta[],
  bounds: HorizonBounds,
  perHorizon = INITIAL_EVENTS_PER_HORIZON,
  /** Owner-featured slugs (lib/events/featured) — the caller passes the
   *  clock-resolved set so this module stays clock-free. */
  featured?: ReadonlySet<string>,
  highlights: readonly EventWithMeta[] = [],
): EventWithMeta[] {
  // The first paint is the default editorial list, so repeated series can be
  // represented by their next occurrence here. The complete occurrence corpus
  // remains behind /api/events/browse for Calendar, day filters, alternate
  // sorts, and maps.
  const cards = groupShowtimes(events, bounds.now);
  const displayEvents = collapseLaterSeries(cards, bounds);
  const crowd = displayEvents.filter((event) => !isUtilityEvent(event));
  const utility = displayEvents.filter(isUtilityEvent).slice(0, INITIAL_UTILITY_EVENTS);
  const selected = new Map<string, EventWithMeta>();
  const cardFeatures = new Set(featured);
  if (featured?.size) {
    for (const card of cards) {
      if (card.showtimes?.some(time => featured.has(time.slug))) cardFeatures.add(card.slug);
    }
  }

  for (const group of groupByHorizon(crowd, bounds)) {
    const ranked = rankRecommendations(group.events, { featured: cardFeatures, limit: perHorizon });
    for (const event of ranked.slice(0, perHorizon)) {
      selected.set(eventIdentity(event), event);
    }
  }
  for (const event of utility) selected.set(eventIdentity(event), event);

  // A later dated occurrence can win a highlight when its series is folded
  // or its horizon has filled its quota. Emit selections in input order,
  // retaining folded representatives and only taking highlights in this set.
  const highlightIds = new Set(highlights.map(eventIdentity));
  // A later performance can win a highlight even if the earlier one was
  // outside the window. Ship each sibling as its original slim row so a
  // date, time or price filter can regroup only the matching performances.
  for (const card of cards) {
    if (!card.showtimes) continue;
    const ids = card.showtimes.map(eventIdentity);
    if (!ids.some(id => selected.has(id) || highlightIds.has(id))) continue;
    selected.delete(eventIdentity(card));
    for (const id of ids) highlightIds.add(id);
  }
  const preview: EventWithMeta[] = [];
  for (const event of events) {
    const identity = eventIdentity(event);
    const representative = selected.get(identity);
    if (!representative && !highlightIds.has(identity)) continue;
    preview.push(representative ?? event);
    selected.delete(identity);
    highlightIds.delete(identity);
  }
  return preview;
}

export function summarizeEventsForBrowse(
  events: EventWithMeta[],
  bounds: HorizonBounds,
): EventBrowseSummary {
  const crowd = events.filter((event) => !isUtilityEvent(event));
  const horizonCounts: Record<Horizon, number> = {
    live: 0,
    today: 0,
    weekend: 0,
    week: 0,
    later: 0,
  };
  for (const group of groupByHorizon(groupShowtimes(crowd, bounds.now), bounds)) {
    horizonCounts[group.key] = group.events.length;
  }

  const dayCounts: Record<string, number> = {};
  for (const event of events) {
    const key = easternDayKey(new Date(event.starts_at));
    dayCounts[key] = (dayCounts[key] ?? 0) + 1;
  }

  return {
    totalCount: events.length,
    horizonCounts,
    utilityCount: events.length - crowd.length,
    intentCounts: countByIntent(events),
    dayCounts,
  };
}

export function eventIdentity(event: Pick<EventWithMeta, "slug" | "starts_at">): string {
  return `${event.slug}@@${event.starts_at}`;
}
