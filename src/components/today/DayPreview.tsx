"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { easternDayKey, easternParts, easternWallToUtcISO } from "@/lib/tz";

type Preview = {
  now: Date;
  selected: Date;
  previewMinutes: number | null;
  choose: (minute: number | null) => void;
};

const DayContext = createContext<Preview | null>(null);

export function useHasDayPreview() {
  return useContext(DayContext) !== null;
}

export function useDayPreview() {
  const value = useContext(DayContext);
  if (!value) throw new Error("A dashboard clock is required");
  return value;
}

/** Offset from Eastern midnight. Spring and fall clock changes have 23 and 25 hours. */
export function previewWindow(now: Date) {
  const { year, month, day } = easternParts(now);
  const start = Date.parse(easternWallToUtcISO(year, month, day, 0, 0));
  const end = Date.parse(easternWallToUtcISO(year, month, day + 1, 0, 0));
  return { start, length: (end - start) / 60_000 };
}

export default function DayPreview({ initial, children }: { initial: number; children: ReactNode }) {
  const [timestamp, setTimestamp] = useState(initial);
  const [choice, setChoice] = useState<{ day: string; offset: number } | null>(null);
  useEffect(() => {
    function tick() { if (!document.hidden) setTimestamp(Date.now()); }
    tick();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, []);
  const now = useMemo(() => new Date(timestamp), [timestamp]);
  const value = useMemo(() => {
    const day = easternDayKey(now);
    const { start, length } = previewWindow(now);
    const selected = choice?.day === day ? new Date(start + choice.offset * 60_000) : now;
    return {
      now, selected, previewMinutes: selected === now ? null : easternParts(selected).hour * 60 + selected.getUTCMinutes(),
      choose(offset: number | null) {
        setChoice(offset === null ? null : { day, offset: Math.max(0, Math.min(length - 1, Math.round(offset))) });
      },
    };
  }, [choice, now]);
  return <DayContext.Provider value={value}>{children}</DayContext.Provider>;
}
