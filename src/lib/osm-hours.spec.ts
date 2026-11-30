import { describe, expect, it } from "vitest";
import {
  indexOsmHoursArtifact,
  osmHoursExpiry,
  osmHoursForPlace,
  parseOsmOpeningHours,
  validateOsmHoursArtifact,
} from "./osm-hours";

describe("OpenStreetMap opening_hours parser and loader", () => {
  it("parses standard weekly OSM schedules cleanly", () => {
    const parsed = parseOsmOpeningHours("Mo-Fr 08:00-17:00; Sa 09:00-15:00; Su off");
    expect(parsed).toEqual({
      mon: [{ open: "08:00", close: "17:00" }],
      tue: [{ open: "08:00", close: "17:00" }],
      wed: [{ open: "08:00", close: "17:00" }],
      thu: [{ open: "08:00", close: "17:00" }],
      fri: [{ open: "08:00", close: "17:00" }],
      sat: [{ open: "09:00", close: "15:00" }],
      sun: [],
    });
  });

  it("parses 24/7 and wraparound day ranges", () => {
    expect(parseOsmOpeningHours("24/7")?.sun).toEqual([{ open: "00:00", close: "23:59" }]);
    const wrapped = parseOsmOpeningHours("Fr-Mo 11:00-22:00");
    expect(wrapped?.fri).toEqual([{ open: "11:00", close: "22:00" }]);
    expect(wrapped?.sat).toEqual([{ open: "11:00", close: "22:00" }]);
    expect(wrapped?.sun).toEqual([{ open: "11:00", close: "22:00" }]);
    expect(wrapped?.mon).toEqual([{ open: "11:00", close: "22:00" }]);
    expect(wrapped?.tue).toEqual([]);
  });

  it("rejects conditional, seasonal, or holiday-gated OSM rules instead of guessing", () => {
    expect(parseOsmOpeningHours("May-Oct Mo-Su 09:00-17:00")).toBeNull();
    expect(parseOsmOpeningHours("Mo-Fr 09:00-17:00; PH off")).toBeNull();
    expect(parseOsmOpeningHours("sunrise-sunset")).toBeNull();
    expect(parseOsmOpeningHours("by appointment")).toBeNull();
  });

  it("validates artifacts and enforces the 7-day freshness gate", () => {
    const observedAt = "2026-11-30T12:00:00.000Z";
    const hours = parseOsmOpeningHours("Mo-Su 07:00-19:00")!;
    const artifact = {
      schema_version: 1 as const,
      generated_at: observedAt,
      places: [
        {
          slug: "dublin-roasters-coffee",
          osm_type: "node" as const,
          osm_id: 123456,
          osm_name: "Dublin Roasters Coffee",
          raw_opening_hours: "Mo-Su 07:00-19:00",
          observed_at: observedAt,
          expires_at: osmHoursExpiry(observedAt),
          hours,
        },
      ],
    };

    expect(() => validateOsmHoursArtifact(artifact)).not.toThrow();
    const index = indexOsmHoursArtifact(artifact);
    expect(index).not.toBeNull();

    const fresh = osmHoursForPlace(
      { slug: "dublin-roasters-coffee" },
      index,
      new Date("2026-12-02T12:00:00.000Z"),
    );
    expect(fresh?.hours.mon).toEqual([{ open: "07:00", close: "19:00" }]);

    const stale = osmHoursForPlace(
      { slug: "dublin-roasters-coffee" },
      index,
      new Date("2026-12-10T12:00:00.000Z"),
    );
    expect(stale).toBeNull();
  });
});
