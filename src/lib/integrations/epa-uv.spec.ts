import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyUvIndex,
  EPA_UV_DAILY_URL,
  getEPAUVIndex,
  getEPAUVReading,
  normalizeEpaUvPayload,
} from "./epa-uv";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EPA UV Index integration", () => {
  it("normalizes live string-valued UV_INDEX rows from EPA Envirofacts", () => {
    const reading = normalizeEpaUvPayload([
      {
        ZIP_CODE: "21701",
        CITY: "Frederick",
        STATE: "MD",
        UV_INDEX: "2",
        UV_ALERT: "0",
        DATE: "Nov/29/2026",
      },
    ]);
    expect(reading).toEqual({
      uvIndex: 2,
      category: "Low",
      uvAlert: false,
      date: "Nov/29/2026",
      zipCode: "21701",
      sourceUrl: "https://www.epa.gov/sunsafety/uv-index-scale-0",
    });
  });

  it("classifies standard EPA UV bands accurately", () => {
    expect(classifyUvIndex(0)).toBe("Low");
    expect(classifyUvIndex(3)).toBe("Moderate");
    expect(classifyUvIndex(7)).toBe("High");
    expect(classifyUvIndex(9)).toBe("Very high");
    expect(classifyUvIndex(11)).toBe("Extreme");
  });

  it("fetches from getEnvirofactsUVDAILY and fails soft on HTTP errors", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      expect(String(input)).toBe(EPA_UV_DAILY_URL);
      return Response.json([{ ZIP_CODE: "21701", UV_INDEX: "6", UV_ALERT: "1", DATE: "Jul/14/2026" }]);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getEPAUVReading()).resolves.toMatchObject({
      uvIndex: 6,
      category: "High",
      uvAlert: true,
    });
    await expect(getEPAUVIndex()).resolves.toBe(6);

    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    await expect(getEPAUVReading()).resolves.toBeNull();
  });
});
