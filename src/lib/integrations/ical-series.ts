/**
 * Private offline comparison only. No public loader imports this module.
 * The pilot expands a single registered calendar and never emits LiveEvents.
 */
import { createHash } from "node:crypto";
import ICAL from "ical.js";
import { z } from "zod";
import { isNonPublicListing, isRoutineRecurringClass, isVenueStatusNonEvent } from "@/lib/event-noise";
import { deriveEventStatus } from "@/lib/event-status";
import { isPublicEvent } from "@/lib/events/classify";
import { isEventWithinReadWindow } from "@/lib/events/visible";
import { parseICalResult } from "@/lib/ingest/parser";
import { easternDayKey, easternParts, easternWallToUtcISO } from "@/lib/tz";
import { LIVE_FEEDS, hasPublishedWeekdayConflict, liveEventDedupeKey, splitLocation } from "./ical-live";

const source = "heritage-frederick";
export const SERIES_BYTE_LIMIT = 1_000_000;
const receiptSchema = z.object({
  schema_version: z.literal(1),
  publisher: z.enum(["warm-events", "event-archive"]),
  source: z.literal(source),
  source_revision: z.string().regex(/^[0-9a-f]{40}$/),
  run_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:.|-]{0,159}$/),
  run_attempt: z.number().int().positive(),
  method: z.literal("GET"),
  url: z.string(),
  response_url: z.string(),
  status: z.literal(200),
  observed_at: z.iso.datetime(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive().max(SERIES_BYTE_LIMIT),
}).strict();

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time>;
type Baseline = { title: string; starts_at: string; venue_name: string };
type Occurrence = {
  uid: string;
  original_start: string;
  starts_at: string;
  eastern_day: string;
  all_day: boolean;
  moved: boolean;
  title: string;
  venue: string;
  venue_basis: "location" | "feed_default";
  comparison: "dated_entry" | "existing_event" | "series_overlap" | "review";
};

function stringField(component: Component, name: string) {
  const value = component.getFirstPropertyValue(name);
  return typeof value === "string" ? value.trim() : "";
}

// Keep the original wall clock in the iterator. A VTIMEZONE is optional in
// publisher exports, and the host's time zone must never supply the offset.
function instant(t: Time): string {
  if (t.zone === ICAL.Timezone.utcTimezone) return t.toJSDate().toISOString();
  const iso = easternWallToUtcISO(t.year, t.month, t.day, t.hour, t.minute, t.second);
  if (easternParts(new Date(iso)).hour !== t.hour ||
      easternParts(new Date(Date.parse(iso) + 3_600_000)).hour === t.hour) {
    throw new Error("Missing or ambiguous local hour");
  }
  return iso;
}

function dates(event: Component, name: string, allDay?: boolean) {
  return event.getAllProperties(name).flatMap(property => {
    const zone = property.getParameter("tzid");
    if (zone && zone !== "America/New_York") throw new Error("Unsupported time zone");
    if (property.getParameter("range")) throw new Error("Range override");
    return property.getValues().map((t: unknown, index) => {
      // Reject invalid dates that the library would otherwise roll forward.
      if (!(t instanceof ICAL.Time) || t.toString() !== property.toJSON()[index + 3] ||
          (allDay !== undefined && t.isDate !== allDay)) {
        throw new Error("Invalid date shape");
      }
      if (zone && t.zone === ICAL.Timezone.utcTimezone) throw new Error("Conflicting time zone");
      return t;
    });
  });
}

