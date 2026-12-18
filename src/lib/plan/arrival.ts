import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { EVENT_TZ, formatEventDate, formatEventTime } from "@/lib/format/eventTime";
import { currentMeal } from "@/lib/meal";
import { easternDayKey, easternParts } from "@/lib/tz";

export const ARRIVAL_KEY = "fr:arrival:v1";
export const TRAVEL_MINUTES = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90] as const;
export const EARLY_MINUTES = 15;
export const PARK_MINUTES = 10;
export const DINNER_MINUTES = 60;
export const DEFAULT_AFTER_DINNER = 10;
export const AFTER_DINNER_MINUTES = [...Array.from({ length: 31 }, (_, i) => i), ...TRAVEL_MINUTES.filter(m => m > 30)];
export type ArrivalOptions = { mode: "walk" | "drive"; minutes: number; dinner: boolean; afterDinner?: number };
// Personal intent only. The app must still resolve the actual occurrence before
// showing a departure, directions or availability. No coordinates or tickets.
export type ArrivalVenue = { key: string; name: string };
// Older reminders have no venue. They remain removable but cannot grant a departure.
export type ArrivalPlan = ArrivalOptions & { slug: string; start: number; title: string; venue?: ArrivalVenue };

export function parseArrival(raw: string | null): ArrivalPlan | null {
  if (!raw || raw.length > 2048) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Object.keys(v).length !==
      6 + Number(Object.hasOwn(v, "afterDinner")) + Number(Object.hasOwn(v, "venue")) ||
      (v.venue !== undefined && (!v.venue || typeof v.venue !== "object" || Object.keys(v.venue).length !== 2 ||
        typeof v.venue.key !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(v.venue.key) ||
        typeof v.venue.name !== "string" || !v.venue.name.trim() || v.venue.name.length > 240)) ||
      (v.afterDinner !== undefined && !AFTER_DINNER_MINUTES.includes(v.afterDinner)) ||
      !isResolvableEventSlug(v.slug) || !Number.isSafeInteger(v.start) || v.start < 1 ||
      !Number.isFinite(new Date(v.start).getTime()) ||
      typeof v.title !== "string" || !v.title.trim() || v.title.length > 240 ||
      !["drive", "walk"].includes(v.mode) || !TRAVEL_MINUTES.includes(v.minutes) ||
      typeof v.dinner !== "boolean") return null;
    return v;
  } catch {
    return null;
  }
}

export function matchesArrival(plan: ArrivalPlan | null, slug: string, start: number, venueKey: string | null | undefined): boolean {
  return Boolean(venueKey) && plan !== null && plan.slug === slug && plan.start === start && plan.venue?.key === venueKey;
}

/** The whole hour must fit the same Frederick dinner period as the restaurant
 * finder. A diner may leave at 10 PM, but cannot be eating after 10 PM. */
export function dinnerFits(start: number, transfer = DEFAULT_AFTER_DINNER) {
  const end = start - (EARLY_MINUTES + transfer) * 60_000;
  return currentMeal(new Date(end - DINNER_MINUTES * 60_000)).key === "dinner" &&
    currentMeal(new Date(end - 1)).key === "dinner";
}

// The repeated hour on the fall clock change can put an apparently later
// departure before the show. Label both occurrences explicitly.
export function arrivalClock(at: number) {
  const time = formatEventTime(new Date(at).toISOString());
  const local = easternParts(new Date(at));
  if (local.hour !== 1 || local.month !== 11 || local.weekday !== 0 || local.day > 7) return time;
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: EVENT_TZ, timeZoneName: "short" })
    .formatToParts(at).find(part => part.type === "timeZoneName")?.value;
  return zone ? time + " " + zone : time;
}

export function plannedShowtime(start: number) {
  const iso = new Date(start).toISOString();
  return `${formatEventDate(iso)} · ${arrivalClock(start)}`;
}

/** Subtract elapsed minutes from the actual performance, including across
 * Eastern midnight and DST. These are personal allowances, never traffic. */
export function arrivalTiming(start: number, options: ArrivalOptions) {
  const arrival = start - EARLY_MINUTES * 60_000;
  const parking = options.mode === "drive" ? PARK_MINUTES : 0;
  const meal = options.dinner ? DINNER_MINUTES : 0;
  // Getting to dinner and getting from dinner to the event are separate legs.
  const transfer = options.dinner ? options.afterDinner ?? DEFAULT_AFTER_DINNER : 0;
  const leave = arrival - (options.minutes + parking + meal + transfer) * 60_000;
  return { leave, arrival, parking, meal };
}

export function departureLabel(start: number, options: ArrivalOptions, now: number) {
  if (start <= now) return null;
  const { leave } = arrivalTiming(start, options);
  if (leave < now) return "Your planned departure time has passed.";
  const iso = new Date(leave).toISOString();
  const otherDay = easternDayKey(new Date(start)) !== easternDayKey(new Date(leave));
  return `Leave by ${arrivalClock(leave)}${otherDay ? " · " + formatEventDate(iso) : ""}`;
}
