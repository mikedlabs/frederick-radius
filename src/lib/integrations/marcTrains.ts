/**
 * MARC Brunswick Line — next trains at the four Frederick County
 * stations, schedule-backed with a realtime delay overlay.
 *
 * The static schedule (src/data/marc-schedule.json, built by
 * scripts/build-marc-schedule.ts) gives the day's scheduled departures
 * per platform. The realtime GTFS-RT trip-updates feed, decoded live and
 * cached ~30s, overlays the predicted time so the card reads "on time"
 * or "+6 min". Schedule-backed because the Brunswick Line is sparse
 * commuter service: a realtime-only card would be blank most of the day.
 *
 * No env key (the feeds are public). Every external read fails soft to
 * an empty result so a feed hiccup never breaks the page.
 *
 * The schedule + calendar logic is pure and unit-tested. Only the
 * protobuf fetch/decode is server-only.
 */
import { brunswickHolidayService } from "@/lib/transit-service-calendar";
import { gtfsRealtime } from "@/lib/integrations/gtfsRealtimeBindings";
import SCHEDULE from "@/data/marc-schedule.json";
import {
  MARC_STATIONS,
  MARC_STOP_IDS,
  type MarcStation,
  type MarcDirection,
} from "@/data/marc-stations";
import { easternWallToUtcISO } from "@/lib/tz";

const TRIP_UPDATES_URL =
  "https://mdotmta-gtfs-rt.s3.amazonaws.com/MARC+RT/marc-tu.pb";
const ALERTS_URL = "https://feeds.mta.maryland.gov/alerts.pb";
/** Brunswick Line route_id from the GTFS routes.txt. */
const BRUNSWICK_ROUTE_ID = "11704";
const BRUNSWICK_REDUCED_SERVICE_ID = "101BrunswickR";

type ScheduledDep = {
  t: string;
  min: number;
  svc: string;
  head: string;
  trip: string;
};
type ScheduleJson = {
  calendar: Record<string, { days: number[]; start: string; end: string }>;
  exceptions: Record<string, { added: string[]; removed: string[] }>;
  stops: Record<string, ScheduledDep[]>;
};
const SCHED = SCHEDULE as unknown as ScheduleJson;

// ── Pure schedule logic (unit-tested) ────────────────────────────

/**
 * Eastern-time parts of an instant: the GTFS service-date as YYYYMMDD,
 * the weekday Monday-first (0=Mon .. 6=Sun, matching calendar.days), and
 * minutes from midnight.
 */
export function etNowParts(now: Date): {
  ymd: string;
  weekday: number;
  minutes: number;
} {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hour12: false,
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  const WEEKDAY: Record<string, number> = {
    Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6,
  };
  return {
    ymd: `${p.year}${p.month}${p.day}`,
    weekday: WEEKDAY[p.weekday] ?? 0,
    minutes: (Number(p.hour) % 24) * 60 + Number(p.minute),
  };
}

/**
 * Service IDs running on a given Eastern date: those whose weekly
 * calendar covers the weekday and date range, then calendar_dates
 * exceptions applied (removed pulled out, added folded in). Null means the
 * schedule cannot say: a reviewed reduced service with insufficient GTFS
 * support, or a date the published timetable does not cover.
 */
export function activeServiceIds(
  ymd: string,
  weekday: number,
  sched: ScheduleJson = SCHED,
): Set<string> | null {
  const active = new Set<string>();
  const serviceDate = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
  const holiday = brunswickHolidayService(serviceDate);
  if (holiday?.kind === "cancelled") return active;
  const ex = sched.exceptions[ymd];
  if (holiday?.kind === "reduced") {
    const id = BRUNSWICK_REDUCED_SERVICE_ID;
    const period = sched.calendar[id];
    const inRange = period && period.start <= ymd && ymd <= period.end;
    const countyRows = [...MARC_STOP_IDS].flatMap((stop) => sched.stops[stop] ?? []);
    // A missing pattern or a conflicting dated override leaves the board unknown.
    if ((!inRange && !ex?.added.includes(id)) || ex?.removed.includes(id)
      || !countyRows.some((row) => row.svc === id)
      || countyRows.some((row) => row.svc !== id && ex?.added.includes(row.svc))) return null;
    return new Set([id]);
  }
  const covered = Object.values(sched.calendar).some((c) => c.start <= ymd && ymd <= c.end);
  if (!covered && !ex) return null;
  for (const [svc, c] of Object.entries(sched.calendar)) {
    if (c.days[weekday] === 1 && ymd >= c.start && ymd <= c.end) active.add(svc);
  }
  if (ex) {
    for (const s of ex.removed) active.delete(s);
    for (const s of ex.added) active.add(s);
  }
  return active;
}

export type NextDeparture = {
  t: string;
  min: number;
  headsign: string;
  trip: string;
};

