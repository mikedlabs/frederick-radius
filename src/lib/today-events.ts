import { formatEventTime as clock } from "@/lib/format/eventTime";
import { nextEasternMidnight } from "@/lib/today/tomorrow";
import { eventPublisherArtwork } from "@/components/event/eventVisuals";
import type { Event } from "@/data/events";
import type { EventCardVisual } from "@/components/event/eventVisuals";
import { isEventEnded, isEventToday } from "@/lib/eventWhenLabel";
import { publishedEventTime } from "@/lib/events/published-time";
import { eventLeadTier, rankRecommendations } from "@/lib/events/lead-rank";
import type { SourceConfidence } from "@/lib/provenance";
import { eventDecisionVerification, isConfirmedLiveEvent } from "@/lib/events/decision-verification";
import { eventAttendanceLabel, hasRecommendationAttendance } from "@/lib/events/attendance";
import { scopeLabel as areaLabel } from "@/lib/scope";

import { eventCredit, type EventCredit } from "@/lib/events/source-label";
import { groupShowtimes, type Showtime } from "@/lib/events/showtimes";
import type { TicketStatus } from "@/lib/events/ticket-status";

export type TodayEventCandidate = Event & { confidence: SourceConfidence; ticket_status?: TicketStatus };

export type TodayEventMoment = "Now" | "Later" | "Tonight" | "Today";

export type TodayEvent = EventCredit & {
  /** Present only for a source-matched group. Keep the first occurrence usable by older clients. */
  showtimes?: Showtime[];
  ticket_status?: TicketStatus;
  slug: string;
  title: string;
  presenter?: string;
  venue: string;
  municipality: string;
  time: string;
  /** Published end clock when supplied; no inferred duration. */
  endTime?: string;
  /** Publisher admission wording; omitted when unknown. */
  price?: string;
  moment: TodayEventMoment;
  image: string | null;
  /** Approved visual for this exact event; absent in older cached responses. */
  visual?: EventCardVisual;
  free: boolean;
};

export type TodayEventResponse = {
  /** Server selection clock for the initial HTML. Recovery uses the browser clock. */
  nowMs?: number;
  events: TodayEvent[];
  tomorrow?: TodayEvent;
  partial: boolean;
};

/**
 * The Today page is a briefing, not the complete calendar. Its count must
 * describe the picks actually shown in the briefing so it can never be read
 * as the total returned by unifiedEvents (the Events board owns that total).
 */
export function todayEventPicksMeta({
  todayPicks,
  tonightPicks,
  degraded,
  scopeLabel = areaLabel("county"),
}: {
  todayPicks: number;
  tonightPicks: number;
  degraded: boolean;
  scopeLabel?: string;
}): string | undefined {
  if (todayPicks <= 0) {
    return degraded ? "Partial calendar coverage" : undefined;
  }
  const pickLabel = (count: number) =>
    `${count} event ${count === 1 ? "pick" : "picks"}`;
  return `${pickLabel(todayPicks)} today${
    tonightPicks > 0 ? ` · ${pickLabel(tonightPicks)} tonight` : ""
  } · ${scopeLabel.trim() || areaLabel("county")}${degraded ? " · Partial coverage" : ""}`;
}

export function shouldRenderTodayEventSection({
  degraded,
  featurePromoted,
  programCount,
  earlierCount,
}: {
  degraded: boolean;
  featurePromoted: boolean;
  programCount: number;
  earlierCount: number;
}): boolean {
  return !(
    degraded &&
    !featurePromoted &&
    programCount === 0 &&
    earlierCount === 0
  );
}

const TIMED_TITLE_ON_ALL_DAY_RE = /\b(?:night|evening|after\s+dark|happy\s+hour|trivia|bingo)\b/i;

function easternHour(date: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    hour12: false,
  }).format(date));
}

function momentFor(event: TodayEventCandidate, now: Date): TodayEventMoment {
  if (isConfirmedLiveEvent(event, now)) return "Now";
  if (publishedEventTime(event) === "date" || Date.parse(event.starts_at) <= now.getTime()) return "Today";
  return easternHour(new Date(event.starts_at)) >= 17 ? "Tonight" : "Later";
}

/** Prime picks need a recently checked source and a usable attendance path.
 * Publisher identity alone is not freshness. Named venues remain useful even
 * with approximate coordinates: this brief makes no proximity promise. */
export function isStrongTodayEvent(event: TodayEventCandidate, now: Date, startsOn = now): boolean {
  if (
    !isEventToday(event.starts_at, startsOn) ||
    !eventDecisionVerification(event, now).sourceVerified ||
    event.status === "cancelled" ||
    event.status === "postponed"
  ) return false;
  if (!hasRecommendationAttendance(event)) return false;
  if (isEventEnded(event, now)) return false;
  // Headline treatment is for outings. Notices, standing programs and a
  // program publisher's ordinary rows stay in the quiet program below.
  if (eventLeadTier(event) !== 0) return false;
  if (event.is_all_day && TIMED_TITLE_ON_ALL_DAY_RE.test(event.title)) return false;
  return true;
}

