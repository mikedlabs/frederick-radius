"use client";

import { useMemo, useSyncExternalStore } from "react";
import { subscribeToEvidenceClock } from "./FreshnessChip";

type TimedRow = { hoursExpires?: string };

/** One alarm per active surface, never one per pin. Keep the shared minute
 * and visibility checks as a fallback for a suspended tab or a clock change. */
function hoursClock(rows: readonly (TimedRow | null | undefined)[], countExpires?: number) {
  const cutoffs = rows.map(row => Date.parse(row?.hoursExpires ?? ""));
  if (countExpires !== undefined) cutoffs.push(countExpires);
  const deadlines = cutoffs.filter(Number.isFinite).sort((a, b) => a - b);
  let current: number | undefined;
  return {
    read: () => current ??= Date.now(),
    subscribe(notify: () => void) {
      let timer: number | undefined;
      function schedule(now: number) {
        window.clearTimeout(timer);
        const next = deadlines.find(ms => ms > now);
        if (next !== undefined) timer = window.setTimeout(check, Math.min(next - now, 86_400_000));
      }
      function check() {
        current = Date.now();
        schedule(current);
        notify();
      }
      const stop = subscribeToEvidenceClock(check);
      const now = Date.now();
      if (current !== undefined && deadlines.some(ms => ms > current! && ms <= now)) check();
      else schedule(now);
      return () => {
        window.clearTimeout(timer);
        stop();
      };
    },
  };
}

export function useHoursClock(rows: readonly (TimedRow | null | undefined)[], countExpires?: number) {
  const clock = useMemo(() => hoursClock(rows, countExpires), [rows, countExpires]);
  return useSyncExternalStore(clock.subscribe, clock.read, () => null);
}
