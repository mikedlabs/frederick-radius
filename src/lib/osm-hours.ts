import type { DayOfWeek, Hours, HoursWindow, Place } from "@/data/places";
import { HOURS_MAX_AGE_DAYS, isHoursFresh } from "@/lib/hours-freshness";
import { WEEKDAYS } from "@/lib/official-hours";
import { mayPublishVisitabilityHours } from "@/lib/hours-visitability";

export type OsmHoursRecord = {
  slug: string;
  osm_type: "node" | "way" | "relation";
  osm_id: number;
  osm_name: string;
  raw_opening_hours: string;
  observed_at: string;
  expires_at: string;
  hours: Hours;
};

export type OsmHoursArtifact = {
  schema_version: 1;
  generated_at: string;
  places: OsmHoursRecord[];
};

const VALID_STAMP = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));

const VALID_CLOCK = (value: unknown): value is string =>
  typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

const OSM_DAY_MAP: Record<string, DayOfWeek> = {
  mo: "mon",
  mon: "mon",
  tu: "tue",
  tue: "tue",
  we: "wed",
  wed: "wed",
  th: "thu",
  thu: "thu",
  fr: "fri",
  fri: "fri",
  sa: "sat",
  sat: "sat",
  su: "sun",
  sun: "sun",
};

function expandOsmDays(spec: string): DayOfWeek[] | null {
  const days: DayOfWeek[] = [];
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const range = part.match(/^(Mo|Mon|Tu|Tue|We|Wed|Th|Thu|Fr|Fri|Sa|Sat|Su|Sun)\s*[-–—]\s*(Mo|Mon|Tu|Tue|We|Wed|Th|Thu|Fr|Fri|Sa|Sat|Su|Sun)$/i);
    if (range) {
      const start = OSM_DAY_MAP[range[1].toLowerCase()];
      const end = OSM_DAY_MAP[range[2].toLowerCase()];
      const si = WEEKDAYS.indexOf(start);
      const ei = WEEKDAYS.indexOf(end);
      if (si < 0 || ei < 0) return null;
      let idx = si;
      for (let step = 0; step < 7; step++) {
        days.push(WEEKDAYS[idx]);
        if (idx === ei) break;
        idx = (idx + 1) % 7;
      }
      continue;
    }
    const single = OSM_DAY_MAP[part.toLowerCase()];
    if (!single) return null;
    days.push(single);
  }
  return days.length > 0 ? days : null;
}

function normalizeOsmClock(hh: string, mm: string): string | null {
  const h = Number(hh);
  const m = Number(mm);
  if (h === 24 && m === 0) return "23:59";
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Conservative parser for standard OpenStreetMap `opening_hours` tags.
 * Accepts unambiguous weekly rules (`Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off`)
 * and rejects conditional/seasonal/month-gated rules rather than guessing.
 */
export function parseOsmOpeningHours(raw: string): Hours | null {
  const trimmed = raw.trim().replace(/[–—]/g, "-").replace(/;+\s*$/, "");
  if (!trimmed || trimmed.length > 260) return null;
  if (/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|PH|SH|sunrise|sunset|dusk|dawn|by appointment|appointment|varies|seasonal)\b/i.test(trimmed)) {
    return null;
  }
  if (/^24\/7$/i.test(trimmed)) {
    const all: Hours = {};
    for (const day of WEEKDAYS) all[day] = [{ open: "00:00", close: "23:59" }];
    return all;
  }

  const schedule: Partial<Record<DayOfWeek, HoursWindow[]>> = {};
  const rules = trimmed.split(";").map((s) => s.trim()).filter(Boolean);
  if (rules.length === 0) return null;

  for (const rule of rules) {
    // Bare time-only rule applies to every day (e.g. "08:00-18:00").
    const bareTime = rule.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (bareTime) {
      const open = normalizeOsmClock(bareTime[1], bareTime[2]);
      const close = normalizeOsmClock(bareTime[3], bareTime[4]);
      if (!open || !close || open === close) return null;
      for (const day of WEEKDAYS) schedule[day] = [{ open, close }];
      continue;
    }

    const dayRule = rule.match(/^((?:Mo|Mon|Tu|Tue|We|Wed|Th|Thu|Fr|Fri|Sa|Sat|Su|Sun)(?:\s*[-,]\s*(?:Mo|Mon|Tu|Tue|We|Wed|Th|Thu|Fr|Fri|Sa|Sat|Su|Sun))*)\s*:?\s+(.+)$/i);
    if (!dayRule) return null;
    const days = expandOsmDays(dayRule[1]);
    if (!days) return null;
    const rhs = dayRule[2].trim();

    if (/^(?:off|closed)$/i.test(rhs)) {
      for (const day of days) schedule[day] = [];
      continue;
    }

    const windows: HoursWindow[] = [];
    for (const span of rhs.split(",").map((s) => s.trim()).filter(Boolean)) {
      const match = span.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
      if (!match) return null;
      const open = normalizeOsmClock(match[1], match[2]);
      const close = normalizeOsmClock(match[3], match[4]);
      if (!open || !close || open === close) return null;
      if (close < open && close > "04:00") return null;
      windows.push({ open, close });
    }
    if (windows.length === 0 || windows.length > 2) return null;
    for (const day of days) schedule[day] = windows;
  }

  let hasOpenDay = false;
  const out: Hours = {};
  for (const day of WEEKDAYS) {
    const slots = schedule[day] ?? [];
    if (slots.length > 0) hasOpenDay = true;
    out[day] = slots;
  }
  return hasOpenDay ? out : null;
}