function starts(master: Component, first: Time, limit: string, budget: { left: number }) {
  if (master.hasProperty("exrule")) throw new Error("Incomplete or unsupported series");
  const values = new Set([instant(first)]);
  const extras = dates(master, "rdate", first.isDate);
  const exceptions = dates(master, "exdate", first.isDate).map(instant);
  if (extras.length + exceptions.length > 256) throw new Error("Date list limit");
  for (const extra of extras) values.add(instant(extra));
  const property = master.getFirstProperty("rrule");
  if (property) {
    const rule = property.getFirstValue();
    // Only iterate patterns known to progress. A per-output cap alone does
    // not guard a search inside next() for an impossible date.
    if (!(rule instanceof ICAL.Recur) ||
      !["DAILY", "WEEKLY", "MONTHLY"].includes(rule.freq) ||
      !Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 52 ||
      (rule.count !== null && (rule.count < 1 || rule.until !== null)) ||
      Object.keys(property.toJSON()[3]).some(key => !["freq", "interval", "count", "until", "byday", "wkst"].includes(key))) {
      throw new Error("Unsupported recurrence rule");
    }
    const days = rule.parts.BYDAY ?? [];
    if (days.length > 7 || (rule.freq === "MONTHLY" && !days.length && first.day > 28) ||
      days.some(day => !(rule.freq === "MONTHLY" ? /^(?:-?[1-4])?(MO|TU|WE|TH|FR|SA|SU)$/ : /^(MO|TU|WE|TH|FR|SA|SU)$/).test(day))) {
      throw new Error("Unsupported weekday pattern");
    }
    // Compare UTC UNTIL to actual instants, including across Eastern DST.
    const until = rule.until ? instant(rule.until) : null;
    if (rule.until && (rule.until.isDate !== first.isDate || rule.until.toString() !== property.toJSON()[3].until)) {
      throw new Error("Invalid recurrence end");
    }
    const iteratorRule = rule.clone();
    iteratorRule.until = null;
    const iterator = iteratorRule.iterator(first.clone());
    for (let i = 0; ; i++) {
      if (i >= 2048 || --budget.left < 0) throw new Error("Iteration limit");
      const t = iterator.next();
      if (!t) break;
      const iso = instant(t);
      if (i === 0 && (iso !== instant(first) || (until && until < iso))) throw new Error("Start conflicts with rule");
      if (iso > limit || (until && iso > until)) break;
      values.add(iso);
    }
  }
  for (const skip of exceptions) values.delete(skip);
  return { values, exceptions };
}

function publicTitle(event: Component, inherited = "") {
  const title = stringField(event, "summary") || inherited;
  const status = stringField(event, "status").toUpperCase();
  const access = stringField(event, "class").toUpperCase();
  if (!title || title.length > 512 || (access && access !== "PUBLIC") || (status && status !== "CONFIRMED") ||
      deriveEventStatus(title, status) !== "scheduled" ||
      isNonPublicListing(title) || isRoutineRecurringClass(title) || isVenueStatusNonEvent(title) ||
      !isPublicEvent({ title, venue_name: stringField(event, "location") }) ||
      /\b(?:private|internal|staff only|members only|sold out|school show)\b/i.test(title)) return null;
  return title;
}

