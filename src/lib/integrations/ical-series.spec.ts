import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { compareCalendarCapture } from "../../../scripts/review-ical-series";
import { reviewIcalSeries } from "./ical-series";

const now = new Date("2026-03-01T09:00:00.000Z");
const url = "https://frederickhistory.org/events/?ical=1";
const hash = (input: Buffer) => createHash("sha256").update(input).digest("hex");
const start = "DTSTART;TZID=America/New_York:20260301T190000";
const weekly = "RRULE:FREQ=WEEKLY;BYDAY=SU;COUNT=5";
const event = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
const series = (...lines: string[]) => event("UID:tour", "SUMMARY:History Walk", start, weekly, ...lines);
const exception = (date: string, ...lines: string[]) => event("UID:tour", "RECURRENCE-ID;TZID=America/New_York:" + date, ...lines);

function capture(...entries: string[]) {
  const bytes = Buffer.from(["BEGIN:VCALENDAR", "VERSION:2.0", ...entries, "END:VCALENDAR", ""].join("\r\n"));
  const receipt = {
    schema_version: 1, publisher: "warm-events", source: "heritage-frederick", source_revision: "1".repeat(40),
    run_id: "147", run_attempt: 1, method: "GET", url, response_url: url, status: 200,
    observed_at: "2026-03-01T08:00:00.000Z", sha256: hash(bytes), bytes: bytes.length,
  };
  return { bytes, receipt };
}
function review(...entries: string[]) {
  const { bytes, receipt } = capture(...entries);
  return reviewIcalSeries(receipt, bytes, [], now);
}

