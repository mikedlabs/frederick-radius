import { easternDayKey } from "@/lib/tz";

export const COUNTY_TRANSIT_BULLETIN_URL =
  "https://www.frederickcountymd.gov/DocumentCenter/View/376188/102026-November-2026-Monthly-Digest";
export const COUNTY_TRANSIT_BULLETINS_INDEX_URL =
  "https://www.frederickcountymd.gov/225/Rider-Bulletins-News-Updates-Publication";
export const MARC_HOLIDAY_URL = "https://www.mta.maryland.gov/marc-holiday-service";

const cancellation = {
  kind: "cancelled",
  text: "Frederick County Transit has cancelled all service on Thursday, November 26 and Friday, November 27, 2026.",
} as const;

const saturday = {
  kind: "modified",
  text: "On Saturday, November 28, 2026, Connector buses run a holiday schedule from 7:15 a.m. to 7 p.m. Shuttles follow their regular Saturday schedules.",
} as const;

const christmasEve = {
  kind: "modified",
  text: "Frederick County Government observes Christmas Eve on Thursday, December 24, 2026. Meet the MARC shuttles do not operate; check Frederick County TransIT rider bulletins for Connector and Shuttle holiday closures.",
} as const;

const christmasDay = {
  kind: "cancelled",
  text: "Frederick County TransIT does not operate on Christmas Day, Friday, December 25, 2026.",
} as const;

const newYearsEve = {
  kind: "modified",
  text: "On New Year's Eve, Thursday, December 31, 2026, Meet the MARC shuttles operate and meet MARC Train 875 at Point of Rocks. Check Frederick County TransIT rider bulletins for any Connector schedule adjustments.",
} as const;

const newYearsDay = {
  kind: "cancelled",
  text: "Frederick County TransIT does not operate on New Year's Day, Friday, January 1, 2027.",
} as const;

export const BRUNSWICK_CANCELLATION =
  "The MARC Brunswick Line has no service on November 26 or 27.";

export const BRUNSWICK_CHRISTMAS_EVE_NOTICE =
  "On Thursday, December 24, 2026, MARC runs its reduced R schedule on all three lines, and Frederick Transit Meet the MARC shuttles do not operate.";

export const BRUNSWICK_CHRISTMAS_CANCELLATION =
  "The MARC Brunswick Line has no service on Christmas Day, Friday, December 25, 2026.";

export const BRUNSWICK_NEW_YEARS_EVE_NOTICE =
  "On Thursday, December 31, 2026, MARC runs its reduced R schedule on all three lines; Frederick Transit Meet the MARC shuttles operate and meet Train 875 at Point of Rocks.";

export const BRUNSWICK_NEW_YEARS_CANCELLATION =
  "The MARC Brunswick Line has no service on New Year's Day, Friday, January 1, 2027.";

export function countyTransitBulletinUrlForDay(day: string | null): string {
  if (day && day >= "2026-12-21" && day <= "2027-01-01") {
    return COUNTY_TRANSIT_BULLETINS_INDEX_URL;
  }
  return COUNTY_TRANSIT_BULLETIN_URL;
}

export function brunswickHolidayService(day: string | null) {
  switch (day) {
    case "2026-11-26":
    case "2026-11-27":
      return { kind: "cancelled", notice: BRUNSWICK_CANCELLATION } as const;
    case "2026-12-24":
      return { kind: "reduced", notice: BRUNSWICK_CHRISTMAS_EVE_NOTICE } as const;
    case "2026-12-25":
      return { kind: "cancelled", notice: BRUNSWICK_CHRISTMAS_CANCELLATION } as const;
    case "2026-12-31":
      return { kind: "reduced", notice: BRUNSWICK_NEW_YEARS_EVE_NOTICE } as const;
    case "2027-01-01":
      return { kind: "cancelled", notice: BRUNSWICK_NEW_YEARS_CANCELLATION } as const;
    default:
      return null;
  }
}

export function brunswickHolidayNotice(day: string | null): string | null {
  return brunswickHolidayService(day)?.notice ?? null;
}

/** Dated rider publications take precedence over conflicting regular GTFS trips. */
export function countyTransitException(day: string | null) {
  if (day === "2026-11-26" || day === "2026-11-27") return cancellation;
  if (day === "2026-11-28") return saturday;
  if (day === "2026-12-24") return christmasEve;
  if (day === "2026-12-25") return christmasDay;
  if (day === "2026-12-31") return newYearsEve;
  if (day === "2027-01-01") return newYearsDay;
  return null;
}

