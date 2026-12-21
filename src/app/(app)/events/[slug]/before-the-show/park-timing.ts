import type { buildWalkingDinner } from "@/lib/plan/before-show";

export type Walking = ReturnType<typeof buildWalkingDinner>;
const minute = 60_000;

export function parkingChoices(target: number, now: number) {
  const next = Math.ceil(now / (5 * minute)) * 5 * minute;
  return [...new Set([85, 55, 20].map(offset => Math.max(next, target - offset * minute)))];
}

/** The server validates every minute of the meal against the exact schedule.
 * Never move a meal earlier, cross its evidence horizon, or infer a walk
 * where the server supplied only a driving estimate. */
export function parkingPlan(data: Walking, slug: string, parked: number, target: number) {
  const direct = data.garages.find(g => g.slug === slug)?.direct;
  if (!direct || !Number.isFinite(parked) || !Number.isFinite(target)) return null;
  const directArrival = parked + direct * minute;
  const choice = data.options.find(o =>
    o.travel.mode === "walk" && o.walks[slug] > 0 &&
    parked + o.walks[slug] * minute <= Date.parse(o.mealStartsAt) &&
    Date.parse(o.departBy) < Date.parse(o.hoursValidUntil) &&
    Date.parse(o.arriveAt) <= target);
  return { directArrival, direct, choice };
}
