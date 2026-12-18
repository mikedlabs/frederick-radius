"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useHoursClock } from "@/components/ui/useHoursClock";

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