export function transitBulletinForDisplay(day: string) {
  if (day >= "2026-11-23" && day <= "2026-11-27") {
    return {
      period: "thanksgiving" as const,
      county: [cancellation.text, saturday.text],
      rail: BRUNSWICK_CANCELLATION,
      sourceUrl: COUNTY_TRANSIT_BULLETIN_URL,
    };
  }
  if (day === "2026-11-28") {
    return {
      period: "thanksgiving" as const,
      county: [saturday.text],
      rail: null,
      sourceUrl: COUNTY_TRANSIT_BULLETIN_URL,
    };
  }
  if (day >= "2026-12-21" && day <= "2026-12-25") {
    return {
      period: "winter-holidays" as const,
      county: [christmasEve.text, christmasDay.text],
      rail: `${BRUNSWICK_CHRISTMAS_EVE_NOTICE} ${BRUNSWICK_CHRISTMAS_CANCELLATION}`,
      sourceUrl: COUNTY_TRANSIT_BULLETINS_INDEX_URL,
    };
  }
  if (day >= "2026-12-26" && day <= "2026-12-31") {
    return {
      period: "winter-holidays" as const,
      county: [newYearsEve.text, newYearsDay.text],
      rail: `${BRUNSWICK_NEW_YEARS_EVE_NOTICE} ${BRUNSWICK_NEW_YEARS_CANCELLATION}`,
      sourceUrl: COUNTY_TRANSIT_BULLETINS_INDEX_URL,
    };
  }
  if (day === "2027-01-01") {
    return {
      period: "winter-holidays" as const,
      county: [newYearsDay.text],
      rail: BRUNSWICK_NEW_YEARS_CANCELLATION,
      sourceUrl: COUNTY_TRANSIT_BULLETINS_INDEX_URL,
    };
  }
  return null;
}

export function brunswickCancelled(day: string | null): boolean {
  return brunswickHolidayService(day)?.kind === "cancelled";
}

// Exact instants avoid repeated time-zone conversions for large live stop feeds.
const CLOSED_FROM = Date.parse("2026-11-26T00:00:00-05:00");
const SATURDAY = Date.parse("2026-11-28T00:00:00-05:00");
const CONNECTORS_START = Date.parse("2026-11-28T07:15:00-05:00");
const CONNECTORS_END = Date.parse("2026-11-28T19:00:00-05:00");
const SUNDAY = Date.parse("2026-11-29T00:00:00-05:00");
const CHRISTMAS_START = Date.parse("2026-12-25T00:00:00-05:00");
const CHRISTMAS_END = Date.parse("2026-12-26T00:00:00-05:00");
const NEW_YEARS_START = Date.parse("2027-01-01T00:00:00-05:00");
const NEW_YEARS_END = Date.parse("2027-01-02T00:00:00-05:00");

export function countyServiceCancelled(atMs: number, gtfsStartDate?: string | null): boolean {
  return (
    (atMs >= CLOSED_FROM && atMs < SATURDAY) ||
    (atMs >= CHRISTMAS_START && atMs < CHRISTMAS_END) ||
    (atMs >= NEW_YEARS_START && atMs < NEW_YEARS_END) ||
    gtfsStartDate === "20261126" ||
    gtfsStartDate === "20261127" ||
    gtfsStartDate === "20261225" ||
    gtfsStartDate === "20270101"
  );
}

export function countyRidePermitted(atMs: number, shuttle: boolean): boolean {
  if (atMs >= CHRISTMAS_START && atMs < CHRISTMAS_END) return false;
  if (atMs >= NEW_YEARS_START && atMs < NEW_YEARS_END) return false;
  if (atMs < CLOSED_FROM || atMs >= SUNDAY) return true;
  if (atMs < SATURDAY) return false;
  return shuttle || (atMs >= CONNECTORS_START && atMs <= CONNECTORS_END);
}

export function requestedHolidayTransitDay(query: string, requestedDate: string | null, now: Date): string | null {
  const today = easternDayKey(now);
  const year = query.match(/\b(20\d{2})\b/)?.[1];

  if (/\bthanksgiving\b/i.test(query)) {
    if (year ? year !== "2026" : today < "2026-11-01" || today > "2026-11-28") return null;
    if (/\b(?:saturday|two days) after thanksgiving\b/i.test(query)) return "2026-11-28";
    if (/\b(?:day|friday) after thanksgiving\b/i.test(query)) return "2026-11-27";
    return countyTransitException(requestedDate) ? requestedDate : "2026-11-26";
  }

  if (/\bchristmas\s+eve\b/i.test(query)) {
    if (year ? year !== "2026" : today < "2026-11-29" || today > "2026-12-25") return null;
    return "2026-12-24";
  }

  if (/\bchristmas\b/i.test(query)) {
    if (year ? year !== "2026" : today < "2026-11-29" || today > "2026-12-25") return null;
    return "2026-12-25";
  }

  if (/\bnew\s+year(?:'s)?\s+eve\b/i.test(query)) {
    if (year ? year !== "2026" : today < "2026-11-29" || today > "2027-01-01") return null;
    return "2026-12-31";
  }

  if (/\bnew\s+year(?:'s)?(?:\s+day)?\b/i.test(query)) {
    if (year ? year !== "2027" : today < "2026-11-29" || today > "2027-01-01") return null;
    return "2027-01-01";
  }

  return requestedDate ?? today;
}
