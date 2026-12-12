import { normalizeBrowseReturnTo } from "@/lib/browse-return";
import { BEFORE_SHOW_LIMITS, isBeforeShowInstant } from "@/lib/plan/before-show";

export type PlanQuery = Record<string, string | string[] | undefined>;

export function readTiming(query: PlanQuery) {
  let valid = true;
  function minutes(key: string, rule: { min: number; max: number; default: number }) {
    const raw = query[key];
    if (raw === undefined) return rule.default;
    if (typeof raw === "string" && /^\d{1,3}$/.test(raw)) {
      const value = Number(raw);
      if (value >= rule.min && value <= rule.max) return value;
    }
    valid = false;
    return rule.default;
  }
  const mealMinutes = minutes("meal", BEFORE_SHOW_LIMITS.mealMinutes);
  const arrivalBufferMinutes = minutes("margin", BEFORE_SHOW_LIMITS.arrivalBufferMinutes);
  const delayMinutes = minutes("delay", BEFORE_SHOW_LIMITS.delayMinutes);
  let earliestAt: string | undefined;
  if (query.earliestAt !== undefined) {
    if (isBeforeShowInstant(query.earliestAt)) earliestAt = new Date(query.earliestAt).toISOString();
    else valid = false;
  }
  const inputs = { mealMinutes, arrivalBufferMinutes, delayMinutes, earliestAt };
  const params = new URLSearchParams({
    meal: String(mealMinutes),
    margin: String(arrivalBufferMinutes),
    delay: String(delayMinutes),
  });
  if (earliestAt) params.set("earliestAt", earliestAt);
  return { inputs, valid, params, returnTo: normalizeBrowseReturnTo(query.returnTo) };
}
