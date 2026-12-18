import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { EVENTS } from "@/data/events";
import venueEvents from "@/data/venue-events.json";
import { reviewIcalSeries, SERIES_BYTE_LIMIT } from "@/lib/integrations/ical-series";

function readOriginal(path: string, max: number) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || !info.size || info.size > max) throw new Error("Invalid or oversized input");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

// Reuse the native response-index shape, but require the existing calendar
// owners. The separate native-venues job never captures this feed.
const indexSchema = z.object({
  schema_version: z.literal(1), publisher: z.enum(["warm-events", "event-archive"]),
  collection_complete: z.literal(true), capture_failed: z.literal(false),
  semantic_acceptance: z.literal(false),
  started_at: z.iso.datetime(), completed_at: z.iso.datetime(),
  source_revision: z.string(), source_run: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:.|-]{0,159}$/),
  source_attempt: z.string().regex(/^[1-9]\d*$/),
  selected_sources: z.array(z.string()),
  source_outcomes: z.array(z.object({ source_id: z.string(), status: z.string(), observed_at: z.string().optional() })),
  records: z.array(z.looseObject({ source_id: z.string() })).max(48),
});

/** Only open the exact original selected by the operator. No network or publication path. */
export function compareCalendarCapture(args: string[], now = new Date()) {
  const options = new Map<string, string>();
  for (const arg of args) {
    const parsed = /^--(index|index-sha256|select|source-revision|days)=(.+)$/.exec(arg);
    if (!parsed || options.has(parsed[1])) throw new Error("Unknown or repeated option");
    options.set(parsed[1], parsed[2]);
  }
  const path = options.get("index");
  const selection = /^(heritage-frederick)@([a-f0-9]{64})$/.exec(options.get("select") ?? "");
  const days = options.get("days") ?? "90";
  if (!path || !selection || !/^[1-9]\d?$/.test(days)) throw new Error("Missing input or invalid horizon");
  const indexBytes = readOriginal(path, 128_000);
  const hash = createHash("sha256").update(indexBytes).digest("hex");
  if (hash !== options.get("index-sha256")) throw new Error("Index digest mismatch");
  const index = indexSchema.parse(JSON.parse(indexBytes.toString("utf8")));
  const [, source, digest] = selection;
  const outcomes = index.source_outcomes.filter(o => o.source_id === source);
  const matches = index.records.filter(o => o.source_id === source);
  const record = matches[0];
  if (index.source_revision !== options.get("source-revision") || !index.selected_sources.includes(source) ||
      outcomes.length !== 1 || outcomes[0].status !== "complete" || matches.length !== 1 ||
      record.body_state !== "captured" || record.source_sha256 !== digest ||
      typeof record.observed_at !== "string" || outcomes[0].observed_at !== record.observed_at ||
      Date.parse(index.started_at) > Date.parse(record.observed_at) ||
      Date.parse(record.observed_at) > Date.parse(index.completed_at) || Date.parse(index.completed_at) > now.getTime()) {
    throw new Error("Evidence does not match the selected source");
  }
  const number = index.records.indexOf(record) + 1;
  const file = String(number).padStart(3, "0") + "-" + digest + ".body";
  if (record.request_number !== number || record.evidence_file !== file) throw new Error("Wrong original");
  const review = reviewIcalSeries({
    schema_version: 1, publisher: index.publisher, source, source_revision: index.source_revision,
    run_id: index.source_run, run_attempt: Number(index.source_attempt),
    method: record.method, url: record.requested_url, response_url: record.final_url, status: record.status,
    observed_at: record.observed_at, sha256: digest, bytes: record.bytes,
  }, readOriginal(join(dirname(path), file), SERIES_BYTE_LIMIT), [...EVENTS, ...venueEvents], now, Number(days));
  return { index_sha256: hash, original: file, ...review };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(compareCalendarCapture(process.argv.slice(2)), null, 2));
  } catch {
    console.error("Calendar review stopped. Check the index, original bytes and limits in docs/ICAL_SERIES_REVIEW.md.");
    process.exitCode = 1;
  }
}
