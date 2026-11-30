import { describe, expect, it } from "vitest";
import {
  MUNICIPAL_RADAR_NOTICES,
  computeFrederickGoldenHour,
  getMunicipalRadarNotices,
} from "./municipalRadar";

describe("Municipal Radar & Golden Hour Telemetry", () => {
  it("keeps every Municipal Radar notice strictly 2 plain-English sentences with zero em dashes", () => {
    for (const notice of MUNICIPAL_RADAR_NOTICES) {
      expect(notice.twoSentenceSummary).not.toContain("—");
      const sentences = notice.twoSentenceSummary
        .split(/\.\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      expect(sentences, notice.id).toHaveLength(2);
    }
  });

  it("filters Municipal Radar notices by municipality with county fallback", () => {
    expect(getMunicipalRadarNotices("brunswick")[0]?.municipality).toBe("brunswick");
    expect(getMunicipalRadarNotices("rosemont").length).toBeGreaterThan(0);
  });

  it("computes Golden Hour and Sunset countdown accurately in Eastern time", () => {
    const afternoon = computeFrederickGoldenHour(new Date("2026-11-29T19:00:00.000Z")); // 2:00 PM EST
    expect(afternoon.phase).toBe("daylight");
    expect(afternoon.sunsetLabel).toMatch(/^\d{1,2}:\d{2} PM$/);

    const night = computeFrederickGoldenHour(new Date("2026-11-30T03:00:00.000Z")); // 10:00 PM EST
    expect(night.phase).toBe("night");
  });
});
