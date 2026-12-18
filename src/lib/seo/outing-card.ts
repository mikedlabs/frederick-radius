import type { PlanStop } from "@/lib/integrations/planner";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";

// Public identifiers only. No plan token, visitor coordinates, times, or preferences.
export function outingCardUrl(stops: readonly Pick<PlanStop, "place" | "event">[]): string | undefined {
  const params = new URLSearchParams({ type: "outing" });
  for (const stop of stops) {
    if (stop.event) params.append("stop", "e." + stop.event.slug);
    else if (stop.place) params.append("stop", "p." + stop.place.slug);
  }
  return publicStopKeys(params) ? "/api/og?" + params.toString() : undefined;
}

/** Only one bounded event lookup, even on a crafted crawler request. */
export function publicStopKeys(params: URLSearchParams): string[] | null {
  const keys = params.getAll("stop");
  if (!keys.length || keys.length > 8 || new Set(keys).size !== keys.length) return null;
  if (keys.filter(k => k.startsWith("e.")).length > 1) return null;
  return keys.every(k => (k.startsWith("p.") || k.startsWith("e.")) && isResolvableEventSlug(k.slice(2))) ? keys : null;
}
