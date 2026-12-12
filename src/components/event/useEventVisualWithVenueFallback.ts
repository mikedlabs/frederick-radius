"use client";

import { reviewedEventVenuePhoto, type EventCardVisual } from "./eventVisuals";
import { useEventVisualLifecycle } from "./useEventVisualLifecycle";

/** Try the exact bundled venue photograph only after the publisher image fails.
 * Neither a failed venue photo nor an unbound venue starts a provider request. */
export function useEventVisualWithVenueFallback(visual: EventCardVisual | null, venueSlug?: string) {
  const preferred = useEventVisualLifecycle(visual);
  const usingVenue = visual?.presentation === "artwork" && !preferred.visibleVisual && Boolean(venueSlug);
  const fallback = useEventVisualLifecycle(usingVenue ? reviewedEventVenuePhoto(venueSlug) : null);
  return usingVenue ? fallback : preferred;
}
