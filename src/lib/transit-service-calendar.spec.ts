import { describe, expect, it } from "vitest";
import {
  brunswickCancelled,
  brunswickHolidayNotice,
  countyRidePermitted,
  countyServiceCancelled,
  countyTransitException,
  requestedHolidayTransitDay,
  transitBulletinForDisplay,
} from "./transit-service-calendar";

describe("Frederick County's dated Thanksgiving 2026 service bulletin", () => {
  it.each([
    ["2026-11-25T23:59:59-05:00", true, true],
    ["2026-11-26T00:00:00-05:00", false, false],
    ["2026-11-27T23:59:59-05:00", false, false],
    ["2026-11-28T07:14:59-05:00", false, true],
    ["2026-11-28T07:15:00-05:00", true, true],
    ["2026-11-28T19:00:00-05:00", true, true],
    ["2026-11-28T19:00:01-05:00", false, true],
    ["2026-11-29T00:00:00-05:00", true, true],
    ["2027-11-26T12:00:00-05:00", true, true],
  ] as const)("applies each mode's Eastern boundary at %s", (iso, connector, shuttle) => {
    expect(countyRidePermitted(Date.parse(iso), false)).toBe(connector);
    expect(countyRidePermitted(Date.parse(iso), true)).toBe(shuttle);
  });

  it("previews the closure, removes expired rail copy, then clears the notice", () => {
    expect(countyTransitException("2026-11-24")).toBeNull();
    expect(transitBulletinForDisplay("2026-11-24")?.county).toHaveLength(2);
    expect(transitBulletinForDisplay("2026-11-28")).toMatchObject({ rail: null, county: [expect.stringContaining("Shuttles")] });
    expect(brunswickCancelled("2026-11-27")).toBe(true);
    expect(brunswickCancelled("2027-11-27")).toBe(false);
    expect(transitBulletinForDisplay("2026-11-29")).toBeNull();
  });

  it("uses the named holiday for a clock-only request without leaking into another year", () => {
    const now = new Date("2026-11-24T14:00:00Z");
    expect(requestedHolidayTransitDay("bus on Thanksgiving at 4pm", "2026-11-24", now)).toBe("2026-11-26");
    expect(requestedHolidayTransitDay("Saturday after Thanksgiving", null, now)).toBe("2026-11-28");
    expect(requestedHolidayTransitDay("day after Thanksgiving", null, now)).toBe("2026-11-27");
    expect(requestedHolidayTransitDay("bus on Thanksgiving 2027", null, new Date("2026-11-26T14:00:00Z"))).toBeNull();
  });
});

describe("Christmas 2026 and New Year's 2027 transit calendar", () => {
  it("cancels county and MARC Brunswick service on Christmas Day and New Year's Day", () => {
    expect(brunswickCancelled("2026-12-24")).toBe(false);
    expect(brunswickCancelled("2026-12-25")).toBe(true);
    expect(brunswickCancelled("2026-12-31")).toBe(false);
    expect(brunswickCancelled("2027-01-01")).toBe(true);
    expect(brunswickCancelled("2027-01-02")).toBe(false);

    expect(countyRidePermitted(Date.parse("2026-12-25T12:00:00-05:00"), false)).toBe(false);
    expect(countyRidePermitted(Date.parse("2026-12-25T12:00:00-05:00"), true)).toBe(false);
    expect(countyRidePermitted(Date.parse("2027-01-01T12:00:00-05:00"), false)).toBe(false);
    expect(countyRidePermitted(Date.parse("2027-01-02T00:00:00-05:00"), false)).toBe(true);
    expect(countyServiceCancelled(Date.parse("2026-12-25T08:00:00-05:00"))).toBe(true);
    expect(countyServiceCancelled(Date.parse("2027-01-01T08:00:00-05:00"))).toBe(true);
  });

  it("publishes verified MARC R-schedule notices for Christmas Eve and New Year's Eve", () => {
    expect(brunswickHolidayNotice("2026-12-24")).toContain("reduced R schedule");
    expect(brunswickHolidayNotice("2026-12-24")).toContain("Meet the MARC shuttles do not operate");
    expect(brunswickHolidayNotice("2026-12-31")).toContain("Train 875");
    expect(transitBulletinForDisplay("2026-12-22")?.period).toBe("winter-holidays");
    expect(transitBulletinForDisplay("2026-12-30")?.period).toBe("winter-holidays");
    expect(transitBulletinForDisplay("2027-01-02")).toBeNull();
  });

  it("resolves winter holiday Ask Radius queries without leaking past New Year's", () => {
    const dec = new Date("2026-12-15T14:00:00Z");
    expect(requestedHolidayTransitDay("MARC on Christmas Eve", null, dec)).toBe("2026-12-24");
    expect(requestedHolidayTransitDay("bus on Christmas", null, dec)).toBe("2026-12-25");
    expect(requestedHolidayTransitDay("MARC on New Year's Eve", null, dec)).toBe("2026-12-31");
    expect(requestedHolidayTransitDay("bus on New Year's Day", null, dec)).toBe("2027-01-01");
    expect(requestedHolidayTransitDay("bus on Christmas 2027", null, dec)).toBeNull();
  });
});
