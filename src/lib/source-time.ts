import { isIsoCalendarDate } from "../../scripts/lib/iso-calendar-date.mjs";

/** Instant of a source observation. Require an explicit time zone and
 * validate the calendar day before Date.parse can roll it into next month.
 * Day-only records need a policy specific to the field that owns them. */
export function sourceTimeMs(value: unknown): number {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
      !isIsoCalendarDate(value.slice(0, 10))) return Number.NaN;
  return Date.parse(value);
}
