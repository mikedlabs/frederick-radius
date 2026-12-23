import { describe, expect, it } from "vitest";
import {
  curatedFreshnessAnomalies,
  marcScheduleAnomaly,
  snapshotFreshnessAnomaly,
  visitabilityReviewAnomaly,
} from "./curated-freshness";

const NOW = new Date("2026-07-23T12:00:00Z");

describe("snapshotFreshnessAnomaly", () => {
  it("reports an empty materialization", () => {
    expect(
      snapshotFreshnessAnomaly(
        "hours.json",
        [],
        NOW,
        8,
        "Run the refresh.",
      ),
    ).toMatchObject({
      source: "hours.json",
      kind: "snapshot_expired",
    });
  });

  it("uses the newest valid row and ignores malformed timestamps", () => {
    expect(
      snapshotFreshnessAnomaly(
        "hours.json",
        ["bad", "2026-07-22T12:00:00Z", "2026-06-01T00:00:00Z"],
        NOW,
        8,
        "Run the refresh.",
      ),
    ).toBeNull();
  });

  it("reports a snapshot older than its allowed window", () => {
    expect(
      snapshotFreshnessAnomaly(
        "status.json",
        ["2026-07-18T12:00:00Z"],
        NOW,
        2,
        "Check the workflow.",
      )?.detail,
    ).toContain("5 days old");
  });
});

describe("curatedFreshnessAnomalies", () => {
  it("names the dated facts whose age no longer fails a pull request", () => {
    const sources = curatedFreshnessAnomalies(new Date("2036-01-01T12:00:00Z")).map(({ source }) => source);
    expect(sources).toEqual(
      expect.arrayContaining(["transit.json", "marc-schedule.json", "24-hour listing reviews"]),
    );
  });
});

describe("marcScheduleAnomaly", () => {
  const schedule = {
    generatedAt: "2026-07-01",
    calendar: { weekday: { end: "20261231" }, saturday: { end: "20260930" } },
  };

  it("is quiet while the timetable is recent and has weeks left", () => {
    expect(marcScheduleAnomaly(schedule, NOW)).toBeNull();
  });

  it("reports a timetable that has not been downloaded for more than 45 days", () => {
    expect(marcScheduleAnomaly(schedule, new Date("2026-08-15T12:00:00Z"))).toBeNull();
    expect(marcScheduleAnomaly(schedule, new Date("2026-08-17T12:00:00Z"))).toMatchObject({
      source: "marc-schedule.json",
      detail: expect.stringContaining("Run the Build MARC schedule workflow"),
    });
  });

  it("gives two weeks of notice before the last weekly day, on Eastern days", () => {
    const recent = { ...schedule, generatedAt: "2026-12-10" };
    expect(marcScheduleAnomaly(recent, new Date("2026-12-18T04:59:00Z"))).toBeNull();
    expect(marcScheduleAnomaly(recent, new Date("2026-12-18T05:00:00Z"))?.detail).toContain(
      "last day is 2026-12-31",
    );
    expect(marcScheduleAnomaly({ ...recent, calendar: {} }, NOW)?.detail).toContain("no weekly calendar");
  });
});

describe("visitabilityReviewAnomaly", () => {
  const reviews = {
    "all-night-diner": { review_after: "2026-08-06" },
    "corner-store": { review_after: "2027-01-15" },
  };

  it("names each 24-hour listing two weeks before its hours are hidden", () => {
    expect(visitabilityReviewAnomaly(reviews, NOW)).toBeNull();
    const due = visitabilityReviewAnomaly(reviews, new Date("2026-07-24T12:00:00Z"));
    expect(due).toMatchObject({ kind: "verification_stale" });
    expect(due?.detail).toContain("all-night-diner (2026-08-06)");
    expect(due?.detail).not.toContain("corner-store");
  });
});
