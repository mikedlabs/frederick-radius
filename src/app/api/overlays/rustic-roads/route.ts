import type { MapLineFC } from "@/components/map/types";
import {
  geoJsonOverlayResponse,
  unavailableOverlayResponse,
} from "../_response";

export const runtime = "nodejs";
export const revalidate = 604_800;

const SOURCE_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/PlanningAndPermitting/RusticRoads/MapServer/0/query";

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
    url.searchParams.set("outFields", "OBJECTID,ST_FULL,CITY,SPEEDLIMIT,MAINTENANCE");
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
        "Frederick County rustic roads are temporarily unavailable.",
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
        "Frederick County rustic roads returned an unexpected format.",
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
      const road = clean(p.ST_FULL, 100);
      if (!road) continue;
      const city = clean(p.CITY, 60);
      const speed = clean(p.SPEEDLIMIT, 12);
      const summary = [
        speed && speed !== "0" ? `${speed} mph posted` : null,
        "Designated Frederick County Rustic Road",
      ]
        .filter(Boolean)
        .join(" · ");
      features.push({
        type: "Feature",
        geometry: feat.geometry,
        properties: {
          id: `fc-rustic-${String(p.OBJECTID ?? feat.id ?? features.length + 1)}`,
          name: road,
          popup_label: "Frederick County Rustic Road",
          municipality: city,
          summary,
          caveat:
            "Rustic roads are narrow, scenic country roads. Check road and weather conditions before driving or cycling.",
          source_label: "Frederick County Planning & Permitting GIS",
          source_url: "https://www.frederickcountymd.gov/1177/Rustic-Roads",
        },
      });
    }

    if (features.length === 0) {
      return unavailableOverlayResponse(
        "Frederick County rustic roads are temporarily unavailable.",
      );
    }

    return geoJsonOverlayResponse(
      request,
      { type: "FeatureCollection", features },
      revalidate,
    );
  } catch {
    return unavailableOverlayResponse(
      "Frederick County rustic roads are temporarily unavailable.",
    );
  } finally {
    clearTimeout(timer);
  }
}
