import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getChartCameras: vi.fn(),
}));

vi.mock("@/lib/integrations/chartCameras", () => ({
  getChartCameras: mocks.getChartCameras,
}));

import { GET } from "./route";

describe("GET /api/traffic-cameras", () => {
  it("caches healthy camera responses at the edge", async () => {
    mocks.getChartCameras.mockResolvedValueOnce([
      {
        id: "cam-1",
        name: "I-70 East of I-270",
        lng: -77.42188,
        lat: 39.39761,
        videoUrl: "https://chart.maryland.gov/Video/GetVideo/cam-1",
        route: 70,
        updatedAt: "2026-12-06T20:00:00.000Z",
      },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=1800");
    await expect(res.json()).resolves.toEqual({
      cameras: [expect.objectContaining({ id: "cam-1", route: 70 })],
    });
  });

  it("returns 503 with no-store when CHART is unreachable instead of caching empty", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.getChartCameras.mockRejectedValueOnce(new Error("upstream timeout"));

    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toContain("no-store");
    await expect(res.json()).resolves.toEqual({
      cameras: [],
      error: "unavailable",
    });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
