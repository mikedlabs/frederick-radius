import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { formatEventDate, formatEventTime } from "@/lib/format/eventTime";
import { easternDayKey } from "@/lib/tz";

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
export type ArrivalPlan = ArrivalOptions & { slug: string; start: number; title: string };

export function parseArrival(raw: string | null): ArrivalPlan | null {
  if (!raw || raw.length > 2048) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Object.keys(v).length !== (Object.hasOwn(v, "afterDinner") ? 7 : 6) ||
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

export function matchesArrival(plan: ArrivalPlan | null, slug: string, start: number): boolean {
  return plan !== null && plan.slug === slug && plan.start === start;
}

export function plannedShowtime(start: number) {
  const iso = new Date(start).toISOString();
  return `${formatEventDate(iso)} · ${formatEventTime(iso)}`;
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
  return `Leave by ${formatEventTime(iso)}${otherDay ? " · " + formatEventDate(iso) : ""}`;
}
