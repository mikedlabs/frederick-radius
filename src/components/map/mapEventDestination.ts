import { linkedEventReturnTo } from "@/components/event/linkedEventLocation";
import { canonicalEventIso, eventIdentity } from "@/lib/events/browsePayload";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { scopeToParam, scopeTownSlug, type Scope } from "@/lib/scope";
import { easternDayKey } from "@/lib/tz";
import type { EventPin } from "./types";

/** The Map's time windows and the board's lenses have different boundaries.
 * Carry the actual Eastern date and the same canonical start as the browse feed. */
export function mapEventDestination(pin: Pick<EventPin, "slug" | "starts_at" | "municipality">, scope: Scope | null) {
  const startsAt = canonicalEventIso(pin.starts_at);
  if (!isResolvableEventSlug(pin.slug) || !startsAt || !Number.isFinite(Date.parse(startsAt))) return null;
  const town = scopeTownSlug(scope);
  const area = town && town === pin.municipality && scope ? scopeToParam(scope) : "county";
  const params = new URLSearchParams({ in: area, d: easternDayKey(new Date(startsAt)) });
  return linkedEventReturnTo("/events?" + params, eventIdentity({ slug: pin.slug, starts_at: startsAt }));
}
