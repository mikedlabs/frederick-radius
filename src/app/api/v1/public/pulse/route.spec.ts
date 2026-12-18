import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("@/lib/security/apiShield", () => ({
  checkSlidingWindowRateLimit: () => ({ allowed: true, remaining: 40 }),
}));
vi.mock("@/lib/civic/municipalRadar", () => ({
  computeFrederickGoldenHour: vi.fn(), getMunicipalRadarNotices: () => [],
  fetchNwsFrederickAlerts: async () => ({}), fetchUsgsFrederickGauges: async () => [],
}));
vi.mock("@/lib/spatial/semanticZoomLayers", () => ({
  incorporatedMunicipalities: () => [{ slug: "frederick" }, { slug: "brunswick" }],
}));
vi.mock("@/lib/loaders/places-client", () => ({
  clientPlaces: () => {
    const fresh = {
      hours: { fri: [{ open: "09:00", close: "18:00" }] }, hours_verified: true,
      hours_updated_at: "2026-12-18T12:00:00Z", municipality: "frederick", open_status: { state: "open" },
    };
    return [
      { ...fresh, slug: "open" },
      { ...fresh, slug: "closed", hours: { fri: [{ open: "16:00", close: "21:00" }] } },
      { ...fresh, slug: "stale", hours_updated_at: "2026-12-10T12:00:00Z" },
      { ...fresh, slug: "missing", hours_updated_at: undefined },
      { ...fresh, slug: "unchecked", municipality: "brunswick", hours_verified: false },
    ];
  },
}));

describe("public pulse hours coverage", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("counts only confirmed openings and reports how many venues are known", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T18:00:00Z"));
    const response = await GET(new NextRequest("https://example.com/api/v1/public/pulse"));
    const { municipalities } = await response.json();
    expect(municipalities).toEqual([
      { slug: "frederick", openVenuesRightNow: 1, venuesWithConfirmedStatus: 2 },
      { slug: "brunswick", openVenuesRightNow: 0, venuesWithConfirmedStatus: 0 },
    ]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