/**
 * The next `limit` scheduled departures at a stop at or after `minutes`,
 * among services active today. Deduplicates replacement-service trips
 * that share the same time and headsign.
 */
export function nextScheduled(
  stopId: string,
  minutes: number,
  active: Set<string>,
  limit: number,
  sched: ScheduleJson = SCHED,
): NextDeparture[] {
  const deps = sched.stops[stopId] ?? [];
  const out: NextDeparture[] = [];
  const seen = new Set<string>();
  for (const d of deps) {
    if (d.min < minutes) continue;
    if (!active.has(d.svc)) continue;
    const key = `${d.t}|${d.head}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ t: d.t, min: d.min, headsign: d.head, trip: d.trip });
    if (out.length >= limit) break;
  }
  return out;
}

/** Static map pins never need realtime predictions. A null departure list
 * distinguishes an unverified schedule from a known day with no trips left. */
export function scheduledMarcStationPins(now: Date, sched: ScheduleJson = SCHED) {
  const { ymd, weekday, minutes } = etNowParts(now);
  const active = activeServiceIds(ymd, weekday, sched);
  return MARC_STATIONS.map((station) => ({
    name: station.name,
    lng: station.lng,
    lat: station.lat,
    departures: active === null ? null : [
      ...nextScheduled(station.stopIds.eb, minutes, active, 2, sched),
      ...nextScheduled(station.stopIds.wb, minutes, active, 2, sched),
    ]
      .sort((a, b) => a.min - b.min)
      .slice(0, 3)
      .map((departure) => ({
        clock: formatMarcClock(departure.t),
        headsign: departure.headsign
          .toLowerCase()
          .replace(/\b[a-z]/g, (letter) => letter.toUpperCase()),
      })),
  }));
}

// ── Realtime overlay (server-only) ───────────────────────────────

function toNum(v: number | Long | null | undefined): number | null {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const n = (v as { toNumber?: () => number }).toNumber?.();
  return typeof n === "number" ? n : null;
}
// Minimal Long shape (protobufjs) so we avoid an any.
type Long = { toNumber: () => number };

/**
 * Predicted departure epoch (seconds) per `${trip}|${stop}` from the
 * realtime trip-updates feed. Empty map on any failure.
 */
async function getTripPredictions(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const res = await fetch(TRIP_UPDATES_URL, {
      next: { revalidate: 30 },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return map;
    const buf = new Uint8Array(await res.arrayBuffer());
    const feed = gtfsRealtime.FeedMessage.decode(buf);
    for (const e of feed.entity) {
      const tu = e.tripUpdate;
      const trip = tu?.trip?.tripId;
      if (!tu || !trip) continue;
      for (const stu of tu.stopTimeUpdate ?? []) {
        const stop = stu.stopId;
        if (!stop || !MARC_STOP_IDS.has(stop)) continue;
        const sec = toNum(stu.departure?.time ?? stu.arrival?.time);
        if (sec != null) map.set(`${trip}|${stop}`, sec);
      }
    }
  } catch {
    // network / decode hiccup — schedule-only board still renders
  }
  return map;
}

export type MarcDeparture = {
  scheduled: string;
  headsign: string;
  /** Live predicted clock time when the realtime feed has it. */
  predicted?: string;
  /** Minutes late (positive) or early (negative); absent when no live data. */
  delayMin?: number;
  live: boolean;
  /** Unix seconds of the effective departure: the predicted instant when the
   *  realtime feed has it, otherwise the scheduled one. Lets a client count
   *  down without re-deriving Eastern time. */
  epoch?: number;
};

/**
 * Minutes until a MARC departure, read from a client clock (`nowMs`, from the
 * 1s tick) so there is never a Date.now() in render. `epoch` is unix SECONDS.
 * Mirrors NextStopsBoard's etaMins: null when there is no epoch, the clock has
 * not ticked yet, or the value is stale/implausible, so the caller shows a
 * clock time instead of a countdown.
 */
export function marcCountdownMins(epoch: number | undefined, nowMs: number): number | null {
  if (epoch == null || nowMs === 0) return null;
  const mins = Math.round((epoch * 1000 - nowMs) / 60000);
  if (mins < 0 || mins > 24 * 60) return null;
  return mins;
}

export type MarcStationBoard = {
  station: MarcStation;
  departures: Record<MarcDirection, MarcDeparture[]>;
};

export type MarcBoard = {
  stations: MarcStationBoard[];
  /** Null when scheduled departures cannot be established. */
  serviceToday: boolean | null;
};

/** Normalize GTFS's 24-hour HH:MM strings for display. Realtime clocks from
 * Intl are already 12-hour labels; accepting those too keeps this safe at the
 * overlay seam and makes every Pulse/MARC surface speak one clock format. */
export function formatMarcClock(value: string): string {
  const raw = value.trim();
  if (/\b(?:AM|PM)\b/i.test(raw)) return raw.replace(/\b(am|pm)\b/i, (v) => v.toUpperCase());
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return raw;
  const hour24 = Number(match[1]);
  if (!Number.isInteger(hour24) || hour24 < 0 || hour24 > 23) return raw;
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${match[2]} ${hour24 < 12 ? "AM" : "PM"}`;
}

/** Display-clock minutes, used only to compare same-day departures. Supports
 * both raw GTFS 24-hour values and the normalized 12-hour labels. */
export function marcClockMinutes(value: string): number {
  const twelve = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (twelve) {
    let hour = Number(twelve[1]) % 12;
    if (/pm/i.test(twelve[3])) hour += 12;
    return hour * 60 + Number(twelve[2]);
  }
  const twentyFour = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFour) return Number(twentyFour[1]) * 60 + Number(twentyFour[2]);
  return Number.POSITIVE_INFINITY;
}

