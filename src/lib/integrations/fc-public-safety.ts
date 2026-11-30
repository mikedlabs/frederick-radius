/**
 * Official Frederick County public-safety and City of Frederick winter-operations
 * live GIS adapters:
 *  - Frederick County Emergency Shelters (66 official facilities)
 *  - Frederick County Roadway Flood Warning Points (45 flood signs/crossings)
 *  - City of Frederick Snow Removal road conditions summary
 *
 * Every adapter reads live public ArcGIS REST endpoints with strict field
 * allowlists, bounded deadlines, and no committed county mirrors.
 */

export const FC_SHELTERS_SERVICE_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/PublicSafety/Shelters/MapServer/0/query";

export const FC_FLOOD_POINTS_SERVICE_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/PublicSafety/RoadwayFloodPoints/MapServer/1/query";

export const COF_SNOW_ROAD_CONDITION_URL =
  "https://spires.cityoffrederick.com/arcgis/rest/services/SnowRemoval/MapServer/6/query";

export type CountyEmergencyShelter = {
  id: string;
  name: string;
  address: string;
  city: string;
  zipCode: string | null;
  hasGenerator: boolean;
  hasKitchen: boolean;
  redCrossDesignated: boolean;
};

export type CountyFloodWarningPoint = {
  id: string;
  creek: string;
  signType: string | null;
};

export type CitySnowRoadSummary = {
  available: boolean;
  totalSegments: number;
  byStatus: Record<string, number>;
  activeOperation: boolean;
  latestUpdatedAt: string | null;
  sourceUrl: string;
};

function clean(value: unknown, maxLength = 160): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, maxLength)
    : "";
}

function yesFlag(value: unknown): boolean {
  return /^(?:y|yes|true|1)$/i.test(clean(value, 16));
}

export function normalizeCountyShelters(raw: unknown): CountyEmergencyShelter[] {
  const features = (raw as { features?: unknown })?.features;
  if (!Array.isArray(features)) return [];
  const out: CountyEmergencyShelter[] = [];
  const seen = new Set<string>();

  for (const item of features) {
    const attrs = (item as { attributes?: Record<string, unknown> })?.attributes;
    if (!attrs || typeof attrs !== "object") continue;
    const name = clean(attrs.NAME, 120);
    const address = clean(attrs.ADDRESS, 140);
    if (!name || !address) continue;
    const key = `${name.toLowerCase()}|${address.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const city = clean(attrs.CITY, 80) || "Frederick, MD";
    const zipCode = clean(attrs.ZIP_CODE, 16) || null;
    const id = `fc-shelter-${String(attrs.OBJECTID ?? out.length + 1)}`;

    out.push({
      id,
      name,
      address,
      city,
      zipCode,
      hasGenerator: yesFlag(attrs.GENERATOR),
      hasKitchen: yesFlag(attrs.KITCHEN),
      redCrossDesignated: yesFlag(attrs.ARC),
    });
  }

  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCountyEmergencyShelters(
  deadlineMs = 3_000,
): Promise<CountyEmergencyShelter[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const url = new URL(FC_SHELTERS_SERVICE_URL);
    url.searchParams.set("where", "1=1");
    url.searchParams.set(
      "outFields",
      "OBJECTID,NAME,ADDRESS,CITY,ZIP_CODE,GENERATOR,KITCHEN,ARC",
    );
    url.searchParams.set("returnGeometry", "false");
    url.searchParams.set("orderByFields", "NAME ASC");
    url.searchParams.set("f", "json");

    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate: 3600 },
    });
    if (!res.ok) return [];
    const payload: unknown = await res.json().catch(() => null);
    return normalizeCountyShelters(payload);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeCitySnowSummary(raw: unknown): CitySnowRoadSummary {
  const empty: CitySnowRoadSummary = {
    available: false,
    totalSegments: 0,
    byStatus: {},
    activeOperation: false,
    latestUpdatedAt: null,
    sourceUrl: "https://www.cityoffrederickmd.gov/1172/Snow-Removal",
  };
  const features = (raw as { features?: unknown })?.features;
  if (!Array.isArray(features) || features.length === 0) return empty;

  const byStatus: Record<string, number> = {};
  let totalSegments = 0;
  let latestMs = 0;

  for (const item of features) {
    const attrs = (item as { attributes?: Record<string, unknown> })?.attributes;
    if (!attrs || typeof attrs !== "object") continue;
    const status = clean(attrs.Status, 60) || "Unknown";
    const count = Number(attrs.segment_count ?? 1);
    const add = Number.isFinite(count) && count > 0 ? Math.round(count) : 1;
    byStatus[status] = (byStatus[status] ?? 0) + add;
    totalSegments += add;
    const updated = Number(attrs.latest_updated ?? attrs.Updated ?? 0);
    if (Number.isFinite(updated) && updated > latestMs) latestMs = updated;
  }

  // Consider City snow operations active only when segments report active plowing/treatment
  // or recently updated winter activity (within the past 36 hours).
  const activeStatuses = Object.entries(byStatus).some(
    ([status, count]) =>
      count > 0 &&
      /(?:in progress|treating|salted|plowing|partially|impassable)/i.test(status),
  );
  const recentUpdate = latestMs > 0 && Date.now() - latestMs < 36 * 3600 * 1000;

  return {
    available: totalSegments > 0,
    totalSegments,
    byStatus,
    activeOperation: activeStatuses || recentUpdate,
    latestUpdatedAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    sourceUrl: "https://www.cityoffrederickmd.gov/1172/Snow-Removal",
  };
}

export async function getCitySnowRoadSummary(
  deadlineMs = 2_500,
): Promise<CitySnowRoadSummary> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const url = new URL(COF_SNOW_ROAD_CONDITION_URL);
    url.searchParams.set("where", "1=1");
    url.searchParams.set("groupByFieldsForStatistics", "Status");
    url.searchParams.set(
      "outStatistics",
      JSON.stringify([
        {
          statisticType: "count",
          onStatisticField: "OBJECTID",
          outStatisticFieldName: "segment_count",
        },
        {
          statisticType: "max",
          onStatisticField: "Updated",
          outStatisticFieldName: "latest_updated",
        },
      ]),
    );
    url.searchParams.set("f", "json");

    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) return normalizeCitySnowSummary(null);
    const payload: unknown = await res.json().catch(() => null);
    return normalizeCitySnowSummary(payload);
  } catch {
    return normalizeCitySnowSummary(null);
  } finally {
    clearTimeout(timer);
  }
}