describe("Heritage Frederick offline series review", () => {
  it("uses original Eastern wall time through DST, excludes exceptions and keeps showtimes distinct", () => {
    const result = review(
      series("EXDATE;TZID=America/New_York:20260315T190000", "RDATE;TZID=America/New_York:20260308T130000"),
      exception("20260322T190000", "STATUS:CANCELLED"),
      exception("20260329T190000", "DTSTART;TZID=America/New_York:20260330T180000", "SUMMARY:Moved tour", "LOCATION:Old Hall"),
    );
    expect(result.review_only).toBe(true);
    expect(result.rows.map(e => e.starts_at)).toEqual([
      "2026-03-02T00:00:00.000Z", "2026-03-08T17:00:00.000Z",
      "2026-03-08T23:00:00.000Z", "2026-03-30T22:00:00.000Z",
    ]);
    expect(result.rows[0]).toMatchObject({ eastern_day: "2026-03-01", comparison: "dated_entry" });
    expect(result.rows[1].comparison).toBe("review");
    expect(result.rows[3]).toMatchObject({ moved: true, original_start: "2026-03-29T23:00:00.000Z", title: "Moved tour", venue: "Old Hall" });
    expect(result.held.map(e => e.reason)).toEqual(["excluded", "cancelled_or_ineligible"]);
    expect(JSON.stringify(result)).not.toMatch(/ticket_status|is_free|last_verified_at|hero_image/);
  });

  it("honors UTC UNTIL against local occurrences, including the final instant", () => {
    const result = review(event("UID:one", "SUMMARY:Art Walk", start, "RRULE:FREQ=WEEKLY;UNTIL=20260308T230000Z"));
    expect(result.rows.map(r => r.eastern_day)).toEqual(["2026-03-01", "2026-03-08"]);
  });

  it("keeps UTC starts absolute over a clock change and date-only events on the named day", () => {
    const result = review(
      event("UID:utc", "SUMMARY:Night walk", "DTSTART:20260302T000000Z", "RRULE:FREQ=WEEKLY;COUNT=2"),
      event("UID:day", "SUMMARY:Family admission", "DTSTART;VALUE=DATE:20260307", "RRULE:FREQ=DAILY;COUNT=3"),
    );
    expect(result.rows.filter(r => r.uid === "utc").map(r => r.starts_at))
      .toEqual(["2026-03-02T00:00:00.000Z", "2026-03-09T00:00:00.000Z"]);
    expect(result.rows.filter(r => r.all_day).map(r => r.eastern_day))
      .toEqual(["2026-03-07", "2026-03-08", "2026-03-09"]);
  });

  it("flags overlaps with existing rows, single events and a second imported series", () => {
    const { receipt, bytes } = capture(series(), series().replace("UID:tour", "UID:second"),
      event("UID:single", "SUMMARY:History Walk", "DTSTART:20260315T230000Z"));
    const existing = [{ title: "History Walk", starts_at: "2026-03-08T19:00:00-04:00", venue_name: "Heritage Frederick" }];
    const rows = reviewIcalSeries(receipt, bytes, existing, now).rows;
    expect(rows.filter(r => r.uid === "tour").map(r => r.comparison))
      .toEqual(["dated_entry", "existing_event", "dated_entry", "review", "review"]);
    expect(rows.find(r => r.uid === "second" && r.eastern_day === "2026-03-22")?.comparison).toBe("series_overlap");
  });

  it.each(["CLASS:PRIVATE", "STATUS:CANCELLED", "STATUS:TENTATIVE"])("holds restricted series with %s", marker => {
    const result = review(series(marker));
    expect(result.rows).toHaveLength(0);
    expect(result.held).toHaveLength(1);
  });

  it.each(["Board Meeting", "Private Party", "Town Offices Closed", "Sold Out tour", "School Show"])("does not expand %s", title => {
    expect(review(series().replace("History Walk", title)).rows).toHaveLength(0);
  });

  it("holds a whole series on ambiguous identities, range overrides, unsupported rules or zones", () => {
    expect(review(series(), series()).rows).toHaveLength(0);
    expect(review(series(), exception("20260308T190000", start).replace(";TZID=", ";RANGE=THISANDFUTURE;TZID=")).rows).toHaveLength(0);
    for (const item of [series().replace("America/New_York", "Europe/Berlin"),
      series().replace(weekly, "RRULE:FREQ=SECONDLY"), series("RRULE:FREQ=DAILY"),
      series().replace(weekly, "RRULE:FREQ=DAILY").replace("20260301", "19900101")]) {
      expect(review(item).rows).toHaveLength(0);
    }
  });

  it("caps an open-ended series and rejects a longer horizon", () => {
    const { receipt, bytes } = capture(series().replace(weekly, "RRULE:FREQ=DAILY"));
    expect(reviewIcalSeries(receipt, bytes, [], now, 5).rows).toHaveLength(5);
    expect(() => reviewIcalSeries(receipt, bytes, [], now, 91)).toThrow();
  });

  it("rejects other sources, redirects, failed transfers, missing clocks or altered original bytes", () => {
    const { receipt, bytes } = capture(series());
    for (const change of [{ source: "fair" }, { publisher: "native-venues" }, { url: url + "x" }, { response_url: url + "x" },
      { status: 302 }, { run_attempt: 0 }, { source_revision: "old" }, { bytes: 2 },
      { observed_at: undefined }, { observed_at: "2027-01-01T00:00:00Z" }]) {
      expect(() => reviewIcalSeries({ ...receipt, ...change }, bytes, [], now)).toThrow();
    }
    expect(() => reviewIcalSeries(receipt, Buffer.alloc(bytes.length), [], now)).toThrow();
  });

  it("verifies dates moved into the window from beyond its ending boundary", () => {
    const { receipt, bytes } = capture(series(),
      exception("20260308T190000", "DTSTART;TZID=America/New_York:20260304T180000"));
    const result = reviewIcalSeries(receipt, bytes, [], now, 5);
    expect(result.rows.map(r => r.eastern_day)).toEqual(["2026-03-01", "2026-03-04"]);
    expect(result.rows[1]).toMatchObject({ moved: true, original_start: "2026-03-08T23:00:00.000Z" });
  });

  it("handles a monthly ordinal weekday and the fall clock change", () => {
    const { receipt, bytes } = capture(series().replace("20260301", "20261004")
      .replace(weekly, "RRULE:FREQ=MONTHLY;BYDAY=1SU;COUNT=2"));
    const rows = reviewIcalSeries(receipt, bytes, [], new Date("2026-10-01T09:00:00.000Z")).rows;
    expect(rows.map(e => e.starts_at)).toEqual(["2026-10-04T23:00:00.000Z", "2026-11-02T00:00:00.000Z"]);
    expect(rows.every(e => e.venue_basis === "feed_default")).toBe(true);
  });

  it("never normalizes a broken exclusion, impossible local hour, interval or conflicting weekday", () => {
    expect(review(series("EXDATE;TZID=America/New_York:20260231T190000")).rows).toHaveLength(0);
    expect(review(series().replace("190000", "023000")).rows).toHaveLength(0);
    expect(review(series().replace("BYDAY=SU", "BYDAY=MO")).rows).toHaveLength(0);
    expect(() => review(series().replace("COUNT=5", "INTERVAL=0"))).toThrow("Invalid interval");
  });

  it("checks a synthetic warm-events index without fetching or writing results", () => {
    const directory = mkdtempSync(join(tmpdir(), "radius-series-"));
    const { receipt, bytes } = capture(series());
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected request"));
    try {
      const folder = directory;
      const original = "001-" + hash(bytes) + ".body";
      const index = Buffer.from(JSON.stringify({
        schema_version: 1, publisher: receipt.publisher, source_revision: receipt.source_revision,
        source_run: receipt.run_id, source_attempt: "1", selected_sources: [receipt.source],
        started_at: receipt.observed_at, completed_at: receipt.observed_at,
        collection_complete: true, capture_failed: false, semantic_acceptance: false,
        source_outcomes: [{ source_id: receipt.source, status: "complete", observed_at: receipt.observed_at }],
        records: [{ source_id: receipt.source, request_number: 1, requested_url: url, final_url: url,
          method: "GET", status: 200, body_state: "captured", observed_at: receipt.observed_at,
          source_sha256: hash(bytes), bytes: bytes.length, evidence_file: original }],
      }));
      const path = join(folder, "index.json");
      writeFileSync(path, index);
      writeFileSync(join(folder, original), bytes);
      const args = ["--index=" + path, "--select=heritage-frederick@" + hash(bytes),
        "--source-revision=" + receipt.source_revision];
      expect(() => compareCalendarCapture([...args, "--index-sha256=" + hash(bytes)], now)).toThrow("digest mismatch");
      const report = compareCalendarCapture([...args, "--index-sha256=" + hash(index)], now);
      expect(report.existing_rows).toBeGreaterThan(0);
      expect(report.rows).toHaveLength(5);
      expect(report.receipt).toEqual(receipt);
      expect(fetch).not.toHaveBeenCalled();
      expect(readdirSync(folder).sort()).toEqual([report.original, "index.json"]);
      expect(readFileSync(path)).toEqual(index);
      expect(readFileSync(join(folder, report.original))).toEqual(bytes);
    } finally {
      fetch.mockRestore();
      rmSync(directory, { recursive: true });
    }
  });
});
