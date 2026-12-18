"use client";

import { useMemo } from "react";
import { useHoursClock } from "@/components/ui/useHoursClock";
import { mayAssertCompactHours } from "@/lib/hours-freshness";
import { hoursStatusExpiresAt } from "@/lib/hours";
import { placeOpenStatus, type HoursAvailabilityPlace } from "@/lib/hours-availability";
import { clientPlaceOperationalState, type CompactOperationalCorrection } from "@/lib/place-operational-policy";
import type { MapPinPlace } from "./types";

// Saved and radius pages already hold a full schedule. Recompute it from
// the current clock without adding that table to the compact browse payload.
type SuppliedPin = MapPinPlace & HoursAvailabilityPlace & { operational_correction?: CompactOperationalCorrection };

export function currentPins(pins: SuppliedPin[], now: Date | null): MapPinPlace[] {
  let next: MapPinPlace[] | undefined;
  for (const [index, pin] of pins.entries()) {
    if (now && pin.hours && clientPlaceOperationalState(pin, now).mayAssertHours) {
      const status = placeOpenStatus(pin, now);
      const hoursExpires = hoursStatusExpiresAt(status, now, pin.hours_updated_at, pin.hours._official?.expires_at);
      if (hoursExpires) {
        next ??= pins.slice();
        next[index] = { ...pin, open_status: status, hoursExpires };
        continue;
      }
    }
    // A location-only marker can arrive without any precomputed verdict.
    const status = pin.open_status?.state;
    if (status === "unknown" || status === "unverified") continue;
    if (status && now && !pin.hours && mayAssertCompactHours(pin, now) && clientPlaceOperationalState(pin, now).mayAssertHours) continue;
    next ??= pins.slice();
    next[index] = { ...pin, hours_verified: false, open_status: { state: "unknown" } };
  }
  return next ?? pins;
}

export function useTimedPins(pins: MapPinPlace[]) {
  const stamp = useHoursClock(pins);
  const places = useMemo(() => currentPins(pins, stamp === null ? null : new Date(stamp)), [pins, stamp]);
  return { places, stamp };
}

export function useCurrentPins(pins: MapPinPlace[]) {
  return useTimedPins(pins).places;
}
