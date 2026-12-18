import { describe, expect, it } from "vitest";
import {
  HOURS_MAX_AGE_DAYS,
  hoursFreshnessEnforced,
  isHoursFresh,
  mayAssertOpenState,
} from "@/lib/hours-freshness";

const NOW = new Date("2026-07-15T16:00:00.000Z");

describe("hours freshness truth boundary", () => {
  it("ignores an obsolete rollback flag for old and undated schedules", () => {
    const previous = process.env.HOURS_FRESHNESS_ENFORCED;
    process.env.HOURS_FRESHNESS_ENFORCED = "0";
    try {
      expect(hoursFreshnessEnforced()).toBe(true);
      expect(mayAssertOpenState(true, "2026-06-01T00:00:00.000Z", NOW)).toBe(false);
      expect(mayAssertOpenState(true, undefined, NOW)).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.HOURS_FRESHNESS_ENFORCED;
      else process.env.HOURS_FRESHNESS_ENFORCED = previous;
    }
  });

  it("enforces freshness when the deployment variable is missing", () => {
    const previous = process.env.HOURS_FRESHNESS_ENFORCED;
    delete process.env.HOURS_FRESHNESS_ENFORCED;
    try {
      expect(hoursFreshnessEnforced()).toBe(true);
      expect(mayAssertOpenState(true, "2026-06-01T00:00:00.000Z", NOW)).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.HOURS_FRESHNESS_ENFORCED;
      else process.env.HOURS_FRESHNESS_ENFORCED = previous;
    }
  });

  it("requires both a verified row and an in-window timestamp", () => {
    const previous = process.env.HOURS_FRESHNESS_ENFORCED;
    process.env.HOURS_FRESHNESS_ENFORCED = "1";
    try {
      expect(mayAssertOpenState(false, "2026-07-15T12:00:00.000Z", NOW)).toBe(false);
      expect(mayAssertOpenState(true, undefined, NOW)).toBe(false);
      expect(mayAssertOpenState(true, "2026-07-10T12:00:00.000Z", NOW)).toBe(true);
      expect(
        mayAssertOpenState(
          true,
          new Date(NOW.getTime() - (HOURS_MAX_AGE_DAYS + 1) * 86_400_000).toISOString(),
          NOW,
        ),
      ).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.HOURS_FRESHNESS_ENFORCED;
      else process.env.HOURS_FRESHNESS_ENFORCED = previous;
    }
  });

  it("requires a real instant, a strict verification flag and at most seven days", () => {
    expect(isHoursFresh("2026-07-15T16:00:00.001Z", NOW)).toBe(false);
    expect(isHoursFresh("2026-07-15T12:00:00-04:00", NOW)).toBe(true);
    expect(isHoursFresh("2026-07-15", NOW)).toBe(false);
    expect(isHoursFresh("2026-07-15T12:00:00", NOW)).toBe(false);
    expect(isHoursFresh("2026-02-30T00:00:00Z", new Date("2026-03-03T10:00:00Z"))).toBe(false);
    expect(isHoursFresh("2026-07-08T16:00:00.000Z", NOW)).toBe(true);
    expect(isHoursFresh("2026-07-08T15:59:59.999Z", NOW, 30)).toBe(false);
    expect(mayAssertOpenState("true" as unknown as boolean, NOW.toISOString(), NOW)).toBe(false);
  });
});
