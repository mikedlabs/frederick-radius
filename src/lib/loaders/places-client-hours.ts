import { hasDisplayableHours } from "@/lib/hours-availability";
import CLIENT_HOURS_RAW from "@/data/places-client-hours.json" with { type: "json" };
import type { Hours, OperationalStatus, Place } from "@/data/places";
import { clientPlaceOperationalState, type CompactOperationalCorrection } from "@/lib/place-operational-policy";

export type ClientPlaceHours = {
  slug: string;
  hours: Hours;
  hours_verified: true;
  hours_updated_at?: string;
  hours_source?: Place["hours_source"];
  hours_policy_strict: boolean;
  is_operational?: OperationalStatus;
  operational_correction?: CompactOperationalCorrection;
};

const CLIENT_HOURS = CLIENT_HOURS_RAW as ClientPlaceHours[];

/**
 * Compact, client-safe schedule data for the map time scrubber.
 *
 * The separate generated artifact keeps the photo-rich place catalog out of
 * AppMap's client chunks. Reapply the same runtime freshness and public
 * visitability checks as the full client loader so a long-lived deployment
 * cannot keep asserting an old open/closed state.
 */
export function clientPlaceHours(
  now: Date = new Date(),
  rows: readonly ClientPlaceHours[] = CLIENT_HOURS,
): ClientPlaceHours[] {
  return rows.filter(place =>
    hasDisplayableHours(place, now) && clientPlaceOperationalState(place, now).mayAssertHours,
  );
}
