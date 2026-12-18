import { describe, expect, it } from "vitest";
import { freshnessLabel, freshnessTitle } from "./FreshnessChip";

const NOW = Date.parse("2026-08-10T16:00:00.000Z");

describe("freshnessLabel", () => {
  it("uses elapsed minutes until a full hour passes", () => {
    const age = (ms: number) => freshnessLabel({
      subject: "Event", now: NOW, iso: new Date(NOW - ms).toISOString(),
    })?.label;
    expect(age(0)).toMatch(/just now$/);
    expect(age(3_599_999)).toMatch(/59m ago$/);
    expect(age(3_600_000)).toMatch(/1h ago$/);
    expect(age(-1)).toBeUndefined();
  });

  it("names the exact field that was checked", () => {
    expect(
      freshnessLabel({
        iso: "2026-08-10T12:00:00.000Z",
        now: NOW,
        subject: "Hours",
      })?.label,
    ).toBe("Hours checked at source · 4h ago");
  });

  it("does not turn a listing timestamp into an hours claim", () => {
    expect(
      freshnessLabel({
        iso: "2026-08-01T16:00:00.000Z",
        now: NOW,
        subject: "Listing",
      })?.label,
    ).toBe("Listing checked at source · 9d ago");
  });

  it("prints a padded midnight-UTC check on the day it records", () => {
    const label = freshnessLabel({ iso: "2026-07-22T00:00:00.000Z", now: NOW, subject: "Listing" })?.label;
    expect(label).toMatch(/Jul 22/);
  });

  it("titles a date-only check with that day and no time", () => {
    expect(freshnessTitle("2026-07-22")).toBe("July 22, 2026");
    expect(freshnessTitle("2026-07-22T00:00:00.000Z")).toBe("July 22, 2026");
  });

  it("titles a real timestamp with its Eastern date and time", () => {
    expect(freshnessTitle("2026-07-22T02:30:00Z")).toBe("July 21, 2026 at 10:30 PM");
    expect(freshnessTitle("not a date")).toBeNull();
  });

  it("uses the claim's own window, including an event feed's tighter check", () => {
    for (const subject of ["Special", "Hours", "Happy hour", "Event"] as const) {
      const iso = new Date(NOW - 7 * 86_400_000).toISOString();
      expect(freshnessLabel({ subject, iso, now: NOW })?.tier).toBe("fresh");
      expect(freshnessLabel({ subject, iso, now: NOW + 1 })?.tier).toBe("stale");
    }
    expect(freshnessLabel({ subject: "Event", now: NOW, maxAgeMs: 86_400_000,
      iso: new Date(NOW - 86_400_001).toISOString() })?.tier).toBe("stale");
  });

  it("applies an explicit annual reference cadence without extending hours", () => {
    const maxAgeMs = 365 * 86_400_000;
    const args = { now: NOW, iso: new Date(NOW - maxAgeMs).toISOString(), maxAgeMs };
    expect(freshnessLabel({ ...args, subject: "Feed" })?.tier).toBe("recent");
    expect(freshnessLabel({ ...args, subject: "Hours" })?.tier).toBe("stale");
    expect(freshnessLabel({ ...args, subject: "Feed", now: NOW + 1 })?.tier).toBe("stale");
  });

  it("rejects invalid and future timestamps", () => {
    expect(
      freshnessLabel({ iso: "not-a-date", now: NOW, subject: "Event" }),
    ).toBeNull();
    expect(
      freshnessLabel({
        iso: "2026-08-11T16:00:00.000Z",
        now: NOW,
        subject: "Event",
      }),
    ).toBeNull();
  });
});
