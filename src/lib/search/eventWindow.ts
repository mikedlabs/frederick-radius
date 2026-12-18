import type { Event } from "@/data/events";
import { eventFitsAskIntent } from "@/lib/ask/event-filter";
import { parseAskIntent } from "@/lib/ask/intent";
import { parseAskDateTime } from "@/lib/ask/time";
import { buildHorizonBounds, isRangeListing } from "@/lib/eventHorizon";
import { eventMatchesHighlightWeekend, nextWeekend, type WeekendLens } from "@/lib/events/weekend";
import { isUpcomingEvent } from "@/lib/events/visible";
import { easternDayKey } from "@/lib/tz";

export type SearchEventWindow = {
  label: string | null;
  date: string | null;
  freeOnly: boolean;
  weekendLens?: WeekendLens;
};

/** Search and Ask use the same occurrence checks. A date is a constraint,
 * not a relevance boost, and an old exact title is never an upcoming result. */
export function searchEventWindow(query: string, now = new Date()) {
  const intent = parseAskIntent(query, now);
  const parsed = parseAskDateTime(query, now);
  const weekend = intent.timeNeed === "weekend";
  const next = weekend && /\bnext\s+weekend\b/i.test(query) ? nextWeekend(now) : null;
  const weekendBounds = weekend ? next ?? buildHorizonBounds(now) : null;
  const labels = {
    now: "Happening now", today: "Today", tonight: "Tonight", tomorrow: "Tomorrow",
    weekend: next ? "Next weekend" : "This weekend",
    morning: "This morning", afternoon: "This afternoon",
  } as const;
  const meta: SearchEventWindow = {
    label: intent.timeNeed ? labels[intent.timeNeed] : parsed.dateLabel,
    date: intent.requestedDate,
    freeOnly: intent.budget === "free",
    ...(next && { weekendLens: next.lens }),
  };

  return {
    meta,
    matches(event: Event): boolean {
      if (!isUpcomingEvent(event, now) || parsed.invalidLocalTime) return false;
      if (intent.budget === "free" && event.is_free !== true) return false;
      if (weekendBounds) return eventMatchesHighlightWeekend(event, weekendBounds);
      // A calendar day can be implicit in a clock request. Reuse Ask's
      // bounded time checks rather than interpreting 7 PM in server time.
      if (intent.requestedDate || intent.timeNeed) {
        if (!eventFitsAskIntent(event, intent, now, query)) return false;
        // Ask's named-day check admits all-day rows in an evening query.
        // Search must not present an unknown evening occurrence as confirmed.
        if (/\b(?:night|evening)\b/i.test(query) && event.is_all_day) return false;
        if (intent.timeNeed === "today" && isRangeListing(event) &&
          easternDayKey(new Date(event.starts_at)) !== easternDayKey(now)) return false;
      }
      return true;
    },
  };
}
