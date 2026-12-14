import { eventCardVisual } from "@/components/event/eventVisuals";
import { groupShowtimes } from "./showtimes";
import { isUtilityEvent } from "@/lib/event-kind";
import { isRangeListing, RANGE_LISTING_MS, type HorizonBounds } from "@/lib/eventHorizon";
import {
  eventHasTrustworthyEnd, isDateOnlyEventAnchor, isEventEnded, isEventLiveNow,
} from "@/lib/eventWhenLabel";
import type { EventWithMeta } from "@/lib/loaders/events";
import { easternDayKey, easternParts, easternWallToUtcISO } from "@/lib/tz";
import { hasRecommendationAttendance } from "./attendance";
import { isPublicEvent } from "./classify";
import { rankRecommendations } from "./lead-rank";
import { hasUsableTonightOccurrence, type TonightEvent } from "./tonight-occurrence";

export type EventHighlights = {
  tonight: EventWithMeta[];
  weekend: EventWithMeta[];
  /** The Tonight pick can stand for both windows without repeating its card. */
  weekendIncludesTonight: boolean;
  /** "upcoming" when no evening pick remains tonight and the slot shows the
   *  next upcoming public pick instead of printing an empty Tonight box. */
  tonightWindow: "tonight" | "today" | "upcoming";
  /** "next" when the current weekend has no remaining picks and the slot rolls
   *  forward to the following weekend. */
  weekendWindow: "this" | "next";
};

type WindowBounds = Pick<HorizonBounds, "now" | "weekendStart" | "weekendEnd">;

function shiftEasternWallMs(ms: number, days: number, hour: number, minute = 0): number {
  const et = easternParts(new Date(ms));
  const shifted = easternParts(new Date(Date.UTC(et.year, et.month - 1, et.day + days, 12)));
  return Date.parse(easternWallToUtcISO(shifted.year, shifted.month, shifted.day, hour, minute));
}

function eventMatchesUpcomingFallback(event: TonightEvent, now: Date): boolean {
  const start = Date.parse(event.starts_at);
  if (!Number.isFinite(start) || isRangeListing(event) || isEventEnded(event, now)) return false;
  if (event.is_all_day || isDateOnlyEventAnchor(event)) {
    const end = Date.parse(event.ends_at);
    if (Number.isFinite(end) && end - start > RANGE_LISTING_MS) return false;
    return true;
  }
  if (!eventHasTrustworthyEnd(event)) return start > now.getTime();
  return Date.parse(event.ends_at) > now.getTime() && (start > now.getTime() || isEventLiveNow(event, now));
}

export function boardEveningStart(now: Date): number {
  const { year, month, day } = easternParts(now);
  // On the Events board, Tonight starts at 6 PM Frederick time. An earlier
  // program still belongs here when its published session continues past 6.
  return Date.parse(easternWallToUtcISO(year, month, day, 18, 0));
}

/** A published start is enough for a future show. Once it has started, only
 * a credible end supports recommending the session as still catchable. */
export function eventMatchesTonight(event: TonightEvent, now: Date, from = boardEveningStart(now)): boolean {
  const start = Date.parse(event.starts_at);
  if (!Number.isFinite(start) || event.is_all_day || easternDayKey(new Date(start)) !== easternDayKey(now) ||
      isDateOnlyEventAnchor(event) || isRangeListing(event)) return false;
  if (!eventHasTrustworthyEnd(event)) return start >= from && start > now.getTime();
  return hasUsableTonightOccurrence(event) && Date.parse(event.ends_at) > Math.max(now.getTime(), from) &&
    (start > now.getTime() || isEventLiveNow(event, now));
}

/** Use the board's Friday 5 PM–Monday midnight Eastern interval. A dated
 * Saturday/Sunday listing can be useful without a clock. A Friday date alone
 * cannot establish that it runs Friday evening. */
export function eventMatchesHighlightWeekend(event: TonightEvent, bounds: WindowBounds): boolean {
  const start = Date.parse(event.starts_at);
  const now = new Date(bounds.now);
  if (!Number.isFinite(start) || start >= bounds.weekendEnd || isRangeListing(event) || isEventEnded(event, now)) return false;
  if (event.is_all_day || isDateOnlyEventAnchor(event)) {
    const end = Date.parse(event.ends_at);
    if (end - start > RANGE_LISTING_MS && end > bounds.weekendEnd) return false;
    const startDay = new Date(start);
    const { year, month, day, weekday } = easternParts(startDay);
    if (weekday !== 5) return start >= bounds.weekendStart;
    // A Friday-only date supplies no evening hours. A published all-day span
    // continuing beyond Saturday midnight does establish a weekend date.
    return Boolean(event.is_all_day) && easternDayKey(startDay) === easternDayKey(new Date(bounds.weekendStart)) &&
      end > Date.parse(easternWallToUtcISO(year, month, day + 1, 0, 0));
  }
  if (!eventHasTrustworthyEnd(event)) return start >= bounds.weekendStart && start > bounds.now;
  if (start < bounds.weekendStart && !hasUsableTonightOccurrence(event)) return false;
  return Date.parse(event.ends_at) > Math.max(bounds.now, bounds.weekendStart) &&
    (start > bounds.now || isEventLiveNow(event, now));
}

/** Use the same free-to-display artwork and exact venue photographs as the
 * board. An arbitrary publisher URL or a held photo proxy earns no priority. */
function highlightVisualRank(event: EventWithMeta): number {
  const visual = eventCardVisual(event, { venuePhotos: "free-reviewed" });
  return visual?.presentation === "photo" ? 0 : visual ? 1 : 2;
}

/** Compare only real occurrences from one snapshot, before the normal
 * per-horizon preview and series folding can discard the evening show. */
