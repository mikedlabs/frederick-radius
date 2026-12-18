import { buildHorizonBounds, isRangeListing, RANGE_LISTING_MS, type HorizonBounds } from "@/lib/eventHorizon";
import { eventHasTrustworthyEnd, isDateOnlyEventAnchor, isEventEnded, isEventLiveNow } from "@/lib/eventWhenLabel";
import { easternDayKey, easternParts, easternWallToUtcISO } from "@/lib/tz";
import { hasUsableTonightOccurrence, type TonightEvent } from "./tonight-occurrence";

export type WindowBounds = Pick<HorizonBounds, "now" | "weekendStart" | "weekendEnd">;
export type WeekendLens = `weekend-${string}`;

/** Anchor to Friday's Eastern date. A share, Back or map visit on Monday
 * keeps the original weekend instead of advancing by another week. */
export function nextWeekend(now: Date): WindowBounds & { lens: WeekendLens } {
  const { year, month, day } = easternParts(now);
  const { weekendStart, weekendEnd } = buildHorizonBounds(new Date(Date.UTC(year, month - 1, day + 7, 12)));
  return { now: +now, weekendStart, weekendEnd, lens: `weekend-${easternDayKey(new Date(weekendStart))}` };
}

export function isWeekendLens(value: string | null): value is WeekendLens {
  if (!value || !/^weekend-[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const key = value.slice(8);
  const day = new Date(key + "T12:00:00Z");
  return day.getUTCDay() === 5 && day.toISOString().slice(0, 10) === key;
}

export function pinnedWeekend(lens: WeekendLens, now: number): WindowBounds {
  const { weekendStart, weekendEnd } = buildHorizonBounds(new Date(lens.slice(8) + "T12:00:00Z"));
  return { now, weekendStart, weekendEnd };
}

const dateRange = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function weekendDates(lens: WeekendLens): string {
  const friday = new Date(lens.slice(8) + "T12:00:00Z");
  const sunday = new Date(friday);
  sunday.setUTCDate(friday.getUTCDate() + 2);
  return dateRange.formatRange(friday, sunday).replace(/\s*–\s*/g, "–");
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
