import { afterEach, describe, expect, it, vi } from "vitest";
import schedule from "../../../tests/fixtures/marc-holiday-2026.json" with { type: "json" };
import { activeServiceIds, formatMarcClock, getMarcBoard, marcClockMinutes, scheduledMarcStationPins } from "./marcTrains";

describe("MARC clock labels", () => {
  it("turns GTFS 24-hour values into readable 12-hour clocks", () => {
    expect(formatMarcClock("00:05")).toBe("12:05 AM");
    expect(formatMarcClock("12:30")).toBe("12:30 PM");
    expect(formatMarcClock("17:40")).toBe("5:40 PM");
  });

  it("orders both raw and display formats by minutes from midnight", () => {
    expect(marcClockMinutes("06:15")).toBe(375);
    expect(marcClockMinutes("5:40 PM")).toBe(1060);
  });
});

describe("MARC Brunswick Line Thanksgiving service", () => {
  it.each([["20261126", 3], ["20261127", 4]] as const)("overrides a conflicting GTFS addition on %s on the map and board", async (ymd, weekday) => {
    const schedule = {
      calendar: { regular: { days: [1, 1, 1, 1, 1, 1, 1], start: "20260101", end: "20261231" } },
      exceptions: { [ymd]: { added: ["extra"], removed: [] } },
      stops: {},
    };
    expect(activeServiceIds(ymd, weekday, schedule)).toEqual(new Set());
    expect(activeServiceIds("20261130", 0, schedule)).toEqual(new Set(["regular"]));
    const board = await getMarcBoard(new Date(`2026-11-${ymd.slice(6)}T08:00:00-05:00`));
    expect(board.serviceToday).toBe(false);
    expect(board.stations.every(({ departures }) => !departures.eb.length && !departures.wb.length)).toBe(true);
  });
});

describe("MARC timetable coverage", () => {
  afterEach(() => vi.unstubAllGlobals());

  const row = { t: "08:00", min: 480, svc: "weekday", head: "WASHINGTON", trip: "1" };
  const ended = {
    calendar: { weekday: { days: [1, 1, 1, 1, 1, 0, 0], start: "20270601", end: "20270630" } },
    exceptions: { "20270705": { added: [], removed: ["weekday"] } },
    stops: { "11944": [row] },
  };

  it("never turns an ended timetable into a day without trains", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect((await getMarcBoard(new Date("2027-07-06T04:30:00-04:00"), ended)).serviceToday).toBeNull();
    expect(scheduledMarcStationPins(new Date("2027-07-06T04:30:00-04:00"), ended).every((pin) => pin.departures === null)).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the last covered day, a covered weekend and a published holiday as known", () => {
    expect(activeServiceIds("20270630", 2, ended)).toEqual(new Set(["weekday"]));
    expect(activeServiceIds("20270627", 6, ended)).toEqual(new Set());
    expect(activeServiceIds("20270705", 0, ended)).toEqual(new Set());
  });
});

describe("MARC Brunswick Line reduced holiday departures", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["2026-12-24", "2026-12-31"])("uses only Brunswick R trips for %s even when GTFS lists a regular Thursday", async (day) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    const board = await getMarcBoard(new Date(day + "T04:30:00-05:00"), schedule);
    expect(board.serviceToday).toBe(true);
    const departures = (key: string) => board.stations.find(({ station }) => station.key === key)!.departures;
    expect(departures("frederick").eb.map((row) => row.scheduled)).toEqual(["6:05 AM"]);
    expect(departures("brunswick").eb.map((row) => row.scheduled)).toEqual(["5:40 AM", "7:07 AM"]);
    expect(departures("point-of-rocks").wb.map((row) => row.scheduled)).toEqual(["5:28 PM", "7:20 PM"]);
  });

  it("leaves surrounding regular weekdays and published cancellations intact", () => {
    for (const date of ["20261223", "20261230"]) {
      const active = activeServiceIds(date, 2, schedule);
      expect(active?.has("101B")).toBe(true);
      expect(active?.has("101BrunswickR")).toBe(false);
    }
    for (const date of ["20261225", "20270101"]) expect(activeServiceIds(date, 4, schedule)).toEqual(new Set());
  });

  it("requires dated support and actual reduced-service county rows; conflicts leave departures unknown", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const date = new Date("2026-12-24T04:30:00-05:00");
    const regular = schedule.stops["11944"].filter((row) => row.svc === "101B");
    const absent = { ...schedule, stops: { "11944": regular } };
    const expired = { ...schedule, calendar: { ...schedule.calendar, "101BrunswickR": { ...schedule.calendar["101BrunswickR"], end: "20261223" } } };
    const removed = { ...schedule, exceptions: { "20261224": { added: [], removed: ["101BrunswickR"] } } };
    const conflicting = { ...schedule, exceptions: { "20261224": { added: ["101B"], removed: [] } } };
    for (const input of [absent, expired, removed, conflicting]) {
      const board = await getMarcBoard(date, input);
      expect(board.serviceToday).toBeNull();
      expect(board.stations.every(({ departures }) => !departures.eb.length && !departures.wb.length)).toBe(true);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
});