export function selectEventHighlights(
  events: readonly EventWithMeta[],
  bounds: WindowBounds,
  featured?: ReadonlySet<string>,
): EventHighlights {
  const now = new Date(bounds.now);
  const from = boardEveningStart(now);
  const tonightCandidates: EventWithMeta[] = [];
  const weekendCandidates: EventWithMeta[] = [];
  const upcomingCandidates: EventWithMeta[] = [];
  const eligible: EventWithMeta[] = [];
  const identities = new Set<string>();
  const media = new Map<EventWithMeta, number>();
  // Choose by production before either window spends its limited slots.
  // A matinee can have a later sibling eligible for Tonight. Neither may
  // appear a second time on the weekend shelf or in the list below it.
  // Screen each occurrence before grouping. A started matinee with only a
  // placeholder end cannot suppress a separately eligible evening show.
  const eveningRows = new Set<EventWithMeta>();
  const weekendRows = new Set<EventWithMeta>();
  const possible = events.filter(row => {
    if (!hasRecommendationAttendance(row) || !isPublicEvent(row) || isUtilityEvent(row)) return false;
    const evening = eventMatchesTonight(row, now, from);
    const weekend = eventMatchesHighlightWeekend(row, bounds);
    if (evening) eveningRows.add(row);
    if (weekend) weekendRows.add(row);
    return evening || weekend || eventMatchesUpcomingFallback(row, now);
  });
  const originals = new Map(possible.map(row => [row.slug, row]));
  const members = new Map<EventWithMeta, EventWithMeta[]>();
  const promoted = new Set(featured);
  for (const event of groupShowtimes(possible)) {
    const times = event.showtimes?.map(time => originals.get(time.slug))
      .filter((row): row is EventWithMeta => !!row) ?? [event];
    if (event.showtimes && times.length !== event.showtimes.length) continue;
    const id = event.slug + "@" + Date.parse(event.starts_at);
    if (identities.has(id)) continue;
    identities.add(id);
    const inEvening = times.some(row => eveningRows.has(row));
    const inWeekend = times.some(row => weekendRows.has(row));
    if (times.some(row => featured?.has(row.slug))) promoted.add(event.slug);
    members.set(event, times);
    media.set(event, highlightVisualRank(event));
    eligible.push(event);
    if (inEvening) tonightCandidates.push(event);
    if (inWeekend) weekendCandidates.push(event);
    upcomingCandidates.push(event);
  }
  const visualRank = (event: EventWithMeta) => media.get(event)!;
  // Source arbitration uses canonical slugs. Break exact ranking ties the
  // same way even when a refresh returns the same archive in a new order.
  const bySlug = (a: EventWithMeta, b: EventWithMeta) => a.slug.localeCompare(b.slug);
  let tonight = rankRecommendations(tonightCandidates.sort(bySlug), { featured: promoted, visualRank, limit: 1 }).slice(0, 1);
  let tonightWindow: EventHighlights["tonightWindow"] =
    tonight[0] && !eventMatchesTonight(tonight[0], now, from) ? "today" : "tonight";
  const weekendIncludesTonight = tonight.length > 0 && weekendCandidates.includes(tonight[0]);
  const remaining = weekendCandidates.filter((event) => event !== tonight[0]);
  let weekend = rankRecommendations(remaining.sort(bySlug), { featured: promoted, visualRank, limit: 2, previouslySelected: tonight }).slice(0, 2);
  let weekendWindow: EventHighlights["weekendWindow"] = "this";
  let effectiveWeekendStart = bounds.weekendStart;

  // On Sunday afternoon/evening after the current weekend's sessions finish,
  // roll the weekend shelf forward to next weekend rather than showing an
  // empty "This weekend" panel over hundreds of upcoming listings.
  if (weekend.length === 0 && !weekendIncludesTonight && bounds.now >= bounds.weekendStart) {
    const nextWeekendBounds: WindowBounds = {
      now: bounds.now,
      weekendStart: shiftEasternWallMs(bounds.weekendStart, 7, 17, 0),
      weekendEnd: shiftEasternWallMs(bounds.weekendEnd, 7, 0, 0),
    };
    const nextWeekendCandidates = eligible.filter(
      (event) => event !== tonight[0] && members.get(event)!.some(row => eventMatchesHighlightWeekend(row, nextWeekendBounds)),
    );
    if (nextWeekendCandidates.length > 0) {
      weekend = rankRecommendations(nextWeekendCandidates.sort(bySlug), {
        featured: promoted,
        visualRank,
        limit: 2,
        previouslySelected: tonight,
      }).slice(0, 2);
      weekendWindow = "next";
      effectiveWeekendStart = nextWeekendBounds.weekendStart;
    }
  }

  // When nothing remains tonight (for example late night or quiet weekday),
  // surface the strongest upcoming pick before the weekend under "Coming up
  // next" instead of printing "No upcoming picks for tonight."
  if (tonight.length === 0) {
    const weekendSet = new Set(weekend);
    const nonWeekendUpcoming = upcomingCandidates.filter((event) => !weekendSet.has(event));
    const beforeWeekend = nonWeekendUpcoming.filter((event) => Date.parse(event.starts_at) < effectiveWeekendStart);
    const fallbackPool = beforeWeekend.length > 0 ? beforeWeekend : nonWeekendUpcoming;
    if (fallbackPool.length > 0) {
      tonight = rankRecommendations(fallbackPool.sort(bySlug), {
        featured: promoted,
        visualRank,
        limit: 1,
        previouslySelected: weekend,
      }).slice(0, 1);
      tonightWindow = "upcoming";
    }
  }

  return { tonight, weekend, weekendIncludesTonight, tonightWindow, weekendWindow };
}
