"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { HOURS_MAX_AGE_DAYS } from "@/lib/hours-freshness";
import { useHoursClock } from "@/components/ui/useHoursClock";

/** Source checks are inclusive through day seven. Venue stops are exclusive.
 * The browser and guide share the same clock for age, badges and ranking. */
export function useOfferClock(rows: readonly {
  last_verified?: string; venueOpenUntil?: number; hoursUpdatedAt?: string;
  hours?: string | { _official?: { expires_at: string } };
}[]) {
  const deadlines = useMemo(() => {
    const afterCheck = (iso?: string) => Date.parse(iso ?? "") + HOURS_MAX_AGE_DAYS * 86_400_000 + 1;
    const stops = rows.flatMap(row => [
      afterCheck(row.last_verified), afterCheck(row.hoursUpdatedAt), row.venueOpenUntil ?? NaN,
      typeof row.hours === "object" ? Date.parse(row.hours?._official?.expires_at ?? "") : NaN,
    ]);
    return stops.filter(ms => Number.isFinite(new Date(ms).getTime()))
      .map(ms => ({ hoursExpires: new Date(ms).toISOString() }));
  }, [rows]);
  return useHoursClock(deadlines);
}

const OfferTime = createContext(Infinity);

/** All server-projected rows in a group share one alarm. A restored tab can
 * retire a badge immediately, without requesting new data or claiming a
 * scheduled offer has become available. */
export function OfferSchedule({ checkedAt, deadlines, children, fallback = null }: {
  checkedAt: number;
  deadlines: number[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const rows = useMemo(() => deadlines.filter(Number.isFinite)
    .map(ms => ({ hoursExpires: new Date(ms).toISOString() })), [deadlines]);
  const now = useHoursClock(rows) ?? checkedAt;
  if (now < checkedAt || !deadlines.some(ms => ms > now)) return fallback;
  return <OfferTime.Provider value={now}>{children}</OfferTime.Provider>;
}

export function OfferUntil({ expiresAt, children }: { expiresAt: number; children: ReactNode }) {
  return useContext(OfferTime) < expiresAt ? children : null;
}
