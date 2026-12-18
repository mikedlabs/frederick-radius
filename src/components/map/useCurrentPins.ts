"use client";

import { useMemo } from "react";
import { useHoursClock } from "@/components/ui/useHoursClock";
import { mayAssertOpenState } from "@/lib/hours-freshness";
import type { MapPinPlace } from "./types";

/** Map pins deliberately omit the weekly table. Never promote an old verdict. */
export function currentPins(pins: MapPinPlace[], now: Date): MapPinPlace[] {
  let next: MapPinPlace[] | undefined;
  for (const [index, pin] of pins.entries()) {
    if (pin.open_status.state === "unknown" || pin.open_status.state === "unverified") continue;
    if (mayAssertOpenState(pin.hours_verified, pin.hours_updated_at, now)
        && (pin.hoursExpires === undefined || Date.parse(pin.hoursExpires) > now.getTime())) continue;
    next ??= pins.slice();
    next[index] = { ...pin, hours_verified: false, open_status: { state: "unknown" } };
  }
  return next ?? pins;
}

export function useCurrentPins(pins: MapPinPlace[]) {
  const stamp = useHoursClock(pins);
  return useMemo(() => stamp === null ? pins : currentPins(pins, new Date(stamp)), [pins, stamp]);
}
