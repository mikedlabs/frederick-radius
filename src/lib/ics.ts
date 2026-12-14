/**
 * Single source of truth for iCalendar (.ics) generation. Used by both
 * the static per-seed-event route and the client-side "Add to calendar"
 * on every event card (live/aggregated events have no static route, so
 * the explorer needs a pure builder it can run in the browser).
 *
 * RFC 5545: CRLF line endings, UTC timestamps with a trailing Z for
 * timed events, and VALUE=DATE with a non-inclusive DTEND for all-day
 * events (a one-day fest is DTSTART today, DTEND tomorrow).
 */

export type IcsInput = {
  /** Stable id; becomes the UID. */
  uid: string;
  title: string;
  /** ISO 8601. */
  starts_at: string;
  /** Exclusive end, only when published. A timed DTSTART can stand alone. */
  ends_at?: string;
  /** A date reminder should not mark a full day as busy. */
  transparent?: boolean;
  description?: string;
  venue_name?: string;
  address?: string;
  /** Absolute canonical URL for the event. */
  url?: string;
  /** All-day events use a date-only DTSTART/DTEND in America/New_York. */
  all_day?: boolean;
};

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

/** UTC stamp form: 20260514T180000Z. */
function utcStamp(iso: string): string {
  const d = new Date(iso);
  return (
    d.getUTCFullYear().toString() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    "T" +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    "Z"
  );
}

/** Calendar date in America/New_York as a [y, m, d] tuple. */
function nyParts(iso: string): [number, number, number] {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [year, month, day] = iso.split("-").map(Number);
    return [year, month, day];
  }
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? "0");
  return [get("year"), get("month"), get("day")];
}

/** YYYYMMDD for a date-only value. */
function dateValue(y: number, m: number, d: number): string {
  return `${y}${pad(m)}${pad(d)}`;
}

/** The day after [y,m,d], computed in UTC integer space (TZ-safe). */
function nextDay(y: number, m: number, d: number): [number, number, number] {
  const t = new Date(Date.UTC(y, m - 1, d) + 86_400_000);
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
}

/** RFC 5545 TEXT escaping for SUMMARY/DESCRIPTION/LOCATION. */
function escapeText(s: string): string {
  return s.replace(/[\\,;]/g, "\\$&").replace(/\r?\n/g, "\\n");
}

/** The VEVENT block for one event — shared by the single-event download
 *  and the multi-event subscription feeds. */
function veventLines(input: IcsInput): string[] {
  const lines: string[] = [
    "BEGIN:VEVENT",
    `UID:${input.uid}@frederickradius.app`,
    `DTSTAMP:${utcStamp(new Date().toISOString())}`,
  ];

  if (input.all_day) {
    const start = nyParts(input.starts_at);
    const first = dateValue(...start);
    let exclusiveEnd = dateValue(...nextDay(...start));
    const end = input.ends_at;
    if (end && Date.parse(end) > Date.parse(input.starts_at)) {
      // A date is already exclusive. For a timestamp, advance the last
      // included local day so a midnight cutoff never adds an extra day.
      const after = /^\d{4}-\d{2}-\d{2}$/.test(end)
        ? nyParts(end)
        : nextDay(...nyParts(new Date(Date.parse(end) - 1).toISOString()));
      const candidate = dateValue(...after);
      if (candidate > first) exclusiveEnd = candidate;
    }
    lines.push(`DTSTART;VALUE=DATE:${first}`, `DTEND;VALUE=DATE:${exclusiveEnd}`);
  } else {
    const start = utcStamp(input.starts_at);
    lines.push(`DTSTART:${start}`);
    if (input.ends_at && Date.parse(input.ends_at) > Date.parse(input.starts_at)) {
      const end = utcStamp(input.ends_at);
      if (end > start) lines.push(`DTEND:${end}`);
    }
  }

  if (input.transparent) lines.push("TRANSP:TRANSPARENT");
  lines.push(`SUMMARY:${escapeText(input.title)}`);

  const descParts: string[] = [];
  if (input.description?.trim()) descParts.push(input.description.trim());
  if (input.url) descParts.push(input.url);
  if (descParts.length) {
    lines.push(`DESCRIPTION:${descParts.map(escapeText).join("\\n\\n")}`);
  }

  const loc = [input.venue_name, input.address].filter(Boolean).join(", ");
  if (loc) lines.push(`LOCATION:${escapeText(loc)}`);
  if (input.url) lines.push(`URL:${input.url}`);

  lines.push("END:VEVENT");
  return lines;
}

export function buildIcs(input: IcsInput): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Frederick Radius//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...veventLines(input),
    "END:VCALENDAR",
  ].join("\r\n");
}

/**
 * A SUBSCRIBABLE calendar: many VEVENTs under one X-WR-CALNAME, with the
 * refresh hints Apple/Google/Outlook honor (REFRESH-INTERVAL is RFC 7986;
 * X-PUBLISHED-TTL is the de-facto legacy spelling). Subscribed via a
 * webcal:// link, the calendar app re-fetches on its own — the county's
 * events keep themselves current on the user's own calendar.
 */
export function buildIcsFeed(name: string, inputs: IcsInput[]): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Frederick Radius//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "X-WR-TIMEZONE:America/New_York",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
    ...inputs.flatMap(veventLines),
    "END:VCALENDAR",
  ].join("\r\n");
}
