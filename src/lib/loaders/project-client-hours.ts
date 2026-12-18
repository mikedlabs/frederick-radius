import type { Hours, OperationalStatus, Place } from "@/data/places";
import type { CompactOperationalCorrection } from "@/lib/place-operational-policy";

type ScheduleSource = {
  slug: string;
  hours?: Hours;
  hours_verified?: boolean;
  hours_updated_at?: string;
  hours_source?: Place["hours_source"];
  hours_policy_strict: boolean;
  is_operational?: OperationalStatus;
  operational_correction?: CompactOperationalCorrection;
};

/** Project the exact full client identity at generation time. The default
 * operational state needs no bytes, but a closure or correction always does. */
export function projectClientHours(place: ScheduleSource) {
  if (!place.hours || !place.hours_verified) return [];
  return [{
    slug: place.slug,
    hours: place.hours,
    hours_verified: true as const,
    hours_updated_at: place.hours_updated_at,
    ...(place.hours_source ? { hours_source: place.hours_source } : {}),
    hours_policy_strict: place.hours_policy_strict,
    ...(place.is_operational && place.is_operational !== "operational"
      ? { is_operational: place.is_operational } : {}),
    ...(place.operational_correction ? { operational_correction: place.operational_correction } : {}),
  }];
}
