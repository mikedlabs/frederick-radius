"use client";

import { Calendar } from "lucide-react";
import { downloadEventCalendar } from "@/lib/events/calendar-download";
import type { CalendarEvent } from "@/lib/events/calendar";
import { haptic } from "@/lib/haptics";
import { barCellClass, barCellStyle, barIconStyle } from "@/components/ui/MobileActionBar";

/**
 * "Add to calendar" cell for the event detail page, for events that have
 * no static ICS endpoint. The /api/events/[slug]/ics route is
 * force-static over the seed slugs only, so a live/aggregated event
 * cannot be served there. The download and feed use the same timing rules.
 */
export default function EventCalendarButton({
  event,
  barVariant,
}: {
  event: CalendarEvent;
  /**
   * Render as a MobileActionBar cell instead of the default grid cell.
   * "primary" gets the vermilion emphasis; "quiet" is a plain cell. The
   * visible label is always "Add to calendar": the four-cell event bar
   * keeps it unclipped at 320px (MobileActionBar EventFourActions320).
   */
  barVariant?: "primary" | "quiet";
}) {
  function download() {
    haptic("medium");
    downloadEventCalendar(event);
  }

  const inBar = Boolean(barVariant);
  const primary = barVariant === "primary";
  return (
    <button
      type="button"
      onClick={download}
      aria-label="Add to calendar"
      className={
        inBar
          ? barCellClass(primary)
          : "tap-44 flex min-h-12 items-center justify-start gap-2 px-1 text-[15px] font-semibold hover:underline"
      }
      style={inBar ? barCellStyle(primary) : { color: "var(--app-ink)" }}
    >
      <Calendar
        className={inBar ? "h-5 w-5" : "h-[18px] w-[18px]"}
        strokeWidth={1.75}
        aria-hidden
        style={inBar ? barIconStyle(primary) : { color: "var(--app-ink-2)" }}
      />
      Add to calendar
    </button>
  );
}
