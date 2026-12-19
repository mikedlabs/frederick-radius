/**
 * Shared JSON-LD builders (June-9 deep audit P2: structured-data gaps).
 *
 * Detail pages carried Event/Place schema, but listings, categories, and
 * towns had none, and event times were emitted as UTC "Z" instants —
 * accepted by Google but local-offset form is preferred and
 * self-documents timezone correctness. Pure helpers; pages stringify
 * into a <script type="application/ld+json"> themselves.
 */

import { hoursForDate, isDisplayOnlyHours, unconfirmedHoliday } from "@/lib/hours";
import { HOURS_MAX_AGE_DAYS } from "@/lib/hours-freshness";
import { easternDayKey, easternWallToUtcISO } from "@/lib/tz";
import type { DayOfWeek, Hours } from "@/data/places";

const BASE = process.env.NEXT_PUBLIC_BASE_URL ?? "https://frederickradius.app";
const ET = "America/New_York";

const SCHEMA_DAY: Record<DayOfWeek, string> = {
  sun: "https://schema.org/Sunday",
  mon: "https://schema.org/Monday",
  tue: "https://schema.org/Tuesday",
  wed: "https://schema.org/Wednesday",
  thu: "https://schema.org/Thursday",
  fri: "https://schema.org/Friday",
  sat: "https://schema.org/Saturday",
};

export function absoluteSiteUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value, BASE).toString();
  } catch {
    return undefined;
  }
}

/**
 * Convert Radius's already freshness-gated structured hours into Schema.org.
 * Callers must pass the decorated place hours, never the raw provider schedule:
 * the decorated loader removes stale or unreviewed schedules first.
 */
export function openingHoursJsonLd(hours: Hours | undefined, observedAt?: string) {
  if (!hours || isDisplayOnlyHours(hours)) return undefined;
  const official = hours._official;
  const observation = official?.observed_at ?? observedAt;
  let bounds: { validFrom: string; validThrough: string } | undefined;
  if (observation) {
    const start = Date.parse(observation);
    const dayMs = 86_400_000;
    const expiry = official ? Date.parse(official.expires_at) : start + HOURS_MAX_AGE_DAYS * dayMs;
    if (!Number.isFinite(start) || !Number.isFinite(expiry)) return undefined;
    // A date-only schema cannot express a partial expiry day. Limit every
    // weekly claim to complete dates before the first unconfirmed holiday.
    const observedDay = easternDayKey(new Date(start));
    const validFrom = official && official.coverage_from > observedDay ? official.coverage_from : observedDay;
    const expiryDay = easternDayKey(new Date(expiry));
    const weekday: DayOfWeek[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    const first = Date.parse(validFrom + "T12:00:00Z");
    if (!Number.isFinite(first)) return undefined;
    let validThrough: string | undefined;
    for (let i = 0; i <= HOURS_MAX_AGE_DAYS; i++) {
      const day = new Date(first + i * dayMs);
      const date = day.toISOString().slice(0, 10);
      if (date >= expiryDay || (official && date > official.coverage_through) || unconfirmedHoliday(hours, date)) break;
      const windows = hours[weekday[day.getUTCDay()]] ?? [];
      const spills = windows.some(w => w.close !== "00:00" && w.close < w.open);
      if (spills && unconfirmedHoliday(hours, new Date(day.getTime() + dayMs).toISOString().slice(0, 10))) break;
      validThrough = date;
    }
    if (!validThrough) return undefined;
    bounds = { validFrom, validThrough };
  }
  const rows = (Object.keys(SCHEMA_DAY) as DayOfWeek[]).flatMap((day) =>
    (hours[day] ?? []).map((window) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: SCHEMA_DAY[day],
      opens: window.open,
      closes: window.close,
      ...bounds,
    })),
  );
  return rows.length > 0 ? rows : undefined;
}

/** Date-specific closure facts override normal weekday schema hours. */
export function specialOpeningHoursJsonLd(hours: Hours | undefined) {
  const evidence = hours?._official;
  if (!hours || !evidence || isDisplayOnlyHours(hours)) return undefined;
  const expiryDay = easternDayKey(new Date(evidence.expires_at));
  const rows = evidence.exceptions.flatMap((exception) => {
    if (exception.date < evidence.coverage_from || exception.date >= expiryDay || exception.date > evidence.coverage_through) return [];
    const [year, month, day] = exception.date.split("-").map(Number);
    const windows = hoursForDate(hours, new Date(easternWallToUtcISO(year, month, day, 12, 0)));
    if (!windows) return [];
    return (windows.length ? windows : [{ open: "00:00", close: "00:00" }]).map((window) => ({
      "@type": "OpeningHoursSpecification", validFrom: exception.date, validThrough: exception.date,
      opens: window.open, closes: window.close,
    }));
  });
  return rows.length ? rows : undefined;
}

/**
 * "2026-06-11T21:00:00.000Z" → "2026-06-11T17:00:00-04:00": the same
 * instant expressed in Eastern wall time with its UTC offset (DST-aware
 * via Intl longOffset). Returns undefined for missing/garbage input so
 * callers can spread it straight into a schema object.
 */
export function easternOffsetIso(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(+d)) return undefined;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: ET,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "longOffset",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  let off = String(parts.timeZoneName ?? "").replace("GMT", "");
  // Normalize "−4" / "-4" / "-04" → "-04:00"; empty (UTC) → "+00:00".
  const m = off.match(/^([+-])(\d{1,2})(?::(\d{2}))?$/);
  off = m ? `${m[1]}${m[2].padStart(2, "0")}:${m[3] ?? "00"}` : "+00:00";
  const hour = String(Number(parts.hour) % 24).padStart(2, "0");
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:${parts.second}${off}`;
}

type Crumb = { name: string; path: string };

export function breadcrumbJsonLd(items: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${BASE}${it.path}`,
    })),
  };
}

/** ItemList of site URLs — for /events and category collection pages. */
export function itemListJsonLd(name: string, items: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      url: `${BASE}${it.path}`,
    })),
  };
}

/**
 * Serialize a JSON-LD object for SAFE embedding inside a
 * `<script type="application/ld+json">` tag.
 *
 * Bare `JSON.stringify` does not escape `<`, `>`, `&`, or the U+2028/U+2029
 * line separators. A third-party-feed field containing `</script>` (or even a
 * lone `</script` with no `>`, which our balanced-tag stripper leaves intact)
 * therefore terminates the script element verbatim, and the HTML parser reads
 * everything after as live markup — a stored-XSS vector for any place/event
 * title, venue, organizer, or address we don't control. Escaping these few
 * characters to their `\uXXXX` form keeps the payload byte-identical to a JSON
 * parser while making a tag break-out impossible. Route EVERY
 * `dangerouslySetInnerHTML` JSON-LD emit through this.
 */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