export function osmHoursExpiry(observedAt: string): string {
  return new Date(Date.parse(observedAt) + HOURS_MAX_AGE_DAYS * 86_400_000).toISOString();
}

export function validateOsmHoursArtifact(value: unknown): asserts value is OsmHoursArtifact {
  const artifact = value as OsmHoursArtifact;
  if (
    !artifact ||
    typeof artifact !== "object" ||
    artifact.schema_version !== 1 ||
    !VALID_STAMP(artifact.generated_at) ||
    !Array.isArray(artifact.places)
  ) {
    throw new Error("Invalid OSM hours artifact.");
  }
  const seen = new Set<string>();
  for (const row of artifact.places) {
    if (
      !row ||
      typeof row !== "object" ||
      typeof row.slug !== "string" ||
      !row.slug.trim() ||
      seen.has(row.slug) ||
      !["node", "way", "relation"].includes(row.osm_type) ||
      typeof row.osm_id !== "number" ||
      !VALID_STAMP(row.observed_at) ||
      !VALID_STAMP(row.expires_at) ||
      !row.hours ||
      typeof row.hours !== "object" ||
      Object.keys(row.hours).length !== 7
    ) {
      throw new Error(`Invalid OSM hours record: ${String((row as { slug?: unknown })?.slug ?? "unknown")}`);
    }
    seen.add(row.slug);
    for (const day of WEEKDAYS) {
      const slots = row.hours[day];
      if (
        !Array.isArray(slots) ||
        slots.length > 2 ||
        slots.some((slot) => !VALID_CLOCK(slot.open) || !VALID_CLOCK(slot.close) || slot.open === slot.close)
      ) {
        throw new Error(`Invalid OSM hours window for ${row.slug}.`);
      }
    }
    if (!mayPublishVisitabilityHours(row.slug, row.hours, new Date(row.observed_at))) {
      throw new Error(`OSM hours require visitability review for ${row.slug}.`);
    }
  }
}

export type OsmHoursIndex = ReadonlyMap<string, OsmHoursRecord>;

export function indexOsmHoursArtifact(artifact: unknown): OsmHoursIndex | null {
  try {
    validateOsmHoursArtifact(artifact);
  } catch {
    return null;
  }
  return new Map(artifact.places.map((row) => [row.slug, row]));
}

export function osmHoursForPlace(
  place: Pick<Place, "slug">,
  index: OsmHoursIndex | null,
  now = new Date(),
): { hours: Hours; observedAt: string } | null {
  if (!index) return null;
  const record = index.get(place.slug);
  if (!record) return null;
  if (!isHoursFresh(record.observed_at, now) || now.getTime() > Date.parse(record.expires_at)) {
    return null;
  }
  if (!mayPublishVisitabilityHours(place.slug, record.hours, now)) return null;
  return { hours: record.hours, observedAt: record.observed_at };
}