/** Format an epoch-seconds instant as an Eastern HH:MM clock label. */
function etClock(epochSec: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(epochSec * 1000));
}

/**
 * The next-train board for all four county stations, both directions,
 * schedule-backed with realtime delays overlaid. Returns up to two
 * upcoming departures per direction.
 */
export async function getMarcBoard(
  now: Date,
  sched: ScheduleJson = SCHED,
): Promise<MarcBoard> {
  const { ymd, weekday, minutes } = etNowParts(now);
  const services = activeServiceIds(ymd, weekday, sched);
  const active = services ?? new Set<string>();
  // Whether ANY county stop has a scheduled train today (ignoring the
  // current time). Lets the UI show one honest "weekday commuter
  // service, none today" note on weekends instead of four empty cards.
  const serviceToday = services === null ? null : MARC_STATIONS.some((s) =>
    [s.stopIds.eb, s.stopIds.wb].some(
      (stop) => nextScheduled(stop, 0, active, 1, sched).length > 0,
    ),
  );
  const predictions = serviceToday ? await getTripPredictions() : new Map<string, number>();

  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(4, 6));
  const day = Number(ymd.slice(6, 8));

  const overlay = (dep: NextDeparture, stopId: string): MarcDeparture => {
    const scheduled = formatMarcClock(dep.t);
    // Absolute scheduled instant, computed for every departure so the client
    // countdown works even when the realtime feed has no prediction. GTFS may
    // carry after-midnight hours >= 24; easternWallToUtcISO/Date.UTC roll them
    // into the next day correctly.
    const [hh, mm] = dep.t.split(":").map(Number);
    const scheduledSec = Date.parse(easternWallToUtcISO(year, month, day, hh, mm)) / 1000;
    const predictedSec = predictions.get(`${dep.trip}|${stopId}`);
    if (predictedSec == null) {
      return { scheduled, headsign: dep.headsign, live: false, epoch: scheduledSec };
    }
    const delayMin = Math.round((predictedSec - scheduledSec) / 60);
    return {
      scheduled,
      headsign: dep.headsign,
      predicted: etClock(predictedSec),
      delayMin,
      live: true,
      epoch: predictedSec,
    };
  };

  const stations = MARC_STATIONS.map((station) => ({
    station,
    departures: {
      eb: nextScheduled(station.stopIds.eb, minutes, active, 2, sched).map((d) =>
        overlay(d, station.stopIds.eb),
      ),
      wb: nextScheduled(station.stopIds.wb, minutes, active, 2, sched).map((d) =>
        overlay(d, station.stopIds.wb),
      ),
    },
  }));
  return { stations, serviceToday };
}

export type MarcAlert = { header: string; description: string };

/**
 * Active Brunswick Line service alerts. Filtered to alerts whose
 * informed entities reference the Brunswick route or a county stop.
 * Empty on any failure.
 */
export async function getMarcAlerts(): Promise<MarcAlert[]> {
  try {
    const res = await fetch(ALERTS_URL, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return [];
    const feed = gtfsRealtime.FeedMessage.decode(new Uint8Array(await res.arrayBuffer()));
    const out: MarcAlert[] = [];
    for (const e of feed.entity) {
      const a = e.alert;
      if (!a) continue;
      const relevant = (a.informedEntity ?? []).some(
        (ie) => ie.routeId === BRUNSWICK_ROUTE_ID || (ie.stopId && MARC_STOP_IDS.has(ie.stopId)),
      );
      if (!relevant) continue;
      const header = a.headerText?.translation?.[0]?.text?.trim() ?? "";
      const description = a.descriptionText?.translation?.[0]?.text?.trim() ?? "";
      if (header || description) out.push({ header, description });
    }
    return out;
  } catch {
    return [];
  }
}
