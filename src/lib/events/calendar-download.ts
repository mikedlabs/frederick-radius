import { buildIcs } from "@/lib/ics";
import { eventCalendarInput, type CalendarEvent } from "./calendar";

export function downloadEventCalendar(event: CalendarEvent) {
  const ics = buildIcs(eventCalendarInput(event, window.location.origin));
  const file = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const href = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = href;
  link.download = `${event.slug}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}