type Selection = "occurrences" | "cards";

/** Saved plans need individual slugs. Only the public briefing combines showtimes. */
export function selectTodayEvents(
  pool: readonly TodayEventCandidate[], now = new Date(), limit = 3,
  resolveLeadVisual?: (event: TodayEventCandidate) => EventCardVisual | null,
  selection: Selection = "occurrences",
): TodayEvent[] {
  return selectDay(pool, now, now, limit, selection, resolveLeadVisual);
}

/** The preview and Today share one snapshot and one verification clock.
 * Advance the Eastern calendar date only, even on a 23- or 25-hour day. */
export function selectTomorrowEvent(pool: readonly TodayEventCandidate[], now: Date, today: readonly TodayEvent[]): TodayEvent | undefined {
  const midnight = nextEasternMidnight(now);
  const seen = new Set(today.flatMap(row => row.showtimes?.map(show => show.slug) ?? [row.slug]));
  const distinct = pool.filter(event => !seen.has(event.slug));
  const pick = selectDay(distinct, now, midnight, 1, "cards")[0];
  return pick && { ...pick, moment: "Later" };
}

function selectDay(
  pool: readonly TodayEventCandidate[], now: Date, startsOn: Date, limit: number,
  selection: Selection,
  resolveLeadVisual?: (event: TodayEventCandidate) => EventCardVisual | null,
): TodayEvent[] {
  // Each occurrence must pass on its own. Group before bucketing or capping so
  // a matinee cannot crowd out its evening show in the one-card briefing.
  const eligible = pool.filter(event => isStrongTodayEvent(event, now, startsOn));
  const rows: Array<TodayEventCandidate & { showtimes?: Showtime[] }> =
    selection === "cards" ? groupShowtimes(eligible, now.getTime()) : eligible;
  const candidates = rows.map(event => ({ event, moment: momentFor(event, now) }));

  const grouped = new Map<TodayEventMoment, typeof candidates>([
    ["Now", []],
    ["Later", []],
    ["Tonight", []],
    ["Today", []],
  ]);
  for (const candidate of candidates) grouped.get(candidate.moment)?.push(candidate);
  for (const [moment, group] of grouped) {
    const byEvent = new Map(group.map((candidate) => [candidate.event, candidate]));
    grouped.set(moment, rankRecommendations(group.map(({ event }) => event), { limit })
      .map((event) => byEvent.get(event)!));
  }

  // Lead with one genuinely different time horizon before filling remaining
  // slots. This reads as a day plan, not three interchangeable event cards.
  const ordered = (["Now", "Later", "Tonight", "Today"] as const)
    .flatMap((moment) => grouped.get(moment)?.splice(0, 1) ?? []);
  const leftover = [...grouped.values()].flat();
  const byEvent = new Map(leftover.map((candidate) => [candidate.event, candidate]));
  const remainder = rankRecommendations(leftover.map(({ event }) => event), {
    limit: Math.max(0, limit - ordered.length),
    previouslySelected: ordered.map(({ event }) => event),
  }).map((event) => byEvent.get(event)!);

  return [...ordered, ...remainder].slice(0, Math.max(0, limit)).map(({ event, moment }) => {
    let visual: EventCardVisual | null = null;
    // Resolve only the bounded selected records before reducing their facts.
    // A missing visual never borrows another event image or changes ranking.
    if (resolveLeadVisual) {
      try { visual = resolveLeadVisual(event); } catch { /* Keep factual recovery usable. */ }
    }
    const precision = publishedEventTime(event);
    return {
      slug: event.slug,
      ...eventCredit(event),
      ...(event.showtimes ? { showtimes: event.showtimes } : {}),
      ...(event.ticket_status ? { ticket_status: event.ticket_status } : {}),
      title: event.title,
      ...(typeof event.presenter === "string" && event.presenter.trim() ? { presenter: event.presenter } : {}),
      venue: eventAttendanceLabel(event),
      municipality: event.municipality,
      time: event.is_all_day ? "All day" : precision === "date" ? "Time not listed" : clock(event.starts_at),
      ...(precision === "range" ? { endTime: clock(event.ends_at) } : {}),
      ...(event.price_text?.trim() ? { price: event.price_text.trim() } : {}),
      moment,
      image: eventPublisherArtwork(event)?.src ?? null,
      free: event.is_free,
      ...(visual ? { visual } : {}),
    };
  });
}
