import { describe, expect, it, vi } from "vitest";
import { getFrederickWaterSites } from "@/lib/integrations/usgsWater";
import {
  MUNICIPAL_RADAR_NOTICES,
  computeFrederickGoldenHour,
  fetchUsgsFrederickGauges,
  getMunicipalRadarNotices,
} from "./municipalRadar";

vi.mock("@/lib/integrations/usgsWater", () => ({
  getFrederickWaterSites: vi.fn(),
}));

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

  it("computes Golden Hour and Sunset countdown accurately in Eastern time matching NOAA solar math", () => {
    const morning = computeFrederickGoldenHour(new Date("2026-11-30T14:00:00.000Z")); // 9:00 AM EST
    expect(morning.phase).toBe("daylight");
    expect(morning.sunsetLabel).toBe("4:47 PM");
    expect(morning.badge).toBe("Sunset 4:47 PM");

    const afternoon = computeFrederickGoldenHour(new Date("2026-11-30T19:00:00.000Z")); // 2:00 PM EST
    expect(afternoon.phase).toBe("daylight");
    expect(afternoon.sunsetLabel).toBe("4:47 PM");
    expect(afternoon.badge).toBe("Sunset 4:47 PM");

    const night = computeFrederickGoldenHour(new Date("2026-11-30T03:00:00.000Z")); // 10:00 PM EST
    expect(night.phase).toBe("night");
    expect(night.badge).toBe("After sunset");
  });

  it("maps live USGS OGC water sites to primary Frederick County stream gauges", async () => {
    vi.mocked(getFrederickWaterSites).mockResolvedValue([
      {
        id: "01643000",
        name: "MONOCACY RIVER AT JUG BRIDGE NEAR FREDERICK, MD",
        river: "MONOCACY RIVER",
        gageHeightFt: 3.124,
        streamflowCfs: 542.6,
        observedAt: "2026-11-30T21:30:00.000Z",
        floodStages: { nws: "FDKM2", action: 11, minor: 15, moderate: 19, major: 25 },
        municipality: "frederick",
        lng: -77.365,
        lat: 39.403,
      },
      {
        id: "01637500",
        name: "CATOCTIN CREEK NEAR MIDDLETOWN, MD",
        river: "CATOCTIN CREEK",
        gageHeightFt: 6.4,
        streamflowCfs: 410,
        observedAt: "2026-11-30T21:30:00.000Z",
        floodStages: { nws: "MDTM2", action: 6, minor: 8, moderate: 11, major: 14 },
        municipality: "middletown",
        lng: -77.554,
        lat: 39.426,
      },
    ]);

    const gauges = await fetchUsgsFrederickGauges();
    expect(gauges).toEqual([
      {
        siteCode: "01643000",
        name: "Monocacy River at Jug Bridge",
        gageHeightFt: 3.12,
        dischargeCfs: 543,
        status: "normal",
        observedAt: "2026-11-30T21:30:00.000Z",
      },
      {
        siteCode: "01637500",
        name: "Catoctin Creek near Middletown",
        gageHeightFt: 6.4,
        dischargeCfs: 410,
        status: "elevated",
        observedAt: "2026-11-30T21:30:00.000Z",
      },
    ]);
  });

  it("falls back honestly to unavailable gauges when USGS OGC fails", async () => {
    vi.mocked(getFrederickWaterSites).mockRejectedValue(new Error("timeout"));
    const gauges = await fetchUsgsFrederickGauges();
    expect(gauges).toHaveLength(2);
    expect(gauges.every((g) => g.status === "unavailable" && g.gageHeightFt === null)).toBe(true);
  });
});
