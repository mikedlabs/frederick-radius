import "server-only";
import type { EventWithMeta } from "@/lib/loaders/events";
import type { AskAction, AskSource } from "./contracts";
import { parseAskIntent } from "./intent";
import { eventFitsAskIntent } from "./event-filter";
import { eventBeforeShowLink } from "@/lib/events/detail-destinations";
import { BEFORE_SHOW_LIMITS, type BeforeShowInputs, type BeforeShowPlan } from "@/lib/plan/before-show";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { easternDayKey } from "@/lib/tz";

const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const performanceTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

const mealRequest = /^(?:(?:where (?:can|should|could) (?:we|i) (?:get|have|grab)|find (?:me |us )?|plan (?:my |our )?|(?:i|we)(?: would like| want))\s*)?(?:dinner|supper|a meal)\s+before\s+(.+?)[?!.]*$/i;
const timeClauses = [
  { key: "mealMinutes", pattern: /^(?:a )?(\d+)\s*[- ]?(?:minute|min)s? (?:meal|dinner)$/i },
  { key: "arrivalBufferMinutes", pattern: /^arriv(?:e|ing) (\d+)\s*(?:minutes?|mins?) early$/i },
  { key: "delayMinutes", pattern: /^(?:start|starting|leave|leaving) (\d+)\s*(?:minutes?|mins?) later$/i },
] as const;

/** Only extract adjustments a visitor actually requested. Unrecognized words
 * stay in the title so they cannot quietly disappear from a recommendation. */
export function namedDinnerRequest(query: string) {
  const direct = mealRequest.exec(query.trim());
  // A ticket holder will often name the event before asking about dinner.
  const ticket = /^(?:i|we) (?:have tickets to|am seeing|are seeing) (.+?)[.?!,]\s*(?:can|could) (?:we|i) (?:fit (?:in )?dinner(?: in)?|have dinner) (?:first|beforehand)[?!.]*$/i;
  const targetText = direct?.[1] ?? ticket.exec(query.trim())?.[1];
  if (!targetText) return null;
  const appointment = /^(?:(?:my|our|a|an|the)\s+)?(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+)?(?:show|concert|performance|movie|play|event|work|class|bed|sunset)(?:\s+(?:tonight|today|tomorrow))?$/i;
  if (appointment.test(targetText)) return null;
  const inputs: BeforeShowInputs = {};
  const parts = targetText.split(/(,\s*|\s+(?:with|and)\s+)/i);
  let target = parts[0];
  for (let i = 2; i < parts.length; i += 2) {
    const text = parts[i].trim();
    const clause = timeClauses.find(item => item.pattern.test(text));
    if (!clause) {
      target += parts[i - 1] + parts[i];
      continue;
    }
    const minutes = Number(clause.pattern.exec(text)![1]);
    const limit = BEFORE_SHOW_LIMITS[clause.key];
    if (minutes < limit.min || minutes > limit.max || inputs[clause.key] !== undefined) return null;
    inputs[clause.key] = minutes;
  }
  return target.trim() ? { target: target.trim(), inputs } : null;
}

function words(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** A time-only itinerary cannot silently satisfy an extra dining preference. */
export function matchesPlainDinnerTarget(target: string, event: EventWithMeta) {
  const remainder = ` ${words(target)} `.replace(` ${words(event.title)} `, " ").trim().replace(/^the(?: |$)/, "");
  return /^(?:tonight|today|tomorrow|this evening|this weekend|(?:(?:on|this|next) )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?: evening| night)?)?$/.test(remainder);
}

export function namedPerformances(target: string, events: EventWithMeta[], now: Date): EventWithMeta[] {
  const query = ` ${words(target)} `;
  const intent = parseAskIntent(target, now);
  return events.filter((event) => {
    const title = words(event.title);
    return title.length >= 2 && query.includes(` ${title} `) && isResolvableEventSlug(event.slug)
      && Date.parse(event.starts_at) > now.getTime() && eventFitsAskIntent(event, intent, now, target);
  }).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

export function performanceSource(event: EventWithMeta): AskSource {
  return {
    slug: event.slug, name: event.title, category: event.category, city: event.municipality,
    href: `/events/${encodeURIComponent(event.slug)}`, reason: event.venue_name || undefined,
    eyebrow: performanceTime.format(new Date(event.starts_at)),
  };
}

export function dinnerAction(event: EventWithMeta, inputs: BeforeShowInputs = {}): AskAction {
  const path = eventBeforeShowLink(event.slug);
  const params = new URLSearchParams();
  if (inputs.mealMinutes !== undefined) params.set("meal", String(inputs.mealMinutes));
  if (inputs.arrivalBufferMinutes !== undefined) params.set("margin", String(inputs.arrivalBufferMinutes));
  if (inputs.delayMinutes !== undefined) params.set("delay", String(inputs.delayMinutes));
  return { kind: "open", label: "Compare dinner options", href: params.size ? `${path}?${params}` : path };
}

/** Times and restaurant names shown to the reader always come from the
 * solver. The model can select parameters but cannot author the itinerary. */
export function describeDinner(event: EventWithMeta, plan: BeforeShowPlan) {
  const eventSource = performanceSource(event);
  const first = plan.options[0];
  if (!first || plan.status !== "ready") {
    return { answer: plan.reason ?? "I couldn’t confirm a dinner that fits before this event.", sources: [eventSource] };
  }
  const showDay = easternDayKey(new Date(plan.showStartsAt));
  const localTime = (value: string) => {
    const date = new Date(value);
    return (easternDayKey(date) === showDay ? clock : performanceTime).format(date);
  };
  const meal = localTime(first.mealStartsAt);
  const departure = localTime(first.departBy);
  const arrival = localTime(first.arriveAt);
  const mode = first.travel.mode === "walk" ? "walk" : "drive";
  const answer = `For ${event.title}, dinner at ${first.name} fits at ${meal}. Leave the restaurant by ${departure} for an estimated ${first.travel.minutes}-minute ${mode}, arriving around ${arrival}.`;
  const restaurant: AskSource = {
    slug: first.slug, name: first.name, category: "restaurant", href: `/places/${encodeURIComponent(first.slug)}`,
    reason: "Reviewed hours cover the planned meal.", detail: first.address || undefined,
  };
  return { answer, sources: [restaurant, eventSource] };
}
