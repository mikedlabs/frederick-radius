import { afterEach, describe, expect, it, vi } from "vitest";
import { isGuideKey, loadGuide, type GuideKey } from "./guideRecords";

const point = { type: "Point", coordinates: [-77.40566, 39.41171] };
const path = [point.coordinates, [-77.406, 39.412]];
const line = { type: "LineString", coordinates: path };
const ring = [...path, [-77.405, 39.412], point.coordinates];
const polygon = { type: "Polygon", coordinates: [ring] };

function feature(geometry: unknown, fields: Record<string, unknown> = {}) {
  return { type: "Feature", geometry, properties: { name: " Record ", ...fields } };
}

function stub(features: unknown[], headers: Record<string, string> = {}, radius?: unknown) {
  const fetcher = vi.fn(async () => Response.json({ type: "FeatureCollection", features, radius }, { headers }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

describe("local map guides", () => {
  it("accepts only the six dedicated guides, including when a link is edited", async () => {
    const fetcher = stub([]);
    for (const key of ["planning", "cultural-assets", "rustic-roads", "bikeways", "park-and-ride", "mobility"]) {
      expect(isGuideKey(key)).toBe(true);
    }
    for (const key of [null, "", "parks", "planning,parks", "toString", "../mobility", "city-mobility"]) {
      expect(isGuideKey(key)).toBe(false);
    }
    await expect(loadGuide("parks" as GuideKey, new AbortController().signal)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("preserves City and County status and renumbers only accepted local shapes", async () => {
    const checked = "2026-12-11T17:00:00Z";
    const url = "https://planningandpermitting.frederickcountymd.gov/record/123";
    const fetcher = stub([
      feature(polygon, {
        status_label: " Open application ", permit_id: "SP123", milestone_at: "2026-07-01T00:00:00Z",
        details_url: url, source_label: " County ", private_field: "omitted", guideIndex: 99,
      }),
      feature(point, { source_status_label: "Approved" }),
      feature({ type: "Polygon", coordinates: [ring.slice(0, -1)] }, { status_label: "Open application" }),
      feature({ type: "Point", coordinates: [-80, 39.4] }, { status_label: "Open application" }),
      feature(point, { status_label: "Development review · Review complete", source_status: "stale" }),
      feature({ type: "MultiPolygon", coordinates: [[ring]] }, { status_label: "Open application" }),
    ], { "X-Radius-Source-Checked-At": checked });
    const { signal } = new AbortController();
    const guide = await loadGuide("planning", signal);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/overlays/planning", { signal, redirect: "error" });
    expect(guide).toMatchObject({ checkedAt: checked, partial: true, stale: true });
    expect(guide.records[0]).toMatchObject({
      name: "Record", detail: "SP123", status: "Open application",
      href: url, source: "County", date: "Milestone date · Jul 1, 2026",
    });
    expect(guide.records[1].status).toBe("Development review · Review complete");
    expect(guide.records).toHaveLength(3);
    expect(guide.data.features.map((item) => item.properties)).toEqual([
      { guideIndex: 0 }, { guideIndex: 1 }, { guideIndex: 2 },
    ]);
    expect(JSON.stringify(guide)).not.toContain("omitted");
  });

  it("restricts links to public authority HTTPS hosts", async () => {
    const source = "https://spires.cityoffrederick.com/arcgis/rest/services/CulturalAssets/MapServer";
    const urls = [
      "javascript:alert(1)", "https://example.org", "https://roads.maryland.gov.example.org/",
      "https://someone@roads.maryland.gov/", "http://roads.maryland.gov", "https://roads.maryland.gov:81/",
    ];
    stub(urls.map((url, i) => feature(point, {
      details_url: url, source_url: i ? source : undefined, popup_label: "Theater", address: " Main Street ",
    })));
    const result = await loadGuide("cultural-assets", new AbortController().signal);
    expect(result.records[0].detail).toBe("Theater · Main Street");
    expect(result.records.map((record) => record.href)).toEqual([undefined, ...urls.slice(1).map(() => source)]);
    expect(result.checkedAt).toBeUndefined();
  });

  it.each(["rustic-roads", "bikeways"] as const)("rejects malformed %s linework without repairing it", async (key) => {
    const fetcher = stub([
      feature(point), null, feature(line, { name: "  " }),
      feature({ type: "LineString", coordinates: [path[0], path[0]] }),
      feature({ type: "MultiLineString", coordinates: [path, []] }),
      feature({ type: "LineString", coordinates: [path[0], ["-77.4", 39.4]] }),
      feature({ type: "MultiLineString", coordinates: [path] }, { summary: "Mapped road" }),
    ]);
    const result = await loadGuide(key, new AbortController().signal);
    expect(fetcher).toHaveBeenCalledWith(`/api/overlays/${key}`, expect.anything());
    expect(result.partial).toBe(true);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].detail).toBe("Mapped road");
    expect(result.data.features[0].properties).toEqual({ guideIndex: 0 });
  });

  it("keeps coverage and clock distinct from individual facilities", async () => {
    stub([feature(point, { summary: "Exit 2", address: "Main St" })], {
      "X-Radius-Source-Coverage": "partial", "X-Radius-Source-Status": "stale",
      "X-Radius-Source-Checked-At": "unknown",
    });
    const guide = await loadGuide("park-and-ride", new AbortController().signal);
    expect(guide).toMatchObject({ partial: true, stale: true });
    expect(guide.records[0].detail).toBe("Main St · Exit 2");
    expect(guide.checkedAt).toBeUndefined();
    expect(guide.records[0].date).toBeUndefined();
  });

  it("asks only for the station network and shows existing City lines without inferring accessibility", async () => {
    const existing = {
      mobility_kind: "path", status: "EXISTING", source_id: "cof_path_plan",
      routing_role: "network", routing_eligible: true, ada_description: "omitted",
    };
    const fetcher = stub([
      feature(line, { ...existing, mobility_kind: "sidewalk", source_id: "cof_sidewalks" }),
      ...["PLANNED", "DEV", "PROPOSED", "UNKNOWN"].map((status) => feature(line, { ...existing, status })),
      feature(point, { mobility_kind: "ramp" }),
      feature(line, existing),
    ], {}, { status: "current", coverage: "partial", sources: {
      paths: { status: "stale" }, sidewalks: { status: "current" }, ramps: { status: "unavailable" },
    } });
    const { signal } = new AbortController();
    const result = await loadGuide("mobility", signal);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      "/api/overlays/city-mobility?bbox=-77.41266%2C39.40671%2C-77.39866%2C39.41671&detail=network",
      { signal, redirect: "error" },
    );
    expect(result).toMatchObject({ anchor: point.coordinates, partial: true, stale: true });
    expect(result.records.map((row) => row.detail)).toEqual(["Existing sidewalk", "Existing path"]);
    expect(JSON.stringify(result)).not.toContain("omitted");
  });

  it("does not retry failures or read an aborted request", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadGuide("planning", AbortSignal.abort())).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    await expect(loadGuide("planning", new AbortController().signal)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
