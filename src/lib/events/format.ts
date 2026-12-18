import { publishedEventTime } from "./published-time";
import type { Event } from "@/data/events";
import { isRangeListing } from "@/lib/eventHorizon";

export { eventHasTrustworthyEnd } from "@/lib/eventWhenLabel";

/**
 * Pure event date/time formatters — deliberately DATA-FREE.
 *
 * These used to live in src/lib/loaders/events.ts, which statically imports
 * clientPlaceBySlug from the places-client dataset. Any "use client" component
 * importing a VALUE from that loader (EventCard did, for eventDateBlock)
 * dragged the entire 1.8 MB places-client.json into its client bundle — the
 * same import-chain leak AppMap.tsx documents guarding against with type-only
 * imports. Formatters live here so client components can share them at zero
 * data cost; the loader re-exports them for its existing server callers.
 *
 * Rule: nothing in this module may import from src/lib/loaders/* or src/data/*
 * except types.
 */

const EASTERN_DAY_KEY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Timed events that simply run past midnight should still read like one
// outing. Longer spans keep the calmer date-range treatment used by festivals,
// exhibitions, and conferences whose individual daily hours are not encoded.
export const SHORT_OVERNIGHT_MAX_MS = 18 * 60 * 60 * 1000;

export function formatEventWhen(e: Parameters<typeof publishedEventTime>[0]): string {
  const start = new Date(e.starts_at);
  const end = new Date(e.ends_at);
  // Same-day must be judged on the EASTERN calendar day, not toDateString()
  // (server-local = UTC in production): a 8-10 PM ET event crosses UTC
  // midnight and rendered as the two-day range "Tue, Jul 7 – Tue, Jul 7".
  // en-CA prints YYYY-MM-DD, a ready-made day key.
  const dateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const timeFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  // Only an explicit all-day flag earns "All day." Some feeds preserve a real
  // start clock but have no duration, represented as ends_at === starts_at.
  // Calling a 6 PM artist talk "All day" is worse than withholding its unknown
  // end, so zero-duration rows print the known start time only.
  if (e.is_all_day) {
    // RFC 5545 date-only DTEND is exclusive. Display the final INCLUDED
    // instant/day: [Jul 7, Jul 8) is one all-day event on Jul 7, while
    // [Jul 7, Jul 10) runs through Jul 9.
    const displayEnd =
      Number.isFinite(end.getTime()) && end.getTime() > start.getTime()
        ? new Date(end.getTime() - 1)
        : start;
    const sameDay =
      EASTERN_DAY_KEY.format(start) === EASTERN_DAY_KEY.format(displayEnd);
    return sameDay
      ? `${dateFmt.format(start)} · All day`
      : `${dateFmt.format(start)} – ${dateFmt.format(displayEnd)}`;
  }
  const sameDay = EASTERN_DAY_KEY.format(start) === EASTERN_DAY_KEY.format(end);
  if (publishedEventTime(e) === "date") {
    return dateFmt.format(start);
  }
  if (e.starts_at === e.ends_at || publishedEventTime(e) === "start") {
    return `${dateFmt.format(start)} · ${timeFmt.format(start)}`;
  }
  if (sameDay) {
    return `${dateFmt.format(start)} · ${timeFmt.format(start)}–${timeFmt.format(end)}`;
  }
  const durationMs = end.getTime() - start.getTime();
  if (durationMs > 0 && durationMs <= SHORT_OVERNIGHT_MAX_MS) {
    return `${dateFmt.format(start)} · ${timeFmt.format(start)}–${dateFmt.format(end)} · ${timeFmt.format(end)}`;
  }
  return `${dateFmt.format(start)} – ${dateFmt.format(end)}`;
}

/**
 * The first day of a date-range listing that is in its run: it has opened and
 * has not closed. That first day can be months old, so a row prints the
 * closing date ("through Dec 8") and must not print this day as the event's
 * date. Returns it as "Sep 8" for a quiet "Started" label, or null for every
 * other event, including a range that opens later (opening day is a real
 * date claim).
 *
 * It answers only for the rows where eventDateBlock prints "through <end>" as
 * the time. An all-day or date-only row prints "All day" or "Time not listed"
 * there, so it still needs its date.
 */
export function runningRangeStart(e: Event, now: Date): string | null {
  const start = Date.parse(e.starts_at);
  const nowMs = now.getTime();
  if (
    !isRangeListing(e) || publishedEventTime(e) === "date" ||
    !Number.isFinite(nowMs) || start > nowMs || Date.parse(e.ends_at) <= nowMs
  ) return null;
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(new Date(start));
}

export function eventDateBlock(e: Event): { weekday: string; day: string; month: string; time: string } {
  const start = new Date(e.starts_at);
  const tz = "America/New_York";
  return {
    weekday: new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(start),
    day: new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "numeric" }).format(start),
    month: new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short" }).format(start).toUpperCase(),
    // All-day rows carry no real clock — a formatted starts_at would print a
    // bogus "12:00 AM" (the guards downstream only test truthiness, so they
    // never caught it). Surface "All day" so every card variant reads right.
    //
    // Date-RANGE listings (isRangeListing: a months-long exhibit, a series a
    // feed flattens to one first-day → last-day window) carry no real clock
    // either: starts_at is a noon ANCHOR on the range's first day, so
    // formatting it printed "12:00 PM" beside a date that could be months
    // old. Print the honest range end instead — "Thu JAN 29 · through Jul
    // 31" reads as what it is, an ongoing listing, not a curtain time.
    time: e.is_all_day
      ? "All day"
      : publishedEventTime(e) === "date"
        ? "Time not listed"
      : isRangeListing(e)
        ? `through ${new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(e.ends_at))}`
        : new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
          }).format(start),
  };
}