export function reviewIcalSeries(
  evidence: unknown, bytes: Buffer, existing: readonly Baseline[],
  now = new Date(), days = 90,
) {
  const receipt = receiptSchema.parse(evidence);
  const feed = LIVE_FEEDS.find(f => f.source === source);
  if (!feed || feed.url !== receipt.url || receipt.response_url !== feed.url ||
      receipt.bytes !== bytes.length || createHash("sha256").update(bytes).digest("hex") !== receipt.sha256 ||
      !Number.isFinite(now.getTime()) || Date.parse(receipt.observed_at) > now.getTime() ||
      !Number.isInteger(days) || days < 1 || days > 90) throw new Error("Unbound evidence or invalid review window");

  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  // ical.js silently treats a zero interval as one. Do not suggest dates
  // for a malformed rule, even if a second VEVENT would parse successfully.
  if (/^RRULE:.*\bINTERVAL=(?![1-9]\d*(?:;|\r?$))/im.test(text.replace(/\r?\n[ \t]/g, ""))) {
    throw new Error("Invalid interval");
  }
  const baseline = parseICalResult(text);
  if (!baseline.valid) throw new Error(baseline.error);
  const calendar = ICAL.Component.fromString(text);
  const entries = calendar.getAllSubcomponents("vevent");
  const method = stringField(calendar, "method").toUpperCase();
  if (calendar.name !== "vcalendar" || calendar.getAllProperties("method").length > 1 || (method && method !== "PUBLISH") || entries.length > 400) {
    throw new Error("Unsupported calendar");
  }
  const horizon = new Date(now.getTime() + days * 86_400_000);
  const dated = new Set(baseline.events.map(e =>
    liveEventDedupeKey(e.summary, new Date(e.startsAtUtc), splitLocation(e.rawLocation, feed.label).venue)));
  const known = new Set(existing.map(e => liveEventDedupeKey(e.title, new Date(e.starts_at), e.venue_name)));
  const groups = new Map<string, Component[]>();
  for (const entry of entries) {
    const uid = stringField(entry, "uid");
    if (!uid || uid.length > 512 || entry.getAllProperties("uid").length !== 1) throw new Error("Missing or ambiguous event identity");
    const group = groups.get(uid) ?? [];
    group.push(entry);
    groups.set(uid, group);
  }

  const rows: Occurrence[] = [];
  const held: { uid: string; reason: string; original_start?: string }[] = [];
  const seen = new Set<string>();
  const budget = { left: 10_000 };
  for (const [uid, group] of groups) {
    if (!group.some(c => c.hasProperty("rrule") || c.hasProperty("rdate") || c.hasProperty("recurrence-id"))) continue;
    const masters = group.filter(c => !c.hasProperty("recurrence-id"));
    const master = masters[0];
    const title = master && publicTitle(master);
    if (masters.length !== 1 || !title) {
      held.push({ uid, reason: "ambiguous_or_ineligible_master" });
      continue;
    }
    const pending: Omit<Occurrence, "comparison">[] = [];
    try {
      for (const event of group) {
        if (["rrule", "dtstart", "recurrence-id", "status", "summary", "class", "location"].some(
          key => event.getAllProperties(key).length > 1,
        )) throw new Error("Ambiguous fields");
      }
      const [first] = dates(master, "dtstart");
      if (!first) throw new Error("Missing master start");
      const allDay = first.isDate;
      let limit = horizon.toISOString();
      const overrides = new Map<string, Component>();
      for (const item of group) {
        if (item === master) continue;
        const id = instant(dates(item, "recurrence-id", allDay)[0]);
        if (overrides.has(id) || item.hasProperty("rrule") || item.hasProperty("rdate")) throw new Error("Ambiguous override");
        // A later occurrence can be moved INTO the review window. Verify
        // the original belongs to the series before considering its new date.
        if (id > limit && item.hasProperty("dtstart") &&
            instant(dates(item, "dtstart", allDay)[0]) <= horizon.toISOString()) limit = id;
        overrides.set(id, item);
      }
      const { values, exceptions } = starts(master, first, limit, budget);
      for (const skip of exceptions) held.push({ uid, reason: "excluded", original_start: skip });
      for (const original of values) {
        const override = overrides.get(original);
        overrides.delete(original);
        const detail = override ?? master;
        const name = override ? publicTitle(override, title) : title;
        if (!name) {
          held.push({ uid, reason: "cancelled_or_ineligible", original_start: original });
          continue;
        }
        const start = override ? instant(dates(override, "dtstart", allDay)[0]) : original;
        const date = new Date(start);
        if (!isEventWithinReadWindow({ starts_at: start, is_all_day: allDay }, now, horizon)) continue;
        if (hasPublishedWeekdayConflict(name, stringField(detail, "description"), date)) {
          held.push({ uid, reason: "weekday_conflict", original_start: original });
          continue;
        }
        const location = stringField(detail, "location") || stringField(master, "location");
        const locationVenue = splitLocation(location, "").venue;
        pending.push({ uid, original_start: original, starts_at: start, eastern_day: easternDayKey(date),
          all_day: allDay, moved: start !== original, title: name, venue: locationVenue || feed.label,
          venue_basis: locationVenue ? "location" : "feed_default" });
      }
      for (const id of overrides.keys()) {
        if (id <= limit) throw new Error("Unmatched override");
        held.push({ uid, reason: "outside_expansion", original_start: id });
      }
    } catch {
      held.push({ uid, reason: "unsupported_or_ambiguous_series" });
      continue;
    }
    if (rows.length + pending.length > 500) throw new Error("Review row limit exceeded");
    for (const row of pending) {
      const key = liveEventDedupeKey(row.title, new Date(row.starts_at), row.venue);
      const comparison = known.has(key) ? "existing_event" : dated.has(key) ? "dated_entry"
        : seen.has(key) ? "series_overlap" : "review";
      seen.add(key);
      rows.push({ ...row, comparison });
    }
  }
  rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { review_only: true, receipt, as_of: now.toISOString(), through: horizon.toISOString(),
    dated_entries: baseline.events.length, existing_rows: existing.length, held, rows };
}
