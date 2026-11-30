import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getKfdkMetar,
  KFDK_METAR_API_URL,
  normalizeKfdkMetarPayload,
} from "./kfdk-metar";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("KFDK METAR station integration", () => {
  it("normalizes NOAA Aviation Weather JSON into local Frederick units", () => {
    const obs = normalizeKfdkMetarPayload([
      {
        icaoId: "KFDK",
        reportTime: "2026-11-30T01:00:00.000Z",
        temp: 14,
        dewp: 2,
        wdir: 160,
        wspd: 8,
        visib: "10+",
        altim: 1013,
        cover: "CLR",
        fltCat: "VFR",
      },
    ]);

    expect(obs).toEqual({
      stationId: "KFDK",
      stationName: "Frederick Municipal Airport",
      observedAt: "2026-11-30T01:00:00.000Z",
      tempF: 57,
      dewpointF: 36,
      windMph: 9,
      windDirection: "S",
      visibilityMiles: "10+ mi",
      pressureInHg: 29.91,
      skyCover: "Clear",
      flightCategory: "VFR",
      sourceUrl: "https://aviationweather.gov/data/metar/?ids=KFDK",
    });
  });

  it("selects the newest KFDK report and fails soft on network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) => {
        expect(String(input)).toBe(KFDK_METAR_API_URL);
        return Response.json([
          {
            icaoId: "KFDK",
            reportTime: "2026-11-30T00:00:00.000Z",
            temp: 10,
            altim: 1010,
            cover: "SCT",
            fltCat: "VFR",
          },
          {
            icaoId: "KFDK",
            reportTime: "2026-11-30T01:00:00.000Z",
            temp: 12,
            altim: 1012,
            cover: "BKN",
            fltCat: "MVFR",
          },
        ]);
      }),
    );

    await expect(getKfdkMetar()).resolves.toMatchObject({
      tempF: 54,
      skyCover: "Mostly cloudy",
      flightCategory: "MVFR",
    });

    vi.stubGlobal("fetch", vi.fn(async () => new Response("err", { status: 503 })));
    await expect(getKfdkMetar()).resolves.toBeNull();
  });
});
