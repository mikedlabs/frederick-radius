import type { MapLineFC } from "@/components/map/types";
import {
  geoJsonOverlayResponse,
  unavailableOverlayResponse,
} from "../_response";

export const runtime = "nodejs";
export const revalidate = 604_800;

const SOURCE_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/DPW/SHA_Bikeway_Routes/MapServer/0/query";

function clean(value: unknown, maxLength = 140): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text ? text.slice(0, maxLength) : undefined;
}

export async function GET(request: Request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7_000);
  try {
    const url = new URL(SOURCE_URL);
    url.searchParams.set("where", "1=1");
    url.searchParams.set("outFields", "*");
    url.searchParams.set("returnGeometry", "true");
    url.searchParams.set("outSR", "4326");
    url.searchParams.set("maxAllowableOffset", "0.00025");
    url.searchParams.set("f", "geojson");

    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/geo+json, application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate },
    });
    if (!res.ok) {
      return unavailableOverlayResponse(
        "Frederick County bikeway routes are temporarily unavailable.",
      );
    }
    const raw = (await res.json().catch(() => null)) as {
      features?: Array<{
        id?: unknown;
        geometry?: GeoJSON.Geometry;
        properties?: Record<string, unknown>;
      }>;
    } | null;
    if (!Array.isArray(raw?.features)) {
      return unavailableOverlayResponse(
        "Frederick County bikeway routes returned an unexpected format.",
      );
    }

    const features: MapLineFC["features"] = [];
    for (const feat of raw.features) {
      if (
        !feat?.geometry ||
        (feat.geometry.type !== "LineString" && feat.geometry.type !== "MultiLineString")
      ) {
        continue;
      }
      const p = feat.properties ?? {};
      const name =
        clean(p.ROUTE_NAME, 120) ??
        clean(p.ROAD_NAME, 120) ??
        clean(p.NAME, 120) ??
        clean(p.ST_FULL, 120) ??
        clean(p.CORRIDOR, 120) ??
        "County bikeway route";
      const facility =
        clean(p.FACILITY_TYPE, 80) ??
        clean(p.BIKE_TYPE, 80) ??
        clean(p.TYPE, 80) ??
        clean(p.STATUS, 80);
      features.push({
        type: "Feature",
        geometry: feat.geometry,
        properties: {
          id: `fc-bikeway-${String(p.OBJECTID ?? feat.id ?? features.length + 1)}`,
          name,
          popup_label: "Frederick County / SHA bikeway",
          summary: facility || "Mapped SHA / Frederick County bikeway corridor",
          caveat:
            "Mapped bikeways include shared roads and shoulders. Verify current surface and traffic conditions before riding.",
          source_label: "Frederick County DPW / SHA Bikeway GIS",
          source_url:
            "https://fcgis.frederickcountymd.gov/server_pub/rest/services/DPW/SHA_Bikeway_Routes/MapServer",
        },
      });
    }

    if (features.length === 0) {
      return unavailableOverlayResponse(
        "Frederick County bikeway routes are temporarily unavailable.",
      );
    }

    return geoJsonOverlayResponse(
      request,
      { type: "FeatureCollection", features },
      revalidate,
    );
  } catch {
    return unavailableOverlayResponse(
      "Frederick County bikeway routes are temporarily unavailable.",
    );
  } finally {
    clearTimeout(timer);
  }
}
